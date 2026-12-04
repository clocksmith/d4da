import { createPrivateKey, createPublicKey, webcrypto } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  createSigningIdentity,
  digestBytes,
  parseCanonical,
  signRecord,
  toBase64,
  verifyRecord,
} from '../src/lib/signed-record.ts';
import { validInstant } from '../src/rooms/types.ts';

const MAX_BODY = 32 * 1024;
const MAX_ENTRIES = 2048;
const CALL_SCHEMA = 'd4da.prerelease-call/v1';
const RECEIPT_SCHEMA = 'd4da.prerelease-receipt/v1';
const subtle = globalThis.crypto?.subtle ?? webcrypto.subtle;

function httpError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, extra });
}

async function identityFromKeyPair(keyPair) {
  const spki = new Uint8Array(await subtle.exportKey('spki', keyPair.publicKey));
  return {
    keyId: await digestBytes(spki),
    publicKey: toBase64(spki),
    privateKey: keyPair.privateKey,
  };
}

async function identityFromPem(pem) {
  const nodePriv = createPrivateKey(pem);
  const pkcs8 = nodePriv.export({ type: 'pkcs8', format: 'der' });
  const nodePub = createPublicKey(nodePriv);
  const spki = new Uint8Array(nodePub.export({ type: 'spki', format: 'der' }));
  const privateKey = await subtle.importKey(
    'pkcs8',
    pkcs8,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  return {
    keyId: await digestBytes(spki),
    publicKey: toBase64(spki),
    privateKey,
  };
}

function validateCallPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw httpError(400, 'Pre-release call payload must be an object');
  }
  const {
    seriesId,
    targetWeek,
    releaseCutoffAt,
    point,
    low,
    high,
    note,
    clientCreatedAt,
  } = payload;
  if (typeof seriesId !== 'string' || seriesId.length < 1 || seriesId.length > 80) {
    throw httpError(400, 'Invalid seriesId');
  }
  if (typeof targetWeek !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(targetWeek)) {
    throw httpError(400, 'Invalid targetWeek');
  }
  if (!validInstant(releaseCutoffAt)) {
    throw httpError(400, 'Invalid releaseCutoffAt');
  }
  if (!validInstant(clientCreatedAt)) {
    throw httpError(400, 'Invalid clientCreatedAt');
  }
  if (
    typeof point !== 'number' ||
    typeof low !== 'number' ||
    typeof high !== 'number' ||
    !Number.isFinite(point) ||
    !Number.isFinite(low) ||
    !Number.isFinite(high) ||
    low > point ||
    point > high
  ) {
    throw httpError(400, 'Invalid forecast range bounds (require finite low <= point <= high)');
  }
  if (typeof note !== 'string' || note.length > 280) {
    throw httpError(400, 'Invalid call note');
  }
}

/**
 * Authoritative server-clock pre-release receipt service.
 * Issues signed receipts only when server arrival precedes releaseCutoffAt.
 */
