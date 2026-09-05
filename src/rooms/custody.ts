import { verifyRecord, type SignedRecord } from '../lib/signed-record';
import { allowed, authorityAt } from './policy';
import { requireHash, requireInstant, type RoomState, type RoomTransfer, type RoomDelivery } from './types';

export const TRANSFER_SCHEMA = 'd4da.room-transfer/v1';
export const DELIVERY_SCHEMA = 'd4da.room-delivery/v1';

export async function validateCustodyRecord(state: RoomState, record: SignedRecord<RoomTransfer | RoomDelivery>) {
  const payload = record.payload;
  const schema = 'artifactHash' in payload ? TRANSFER_SCHEMA : DELIVERY_SCHEMA;
  if (!await verifyRecord(record, schema, payload.receiver) || payload.roomId !== state.room.payload.id) throw new Error('Custody receipt signature/scope rejected');
  requireInstant(payload.acceptedAt); requireHash(payload.policyHash); requireHash(payload.receiver);
  const index = state.policies.findIndex(p => p.recordHash === payload.policyHash);
  const sender = 'provider' in payload ? payload.provider : payload.sender; requireHash(sender);
  if (index < 0) throw new Error('Custody receipt policy missing');
  const authority = authorityAt(state, Date.parse(payload.acceptedAt), payload.policyHash);
  if (!allowed(authority, sender, 'serve', Date.parse(payload.acceptedAt)) ||
      !allowed(authority, payload.receiver, 'read', Date.parse(payload.acceptedAt)) ||
      authority.policies.at(-1)!.payload.visibility !== 'public') throw new Error('Custody receipt permission rejected');
  if ('artifactHash' in payload) {
    requireHash(payload.artifactHash);
    if (!/^[0-9a-f-]{36}$/.test(payload.requestId) || !Number.isSafeInteger(payload.sizeBytes) || payload.sizeBytes < 1 ||
        payload.sizeBytes > 1024 * 1024 || !Number.isFinite(payload.durationMs) || payload.durationMs < 0) throw new Error('Invalid custody byte/duration statement');
  } else requireHash(payload.manifestHash);
}

export async function validateCustodyHistory(state: RoomState) {
  const seen = new Set<string>();
  for (const records of [state.transfers ?? [], state.deliveries ?? []]) {
    if (!Array.isArray(records) || records.length > 100000) throw new Error('Custody history limit exceeded');
    for (const record of records) {
      if (seen.has(record.recordHash)) throw new Error('Duplicate custody receipt');
      seen.add(record.recordHash); await validateCustodyRecord(state, record);
    }
  }
  if (state.quarantine !== undefined && (!Array.isArray(state.quarantine) || state.quarantine.length > 100000)) throw new Error('Unbounded quarantine history');
  for (const entry of state.quarantine ?? []) {
    if (entry.roomId !== state.room.payload.id || typeof entry.retained !== 'boolean' || !Number.isSafeInteger(entry.sizeBytes) ||
        entry.sizeBytes < 1 || entry.sizeBytes > 1024 * 1024 || entry.expectedHash === entry.observedHash) throw new Error('Invalid rejected contribution scope/size');
    requireInstant(entry.at); requireHash(entry.provider); requireHash(entry.expectedHash); requireHash(entry.observedHash);
  }
}

export function roomRecordHashes(state: RoomState): Set<string> {
  return new Set([state.room.recordHash, ...(['policies', 'versions', 'runs', 'results', 'reviews', 'models'] as const).flatMap(field =>
    (state[field] ?? []).map(record => record.recordHash))]);
}
