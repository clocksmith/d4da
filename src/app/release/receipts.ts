/**
 * Client for authoritative server-clock pre-release receipts and personal local notes.
 * Never silently downgrades a failed server request into a fake shareable receipt.
 */

import {
  canonicalize,
  digestBytes,
  fromBase64,
  getSigningIdentity,
  signRecord,
  verifyRecord,
  type SignedRecord,
  type SigningIdentity,
} from '../../lib/signed-record';
import { createFailure, FailureError } from '../../vanilla/core/failure';
import {
  CALL_SCHEMA,
  RECEIPT_SCHEMA,
  type PreReleaseCallPayload,
  type PreReleaseReceiptPayload,
  type ServerReceiptPublicKey,
  type StoredCallRecord,
} from './types';

const CALLS_STORAGE_KEY = 'd4da.release.calls.v1';

export interface CallInput {
  seriesId: string;
  targetWeek: string;
  releaseCutoffAt: string;
  point: number;
  low: number;
  high: number;
  note: string;
  publicNote?: boolean;
  clientCreatedAt?: string;
}

function randomSaltHex(byteCount = 16): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function commitNote(salt: string, note: string): Promise<string> {
  return digestBytes(new TextEncoder().encode(`${salt}:${note}`));
}

export interface SubmitPreReleaseOptions {
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  identity?: SigningIdentity;
  expectedServerKey?: ServerReceiptPublicKey;
}

interface ReceiptApiResponse {
  receiptId: string;
  call: SignedRecord<PreReleaseCallPayload>;
  receipt: SignedRecord<PreReleaseReceiptPayload>;
}

export async function verifyPreReleaseBundle(
  call: SignedRecord<PreReleaseCallPayload>,
  receipt: SignedRecord<PreReleaseReceiptPayload>,
  expectedServerKey?: Pick<ServerReceiptPublicKey, 'keyId' | 'publicKey'>,
): Promise<{ valid: boolean; reason?: string }> {
  if (!(await verifyRecord(call, CALL_SCHEMA))) {
    return { valid: false, reason: 'Caller signature verification failed' };
  }
  if (!(await verifyRecord(receipt, RECEIPT_SCHEMA, expectedServerKey?.keyId))) {
    return { valid: false, reason: 'Server receipt signature verification failed' };
  }
  if (expectedServerKey) {
    if (receipt.publicKey !== expectedServerKey.publicKey) {
      return { valid: false, reason: 'Receipt public key mismatch' };
    }
    if ((await digestBytes(fromBase64(receipt.publicKey))) !== expectedServerKey.keyId) {
      return { valid: false, reason: 'Receipt issuer keyId mismatch' };
    }
  }
  if (receipt.payload.callRecordHash !== call.recordHash) {
    return { valid: false, reason: 'Receipt callRecordHash mismatch' };
  }
  if (receipt.payload.callIssuer !== call.issuer) {
    return { valid: false, reason: 'Receipt callIssuer mismatch' };
  }
  if (receipt.payload.timing !== 'pre-release') {
    return { valid: false, reason: 'Receipt timing is not pre-release' };
  }
  if (!(receipt.payload.receivedAt < receipt.payload.releaseCutoffAt)) {
    return { valid: false, reason: 'Server receipt arrival was not before releaseCutoffAt' };
  }
  if (
    receipt.payload.seriesId !== call.payload.seriesId ||
    receipt.payload.targetWeek !== call.payload.targetWeek ||
    receipt.payload.releaseCutoffAt !== call.payload.releaseCutoffAt
  ) {
    return { valid: false, reason: 'Receipt metadata disagrees with signed call' };
  }
  return { valid: true };
}

