import { canonicalize, digestRecord, fromBase64, parseCanonical, signRecord, toBase64, verifyRecord,
  type SignedRecord, type SigningIdentity } from '../lib/signed-record';
import { makeArtifact, reconstruct, validateManifest } from './artifacts';
import { allowed, authorityAt, currentPolicy, requireAllowed, rightsAllow, validateDescriptor, validatePolicies, validateRoomRoot } from './policy';
import type { RoomStore } from './store';
import { ROOM_SCHEMA, POLICY_SCHEMA, STREAM_SCHEMA, requireHash, requireInstant, type Acquisition,
  type InputSnapshot, type ObservationRevision, type RoomBundle, type RoomDefinition, type RoomPolicy,
  type RoomState, type StreamDescriptor, type StreamVersion, type StreamLineage } from './types';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
export const utcNow = () => new Date().toISOString();

export function validateRows(rows: ObservationRevision[]): void {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100_000) throw new Error('Invalid observation count');
  const ids = new Set<string>();
  for (const row of rows) {
    requireHash(row.id);
    if (ids.has(row.id)) throw new Error('Duplicate observation revision');
    ids.add(row.id);
    requireInstant(row.eventTime);
    if (row.sourceRelease !== null) requireInstant(row.sourceRelease);
    if (row.supersedes !== null) requireHash(row.supersedes);
    if (!['reported', 'estimated', 'missing', 'retracted'].includes(row.quality) ||
        !['instant', 'day', 'unknown'].includes(row.releasePrecision) ||
        (row.releasePrecision === 'unknown' && row.sourceRelease !== null) ||
        (row.releasePrecision !== 'unknown' && row.sourceRelease === null)) throw new Error('Invalid observation metadata');
    if (row.value !== null && (typeof row.value !== 'string' || row.value.length > 128 ||
        !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/.test(row.value) || !Number.isFinite(Number(row.value)))) {
      throw new Error('Invalid decimal value');
    }
    if ((row.quality === 'missing' || row.quality === 'retracted') !== (row.value === null)) throw new Error('Invalid missing/retracted value');
  }
}

export async function readVersionRows(version: SignedRecord<StreamVersion>, store: RoomStore): Promise<ObservationRevision[]> {
  const bytes = await reconstruct(version.payload.manifest, store);
  const rows = parseCanonical<ObservationRevision[]>(decoder.decode(bytes));
  validateRows(rows);
  for (const { id, ...payload } of rows) {
    if (await digestRecord({ streamId: version.payload.descriptor.id, ...payload }) !== id) throw new Error('Revision digest mismatch');
  }
  return rows;
}

export async function validateVersion(state: RoomState, version: SignedRecord<StreamVersion>): Promise<void> {
  if (!await verifyRecord(version, STREAM_SCHEMA)) throw new Error('Invalid stream signature');
  const v = version.payload;
  const policyIndex = state.policies.findIndex(p => p.recordHash === v.policyHash);
  if (v.roomId !== state.room.payload.id || policyIndex < 0) throw new Error('Wrong room or missing policy');
  requireInstant(v.publishedAt);
  const policyState = authorityAt(state, Date.parse(v.publishedAt), v.policyHash);
  if (!allowed(policyState, version.issuer, 'contribute', Date.parse(v.publishedAt)) ||
      v.publishedAt < state.policies[policyIndex].payload.createdAt) throw new Error('Unauthorized stream publisher');
  validateDescriptor(v.descriptor);
  if ((v.descriptor.kind === 'observation' && v.lineage !== undefined) ||
      (v.descriptor.kind !== 'observation' && v.lineage?.kind !== v.descriptor.kind)) throw new Error('Missing or incompatible typed stream lineage');
  validateManifest(v.manifest, state.policies[policyIndex].payload.maxArtifactBytes);
  if (v.manifest.encoding !== 'canonical-json') throw new Error('Invalid observation encoding');
  if (!Number.isInteger(v.sequence) || v.sequence < 1) throw new Error('Invalid version sequence');
  if (v.previous !== null) requireHash(v.previous);
  if (v.sourceArtifactHash !== null) requireHash(v.sourceArtifactHash);
  const versions = state.versions.filter(x => x.payload.descriptor.id === v.descriptor.id);
  const conflict = versions.find(x => x.payload.sequence === v.sequence && x.recordHash !== version.recordHash);
  if (conflict) throw new Error('Conflicting publisher sequence; explicit fork/resolution required');
  const previous = versions.find(x => x.recordHash === v.previous);
  if ((v.sequence === 1 && v.previous !== null) || (v.sequence > 1 && (!previous || previous.payload.sequence !== v.sequence - 1))) {
    throw new Error('Missing version ancestry');
  }
  if (previous && (previous.payload.descriptor.unit !== v.descriptor.unit ||
      previous.payload.descriptor.calendar !== v.descriptor.calendar || previous.payload.descriptor.kind !== v.descriptor.kind ||
      previous.payload.descriptor.stepMs !== v.descriptor.stepMs || previous.payload.publishedAt > v.publishedAt)) {
    throw new Error('Semantic change requires a new stream identity');
  }
}

