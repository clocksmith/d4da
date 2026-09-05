import type { SignedRecord } from '../lib/signed-record';
import { verifyRecord } from '../lib/signed-record';
import { POLICY_SCHEMA, ROOM_SCHEMA, requireInstant, requireHash, type RoomAction, type RoomState,
  type RoomDefinition, type RoomPolicy, type DataRights, type StreamDescriptor } from './types';

export type RoomAuthority = Pick<RoomState, 'room' | 'policies'>;

export function currentPolicy(state: RoomAuthority): SignedRecord<RoomPolicy> {
  const policy = state.policies[state.policies.length - 1];
  if (!policy) throw new Error('Room policy missing');
  return policy;
}

/** Resolve historical consent, including any later revocation already in force.
 * An explicit policy hash orders records with the same millisecond timestamp;
 * it cannot bypass a newer policy whose timestamp is strictly earlier.
 */
export function authorityAt(state: RoomAuthority, now: number, policyHash?: string): RoomAuthority {
  if (!Number.isFinite(now)) throw new Error('Invalid permission instant');
  const index = policyHash === undefined
    ? state.policies.findLastIndex(p => Date.parse(p.payload.createdAt) <= now)
    : state.policies.findIndex(p => p.recordHash === policyHash);
  if (index < 0 || Date.parse(state.policies[index].payload.createdAt) > now ||
      state.policies.slice(index + 1).some(p => Date.parse(p.payload.createdAt) < now)) {
    throw new Error('Referenced room permission was not in force at this instant');
  }
  return { room: state.room, policies: state.policies.slice(0, index + 1) };
}

export function allowed(state: RoomAuthority, keyId: string, action: RoomAction, now = Date.now()): boolean {
  const policy = currentPolicy(state).payload;
  if (Date.parse(policy.expiresAt) <= now || Date.parse(policy.createdAt) > now) return false;
  if (action === 'execute' && !policy.allowJobs) return false;
  if (keyId === state.room.payload.owner) return true;
  if (policy.visibility === 'public' && ((action === 'read' && policy.publicRead) || (action === 'serve' && policy.publicServe))) return true;
  return policy.members.some(member => member.keyId === keyId && member.actions.includes(action));
}

export function requireAllowed(state: RoomAuthority, keyId: string, action: RoomAction): void {
  if (!allowed(state, keyId, action)) throw new Error('Room permission denied: ' + action);
}

export function rightsAllow(rights: DataRights, use: 'share' | 'execute' | 'derivatives', now = Date.now()): boolean {
  return rights[use] === true && !!rights.licenseUrl && !!rights.attribution &&
    (rights.expiresAt === null || Date.parse(rights.expiresAt) > now);
}

export function validateDescriptor(descriptor: StreamDescriptor): void {
  if (!descriptor || typeof descriptor.id !== 'string' || !descriptor.id || descriptor.id.length > 512 ||
      typeof descriptor.name !== 'string' || !descriptor.name || typeof descriptor.unit !== 'string' || !descriptor.unit ||
      typeof descriptor.calendar !== 'string' || !['observation', 'forecast', 'scenario'].includes(descriptor.kind) ||
      (descriptor.stepMs !== null && (!Number.isSafeInteger(descriptor.stepMs) || descriptor.stepMs <= 0))) {
    throw new Error('Invalid stream descriptor');
  }
  const rights = descriptor.rights;
  if (!descriptor.dimensions || Array.isArray(descriptor.dimensions) || Object.keys(descriptor.dimensions).length > 32 ||
      Object.entries(descriptor.dimensions).some(([key, value]) => key.length > 256 || typeof value !== 'string' || value.length > 1024)) {
    throw new Error('Invalid stream dimensions');
  }
  if (!rights || typeof rights.sourceUrl !== 'string' || typeof rights.licenseUrl !== 'string' ||
      typeof rights.attribution !== 'string' || !['share', 'execute', 'derivatives'].every(k => typeof rights[k as keyof DataRights] === 'boolean')) {
    throw new Error('Invalid data rights');
  }
  if (rights.expiresAt !== null) requireInstant(rights.expiresAt);
}

export async function validateRoomRoot(room: SignedRecord<RoomDefinition>): Promise<void> {
  if (!room || !await verifyRecord(room, ROOM_SCHEMA, room.payload?.owner)) throw new Error('Invalid room signature');
  const r = room.payload;
  if (typeof r.id !== 'string' || r.id.length > 128 || !r.id || typeof r.title !== 'string' || !r.title ||
      typeof r.question !== 'string' || !r.question || r.question.length > 4096 ||
      !r.target || !Number.isInteger(r.target.horizon) || r.target.horizon < 1 || r.target.horizon > 64 ||
      !Number.isSafeInteger(r.target.stepMs) || r.target.stepMs <= 0 ||
      !Number.isInteger(r.target.season) || r.target.season < 1 || r.target.season > 2048 ||
      r.target.outcomeRule !== 'first-published') throw new Error('Invalid room definition');
  requireInstant(r.createdAt);
  requireHash(r.owner);
  if (r.forkOf !== null) requireHash(r.forkOf);
  if (typeof r.target.streamId !== 'string' || !r.target.streamId || r.target.streamId.length > 512 ||
      typeof r.target.unit !== 'string' || !r.target.unit || r.target.unit.length > 128 || r.title.length > 512) throw new Error('Invalid room target');
}

export async function validatePolicies(state: RoomAuthority): Promise<void> {
  await validateRoomRoot(state.room);
  if (!Array.isArray(state.policies) || !state.policies.length || state.policies.length > 4096) throw new Error('Invalid policy history');
  for (let i = 0; i < state.policies.length; i++) {
    const record = state.policies[i];
    if (!await verifyRecord(record, POLICY_SCHEMA, state.room.payload.owner)) throw new Error('Invalid policy signature');
    const p = record.payload;
    if (p.roomId !== state.room.payload.id || p.epoch !== i + 1 || p.previous !== (i ? state.policies[i - 1].recordHash : null) ||
        !['local', 'public'].includes(p.visibility) || !Array.isArray(p.members) || p.members.length > 128 ||
        !Number.isSafeInteger(p.maxArtifactBytes) || p.maxArtifactBytes < 1 || p.maxArtifactBytes > 64 * 1024 * 1024 ||
        !Number.isSafeInteger(p.maxJobMs) || p.maxJobMs < 1 || p.maxJobMs > 300_000 ||
        [p.allowJobs, p.publicRead, p.publicServe].some(v => typeof v !== 'boolean')) throw new Error('Invalid policy');
    requireInstant(p.createdAt);
    requireInstant(p.expiresAt);
    if (p.createdAt >= p.expiresAt) throw new Error('Invalid policy validity interval');
    if (p.createdAt < (i ? state.policies[i - 1].payload.createdAt : state.room.payload.createdAt)) throw new Error('Policy chronology moved backward');
    if (p.visibility === 'local' && (p.publicRead || p.publicServe)) throw new Error('Local room cannot publish an inventory');
    for (const member of p.members) {
      requireHash(member.keyId);
      if (!Array.isArray(member.actions) || member.actions.some(a => !['read', 'contribute', 'review', 'serve', 'execute'].includes(a))) {
        throw new Error('Invalid member capability');
      }
    }
  }
}
