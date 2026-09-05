import { canonicalize, digestBytes, parseCanonical, type SignedRecord } from '../lib/signed-record';
import { makeArtifact, reconstruct, validateManifest } from './artifacts';
import { allowed, currentPolicy, rightsAllow, validatePolicies, type RoomAuthority } from './policy';
import type { RoomService } from './room';
import type { ChunkManifest, RoomBundle, RoomDefinition, RoomPolicy, RoomState } from './types';

export interface RoomHead {
  room: SignedRecord<RoomDefinition>;
  policies: SignedRecord<RoomPolicy>[];
  manifest: ChunkManifest;
  inventory: { hash: string; sizeBytes: number }[];
  sources: ChunkManifest[];
}

export function sharedManifests(state: RoomState): ChunkManifest[] {
  return [...state.versions.filter(v => rightsAllow(v.payload.descriptor.rights, 'share')).map(v => v.payload.manifest),
    ...(state.models ?? []).filter(m => rightsAllow(m.payload.rights, 'share')).flatMap(m => m.payload.files.map(f => f.manifest)),
    ...state.pooldayArtifacts ?? [],
    ...state.parentBundle ? [state.parentBundle] : []];
}

export function requirePublicTransfer(state: RoomAuthority, sender: string, receiver: string): void {
  const p = currentPolicy(state).payload;
  if (p.visibility !== 'public' || !allowed(state, sender, 'serve') || !allowed(state, receiver, 'read')) throw new Error('Public transfer is not authorized');
}

export async function buildHead(service: RoomService, roomId: string): Promise<RoomHead> {
  const bundle = parseCanonical<RoomBundle>(await service.export(roomId, 'metadata-only'), 32 * 1024 * 1024);
  const state = bundle.state;
  requirePublicTransfer(state, service.identity.keyId, service.identity.keyId);
  // Custody acknowledgements stay in portable evidence, but do not cause an
  // endless live-sync loop where acknowledging a head produces another head.
  const text = canonicalize({ ...bundle, state: { ...state, transfers: [], deliveries: [], quarantine: [] } });
  const artifact = await makeArtifact(new TextEncoder().encode(text));
  for (const [hash, bytes] of artifact.artifacts) await service.store.putBytes(hash, bytes);
  const refs = new Map<string, { hash: string; sizeBytes: number }>();
  const sources: ChunkManifest[] = [];
  for (const manifest of [artifact.manifest, ...sharedManifests(state)]) {
    validateManifest(manifest);
    for (const ref of [{ hash: manifest.hash, sizeBytes: manifest.sizeBytes }, ...manifest.chunks]) {
      const bytes = await service.store.getBytes(ref.hash);
      if (bytes?.length === ref.sizeBytes) refs.set(ref.hash, ref);
    }
  }
  for (const version of state.versions) if (version.payload.sourceArtifactHash && rightsAllow(version.payload.descriptor.rights, 'share')) {
    const bytes = await service.store.getBytes(version.payload.sourceArtifactHash);
    if (bytes) {
      const source = await makeArtifact(bytes);
      if (source.manifest.hash !== version.payload.sourceArtifactHash) throw new Error('Corrupt retained source');
      sources.push(source.manifest);
      for (const [hash, part] of source.artifacts) { await service.store.putBytes(hash, part); refs.set(hash, { hash, sizeBytes: part.length }); }
    }
  }
  return { room: state.room, policies: state.policies, manifest: artifact.manifest, inventory: [...refs.values()], sources };
}

export async function validateHead(head: RoomHead, issuer: string, receiver: string) {
  const state = { room: head.room, policies: head.policies };
  await validatePolicies(state); requirePublicTransfer(state, issuer, receiver);
  validateManifest(head.manifest, currentPolicy(state).payload.maxArtifactBytes);
  if (!Array.isArray(head.sources) || head.sources.length > 256) throw new Error('Invalid source inventory');
  for (const source of head.sources) validateManifest(source, currentPolicy(state).payload.maxArtifactBytes);
  if (!Array.isArray(head.inventory) || head.inventory.length > 512) throw new Error('Peer inventory exceeds control bound');
  for (const ref of head.inventory) {
    if (!/^sha256:[0-9a-f]{64}$/.test(ref.hash) || !Number.isSafeInteger(ref.sizeBytes) || ref.sizeBytes < 1 ||
        ref.sizeBytes > currentPolicy(state).payload.maxArtifactBytes) throw new Error('Invalid peer custody claim');
  }
}

