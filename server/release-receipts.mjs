import { createPrivateKey, createPublicKey, webcrypto } from 'node:crypto';
import { canonicalReleaseCutoff } from '../src/app/release/eia-calendar.ts';
import {
  createSigningIdentity,
  digestBytes,
  fromBase64,
  parseCanonical,
  signRecord,
  toBase64,
  verifyRecord,
} from '../src/lib/signed-record.ts';
import { validInstant } from '../src/rooms/types.ts';
import { createReleaseStore } from './release-store.mjs';

const MAX_BODY = 32 * 1024;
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
    ephemeral: false,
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
    ephemeral: false,
  };
}

async function parseRetiredPublicKeys(rawValue, activeKeyId) {
  if (!rawValue || typeof rawValue !== 'string' || !rawValue.trim()) return [];
  const trimmed = rawValue.trim();
  const candidates = trimmed.startsWith('[')
    ? JSON.parse(trimmed)
    : trimmed.split(',').map((item) => item.trim()).filter(Boolean);
  if (!Array.isArray(candidates)) return [];

  const out = [];
  for (const b64 of candidates) {
    if (typeof b64 !== 'string' || !b64) continue;
    const spki = fromBase64(b64);
    const keyId = await digestBytes(spki);
    if (keyId === activeKeyId) continue;
    out.push({ keyId, publicKey: b64, status: 'retired' });
  }
  return out;
}

function validateAndComputeCanonicalCutoff(payload) {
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
    noteCommitment,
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
  if (
    noteCommitment !== undefined &&
    noteCommitment !== null &&
    (typeof noteCommitment !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(noteCommitment))
  ) {
    throw httpError(400, 'Invalid noteCommitment digest');
  }

  let canonical;
  try {
    canonical = canonicalReleaseCutoff(seriesId, targetWeek);
  } catch (err) {
    throw httpError(400, err instanceof Error ? err.message : 'Unsupported release week');
  }

  if (releaseCutoffAt !== canonical.releaseCutoffAt) {
    throw httpError(
      400,
      `Client releaseCutoffAt (${releaseCutoffAt}) disagrees with canonical ${seriesId} schedule (${canonical.releaseCutoffAt}).`,
      {
        canonicalCutoffAt: canonical.releaseCutoffAt,
        clientCutoffAt: releaseCutoffAt,
      },
    );
  }

  return canonical;
}

/**
 * Authoritative server-clock pre-release receipt service.
 * Enforces canonical ET release calendar, fail-closed pinned Cloud Run key policy,
 * retired-key rotation list, and durable receipt storage.
 * @param {{ now?: () => number; keyPair?: CryptoKeyPair; store?: ReturnType<typeof createReleaseStore>; storeDir?: string; storePath?: string; env?: Record<string, string | undefined> }} [options]
 */
export function createReleaseReceiptHandler({
  now = () => Date.now(),
  keyPair,
  store,
  storeDir,
  storePath,
  env = process.env,
} = {}) {
  const activeStore =
    store ??
    createReleaseStore({
      env,
      storeDir,
      legacyReceiptFile: storePath,
    });

  let identityPromise = null;

  function getIdentity() {
    if (!identityPromise) {
      identityPromise = (async () => {
        if (keyPair) return identityFromKeyPair(keyPair);
        if (env.D4DA_RECEIPT_KEY_PEM) return identityFromPem(env.D4DA_RECEIPT_KEY_PEM);
        if (env.K_SERVICE && env.D4DA_RECEIPT_ALLOW_EPHEMERAL !== '1') {
          throw new Error(
            'D4DA_RECEIPT_KEY_PEM must be provisioned in Cloud Run unless D4DA_RECEIPT_ALLOW_EPHEMERAL=1',
          );
        }
        const ephemeral = await createSigningIdentity();
        return { ...ephemeral, ephemeral: true };
      })().catch((err) => {
        identityPromise = null;
        throw err;
      });
    }
    return identityPromise;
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
    const identity = await getIdentity();

    if (pathname === '/api/release-receipts/public-key') {
      if (req.method !== 'GET') throw httpError(405, 'Method not allowed');
      const retired = await parseRetiredPublicKeys(
        env.D4DA_RECEIPT_RETIRED_PUBKEYS,
        identity.keyId,
      );
      return {
        status: 200,
        body: {
          keyId: identity.keyId,
          publicKey: identity.publicKey,
          algorithm: 'ECDSA-P256-SHA256',
          schema: RECEIPT_SCHEMA,
          ephemeral: identity.ephemeral,
          durable: activeStore.durable,
          backend: activeStore.backend,
          keys: [
            { keyId: identity.keyId, publicKey: identity.publicKey, status: 'active' },
            ...retired,
          ],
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
      const canonical = validateAndComputeCanonicalCutoff(record.payload);

      const receivedAt = new Date(now()).toISOString();
      if (receivedAt >= canonical.releaseCutoffAt) {
        throw httpError(
          409,
          'Release cutoff has already passed; server cannot issue a pre-release receipt.',
          {
            timing: 'post-release',
            receivedAt,
            releaseCutoffAt: canonical.releaseCutoffAt,
          },
        );
      }

      const receiptId = record.recordHash.slice('sha256:'.length, 'sha256:'.length + 16);
      const existing = await activeStore.getReceipt(receiptId);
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
        releaseCutoffAt: canonical.releaseCutoffAt,
        receivedAt,
        timing: 'pre-release',
        externalAnchor: null,
      };
      const receipt = await signRecord(RECEIPT_SCHEMA, receiptPayload, identity);

      const stored = { receiptId, call: record, receipt };
      await activeStore.putReceipt(receiptId, stored);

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
      const entry = await activeStore.getReceipt(id);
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
