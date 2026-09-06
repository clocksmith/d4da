import { digestBytes, parseCanonical } from '../lib/signed-record';
import { reconstruct } from './artifacts';
import { rightsAllow, validatePolicies } from './policy';
import { readVersionRows, validateVersion } from './room';
import type { RoomStore } from './store';
import type { ObservationRevision, RoomBundle, RoomState } from './types';
import { requireInstant } from './types';
import { validateRoomModel } from './model';
import { validateForecastHistory } from './forecast';
import { validateCustodyHistory } from './custody';
import { validateTypedVersion } from './typed-streams';
import { validateExperiments } from './experiments';

export async function parentState(state: RoomState, store: RoomStore): Promise<RoomState | null> {
  if (!state.parentBundle) {
    if (state.room.payload.forkOf) throw new Error('Fork is missing its parent evidence');
    return null;
  }
  const parent = parseCanonical<RoomBundle>(new TextDecoder().decode(await reconstruct(state.parentBundle, store)), 32 * 1024 * 1024);
  if (parent.schema !== 'd4da.room-bundle/v1' || parent.completeness !== 'metadata-only' || parent.artifacts.length ||
      parent.state.room.recordHash !== state.room.payload.forkOf) throw new Error('Invalid portable parent identity');
  return parent.state;
}

/** Full exports carry each content hash once; chunks can be recovered from it. */
export async function collectPortableArtifacts(state: RoomState, store: RoomStore,
  bytes = new Map<string, Uint8Array>(), depth = 0): Promise<Map<string, Uint8Array>> {
  if (depth > 16) throw new Error('Room ancestry exceeds the portable depth bound');
  async function add(hash: string, data: Uint8Array | null) {
    if (!data || await digestBytes(data) !== hash) throw new Error('Full export missing or corrupt artifact: ' + hash);
    bytes.set(hash, data);
  }
  for (const version of state.versions) {
    if (!rightsAllow(version.payload.descriptor.rights, 'share')) throw new Error('Export requires data redistribution permission');
    await add(version.payload.manifest.hash, await reconstruct(version.payload.manifest, store));
    if (version.payload.sourceArtifactHash) await add(version.payload.sourceArtifactHash, await store.getBytes(version.payload.sourceArtifactHash));
  }
  for (const acquisition of state.acquisitions) if (acquisition.sourceArtifactHash) {
    const version = state.versions.find(version => version.recordHash === acquisition.versionHash);
    if (!version || !rightsAllow(version.payload.descriptor.rights, 'share')) throw new Error('Unpermitted acquired source artifact');
    await add(acquisition.sourceArtifactHash, await store.getBytes(acquisition.sourceArtifactHash));
  }
  for (const model of state.models ?? []) {
    if (!rightsAllow(model.payload.rights, 'share')) throw new Error('Export requires model redistribution permission');
    for (const file of model.payload.files) if (!bytes.has(file.manifest.hash)) await add(file.manifest.hash, await reconstruct(file.manifest, store));
  }
  for (const manifest of state.pooldayArtifacts ?? []) await add(manifest.hash, await reconstruct(manifest, store));
  for (const entry of state.quarantine ?? []) if (entry.retained) await add(entry.observedHash, await store.getBytes(entry.observedHash));
  const parent = await parentState(state, store);
  if (parent && state.parentBundle) {
    await add(state.parentBundle.hash, await reconstruct(state.parentBundle, store));
    await collectPortableArtifacts(parent, store, bytes, depth + 1);
  }
  return bytes;
}

export async function validatePortableState(state: RoomState, store: RoomStore, full: boolean, depth = 0): Promise<void> {
  if (depth > 16) throw new Error('Room ancestry exceeds the portable depth bound');
  await validatePolicies(state);
  await validateExperiments(state);
  for (const name of ['versions', 'runs', 'results', 'reviews', 'failures', 'acquisitions', 'outbox'] as const) {
    if (!Array.isArray(state[name]) || state[name].length > 100000) throw new Error('Invalid portable history: ' + name);
  }
  for (const failure of state.failures) {
    if (!failure || typeof failure.operation !== 'string' || !failure.operation || failure.operation.length > 128 ||
        typeof failure.reason !== 'string' || failure.reason.length > 1024 ||
        (failure.reference !== null && (typeof failure.reference !== 'string' || failure.reference.length > 512))) {
      throw new Error('Invalid portable failure record');
    }
    requireInstant(failure.at);
  }
  const accepted = { ...state, versions: [] as RoomState['versions'] };
  const latest = new Map<string, Map<string, ObservationRevision>>();
  const hashes = new Set<string>();
  for (const version of state.versions) {
    if (hashes.has(version.recordHash)) throw new Error('Duplicate stream version');
    hashes.add(version.recordHash);
    await validateVersion(accepted, version);
    if (!rightsAllow(version.payload.descriptor.rights, 'share')) throw new Error('Unpermitted imported data');
    if (full) {
      const rows = await readVersionRows(version, store);
      const byTime = latest.get(version.payload.descriptor.id) ?? new Map<string, ObservationRevision>();
      latest.set(version.payload.descriptor.id, byTime);
      for (const row of rows) {
        if (row.supersedes !== (byTime.get(row.eventTime)?.id ?? null)) throw new Error('Imported revision lineage mismatch');
        byTime.set(row.eventTime, row);
      }
      if (version.payload.sourceArtifactHash && !await store.getBytes(version.payload.sourceArtifactHash)) throw new Error('Missing source evidence');
    }
    accepted.versions.push(version);
  }
  for (const model of state.models ?? []) {
    await validateRoomModel(state, model);
    if (!rightsAllow(model.payload.rights, 'share')) throw new Error('Unpermitted imported model');
    if (full) for (const file of model.payload.files) await reconstruct(file.manifest, store);
  }
  await validateForecastHistory(state, full ? store : undefined);
  for (const version of state.versions) {
    if (!full && ((version.payload.lineage?.kind === 'forecast' && version.payload.lineage.sourceRoomRoot !== state.room.recordHash) ||
        (version.payload.lineage?.kind === 'scenario' && version.payload.lineage.author !== version.issuer))) continue;
    await validateTypedVersion(state, version, full ? await readVersionRows(version, store) : undefined, full ? store : undefined);
  }
  if (full) for (const acquisition of state.acquisitions) if (acquisition.sourceArtifactHash && !await store.getBytes(acquisition.sourceArtifactHash)) {
    throw new Error('Missing retained source acquisition');
  }
  if (state.pooldayArtifacts !== undefined && (!Array.isArray(state.pooldayArtifacts) || state.pooldayArtifacts.length > 4096)) throw new Error('Unbounded peer job artifacts');
  for (const manifest of state.pooldayArtifacts ?? []) {
    const { validateManifest } = await import('./artifacts');
    validateManifest(manifest, 1024 * 1024);
    if (full) await reconstruct(manifest, store);
  }
  await validateCustodyHistory(state);
  if (full) {
    const parent = await parentState(state, store);
    if (parent) await validatePortableState(parent, store, full, depth + 1);
  }
}
