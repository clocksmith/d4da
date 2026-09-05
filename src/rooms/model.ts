import inventoryJson from './doppler-inventory.json';
import profile from './doppler-profile.json';
import { canonicalize, digestBytes, signRecord, verifyRecord, type SignedRecord } from '../lib/signed-record';
import { makeArtifact, reconstruct, validateManifest } from './artifacts';
import { allowed, authorityAt, currentPolicy, requireAllowed, rightsAllow } from './policy';
import { RoomService, utcNow } from './room';
import { MODEL_SCHEMA, requireHash, requireInstant, type ChunkManifest, type RoomModel, type RoomState } from './types';

export { profile as DOPPLER_PROFILE };
export const DOPPLER_INVENTORY = inventoryJson as Omit<RoomModel, 'roomId' | 'policyHash' | 'attachedAt'> & { schema: string };
export type PeerArtifactLoader = (manifest: ChunkManifest, signal?: AbortSignal) => Promise<Uint8Array>;

export function forecastApplication() {
  const app = profile.application;
  requireHash(app.applicationRevisionDigest); requireHash(app.workload.digest); requireHash(app.oracle.digest);
  return { applicationId: app.applicationId, applicationRevision: app.applicationRevision,
    applicationRevisionDigest: app.applicationRevisionDigest,
    workload: { id: app.workload.id, digest: app.workload.digest }, oracle: { id: app.oracle.id, digest: app.oracle.digest } };
}

export async function validateRoomModel(state: RoomState, record: SignedRecord<RoomModel>): Promise<void> {
  if (!await verifyRecord(record, MODEL_SCHEMA)) throw new Error('Invalid room model signature');
  const model = record.payload;
  requireInstant(model.attachedAt);
  const index = state.policies.findIndex(p => p.recordHash === model.policyHash);
  if (model.roomId !== state.room.payload.id || index < 0 || !allowed(authorityAt(state, Date.parse(model.attachedAt), model.policyHash),
    record.issuer, 'contribute', Date.parse(model.attachedAt))) throw new Error('Unauthorized model attachment');
  if (model.modelId !== DOPPLER_INVENTORY.modelId || model.packRoot !== profile.identity.semanticRoot ||
      model.envelopeDigest !== profile.identity.envelopeDigest || canonicalize(model.files) !== canonicalize(DOPPLER_INVENTORY.files) ||
      canonicalize(model.rights) !== canonicalize(DOPPLER_INVENTORY.rights)) throw new Error('Model is outside the application trust profile');
  for (const file of model.files) validateManifest(file.manifest, state.policies[index].payload.maxArtifactBytes);
}

async function fetchExact(url: string, manifest: ChunkManifest, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal, credentials: 'omit', cache: 'no-store' });
  if (!response.ok || !response.body) throw new Error('Model artifact HTTP ' + response.status);
  const reader = response.body.getReader();
  const bytes = new Uint8Array(manifest.sizeBytes);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > bytes.length) throw new Error('Model artifact exceeds its pinned size');
      bytes.set(value, offset); offset += value.length;
    }
  } finally { await reader.cancel(); }
  if (offset !== bytes.length || await digestBytes(bytes) !== manifest.hash) throw new Error('Model artifact hash/size mismatch');
  return bytes;
}

/** Exact local bytes -> authorized peer custody -> pinned origin, in that order. */
export async function prepareDopplerModel(service: RoomService, id: string, options: {
  signal?: AbortSignal; peers?: PeerArtifactLoader; origin?: boolean; progress?: (completed: number, total: number) => void;
} = {}) {
  requireAllowed(await service.get(id), service.identity.keyId, 'contribute');
  const total = DOPPLER_INVENTORY.files.reduce((sum, file) => sum + file.manifest.sizeBytes, 0);
  let completed = 0;
  for (const file of DOPPLER_INVENTORY.files) {
    if (options.signal?.aborted) throw new Error('Model preparation cancelled');
    let bytes: Uint8Array;
    try { bytes = await reconstruct(file.manifest, service.store); }
    catch {
      try {
        if (!options.peers) throw new Error('No authorized model peers');
        bytes = await options.peers(file.manifest, options.signal);
      } catch (error) {
        if (options.signal?.aborted) throw error;
        if (options.origin === false) throw error;
        bytes = await fetchExact(profile.origin + file.path, file.manifest, options.signal);
      }
    }
    if (await digestBytes(bytes) !== file.manifest.hash) throw new Error('Rejected model contribution');
    const artifact = await makeArtifact(bytes, 'doppler-pack');
    if (canonicalize(artifact.manifest) !== canonicalize(file.manifest)) throw new Error('Model chunk boundaries changed');
    for (const [hash, part] of artifact.artifacts) await service.store.putBytes(hash, part);
    completed += bytes.length; options.progress?.(completed, total);
  }
  return service.mutate(id, async state => {
    requireAllowed(state, service.identity.keyId, 'contribute');
    const previous = state.models?.find(m => m.payload.packRoot === profile.identity.semanticRoot);
    if (previous) return previous;
    const { schema: _schema, ...inventory } = DOPPLER_INVENTORY;
    const record = await signRecord(MODEL_SCHEMA, { ...inventory, roomId: id,
      policyHash: currentPolicy(state).recordHash, attachedAt: utcNow() }, service.identity);
    await validateRoomModel(state, record);
    state.models = [...state.models ?? [], record];
    return record;
  });
}

export function permittedModelFiles(state: RoomState) {
  return (state.models ?? []).filter(m => rightsAllow(m.payload.rights, 'share')).flatMap(m => m.payload.files);
}
