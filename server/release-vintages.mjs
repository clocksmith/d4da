import { timingSafeEqual } from 'node:crypto';
import {
  canonicalReleaseCutoff,
  isFridayIso,
  latestExpectedEiaRelease,
} from '../src/app/release/eia-calendar.ts';
import { digestBytes } from '../src/lib/signed-record.ts';
import { EIA_CURRENT_URL } from '../src/rooms/source-requests.ts';
import { createReleaseStore } from './release-store.mjs';

const SERIES_ID = 'eia-natgas';
const MAX_EIA_BYTES = 100_000;
const ALLOWED_EIA_PATHS = new Set(['/ngs/wngsr.json', '/secure/ngs/wngsr.json']);

function httpError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, extra });
}

function tokensEqual(provided, expected) {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function extractCaptureToken(req) {
  const headerToken = req.headers['x-d4da-capture-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  return '';
}

const EIA_MONTH_MAP = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function parseEiaReleaseDate(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (isoMatch) return isoMatch[1];
  const monMatch = /^(\d{4})-([A-Za-z]{3})-(\d{2})/.exec(trimmed);
  if (monMatch) {
    const mm = EIA_MONTH_MAP[monMatch[2].toLowerCase()];
    if (mm) return `${monMatch[1]}-${mm}-${monMatch[3]}`;
  }
  return null;
}

function publicVintage(vintage) {
  const { originBodyBase64, ...summary } = vintage;
  return summary;
}

async function fetchBoundedEiaBytes(fetcher) {
  const signal = AbortSignal.timeout(15000);
  let url = EIA_CURRENT_URL;
  let response = await fetcher(url, {
    signal,
    redirect: 'manual',
    headers: { 'User-Agent': 'D4DA/1.0 (https://data.d4da.com)' },
  });

  for (let hop = 0; [301, 302, 303, 307, 308].includes(response.status); hop++) {
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (hop >= 2 || !location) throw httpError(502, 'EIA redirect rejected');
    const next = new URL(location, url);
    const original = new URL(EIA_CURRENT_URL);
    if (
      next.origin !== original.origin ||
      next.username ||
      next.password ||
      !ALLOWED_EIA_PATHS.has(next.pathname)
    ) {
      throw httpError(502, 'EIA redirect left the permitted resource');
    }
    url = next.href;
    response = await fetcher(url, { signal, redirect: 'manual' });
  }

  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get('content-length')) > MAX_EIA_BYTES
  ) {
    await response.body?.cancel();
    throw httpError(502, `EIA origin returned HTTP ${response.status}`);
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.length;
      if (total > MAX_EIA_BYTES) {
        throw httpError(502, 'EIA origin payload exceeded byte limit');
      }
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function buildCapturedVintage(bytes, hash, startedAtMs, fetchedAtIso) {
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw httpError(502, 'EIA origin did not return valid JSON');
  }

  const lower48 = parsed.series?.find(
    (s) => s.series_id === 'png.nw2_epg0_swo_r48_bcf.w',
  );
  const netChange = lower48?.calculated?.net_change;
  if (
    parsed.release_name !== 'Weekly Natural Gas Storage Report' ||
    parsed.periodicity !== 'weekly' ||
    typeof parsed.current_week !== 'string' ||
    !isFridayIso(parsed.current_week) ||
    typeof netChange !== 'number' ||
    !Number.isFinite(netChange) ||
    lower48?.units !== 'billion cubic feet'
  ) {
    throw httpError(502, 'EIA release schema or units changed');
  }

  const publisherReleaseDate = parseEiaReleaseDate(parsed.release_date);
  const releaseDate = publisherReleaseDate ?? fetchedAtIso.slice(0, 10);
  const slot = canonicalReleaseCutoff(SERIES_ID, parsed.current_week);
  const cutoffMs = Date.parse(slot.releaseCutoffAt);
  const fetchedMs = Date.parse(fetchedAtIso);
  // A matching publisher edition, fetched entirely in the release window.
  // This is a timed observation, not a publisher-signed first-byte timestamp.
  const captureTiming =
    publisherReleaseDate === slot.releaseDate &&
    startedAtMs >= cutoffMs && fetchedMs >= startedAtMs &&
    fetchedMs < cutoffMs + 60 * 60000
      ? 'at-release'
      : 'late-observation';

  const obsMap = new Map();

  const priorNet = lower48.prior_week?.net_change;
  if (
    typeof parsed.prior_week === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(parsed.prior_week) &&
    typeof priorNet === 'number' &&
    Number.isFinite(priorNet)
  ) {
    obsMap.set(parsed.prior_week, {
      weekEnding: parsed.prior_week,
      value: priorNet,
    });
  }

  // lower48.data holds total storage stocks (Bcf), NOT weekly net_change
  let currentStock =
    typeof lower48.current_week === 'number' && Number.isFinite(lower48.current_week)
      ? lower48.current_week
      : undefined;
  if (currentStock === undefined && Array.isArray(lower48.data)) {
    const stockPair = lower48.data.find(
      (pair) =>
        Array.isArray(pair) &&
        pair[0] === parsed.current_week &&
        typeof pair[1] === 'number' &&
        Number.isFinite(pair[1]),
    );
    if (stockPair) currentStock = stockPair[1];
  }

  obsMap.set(parsed.current_week, {
    weekEnding: parsed.current_week,
    value: netChange,
    ...(currentStock !== undefined ? { stockBcf: currentStock } : {}),
  });

  const observations = [...obsMap.values()].sort((a, b) =>
    a.weekEnding.localeCompare(b.weekEnding),
  );

  return {
    id: `eia-${releaseDate}-${hash.slice(7, 23)}`,
    seriesId: SERIES_ID,
    releaseDate,
    releaseInstant: fetchedAtIso,
    label: `${releaseDate} (${captureTiming === 'at-release' ? 'At release' : 'Late capture'} · Wk ${parsed.current_week})`,
    kind: 'captured-live',
    origin: 'live-capture',
    isPointInTime: true,
    captureTiming,
    sourceUrl: EIA_CURRENT_URL,
    sourceArtifactHash: hash,
    issueWeek: parsed.current_week,
    originBodyBase64: Buffer.from(bytes).toString('base64'),
    provenanceNote: `Server-captured (${captureTiming}) EIA WNGSR at ${fetchedAtIso} (${hash.slice(0, 18)}...)`,
    observations,
  };
}

/**
 * Immutable server-side EIA vintage archive handler.
 * Serves persisted point-in-time captures and handles scheduled/on-demand EIA snapshots.
 * @param {{ store?: ReturnType<typeof createReleaseStore>; fetcher?: typeof fetch; now?: () => number; env?: Record<string, string | undefined>; minPollIntervalMs?: number }} [options]
 */
export function createReleaseVintageHandler({
  store,
  fetcher = fetch,
  now = () => Date.now(),
  env = process.env,
  minPollIntervalMs = 60_000,
} = {}) {
  const activeStore = store ?? createReleaseStore({ env });
  let lastCaptureAttemptMs = -Infinity;

  async function handleRequest(req, pathname) {
    if (pathname === '/api/vintages/eia-natgas') {
      if (req.method !== 'GET') throw httpError(405, 'Method not allowed');
      const vintages = await activeStore.listVintages(SERIES_ID);
      const latest = vintages[vintages.length - 1] ?? null;
      return {
        status: 200,
        body: {
          seriesId: SERIES_ID,
          vintages: vintages.map(publicVintage),
          latestCapturedAt: latest?.releaseInstant ?? null,
          durable: activeStore.durable,
          backend: activeStore.backend,
        },
      };
    }

    if (pathname === '/api/vintages/eia-natgas/capture') {
      if (req.method !== 'POST') throw httpError(405, 'Method not allowed');
      const expectedToken = env.D4DA_CAPTURE_TOKEN?.trim();
      if (expectedToken) {
        const provided = extractCaptureToken(req);
        if (!provided || !tokensEqual(provided, expectedToken)) {
          throw httpError(401, 'Unauthorized vintage capture request');
        }
      }

      const currentMs = now();
      const reqUrl = new URL(req.url || pathname, 'http://localhost');
      const expectParam = reqUrl.searchParams.get('expect');
      const explicitExpectedWeek = reqUrl.searchParams.get('expectedWeek');
      let expectedWeek = null;
      if (explicitExpectedWeek !== null && explicitExpectedWeek !== '') {
        if (!isFridayIso(explicitExpectedWeek)) {
          throw httpError(400, 'expectedWeek must be a Friday YYYY-MM-DD');
        }
        expectedWeek = explicitExpectedWeek;
      } else if (expectParam === 'latest') {
        expectedWeek = latestExpectedEiaRelease(currentMs).targetWeek;
      } else if (expectParam !== null) {
        throw httpError(400, 'Unsupported expect parameter');
      }

      const existingVintages = await activeStore.listVintages(SERIES_ID);
      const latest = existingVintages[existingVintages.length - 1] ?? null;

      const expectedSlot = expectedWeek ? canonicalReleaseCutoff(SERIES_ID, expectedWeek) : null;
      if (expectedSlot) {
        const alreadyArchived = [...existingVintages]
          .reverse()
          .find((v) => v.issueWeek === expectedWeek && v.releaseDate === expectedSlot.releaseDate);
        if (alreadyArchived) {
          return {
            status: 200,
            body: {
              captured: false,
              alreadyArchived: true,
              deduplicated: 'already-archived',
              expectedWeek,
              observedWeek: expectedWeek,
              vintage: publicVintage(alreadyArchived),
              totalVintages: existingVintages.length,
            },
          };
        }
      }

      const effectiveCooldownMs = expectedWeek
        ? Math.min(minPollIntervalMs, 15_000)
        : minPollIntervalMs;
      if (
        effectiveCooldownMs > 0 &&
        currentMs - lastCaptureAttemptMs < effectiveCooldownMs
      ) {
        if (expectedWeek) {
          throw httpError(
            503,
            'Expected EIA release cooldown active; retry shortly',
            { expectedWeek, retryable: true },
          );
        }
        if (latest) {
          return {
            status: 200,
            body: {
              captured: false,
              deduplicated: 'cooldown',
              vintage: publicVintage(latest),
              totalVintages: existingVintages.length,
            },
          };
        }
      }
      lastCaptureAttemptMs = currentMs;

      const bytes = await fetchBoundedEiaBytes(fetcher);
      const fetchedAtIso = new Date(now()).toISOString();
      const hash = await digestBytes(bytes);
      const snapshot = buildCapturedVintage(bytes, hash, currentMs, fetchedAtIso);
      const observedWeek = snapshot.issueWeek;

      if (expectedWeek && observedWeek < expectedWeek) {
        throw httpError(
          503,
          'Expected EIA release not yet published at origin',
          {
            expectedWeek,
            observedWeek,
            retryable: true,
          },
        );
      }

      if (expectedWeek && observedWeek > expectedWeek) {
        throw httpError(409, 'EIA origin has advanced past the requested edition', {
          expectedWeek,
          observedWeek,
          retryable: false,
        });
      }

      if (expectedSlot && (
        snapshot.releaseDate !== expectedSlot.releaseDate ||
        currentMs < Date.parse(expectedSlot.releaseCutoffAt)
      )) {
        throw httpError(503, 'Expected EIA edition could not be verified at origin', {
          expectedWeek, observedWeek, retryable: true,
        });
      }

      const matchByHash = existingVintages.find(
        (v) => v.sourceArtifactHash === hash && v.issueWeek === observedWeek,
      );
      if (matchByHash) {
        return {
          status: 200,
          body: {
            captured: false,
            alreadyArchived: Boolean(expectedWeek),
            deduplicated: 'unchanged-hash',
            ...(expectedWeek ? { expectedWeek, observedWeek } : {}),
            vintage: publicVintage(matchByHash),
            totalVintages: existingVintages.length,
          },
        };
      }

      await activeStore.putVintage(SERIES_ID, snapshot);
      const updated = await activeStore.listVintages(SERIES_ID);

      return {
        status: 201,
        body: {
          captured: true,
          deduplicated: null,
          ...(expectedWeek ? { expectedWeek, observedWeek } : {}),
          vintage: publicVintage(snapshot),
          totalVintages: updated.length,
        },
      };
    }

    throw httpError(404, 'Not found');
  }

  return function releaseVintageMiddleware(req, res, next) {
    const pathname = req.url?.split('?')[0];
    if (
      pathname !== '/api/vintages/eia-natgas' &&
      pathname !== '/api/vintages/eia-natgas/capture'
    ) {
      next();
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/json');

    void handleRequest(req, pathname)
      .then((result) => {
        res.writeHead(result.status);
        res.end(JSON.stringify(result.body));
      })
      .catch((error) => {
        const status = typeof error?.status === 'number' ? error.status : 500;
        const payload = {
          error: String(error?.message || 'Vintage capture failed').slice(0, 500),
          ...(error?.extra ?? {}),
        };
        res.writeHead(status);
        res.end(JSON.stringify(payload));
      });
  };
}