export async function submitPreReleaseCall(
  input: CallInput,
  options: SubmitPreReleaseOptions = {},
): Promise<StoredCallRecord> {
  if (
    !Number.isFinite(input.point) ||
    !Number.isFinite(input.low) ||
    !Number.isFinite(input.high) ||
    input.low > input.point ||
    input.point > input.high
  ) {
    throw createFailure(
      'validation',
      'Check your 80% range: Low must be at or below your call, and High at or above it.',
    );
  }

  const identity = options.identity ?? (await getSigningIdentity());
  const trimmedNote = input.note.trim();
  let wireNote = '';
  let noteCommitment: string | null = null;
  let localNote: string | undefined;
  let localNoteSalt: string | undefined;

  if (trimmedNote) {
    if (input.publicNote) {
      wireNote = trimmedNote;
    } else {
      localNoteSalt = randomSaltHex(16);
      noteCommitment = await commitNote(localNoteSalt, trimmedNote);
      localNote = trimmedNote;
    }
  }

  const payload: PreReleaseCallPayload = {
    seriesId: input.seriesId,
    targetWeek: input.targetWeek,
    releaseCutoffAt: input.releaseCutoffAt,
    point: input.point,
    low: input.low,
    high: input.high,
    note: wireNote,
    noteCommitment,
    clientCreatedAt: input.clientCreatedAt ?? new Date().toISOString(),
  };

  const signedCall = await signRecord(CALL_SCHEMA, payload, identity);
  const fetcher = options.fetchImpl ?? fetch;
  const baseUrl = (options.baseUrl ?? '').replace(/\/$/, '');

  let response: Response;
  try {
    response = await fetcher(`${baseUrl}/api/release-receipts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: canonicalize(signedCall),
      cache: 'no-store',
    });
  } catch (err) {
    throw createFailure(
      'network',
      'Unable to reach receipt server; no shareable pre-release receipt was issued.',
      { cause: err },
    );
  }

  let data: Partial<ReceiptApiResponse> & { error?: string } = {};
  try {
    data = (await response.json()) as Partial<ReceiptApiResponse> & { error?: string };
  } catch {
    // Keep empty object if response lacked JSON body
  }

  if (response.status === 409) {
    throw createFailure(
      'cutoff-passed',
      data.error ||
        'Release cutoff has already passed; server cannot issue a pre-release receipt.',
      { retryable: false },
    );
  }
  if (!response.ok || !data.receiptId || !data.call || !data.receipt) {
    throw createFailure(
      response.status >= 500 ? 'unavailable' : 'validation',
      data.error || `Receipt server rejected request (HTTP ${response.status})`,
    );
  }

  const check = await verifyPreReleaseBundle(
    data.call,
    data.receipt,
    options.expectedServerKey,
  );
  if (!check.valid) {
    throw createFailure('integrity', check.reason || 'Returned server receipt failed verification');
  }

  const stored: StoredCallRecord = {
    id: data.receiptId,
    proofTier: 'server-receipt',
    verified: true,
    proofSummary: `Server receipt at ${data.receipt.payload.receivedAt} (before cutoff ${data.receipt.payload.releaseCutoffAt})`,
    payload: data.call.payload,
    call: data.call,
    receipt: data.receipt,
    receiptIssuerPublicKey: data.receipt.publicKey,
    ...(localNote && localNoteSalt ? { localNote, localNoteSalt } : {}),
  };
  persistCallRecord(stored);
  return stored;
}

export async function fetchAndVerifyReceipt(
  receiptId: string,
  options: { fetchImpl?: typeof fetch; baseUrl?: string } = {},
): Promise<StoredCallRecord> {
  const trimmedId = receiptId.trim();
  const notFoundMessage = `We couldn't find that call link ("${trimmedId || receiptId}"). Check the link or lock a new call below.`;
  if (!/^[0-9a-f]{16}$/i.test(trimmedId)) {
    throw createFailure('unavailable', notFoundMessage, { retryable: false });
  }

  const fetcher = options.fetchImpl ?? fetch;
  const baseUrl = (options.baseUrl ?? '').replace(/\/$/, '');

  let keyResp: Response;
  let recResp: Response;
  try {
    [keyResp, recResp] = await Promise.all([
      fetcher(`${baseUrl}/api/release-receipts/public-key`, { cache: 'no-store' }),
      fetcher(`${baseUrl}/api/release-receipts/${encodeURIComponent(trimmedId)}`, {
        cache: 'no-store',
      }),
    ]);
  } catch (err) {
    throw createFailure('network', 'Could not reach server to verify pre-release receipt.', {
      cause: err,
    });
  }

  if (recResp.status === 404) {
    throw createFailure('unavailable', notFoundMessage, {
      retryable: false,
    });
  }
  if (!keyResp.ok || !recResp.ok) {
    throw createFailure(
      'unavailable',
      `Failed to fetch receipt "${trimmedId}" (HTTP ${recResp.status}).`,
    );
  }

  const keyType = keyResp.headers?.get('content-type') ?? 'application/json';
  const recType = recResp.headers?.get('content-type') ?? 'application/json';
  if (!keyType.toLowerCase().includes('application/json') || !recType.toLowerCase().includes('application/json')) {
    throw createFailure('unavailable', notFoundMessage, { retryable: false });
  }

  let serverKey: ServerReceiptPublicKey;
  let bundle: ReceiptApiResponse;
  try {
    serverKey = (await keyResp.json()) as ServerReceiptPublicKey;
    bundle = (await recResp.json()) as ReceiptApiResponse;
  } catch {
    throw createFailure('unavailable', notFoundMessage, { retryable: false });
  }

  const matchedKey =
    serverKey.keys?.find((entry) => entry.keyId === bundle.receipt.issuer) ??
    (bundle.receipt.issuer === serverKey.keyId
      ? { keyId: serverKey.keyId, publicKey: serverKey.publicKey }
      : { keyId: serverKey.keyId, publicKey: serverKey.publicKey });

  const check = await verifyPreReleaseBundle(bundle.call, bundle.receipt, matchedKey);
  if (!check.valid) {
    throw createFailure('integrity', check.reason || 'Receipt verification failed');
  }

  const existingLocal = findLocalCallById(bundle.receiptId);
  let preservedLocalNote: string | undefined;
  let preservedLocalSalt: string | undefined;
  if (existingLocal?.localNote && existingLocal.localNoteSalt) {
    const expectedCommitment = bundle.call.payload.noteCommitment;
    if (
      !expectedCommitment ||
      (await commitNote(existingLocal.localNoteSalt, existingLocal.localNote)) ===
        expectedCommitment
    ) {
      preservedLocalNote = existingLocal.localNote;
      preservedLocalSalt = existingLocal.localNoteSalt;
    }
  }

  const stored: StoredCallRecord = {
    id: bundle.receiptId,
    proofTier: 'server-receipt',
    verified: true,
    proofSummary: `Verified server receipt · arrived ${bundle.receipt.payload.receivedAt}`,
    payload: bundle.call.payload,
    call: bundle.call,
    receipt: bundle.receipt,
    receiptIssuerPublicKey: matchedKey.publicKey,
    ...(preservedLocalNote && preservedLocalSalt
      ? { localNote: preservedLocalNote, localNoteSalt: preservedLocalSalt }
      : {}),
  };
  persistCallRecord(stored);
  return stored;
}

export function saveLocalNote(input: CallInput): StoredCallRecord {
  if (
    !Number.isFinite(input.point) ||
    !Number.isFinite(input.low) ||
    !Number.isFinite(input.high) ||
    input.low > input.point ||
    input.point > input.high
  ) {
    throw createFailure(
      'validation',
      'Check your 80% range: Low must be at or below your call, and High at or above it.',
    );
  }

  const createdAt = input.clientCreatedAt ?? new Date().toISOString();
  const record: StoredCallRecord = {
    id: `local-${input.targetWeek}-${Date.now().toString(36)}`,
    proofTier: 'local-note',
    verified: false,
    proofSummary: `Local clock only (${createdAt}) — personal note, not shareable pre-release proof`,
    payload: {
      seriesId: input.seriesId,
      targetWeek: input.targetWeek,
      releaseCutoffAt: input.releaseCutoffAt,
      point: input.point,
      low: input.low,
      high: input.high,
      note: input.note.trim(),
      clientCreatedAt: createdAt,
    },
  };
  persistCallRecord(record);
  return record;
}

export function loadLocalCalls(): StoredCallRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CALLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredCallRecord =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.payload?.targetWeek === 'string',
    );
  } catch {
    return [];
  }
}

export function persistCallRecord(record: StoredCallRecord): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const existing = loadLocalCalls().filter((item) => item.id !== record.id);
    existing.push(record);
    localStorage.setItem(CALLS_STORAGE_KEY, JSON.stringify(existing.slice(-40)));
  } catch {
    // Ignore storage quota issues
  }
}

export function findLocalCallById(id: string): StoredCallRecord | null {
  return loadLocalCalls().find((item) => item.id === id) ?? null;
}

export function isFailureError(err: unknown): err is FailureError {
  return err instanceof FailureError;
}
