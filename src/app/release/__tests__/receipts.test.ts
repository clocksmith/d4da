import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createReleaseReceiptHandler } from '../../../../server/release-receipts.mjs';
import { createReleaseStore } from '../../../../server/release-store.mjs';
import { createReleaseVintageHandler } from '../../../../server/release-vintages.mjs';
import {
  canonicalize,
  createSigningIdentity,
  signRecord,
} from '../../../lib/signed-record';
import { isFailureError } from '../receipts';
import {
  fetchAndVerifyReceipt,
  saveLocalNote,
  submitPreReleaseCall,
  verifyPreReleaseBundle,
} from '../receipts';
import { CALL_SCHEMA, type ServerReceiptPublicKey } from '../types';

const openServers: Server[] = [];
const tempDirs: string[] = [];

async function startMiddlewareServer(
  handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => void,
) {
  const server = createServer((req, res) => {
    handler(req, res, () => {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  openServers.push(server);
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  await Promise.all(
    openServers.splice(0).map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.close(() => resolve());
        }),
    ),
  );
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('authoritative server-clock pre-release receipts & archive', () => {
  it('issues verifiable pre-cutoff receipts and resolves GET /api/release-receipts/:id', async () => {
    let clock = Date.parse('2026-09-10T14:15:00.000Z');
    const baseUrl = await startMiddlewareServer(createReleaseReceiptHandler({ now: () => clock }));
    const identity = await createSigningIdentity();

    const keyRes = await fetch(`${baseUrl}/api/release-receipts/public-key`);
    expect(keyRes.status).toBe(200);
    const serverKey = (await keyRes.json()) as ServerReceiptPublicKey;

    const stored = await submitPreReleaseCall(
      {
        seriesId: 'eia-natgas',
        targetWeek: '2026-09-04',
        releaseCutoffAt: '2026-09-10T14:30:00.000Z',
        point: 44,
        low: 36,
        high: 52,
        note: 'Mild shoulder-season build',
        clientCreatedAt: '2026-09-10T14:15:00.000Z',
      },
      { baseUrl, identity, expectedServerKey: serverKey },
    );

    expect(stored.proofTier).toBe('server-receipt');
    expect(stored.verified).toBe(true);
    expect(stored.receipt?.payload.timing).toBe('pre-release');
    expect(stored.receipt?.payload.receivedAt).toBe('2026-09-10T14:15:00.000Z');
    // Private-by-default rationale stays local while salted commitment travels on the receipt
    expect(stored.payload.note).toBe('');
    expect(stored.payload.noteCommitment).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(stored.localNote).toBe('Mild shoulder-season build');

    clock += 86400000;
    const fetched = await fetchAndVerifyReceipt(stored.id, { baseUrl });
    expect(fetched.verified).toBe(true);
    expect(fetched.payload.point).toBe(44);
    expect(fetched.payload.note).toBe('');
    expect(fetched.payload.noteCommitment).toBe(stored.payload.noteCommitment);
    expect(fetched.receipt?.payload.receivedAt).toBe('2026-09-10T14:15:00.000Z');
  });

  it('rejects client-forged future releaseCutoffAt on already-printed weeks (HTTP 400)', async () => {
    const baseUrl = await startMiddlewareServer(
      createReleaseReceiptHandler({ now: () => Date.parse('2026-12-04T12:00:00.000Z') }),
    );
    const identity = await createSigningIdentity();

    let caught: unknown;
    try {
      await submitPreReleaseCall(
        {
          seriesId: 'eia-natgas',
          targetWeek: '2026-08-28',
          releaseCutoffAt: '2027-01-01T00:00:00.000Z', // forged far-future cutoff!
          point: 30,
          low: 25,
          high: 35,
          note: 'Forged cutoff attempt',
          clientCreatedAt: '2026-12-04T12:00:00.000Z',
        },
        { baseUrl, identity },
      );
    } catch (err) {
      caught = err;
    }

    expect(isFailureError(caught)).toBe(true);
    if (isFailureError(caught)) {
      expect(caught.failure.kind).toBe('validation');
      expect(caught.failure.message).toMatch(/disagrees with canonical/i);
    }
  });

  it('rejects post-cutoff submissions against canonical EST cutoff with HTTP 409', async () => {
    // Dec 4 week prints Thu Dec 10 at 15:30Z (10:30 AM EST)
    const clock = Date.parse('2026-12-10T15:30:00.000Z');
    const baseUrl = await startMiddlewareServer(createReleaseReceiptHandler({ now: () => clock }));
    const identity = await createSigningIdentity();

    let caught: unknown;
    try {
      await submitPreReleaseCall(
        {
          seriesId: 'eia-natgas',
          targetWeek: '2026-12-04',
          releaseCutoffAt: '2026-12-10T15:30:00.000Z',
          point: 28,
          low: 20,
          high: 36,
          note: 'Arrived at exact release instant',
          clientCreatedAt: '2026-12-10T15:00:00.000Z',
        },
        { baseUrl, identity },
      );
    } catch (err) {
      caught = err;
    }

    expect(isFailureError(caught)).toBe(true);
    if (isFailureError(caught)) {
      expect(caught.failure.kind).toBe('cutoff-passed');
      expect(caught.failure.retryable).toBe(false);
    }
  });

  it('persists receipts across restarts with pinned PEM key and verifies retired keys after rotation', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'd4da-receipts-'));
    tempDirs.push(dir);

    const oldPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const oldPem = oldPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const oldPubSpki = oldPair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

    const newPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const newPem = newPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const clock = Date.parse('2026-12-04T16:00:00.000Z');
    const url1 = await startMiddlewareServer(
      createReleaseReceiptHandler({
        now: () => clock,
        store: createReleaseStore({ storeDir: dir }),
        env: { D4DA_RECEIPT_KEY_PEM: oldPem },
      }),
    );

    const caller = await createSigningIdentity();
    const submitted = await submitPreReleaseCall(
      {
        seriesId: 'eia-natgas',
        targetWeek: '2026-12-04',
        releaseCutoffAt: '2026-12-10T15:30:00.000Z',
        point: 31,
        low: 22,
        high: 40,
        note: 'Pinned key test',
        clientCreatedAt: '2026-12-04T16:00:00.000Z',
      },
      { baseUrl: url1, identity: caller },
    );

    // Restart with new active key, old public key retired, pointing at same storeDir
    const url2 = await startMiddlewareServer(
      createReleaseReceiptHandler({
        now: () => clock + 86400000,
        store: createReleaseStore({ storeDir: dir }),
        env: {
          D4DA_RECEIPT_KEY_PEM: newPem,
          D4DA_RECEIPT_RETIRED_PUBKEYS: oldPubSpki,
        },
      }),
    );

    const restored = await fetchAndVerifyReceipt(submitted.id, { baseUrl: url2 });
    expect(restored.verified).toBe(true);
    expect(restored.payload.point).toBe(31);
  });

  it('rejects tampered caller signatures on the server and tampered receipts on the client', async () => {
    const baseUrl = await startMiddlewareServer(
      createReleaseReceiptHandler({ now: () => Date.parse('2026-09-10T14:00:00.000Z') }),
    );
    const identity = await createSigningIdentity();
    const signed = await signRecord(
      CALL_SCHEMA,
      {
        seriesId: 'eia-natgas',
        targetWeek: '2026-09-04',
        releaseCutoffAt: '2026-09-10T14:30:00.000Z',
        point: 40,
        low: 32,
        high: 48,
        note: 'Genuine call',
        clientCreatedAt: '2026-09-10T14:00:00.000Z',
      },
      identity,
    );

    const tamperedCall = structuredClone(signed);
    tamperedCall.payload.point = 99;
    const badRes = await fetch(`${baseUrl}/api/release-receipts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: canonicalize(tamperedCall),
    });
    expect(badRes.status).toBe(400);

    const stored = await submitPreReleaseCall(
      {
        seriesId: 'eia-natgas',
        targetWeek: '2026-09-04',
        releaseCutoffAt: '2026-09-10T14:30:00.000Z',
        point: 40,
        low: 32,
        high: 48,
        note: 'Genuine call',
        clientCreatedAt: '2026-09-10T14:00:00.000Z',
      },
      { baseUrl, identity },
    );

    const tamperedReceipt = {
      ...stored.receipt!,
      payload: {
        ...stored.receipt!.payload,
        receivedAt: '2026-09-10T13:00:00.000Z',
      },
    };
    const check = await verifyPreReleaseBundle(stored.call!, tamperedReceipt);
    expect(check.valid).toBe(false);

    const local = saveLocalNote({
      seriesId: 'eia-natgas',
      targetWeek: '2026-12-04',
      releaseCutoffAt: '2026-12-10T15:30:00.000Z',
      point: 28,
      low: 20,
      high: 36,
      note: 'Personal',
    });
    expect(local.proofTier).toBe('local-note');
    expect(local.verified).toBe(false);
  });

  it('captures, deduplicates, and persists server-side EIA vintages with optional bearer auth', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'd4da-vintages-'));
    tempDirs.push(dir);

    let weekToggle = 1;
    let clock = Date.parse('2026-12-03T15:31:00.000Z');
    const mockFetcher = (async () => {
      const payload =
        weekToggle === 1
          ? {
              release_name: 'Weekly Natural Gas Storage Report',
              periodicity: 'weekly',
              release_date: '2026-12-03 10:30:00',
              current_week: '2026-11-27',
              prior_week: '2026-11-20',
              series: [
                {
                  series_id: 'png.nw2_epg0_swo_r48_bcf.w',
                  units: 'billion cubic feet',
                  current_week: 3500,
                  calculated: { net_change: -45 },
                  prior_week: { net_change: -20 },
                },
              ],
            }
          : {
              release_name: 'Weekly Natural Gas Storage Report',
              periodicity: 'weekly',
              release_date: '2026-12-10 10:30:00',
              current_week: '2026-12-04',
              prior_week: '2026-11-27',
              series: [
                {
                  series_id: 'png.nw2_epg0_swo_r48_bcf.w',
                  units: 'billion cubic feet',
                  current_week: 3440,
                  calculated: { net_change: -60 },
                  prior_week: { net_change: -48 }, // revised -45 -> -48!
                },
              ],
            };
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const baseUrl = await startMiddlewareServer(
      createReleaseVintageHandler({
        store: createReleaseStore({ storeDir: dir }),
        fetcher: mockFetcher,
        now: () => clock,
        env: { D4DA_CAPTURE_TOKEN: 'secret-cron-token' },
        minPollIntervalMs: 0,
      }),
    );

    const unauth = await fetch(`${baseUrl}/api/vintages/eia-natgas/capture`, { method: 'POST' });
    expect(unauth.status).toBe(401);

    const cap1 = await fetch(`${baseUrl}/api/vintages/eia-natgas/capture`, {
      method: 'POST',
      headers: { 'X-D4DA-Capture-Token': 'secret-cron-token' },
    });
    expect(cap1.status).toBe(201);

    // Same payload again -> idempotent 200
    const cap1Again = await fetch(`${baseUrl}/api/vintages/eia-natgas/capture`, {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-cron-token' },
    });
    expect(cap1Again.status).toBe(200);

    // Next week print + revision to prior week
    weekToggle = 2;
    clock = Date.parse('2026-12-10T15:31:00.000Z');
    const cap2 = await fetch(`${baseUrl}/api/vintages/eia-natgas/capture`, {
      method: 'POST',
      headers: { 'X-D4DA-Capture-Token': 'secret-cron-token' },
    });
    expect(cap2.status).toBe(201);

    const listRes = await fetch(`${baseUrl}/api/vintages/eia-natgas`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      vintages: Array<{
        releaseDate: string;
        captureTiming?: string;
        observations: Array<{ weekEnding: string; value: number }>;
      }>;
      durable: boolean;
    };
    expect(listBody.durable).toBe(true);
    expect(listBody.vintages).toHaveLength(2);
    expect(listBody.vintages[0]!.captureTiming).toBe('at-release');
    // Second vintage must contain ONLY the observations explicitly in its origin payload (no baseline leak)
    expect(listBody.vintages[1]!.observations.map((o) => o.weekEnding)).toEqual([
      '2026-11-27',
      '2026-12-04',
    ]);
    expect(listBody.vintages[1]!.observations.find((o) => o.weekEnding === '2026-11-27')?.value).toBe(
      -48,
    );
  });

  it('returns HTTP 503 for expect=latest when EIA serves last week at 10:31 ET, then archives 201 and dedupes 200 on retry', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'd4da-retry-'));
    tempDirs.push(dir);
    const store = createReleaseStore({ storeDir: dir });

    let eiaPublishedDec10 = false;
    let fetchCount = 0;
    let latestOriginBody = '';
    let clock = Date.parse('2026-12-10T15:31:00.000Z'); // Thu Dec 10 10:31 AM EST

    const mockFetcher = (async () => {
      fetchCount++;
      const payload = eiaPublishedDec10
        ? {
            release_name: 'Weekly Natural Gas Storage Report',
            periodicity: 'weekly',
            release_date: '2026-Dec-10 00:00:00',
            current_week: '2026-12-04',
            week_ago: '2026-11-27',
            series: [
              {
                series_id: 'png.nw2_epg0_swo_r48_bcf.w',
                units: 'billion cubic feet',
                calculated: { net_change: -58 },
                data: [['2026-12-04', 3776]],
              },
            ],
          }
        : {
            release_name: 'Weekly Natural Gas Storage Report',
            periodicity: 'weekly',
            release_date: '2026-Dec-03 00:00:00',
            current_week: '2026-11-27',
            week_ago: '2026-11-20',
            series: [
              {
                series_id: 'png.nw2_epg0_swo_r48_bcf.w',
                units: 'billion cubic feet',
                calculated: { net_change: -24 },
                data: [['2026-11-27', 3834]],
              },
            ],
          };
      latestOriginBody = JSON.stringify(payload, null, 2) + '\n';
      clock += 4000; // The origin response completes after the request started.
      return new Response(latestOriginBody, {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const baseUrl = await startMiddlewareServer(
      createReleaseVintageHandler({
        store,
        fetcher: mockFetcher,
        now: () => clock,
        minPollIntervalMs: 60_000,
      }),
    );

    // 10:31 AM EST: EIA still serves Nov 27 report -> must fail with 503 retryable, zero saved capture
    const staleTry = await fetch(`${baseUrl}/api/vintages/eia-natgas/capture?expect=latest`, {
      method: 'POST',
    });
    expect(staleTry.status).toBe(503);
    const staleBody = (await staleTry.json()) as {
      retryable: boolean;
      expectedWeek: string;
      observedWeek: string;
    };
    expect(staleBody.retryable).toBe(true);
    expect(staleBody.expectedWeek).toBe('2026-12-04');
    expect(staleBody.observedWeek).toBe('2026-11-27');
    expect(await store.listVintages('eia-natgas')).toHaveLength(0);

    // 10:33 AM EST (2 min later, well within old 60s? No > 15s!): EIA publishes Dec 10 report -> archives 201
    eiaPublishedDec10 = true;
    clock = Date.parse('2026-12-10T15:33:00.000Z');
    const freshTry = await fetch(`${baseUrl}/api/vintages/eia-natgas/capture?expect=latest`, {
      method: 'POST',
    });
    expect(freshTry.status).toBe(201);
    const freshBody = (await freshTry.json()) as {
      captured: boolean;
      expectedWeek: string;
      observedWeek: string;
      vintage: { issueWeek: string; releaseInstant: string; originBodyBase64?: string };
    };
    expect(freshBody.captured).toBe(true);
    expect(freshBody.expectedWeek).toBe('2026-12-04');
    expect(freshBody.observedWeek).toBe('2026-12-04');
    expect(freshBody.vintage.issueWeek).toBe('2026-12-04');
    expect(freshBody.vintage.releaseInstant).toBe('2026-12-10T15:33:04.000Z');
    expect(freshBody.vintage).not.toHaveProperty('originBodyBase64');
    const reopenedStore = createReleaseStore({ storeDir: dir });
    const [durableVintage] = await reopenedStore.listVintages('eia-natgas');
    expect(Buffer.from(durableVintage.originBodyBase64, 'base64').toString()).toBe(latestOriginBody);
    expect(durableVintage.releaseInstant).toBe(freshBody.vintage.releaseInstant);
    const publicArchive = await fetch(`${baseUrl}/api/vintages/eia-natgas`).then((res) => res.json());
    expect(publicArchive.vintages[0]).not.toHaveProperty('originBodyBase64');
    expect(fetchCount).toBe(2);

    // Subsequent trigger -> 200 alreadyArchived without hitting EIA origin again!
    const repeatTry = await fetch(`${baseUrl}/api/vintages/eia-natgas/capture?expect=latest`, {
      method: 'POST',
    });
    expect(repeatTry.status).toBe(200);
    const repeatBody = (await repeatTry.json()) as {
      captured: boolean;
      alreadyArchived: boolean;
    };
    expect(repeatBody.captured).toBe(false);
    expect(repeatBody.alreadyArchived).toBe(true);
    expect(fetchCount).toBe(2);

    // A newer archived issue is not proof that the earlier edition was captured.
    clock += 30_000;
    const missed = await fetch(`${baseUrl}/api/vintages/eia-natgas/capture?expectedWeek=2026-11-27`, {
      method: 'POST',
    });
    expect(missed.status).toBe(409);
    expect(await missed.json()).toMatchObject({
      expectedWeek: '2026-11-27',
      observedWeek: '2026-12-04',
      retryable: false,
    });
    expect(fetchCount).toBe(3);
    expect(await store.listVintages('eia-natgas')).toHaveLength(1);
  });

  it('rejects malformed receipt IDs and HTML SPA fallbacks with plain-English unavailability errors', async () => {
    let badCaught: unknown;
    try {
      await fetchAndVerifyReceipt('does-not-exist', { baseUrl: 'http://127.0.0.1:9' });
    } catch (err) {
      badCaught = err;
    }
    expect(isFailureError(badCaught)).toBe(true);
    if (isFailureError(badCaught)) {
      expect(badCaught.failure.kind).toBe('unavailable');
      expect(badCaught.failure.message).toContain("couldn't find that call link");
      expect(badCaught.failure.message).not.toMatch(/SyntaxError|<!DOCTYPE/i);
    }

    const htmlFallbackFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/public-key')) {
        return new Response(JSON.stringify({ keyId: 'k1', publicKey: 'pk' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('<!DOCTYPE html><html><body>SPA fallback</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }) as typeof fetch;

    let htmlCaught: unknown;
    try {
      await fetchAndVerifyReceipt('0123456789abcdef', {
        baseUrl: 'https://example.test',
        fetchImpl: htmlFallbackFetch,
      });
    } catch (err) {
      htmlCaught = err;
    }
    expect(isFailureError(htmlCaught)).toBe(true);
    if (isFailureError(htmlCaught)) {
      expect(htmlCaught.failure.kind).toBe('unavailable');
      expect(htmlCaught.failure.message).toContain("couldn't find that call link");
      expect(htmlCaught.failure.message).not.toMatch(/SyntaxError|<!DOCTYPE/i);
    }
  });
});
