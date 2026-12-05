/**
 * Point-in-time vintage comparison, first-print scoring, and live/archive EIA parsing.
 * Enforces strict separation between archived point-in-time releases and revised baselines.
 */

import { digestBytes } from '../../lib/signed-record';
import { createFailure } from '../../vanilla/core/failure';
import { canonicalReleaseCutoff } from './eia-calendar';
import type {
  FirstPrintResolution,
  FirstPrintScore,
  RevisionDelta,
  StoredCallRecord,
  VintageDiff,
  VintageObservation,
  VintageSnapshot,
} from './types';

export function assertPointInTime(vintage: VintageSnapshot): void {
  if (!vintage.isPointInTime || vintage.kind === 'latest-revised-baseline') {
    throw createFailure(
      'integrity',
      `Vintage "${vintage.id}" is a revised baseline (${vintage.kind}) and cannot be used as "as known then".`,
    );
  }
}

export function diffVintages(
  thenVintage: VintageSnapshot,
  nowVintage: VintageSnapshot,
): VintageDiff {
  assertPointInTime(thenVintage);
  assertPointInTime(nowVintage);

  const thenMap = new Map<string, number>();
  for (const obs of thenVintage.observations) {
    thenMap.set(obs.weekEnding, obs.value);
  }

  const added: VintageObservation[] = [];
  const revised: RevisionDelta[] = [];
  let unchangedCount = 0;

  for (const obs of nowVintage.observations) {
    const prev = thenMap.get(obs.weekEnding);
    if (prev === undefined) {
      added.push(obs);
    } else if (prev !== obs.value) {
      revised.push({
        weekEnding: obs.weekEnding,
        thenValue: prev,
        nowValue: obs.value,
        delta: Math.round((obs.value - prev) * 1000) / 1000,
      });
    } else {
      unchangedCount++;
    }
  }

  added.sort((a, b) => a.weekEnding.localeCompare(b.weekEnding));
  revised.sort((a, b) => b.weekEnding.localeCompare(a.weekEnding));

  return {
    thenId: thenVintage.id,
    nowId: nowVintage.id,
    added,
    revised,
    unchangedCount,
  };
}

function serverObservations(vintages: readonly VintageSnapshot[], targetWeek: string) {
  return vintages
    .filter((v) =>
      v.seriesId === 'eia-natgas' && v.isPointInTime &&
      v.kind === 'captured-live' && v.origin === 'live-capture' &&
      /^sha256:[0-9a-f]{64}$/.test(v.sourceArtifactHash ?? '') &&
      Number.isFinite(Date.parse(v.releaseInstant)),
    )
    .flatMap((vintage) => {
      const obs = vintage.observations.find((row) => row.weekEnding === targetWeek);
      return obs && Number.isFinite(obs.value) ? [{ vintage, value: obs.value }] : [];
    })
    .sort((a, b) => Date.parse(a.vintage.releaseInstant) - Date.parse(b.vintage.releaseInstant));
}

export function resolveFirstObserved(
  serverVintages: readonly VintageSnapshot[],
  targetWeek: string,
): { value: number; capturedAt: string } | null {
  const first = serverObservations(serverVintages, targetWeek)[0];
  return first ? { value: first.value, capturedAt: first.vintage.releaseInstant } : null;
}

export function resolveFirstPrint(
  serverVintages: readonly VintageSnapshot[],
  targetWeek: string,
): FirstPrintResolution | null {
  let slot;
  try {
    slot = canonicalReleaseCutoff('eia-natgas', targetWeek);
  } catch {
    return null;
  }
  const cutoffMs = Date.parse(slot.releaseCutoffAt);
  const matches = serverObservations(serverVintages, targetWeek);
  const first = matches.find(({ vintage }) => {
    const fetchedMs = Date.parse(vintage.releaseInstant);
    return vintage.issueWeek === targetWeek &&
      vintage.releaseDate === slot.releaseDate &&
      vintage.captureTiming === 'at-release' &&
      fetchedMs >= cutoffMs && fetchedMs < cutoffMs + 60 * 60000;
  });
  if (!first) return null;
  const latest = matches.filter(({ vintage }) =>
    Date.parse(vintage.releaseInstant) >= Date.parse(first.vintage.releaseInstant),
  ).at(-1)!;

  return {
    targetWeek,
    firstPrint: first.value,
    firstPrintReleaseId: first.vintage.id,
    firstPrintReleaseDate: first.vintage.releaseDate,
    latestValue: latest.value,
    latestReleaseId: latest.vintage.id,
    latestReleaseDate: latest.vintage.releaseDate,
    revisionDelta: Math.round((latest.value - first.value) * 1000) / 1000,
  };
}