export async function snapshot(state: RoomState, store: RoomStore, streamId: string, cutoff: string,
  cutoffMode: InputSnapshot['cutoffMode'] = 'room-observed'): Promise<InputSnapshot> {
  requireInstant(cutoff);
  if (!['room-observed', 'source-vintage'].includes(cutoffMode)) throw new Error('Unknown cutoff mode');
  const versions = state.versions.filter(v => v.payload.descriptor.id === streamId).sort((a, b) => a.payload.sequence - b.payload.sequence);
  if (!versions.length) throw new Error('Missing input stream');
  const eligible = versions.filter(version => {
    const acquisition = state.acquisitions.find(a => a.versionHash === version.recordHash);
    return cutoffMode !== 'room-observed' || !!acquisition && acquisition.committedAt <= cutoff;
  });
  if (!eligible.length) throw new Error('No eligible observations at cutoff');
  return snapshotVersions(eligible, store, streamId, cutoff, cutoffMode);
}

/** Recompute selection over the declared immutable version prefix, including exclusions. */
export async function snapshotVersions(versions: SignedRecord<StreamVersion>[], store: RoomStore, streamId: string,
  cutoff: string, cutoffMode: InputSnapshot['cutoffMode']): Promise<InputSnapshot> {
  requireInstant(cutoff);
  if (!versions.length) throw new Error('Missing input stream');
  const selected = new Map<string, ObservationRevision>();
  const excluded: InputSnapshot['excluded'] = [];
  const versionHashes: string[] = [];
  for (const version of versions) {
    versionHashes.push(version.recordHash);
    for (const row of await readVersionRows(version, store)) {
      // A day-precision release carries a conservative end-of-day bound supplied
      // by the source adapter. Unknown timing never enters strict vintage replay.
      if (cutoffMode === 'source-vintage' && (!row.sourceRelease || row.sourceRelease > cutoff)) {
        excluded.push({ revisionId: row.id, reason: 'Release unavailable at cutoff' });
        continue;
      }
      if (row.eventTime > cutoff && version.payload.descriptor.kind === 'observation') {
        excluded.push({ revisionId: row.id, reason: 'Future observation' });
        continue;
      }
      const previous = selected.get(row.eventTime);
      if (cutoffMode === 'source-vintage' && previous?.sourceRelease && row.sourceRelease && previous.sourceRelease > row.sourceRelease) continue;
      selected.set(row.eventTime, row);
    }
  }
  const rows = [...selected.values()].filter(r => r.value !== null).sort((a, b) => a.eventTime.localeCompare(b.eventTime));
  if (!rows.length) throw new Error('No eligible observations at cutoff');
  return { streamId, versionHashes, revisionIds: rows.map(r => r.id), timestamps: rows.map(r => r.eventTime),
    values: rows.map(r => Number(r.value)), cutoff, cutoffMode, unit: versions[0].payload.descriptor.unit,
    conversion: 'decimal-to-float64/v1', excluded };
}

export class RoomService {
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(state: RoomState) => void>();
  constructor(readonly store: RoomStore, readonly identity: SigningIdentity) {}