/** Serving a known chunk may reconstruct it from the exact cached artifact. */
export async function authorizedBytes(service: RoomService, state: RoomState, head: RoomHead, hash: string): Promise<Uint8Array> {
  const manifests = [head.manifest, ...sharedManifests(state), ...head.sources.filter(source => state.versions.some(v =>
    v.payload.sourceArtifactHash === source.hash && rightsAllow(v.payload.descriptor.rights, 'share')))];
  const source = state.versions.some(v => v.payload.sourceArtifactHash === hash && rightsAllow(v.payload.descriptor.rights, 'share'));
  const manifest = manifests.find(m => m.hash === hash || m.chunks.some(c => c.hash === hash));
  if (!source && !manifest) throw new Error('Artifact is outside the authorized room closure');
  let bytes = await service.store.getBytes(hash);
  if (!bytes && manifest) {
    const complete = await reconstruct(manifest, service.store);
    if (manifest.hash === hash) bytes = complete;
    else {
      let offset = 0;
      for (const chunk of manifest.chunks) {
        if (chunk.hash === hash) { bytes = complete.slice(offset, offset + chunk.sizeBytes); break; }
        offset += chunk.sizeBytes;
      }
    }
  }
  if (!bytes || await digestBytes(bytes) !== hash) throw new Error('Authorized artifact is missing or corrupt');
  return bytes;
}

export async function mergePeerRoom(service: RoomService, incoming: RoomState): Promise<RoomState> {
  const id = incoming.room.payload.id;
  const previous = await service.store.load(id);
  if (!previous) {
    const { validatePortableState } = await import('./portable');
    await validatePortableState(incoming, service.store, true);
    const state = { ...incoming, outbox: [], acquisitions: incoming.versions.map(v => ({ versionHash: v.recordHash,
      committedAt: new Date().toISOString(), receiver: service.identity.keyId, via: 'peer' as const })) };
    await service.store.commit(state, undefined, { requireAbsent: true });
    return state;
  }
  return service.mutate(id, async local => {
    if (local.room.recordHash !== incoming.room.recordHash) throw new Error('Peer room root changed');
    for (let i = 0; i < Math.min(local.policies.length, incoming.policies.length); i++) {
      if (local.policies[i].recordHash !== incoming.policies[i].recordHash) throw new Error('Room policy fork');
    }
    if (incoming.policies.length > local.policies.length) local.policies = incoming.policies;
    const knownVersions = new Set(local.versions.map(v => v.recordHash));
    for (const field of ['versions', 'runs', 'results', 'reviews', 'models', 'experiments'] as const) {
      const records = new Map<string, SignedRecord<unknown>>((local[field] ?? []).map(r => [r.recordHash, r]));
      for (const record of incoming[field] ?? []) records.set(record.recordHash, record);
      Object.assign(local, { [field]: [...records.values()] });
    }
    local.versions.sort((a, b) => a.payload.descriptor.id.localeCompare(b.payload.descriptor.id) || a.payload.sequence - b.payload.sequence);
    local.reviews.sort((a, b) => a.payload.reviewedAt.localeCompare(b.payload.reviewedAt));
    const episodes = new Map((local.poolday ?? []).map(e => [e.intent.messageHash, e]));
    for (const episode of incoming.poolday ?? []) {
      const existing = episodes.get(episode.intent.messageHash);
      if (existing && canonicalize(existing) !== canonicalize(episode)) throw new Error('Conflicting peer execution acceptance');
      episodes.set(episode.intent.messageHash, episode);
    }
    local.poolday = [...episodes.values()];
    local.pooldayArtifacts = [...new Map([...(local.pooldayArtifacts ?? []), ...(incoming.pooldayArtifacts ?? [])].map(m => [m.hash, m])).values()];
    for (const version of local.versions) if (!knownVersions.has(version.recordHash)) local.acquisitions.push({
      versionHash: version.recordHash, committedAt: new Date().toISOString(), receiver: service.identity.keyId, via: 'peer' });
    const { validatePortableState } = await import('./portable');
    await validatePortableState(local, service.store, true);
    return local;
  });
}