export function createReleaseReceiptHandler({
  now = () => Date.now(),
  keyPair,
  storePath,
  env = process.env,
} = {}) {
  const entries = new Map();
  let identityPromise = null;
  let loadedStorePromise = null;

  function getIdentity() {
    if (!identityPromise) {
      identityPromise = (async () => {
        if (keyPair) return identityFromKeyPair(keyPair);
        if (env.D4DA_RECEIPT_KEY_PEM) return identityFromPem(env.D4DA_RECEIPT_KEY_PEM);
        return createSigningIdentity();
      })().catch((err) => {
        identityPromise = null;
        throw err;
      });
    }
    return identityPromise;
  }

  async function ensureStoreLoaded() {
    if (!storePath) return;
    if (!loadedStorePromise) {
      loadedStorePromise = (async () => {
        try {
          const text = await fs.readFile(storePath, 'utf8');
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed)) {
            for (const row of parsed.slice(-MAX_ENTRIES)) {
              if (row && typeof row.receiptId === 'string' && row.call && row.receipt) {
                entries.set(row.receiptId, row);
              }
            }
          }
        } catch (err) {
          if (err && err.code !== 'ENOENT') throw err;
        }
      })();
    }
    await loadedStorePromise;
  }

  async function persistStore() {
    if (!storePath) return;
    await fs.mkdir(path.dirname(storePath), { recursive: true });
    await fs.writeFile(storePath, JSON.stringify([...entries.values()], null, 2));
  }

  async function readBody(req) {
    const declaredLength = Number(req.headers['content-length']);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY) {
      throw httpError(413, 'Pre-release call exceeds byte limit');
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > MAX_BODY) {
        throw httpError(413, 'Pre-release call exceeds byte limit');
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  async function handleRequest(req, pathname) {
    await ensureStoreLoaded();
    const identity = await getIdentity();

    if (pathname === '/api/release-receipts/public-key') {
      if (req.method !== 'GET') throw httpError(405, 'Method not allowed');
      return {
        status: 200,
        body: {
          keyId: identity.keyId,
          publicKey: identity.publicKey,
          algorithm: 'ECDSA-P256-SHA256',
          schema: RECEIPT_SCHEMA,
        },
      };
    }

    if (pathname === '/api/release-receipts') {
      if (req.method !== 'POST') throw httpError(405, 'Method not allowed');
      const contentType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
      if (contentType !== 'application/json') {
        throw httpError(415, 'Expected application/json content type');
      }
      const rawText = await readBody(req);
      let record;
      try {
        record = parseCanonical(rawText, MAX_BODY);
      } catch (err) {
        throw httpError(400, err instanceof Error ? err.message : 'Invalid canonical JSON');
      }

      if (!(await verifyRecord(record, CALL_SCHEMA))) {
        throw httpError(400, 'Invalid signed pre-release call record');
      }
      validateCallPayload(record.payload);

      const receivedAt = new Date(now()).toISOString();
      if (receivedAt >= record.payload.releaseCutoffAt) {
        throw httpError(
          409,
          'Release cutoff has already passed; server cannot issue a pre-release receipt.',
          {
            timing: 'post-release',
            receivedAt,
            releaseCutoffAt: record.payload.releaseCutoffAt,
          },
        );
      }

      const receiptId = record.recordHash.slice('sha256:'.length, 'sha256:'.length + 16);
      const existing = entries.get(receiptId);
      if (existing) {
        if (existing.call.recordHash !== record.recordHash) {
          throw httpError(409, 'Receipt identifier conflict');
        }
        return {
          status: 200,
          body: {
            receiptId,
            call: existing.call,
            receipt: existing.receipt,
          },
        };
      }

      const receiptPayload = {
        receiptId,
        callRecordHash: record.recordHash,
        callIssuer: record.issuer,
        seriesId: record.payload.seriesId,
        targetWeek: record.payload.targetWeek,
        releaseCutoffAt: record.payload.releaseCutoffAt,
        receivedAt,
        timing: 'pre-release',
        externalAnchor: null,
      };
      const receipt = await signRecord(RECEIPT_SCHEMA, receiptPayload, identity);

      if (entries.size >= MAX_ENTRIES) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey !== undefined) entries.delete(oldestKey);
      }
      const stored = { receiptId, call: record, receipt };
      entries.set(receiptId, stored);
      await persistStore();

      return {
        status: 201,
        body: stored,
      };
    }

    const prefix = '/api/release-receipts/';
    if (pathname.startsWith(prefix)) {
      if (req.method !== 'GET') throw httpError(405, 'Method not allowed');
      const id = pathname.slice(prefix.length);
      if (!/^[0-9a-f]{16}$/.test(id)) {
        throw httpError(400, 'Invalid receipt identifier');
      }
      const entry = entries.get(id);
      if (!entry) {
        throw httpError(404, 'Receipt not found');
      }
      return {
        status: 200,
        body: entry,
      };
    }

    throw httpError(404, 'Not found');
  }

  return function releaseReceiptMiddleware(req, res, next) {
    const pathname = req.url?.split('?')[0];
    if (
      !pathname ||
      (pathname !== '/api/release-receipts' && !pathname.startsWith('/api/release-receipts/'))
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
        const status = typeof error?.status === 'number' ? error.status : 400;
        const payload = {
          error: String(error?.message || 'Receipt request failed').slice(0, 500),
          ...(error?.extra ?? {}),
        };
        res.writeHead(status);
        res.end(JSON.stringify(payload));
      });
  };
}