  subscribe(listener: (state: RoomState) => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  async get(id: string): Promise<RoomState> {
    const state = await this.store.load(id);
    if (!state) throw new Error('Room not found');
    return state;
  }

  /** Serialize mutations across service calls and browser tabs sharing the store. */
  mutate<T>(id: string, action: (state: RoomState) => Promise<T>,
    options: { signal?: AbortSignal; artifacts?: Map<string, Uint8Array> } = {}): Promise<T> {
    const run = async () => {
      const work = async () => {
        const state = await this.get(id);
        options.signal?.throwIfAborted();
        const result = await action(state);
        options.signal?.throwIfAborted();
        await this.store.commit(state, options.artifacts, { signal: options.signal });
        for (const listener of this.listeners) listener(structuredClone(state));
        return result;
      };
      return typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request('d4da-room:' + id, { signal: options.signal }, work) : work();
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  async create(input: Pick<RoomDefinition, 'title' | 'question' | 'target'> & { forkOf?: string }): Promise<RoomState> {
    const now = utcNow();
    const room = await signRecord(ROOM_SCHEMA, { ...input, forkOf: input.forkOf ?? null, id: crypto.randomUUID(),
      owner: this.identity.keyId, createdAt: now }, this.identity);
    const policy = await signRecord(POLICY_SCHEMA, {
      roomId: room.payload.id, epoch: 1, previous: null, visibility: 'local', members: [],
      publicRead: false, publicServe: false, allowJobs: false, createdAt: now,
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(), maxArtifactBytes: 64 * 1024 * 1024, maxJobMs: 120000,
    } satisfies RoomPolicy, this.identity);
    const state: RoomState = { room, policies: [policy], versions: [], acquisitions: [], runs: [], results: [], reviews: [], failures: [], outbox: [] };
    await validatePolicies(state);
    await this.store.commit(state, undefined, { requireAbsent: true });
    for (const listener of this.listeners) listener(structuredClone(state));
    return state;
  }

  async setPolicy(id: string, change: Pick<RoomPolicy, 'visibility' | 'publicRead' | 'publicServe' | 'allowJobs' | 'members'>) {
    return this.mutate(id, async state => {
      if (state.room.payload.owner !== this.identity.keyId) throw new Error('Only the owner can change room policy');
      const previous = currentPolicy(state);
      const record = await signRecord(POLICY_SCHEMA, { ...previous.payload, ...change, epoch: previous.payload.epoch + 1,
        previous: previous.recordHash, createdAt: utcNow(), expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() }, this.identity);
      state.policies.push(record);
      await validatePolicies(state);
      state.outbox.push({ id: crypto.randomUUID(), kind: 'policy', hash: record.recordHash });
      return record;
    });
  }

  async publish(id: string, descriptor: StreamDescriptor, rows: Omit<ObservationRevision, 'id' | 'supersedes'>[],
    options: { via?: Acquisition['via']; sourceArtifact?: Uint8Array; sourceReleaseLabel?: string; chunkBytes?: number;
      correctReleaseMetadata?: boolean; lineage?: StreamLineage } = {}) {
    const retained = new Map<string, Uint8Array>();
    return this.mutate(id, async state => {
      requireAllowed(state, this.identity.keyId, 'contribute');
      validateDescriptor(descriptor);
      const previousVersions = state.versions.filter(v => v.payload.descriptor.id === descriptor.id);
      if (options.lineage?.kind === 'forecast') {
        const resultHash = options.lineage.resultHash;
        const existing = previousVersions.find(version => version.payload.lineage?.kind === 'forecast' && version.payload.lineage.resultHash === resultHash);
        if (existing) {
          if (canonicalize(existing.payload.descriptor) !== canonicalize(descriptor) || canonicalize(existing.payload.lineage) !== canonicalize(options.lineage)) {
            throw new Error('An existing forecast publication cannot change its descriptor or lineage');
          }
          await (await import('./typed-streams')).validateTypedVersion(state, existing, rows.map(row => ({ ...row, id: '', supersedes: null })), this.store);
          return existing;
        }
      }
      const previous = previousVersions.at(-1);
      const latest = new Map<string, ObservationRevision>();
      for (const version of previousVersions) for (const row of await readVersionRows(version, this.store)) latest.set(row.eventTime, row);
      const revisions: ObservationRevision[] = [];
      for (const row of rows) {
        const old = latest.get(row.eventTime);
        // Re-fetching unchanged observations is idempotent; a new release label
        // does not replace the original availability evidence for the same row.
        if (descriptor.kind === 'observation' && old && old.value === row.value && old.quality === row.quality && (!options.correctReleaseMetadata ||
            (old.sourceRelease === row.sourceRelease && old.releasePrecision === row.releasePrecision))) continue;
        // Callers may pass a retained row object. Identity and supersession are
        // owned here, and must never be included twice in the new digest.
        const payload = { eventTime: row.eventTime, value: row.value, quality: row.quality,
          sourceRelease: row.sourceRelease, releasePrecision: row.releasePrecision, supersedes: old?.id ?? null };
        const revision = { ...payload, id: await digestRecord({ streamId: descriptor.id, ...payload }) };
        revisions.push(revision);
        latest.set(row.eventTime, revision);
      }
      let sourceArtifactHash: string | null = null;
      if (options.sourceArtifact) {
        const source = await makeArtifact(options.sourceArtifact);
        sourceArtifactHash = source.manifest.hash;
        for (const [hash, bytes] of source.artifacts) retained.set(hash, bytes);
      }
      if (!revisions.length) {
        if (sourceArtifactHash && previous) state.acquisitions.push({ versionHash: previous.recordHash,
          committedAt: utcNow(), receiver: this.identity.keyId, via: options.via ?? 'file', sourceArtifactHash,
          ...(options.sourceReleaseLabel ? { sourceReleaseLabel: options.sourceReleaseLabel } : {}) });
        return null;
      }
      validateRows(revisions);
      const artifact = await makeArtifact(encoder.encode(canonicalize(revisions)), 'canonical-json', options.chunkBytes);
      for (const [hash, bytes] of artifact.artifacts) retained.set(hash, bytes);
      const record = await signRecord(STREAM_SCHEMA, { roomId: id, policyHash: currentPolicy(state).recordHash,
        descriptor, sequence: (previous?.payload.sequence ?? 0) + 1, previous: previous?.recordHash ?? null,
        manifest: artifact.manifest, publishedAt: utcNow(), sourceArtifactHash,
        sourceReleaseLabel: options.sourceReleaseLabel ?? null,
        ...(options.lineage ? { lineage: options.lineage } : {}) } satisfies StreamVersion, this.identity);
      await validateVersion(state, record);
      await (await import('./typed-streams')).validateTypedVersion(state, record, revisions, this.store);
      state.versions.push(record);
      state.acquisitions.push({ versionHash: record.recordHash, committedAt: utcNow(), receiver: this.identity.keyId, via: options.via ?? 'file' });
      state.outbox.push({ id: crypto.randomUUID(), kind: 'version', hash: record.recordHash });
      return record;
    }, { artifacts: retained });
  }

  async acceptVersion(id: string, record: SignedRecord<StreamVersion>): Promise<void> {
    const pinned = structuredClone(record);
    return this.mutate(id, async state => {
      requireAllowed(state, this.identity.keyId, 'read');
      const known = state.versions.some(v => v.recordHash === pinned.recordHash);
      await validateVersion(state, pinned);
      if (!rightsAllow(pinned.payload.descriptor.rights, 'share')) throw new Error('Data is not shareable');
      const rows = await readVersionRows(pinned, this.store);
      await (await import('./typed-streams')).validateTypedVersion(state, pinned, rows, this.store);
      const prior = state.versions.filter(v => v.payload.descriptor.id === pinned.payload.descriptor.id && v.payload.sequence < pinned.payload.sequence);
      const latest = new Map<string, ObservationRevision>();
      for (const version of prior) for (const row of await readVersionRows(version, this.store)) latest.set(row.eventTime, row);
      for (const row of rows) {
        if (row.supersedes !== (latest.get(row.eventTime)?.id ?? null)) throw new Error('Revision lineage mismatch');
        latest.set(row.eventTime, row);
      }
      if (known) {
        if (!state.acquisitions.some(a => a.versionHash === pinned.recordHash)) state.acquisitions.push({
          versionHash: pinned.recordHash, committedAt: utcNow(), receiver: this.identity.keyId, via: 'peer' });
        return;
      }
      state.versions.push(pinned);
      state.acquisitions.push({ versionHash: pinned.recordHash, committedAt: utcNow(), receiver: this.identity.keyId, via: 'peer' });
      state.outbox.push({ id: crypto.randomUUID(), kind: 'version', hash: pinned.recordHash });
    });
  }

  async export(id: string, completeness: RoomBundle['completeness'] = 'full'): Promise<string> {
    const state = await this.get(id);
    requireAllowed(state, this.identity.keyId, 'read');
    if (!['full', 'metadata-only'].includes(completeness)) throw new Error('Unknown export completeness');
    for (const version of state.versions) if (!rightsAllow(version.payload.descriptor.rights, 'share')) throw new Error('Export requires data redistribution permission');
    const { collectPortableArtifacts } = await import('./portable');
    const artifacts = completeness === 'full' ? await collectPortableArtifacts(state, this.store) : new Map<string, Uint8Array>();
    // Local outbox and private credentials/keys are never exported.
    return canonicalize({ schema: 'd4da.room-bundle/v1', state: { ...state, outbox: [] }, completeness,
      artifacts: [...artifacts].map(([hash, bytes]) => ({ hash, bytes: toBase64(bytes) })) } satisfies RoomBundle);
  }

  async import(text: string): Promise<RoomState> {
    const bundle = parseCanonical<RoomBundle>(text, 128 * 1024 * 1024);
    if (bundle.schema !== 'd4da.room-bundle/v1' || !['full', 'metadata-only'].includes(bundle.completeness) ||
        !Array.isArray(bundle.artifacts) || bundle.artifacts.length > 16384) throw new Error('Unsupported room bundle');
    const state = bundle.state;
    await validatePolicies(state);
    if (await this.store.load(state.room.payload.id)) throw new Error('Room already exists; use sync or fork to preserve local history');
    const artifacts = new Map<string, Uint8Array>();
    let size = 0;
    for (const artifact of bundle.artifacts) {
      requireHash(artifact.hash);
      if (artifacts.has(artifact.hash)) throw new Error('Duplicate bundle artifact');
      const bytes = fromBase64(artifact.bytes);
      size += bytes.length;
      if (size > 64 * 1024 * 1024) throw new Error('Bundle decoded byte limit');
      artifacts.set(artifact.hash, bytes);
    }
    // Validate in an isolated store before making any imported record visible.
    const { MemoryRoomStore } = await import('./store');
    const staging = new MemoryRoomStore();
    for (const [hash, bytes] of artifacts) await staging.putBytes(hash, bytes);
    const { validatePortableState } = await import('./portable');
    await validatePortableState(state, staging, bundle.completeness === 'full');
    const { receiveAcquisitions } = await import('./availability');
    const accepted: RoomState = { ...state, acquisitions: bundle.completeness === 'metadata-only' ? [] :
      receiveAcquisitions(state, this.identity.keyId, 'file'), outbox: [] };
    await this.store.commit(accepted, artifacts, { requireAbsent: true });
    for (const listener of this.listeners) listener(structuredClone(accepted));
    return accepted;
  }

  async fork(id: string): Promise<RoomState> {
    const source = await this.get(id);
    // Retain the complete parent as a portable artifact, including original
    // decimal observations, signed forecasts, reviews, and adverse results.
    const parent = await this.export(id, 'metadata-only');
    const parentArtifact = await makeArtifact(encoder.encode(parent));
    for (const [hash, bytes] of parentArtifact.artifacts) await this.store.putBytes(hash, bytes);
    const fork = await this.create({ title: source.room.payload.title + ' (fork)', question: source.room.payload.question,
      target: source.room.payload.target, forkOf: source.room.recordHash });
    await this.mutate(fork.room.payload.id, async state => { state.parentBundle = parentArtifact.manifest; });
    for (const descriptor of new Map(source.versions.map(v => [v.payload.descriptor.id, v.payload.descriptor])).values()) {
      if (!rightsAllow(descriptor.rights, 'share')) throw new Error('Fork requires data permission');
      for (const version of source.versions.filter(v => v.payload.descriptor.id === descriptor.id)) {
        const rows = await readVersionRows(version, this.store);
        const raw = version.payload.sourceArtifactHash ? await this.store.getBytes(version.payload.sourceArtifactHash) : null;
        await this.publish(fork.room.payload.id, descriptor, rows.map(({ id: _id, supersedes: _previous, ...row }) => row), {
          sourceArtifact: raw ?? undefined, sourceReleaseLabel: version.payload.sourceReleaseLabel ?? undefined, correctReleaseMetadata: true,
          lineage: version.payload.lineage,
        });
      }
    }
    if (source.models?.length) {
      const { prepareDopplerModel } = await import('./model');
      await prepareDopplerModel(this, fork.room.payload.id, { origin: false });
    }
    return this.get(fork.room.payload.id);
  }

  async recordFailure(id: string, operation: string, error: unknown, reference: string | null = null) {
    return this.mutate(id, async state => {
      state.failures.push({ at: utcNow(), operation, reason: String(error).slice(0, 1024), reference });
    });
  }
}
