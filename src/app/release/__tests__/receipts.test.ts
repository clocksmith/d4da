import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createReleaseReceiptHandler } from '../../../../server/release-receipts.mjs';
import {
  canonicalize,
  createSigningIdentity,
  signRecord,
} from '../../../lib/signed-record';
import { isFailureError } from '../../../app/release/receipts';
import {
  fetchAndVerifyReceipt,
  saveLocalNote,
  submitPreReleaseCall,
  verifyPreReleaseBundle,
} from '../receipts';
import { CALL_SCHEMA, type ServerReceiptPublicKey } from '../types';

const openServers: Server[] = [];

async function startReceiptServer(nowMs: () => number) {
  const middleware = createReleaseReceiptHandler({ now: nowMs });
  const server = createServer((req, res) => {
    middleware(req, res, () => {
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
});

describe('authoritative server-clock pre-release receipts', () => {
  it('issues verifiable pre-cutoff receipts and resolves GET /api/release-receipts/:id', async () => {
    let clock = Date.parse('2026-09-10T14:15:00.000Z');
    const baseUrl = await startReceiptServer(() => clock);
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

    // Reopening the link verifies the persisted bundle against the server public key
    clock += 86400000;
    const fetched = await fetchAndVerifyReceipt(stored.id, { baseUrl });
    expect(fetched.verified).toBe(true);
    expect(fetched.payload.point).toBe(44);
    expect(fetched.receipt?.payload.receivedAt).toBe('2026-09-10T14:15:00.000Z');
  });

  it('rejects post-cutoff submissions with HTTP 409 cutoff-passed and never backdates', async () => {
    const clock = Date.parse('2026-09-10T14:30:00.000Z'); // exact cutoff -> post-release
    const baseUrl = await startReceiptServer(() => clock);
    const identity = await createSigningIdentity();

    let caught: unknown;
    try {
      await submitPreReleaseCall(
        {
          seriesId: 'eia-natgas',
          targetWeek: '2026-09-04',
          releaseCutoffAt: '2026-09-10T14:30:00.000Z',
          point: 44,
          low: 36,
          high: 52,
          note: 'Too late even if client claims 14:00',
          clientCreatedAt: '2026-09-10T14:00:00.000Z',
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

  it('rejects tampered caller signatures on the server and tampered receipts on the client', async () => {
    const baseUrl = await startReceiptServer(() => Date.parse('2026-09-10T14:00:00.000Z'));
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

    // Genuine submission then client-side tamper detection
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
  });

  it('returns the original receipt idempotently and marks local notes explicitly unverified', async () => {
    let clock = Date.parse('2026-09-10T14:05:00.000Z');
    const baseUrl = await startReceiptServer(() => clock);
    const identity = await createSigningIdentity();

    const payload = {
      seriesId: 'eia-natgas',
      targetWeek: '2026-09-04',
      releaseCutoffAt: '2026-09-10T14:30:00.000Z',
      point: 41,
      low: 35,
      high: 47,
      note: 'Deterministic timestamp',
      clientCreatedAt: '2026-09-10T14:05:00.000Z',
    };
    const record = await signRecord(CALL_SCHEMA, payload, identity);

    const firstRes = await fetch(`${baseUrl}/api/release-receipts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: canonicalize(record),
    });
    expect(firstRes.status).toBe(201);
    const firstBody = (await firstRes.json()) as {
      receiptId: string;
      receipt: { payload: { receivedAt: string } };
    };

    clock += 60000;
    const secondRes = await fetch(`${baseUrl}/api/release-receipts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: canonicalize(record),
    });
    expect(secondRes.status).toBe(200);
    const secondBody = (await secondRes.json()) as {
      receiptId: string;
      receipt: { payload: { receivedAt: string } };
    };
    expect(secondBody.receiptId).toBe(firstBody.receiptId);
    expect(secondBody.receipt.payload.receivedAt).toBe(firstBody.receipt.payload.receivedAt);

    const local = saveLocalNote(payload);
    expect(local.proofTier).toBe('local-note');
    expect(local.verified).toBe(false);
    expect(local.proofSummary).toMatch(/personal note/i);
  });
});