export function scoreForecastAgainstFirstPrint(
  vintages: readonly VintageSnapshot[],
  call: StoredCallRecord,
): FirstPrintScore | null {
  if (call.proofTier === 'specimen' || call.payload.seriesId !== 'eia-natgas') return null;
  const resolved = resolveFirstPrint(vintages, call.payload.targetWeek);
  if (!resolved) return null;

  const { point, low, high } = call.payload;
  const error = Math.round((resolved.firstPrint - point) * 1000) / 1000;
  return {
    ...resolved,
    point,
    low,
    high,
    error,
    absError: Math.abs(error),
    covered: low <= resolved.firstPrint && resolved.firstPrint <= high,
  };
}

interface RawEiaWngsrSeries {
  series_id?: string;
  units?: string;
  calculated?: { net_change?: number };
  prior_week?: { net_change?: number };
  current_week?: number;
  prior_week_value?: number;
  data?: Array<[string, number]>;
}

interface RawEiaWngsr {
  release_name?: string;
  periodicity?: string;
  release_date?: string;
  current_week?: string;
  prior_week?: string;
  series?: RawEiaWngsrSeries[];
}

const EIA_MONTH_MAP: Readonly<Record<string, string>> = {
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

function parseEiaReleaseDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (isoMatch) return isoMatch[1]!;
  const monMatch = /^(\d{4})-([A-Za-z]{3})-(\d{2})/.exec(trimmed);
  if (monMatch) {
    const mm = EIA_MONTH_MAP[monMatch[2]!.toLowerCase()];
    if (mm) return `${monMatch[1]}-${mm}-${monMatch[3]}`;
  }
  return null;
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00.000Z`);
  return new Date(ms + deltaDays * 86400000).toISOString().slice(0, 10);
}

export async function parseLiveEiaWngsr(
  bytes: Uint8Array,
  metadata: {
    sourceUrl?: string;
    fetchedAt?: string;
    origin?: 'live-capture' | 'imported-archive';
    kind?: 'captured-live' | 'archived-release';
  } = {},
): Promise<VintageSnapshot> {
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
  let parsed: RawEiaWngsr;
  try {
    parsed = JSON.parse(text) as RawEiaWngsr;
  } catch (err) {
    throw createFailure('validation', 'EIA payload is not valid JSON', { cause: err });
  }

  const lower48 = parsed.series?.find(
    (s) => s.series_id === 'png.nw2_epg0_swo_r48_bcf.w',
  );
  const netChange = lower48?.calculated?.net_change;
  if (
    parsed.release_name !== 'Weekly Natural Gas Storage Report' ||
    parsed.periodicity !== 'weekly' ||
    !parsed.current_week ||
    !/^\d{4}-\d{2}-\d{2}$/.test(parsed.current_week) ||
    typeof netChange !== 'number' ||
    !Number.isFinite(netChange) ||
    lower48?.units !== 'billion cubic feet'
  ) {
    throw createFailure('validation', 'EIA release schema or units changed');
  }

  const releaseDate =
    parseEiaReleaseDate(parsed.release_date) ??
    metadata.fetchedAt?.slice(0, 10) ??
    addDaysIso(parsed.current_week, 6);

  const releaseInstant =
    metadata.fetchedAt ?? `${releaseDate}T15:30:00.000Z`;

  let captureTiming: 'at-release' | 'late-observation' = 'late-observation';
  try {
    const slot = canonicalReleaseCutoff('eia-natgas', parsed.current_week);
    const cutoffMs = Date.parse(slot.releaseCutoffAt);
    const fetchedMs = Date.parse(releaseInstant);
    if (
      Number.isFinite(cutoffMs) &&
      Number.isFinite(fetchedMs) &&
      fetchedMs >= cutoffMs &&
      fetchedMs <= cutoffMs + 60 * 60000
    ) {
      captureTiming = 'at-release';
    }
  } catch {
    captureTiming = 'late-observation';
  }

  const obsMap = new Map<string, VintageObservation>();

  const priorNetChange = lower48.prior_week?.net_change;
  if (
    parsed.prior_week &&
    /^\d{4}-\d{2}-\d{2}$/.test(parsed.prior_week) &&
    typeof priorNetChange === 'number' &&
    Number.isFinite(priorNetChange)
  ) {
    obsMap.set(parsed.prior_week, {
      weekEnding: parsed.prior_week,
      value: priorNetChange,
    });
  }

  // Note: lower48.data in EIA wngsr.json contains total storage stocks (Bcf),
  // NOT weekly net_change — extract stockBcf for current_week only without mixing series units.
  let currentStock: number | undefined =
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
  const hash = await digestBytes(bytes);
  const origin = metadata.origin ?? 'live-capture';
  const kind = metadata.kind ?? 'captured-live';

  return {
    id: `eia-${releaseDate}-${origin === 'imported-archive' ? 'import' : 'live'}`,
    seriesId: 'eia-natgas',
    releaseDate,
    releaseInstant,
    label: `${releaseDate} (${origin === 'imported-archive' ? 'Imported' : captureTiming === 'at-release' ? 'At release' : 'Late capture'})`,
    kind,
    origin,
    isPointInTime: true,
    captureTiming,
    sourceUrl: metadata.sourceUrl ?? 'https://ir.eia.gov/ngs/wngsr.json',
    sourceArtifactHash: hash,
    provenanceNote:
      origin === 'imported-archive'
        ? `Imported EIA release bytes (${hash.slice(0, 18)}...)`
        : `Captured directly from EIA wngsr.json at ${releaseInstant}`,
    observations,
  };
}

export async function parseImportedArchiveJson(text: string): Promise<VintageSnapshot> {
  const bytes = new TextEncoder().encode(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw createFailure('validation', 'Imported file is not valid JSON', { cause: err });
  }

  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    'release_name' in parsed &&
    (parsed as { release_name?: unknown }).release_name === 'Weekly Natural Gas Storage Report'
  ) {
    return parseLiveEiaWngsr(bytes, {
      origin: 'imported-archive',
      kind: 'archived-release',
    });
  }

  const candidate = parsed as Partial<VintageSnapshot>;
  if (candidate.kind === 'latest-revised-baseline' || candidate.isPointInTime === false) {
    throw createFailure(
      'integrity',
      'Cannot import a revised latest baseline as a point-in-time vintage snapshot.',
    );
  }
  if (
    typeof candidate.releaseDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(candidate.releaseDate) ||
    !Array.isArray(candidate.observations) ||
    candidate.observations.length === 0
  ) {
    throw createFailure(
      'validation',
      'Imported archive must be an EIA wngsr.json or D4DA point-in-time snapshot JSON.',
    );
  }

  const observations: VintageObservation[] = [];
  for (const row of candidate.observations) {
    if (
      !row ||
      typeof row.weekEnding !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(row.weekEnding) ||
      typeof row.value !== 'number' ||
      !Number.isFinite(row.value)
    ) {
      throw createFailure('validation', 'Imported vintage contains malformed observation rows');
    }
    observations.push({
      weekEnding: row.weekEnding,
      value: row.value,
      stockBcf:
        typeof row.stockBcf === 'number' && Number.isFinite(row.stockBcf)
          ? row.stockBcf
          : undefined,
    });
  }
  observations.sort((a, b) => a.weekEnding.localeCompare(b.weekEnding));

  const hash = await digestBytes(bytes);
  const releaseInstant =
    typeof candidate.releaseInstant === 'string' && candidate.releaseInstant.length >= 10
      ? candidate.releaseInstant
      : `${candidate.releaseDate}T14:30:00.000Z`;

  return {
    id:
      typeof candidate.id === 'string' && candidate.id.trim()
        ? candidate.id.trim()
        : `eia-${candidate.releaseDate}-import-${hash.slice(7, 13)}`,
    seriesId:
      typeof candidate.seriesId === 'string' && candidate.seriesId.trim()
        ? candidate.seriesId.trim()
        : 'eia-natgas',
    releaseDate: candidate.releaseDate,
    releaseInstant,
    label:
      typeof candidate.label === 'string' && candidate.label.trim()
        ? candidate.label.trim()
        : `${candidate.releaseDate} (Archived import)`,
    kind: 'archived-release',
    origin: 'imported-archive',
    isPointInTime: true,
    sourceUrl:
      typeof candidate.sourceUrl === 'string' && candidate.sourceUrl
        ? candidate.sourceUrl
        : 'local-import://archive.json',
    sourceArtifactHash: candidate.sourceArtifactHash ?? hash,
    provenanceNote:
      typeof candidate.provenanceNote === 'string' && candidate.provenanceNote
        ? candidate.provenanceNote
        : `Imported archived vintage (${hash.slice(0, 18)}...)`,
    observations,
  };
}
