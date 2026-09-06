import { canonicalize, verifyRecord, type SignedRecord } from '../lib/signed-record';
import { rightsAllow } from './policy';
import { readVersionRows, RoomService, utcNow } from './room';
import type { RoomStore } from './store';
import { executionDependencies } from './execution-inputs';
import { RESULT_SCHEMA, RUN_SCHEMA, requireHash, requireInstant, type ObservationRevision,
  type RoomState, type StreamDescriptor, type StreamLineage, type StreamVersion } from './types';

async function ancestor(state: RoomState, store: RoomStore | undefined, matches: (state: RoomState) => boolean): Promise<RoomState> {
  let candidate: RoomState | null = state;
  for (let depth = 0; candidate && depth <= 16; depth++) {
    if (matches(candidate)) return candidate;
    candidate = store ? await (await import('./portable')).parentState(candidate, store) : null;
  }
  throw new Error('Missing typed stream source in the bounded parent closure');
}

export async function forecastOrigin(state: RoomState, store: RoomStore | undefined, lineage: Extract<StreamLineage, { kind: 'forecast' }>) {
  const source = await ancestor(state, store, candidate => candidate.room.recordHash === lineage.sourceRoomRoot);
  const run = source.runs.find(run => run.recordHash === lineage.runHash);
  if (!run) throw new Error('Missing original issued forecast');
  return { source, run };
}

function restrictRights(original: StreamDescriptor, derived: StreamDescriptor, at: number) {
  for (const use of ['share', 'execute', 'derivatives'] as const) if (derived.rights[use] && !rightsAllow(original.rights, use, at)) {
    throw new Error('Typed derivation exceeds original ' + use + ' permission');
  }
  if (original.rights.expiresAt && (!derived.rights.expiresAt || derived.rights.expiresAt > original.rights.expiresAt)) {
    throw new Error('Typed derivation extends its source permission expiry');
  }
}

export async function validateTypedVersion(state: RoomState, version: SignedRecord<StreamVersion>, rows?: ObservationRevision[], store?: RoomStore) {
  const { descriptor, lineage } = version.payload;
  const at = Date.parse(version.payload.publishedAt);
  if (descriptor.kind === 'observation') {
    if (lineage !== undefined) throw new Error('Observations cannot acquire forecast/scenario lineage');
    return;
  }
  if (!lineage || lineage.kind !== descriptor.kind) throw new Error('Typed stream is missing its declared lineage');
  let timestamps: string[], values: number[], availableAt: string;
  if (lineage.kind === 'scenario') {
    requireInstant(lineage.declaredAt);
    if (lineage.author !== version.issuer) {
      const matches = (previous: SignedRecord<StreamVersion>) => previous.recordHash !== version.recordHash &&
        previous.issuer === lineage.author && previous.payload.manifest.hash === version.payload.manifest.hash &&
        canonicalize(previous.payload.lineage) === canonicalize(lineage);
      const source = await ancestor(state, store, candidate => candidate.versions.some(matches));
      const original = source.versions.find(matches)!.payload.descriptor;
      restrictRights(original, descriptor, at);
      for (const key of ['id', 'unit', 'calendar', 'stepMs', 'dimensions'] as const) if (canonicalize(original[key]) !== canonicalize(descriptor[key])) {
        throw new Error('Scenario fork changes the meaning of its retained source');
      }
    }
    if (lineage.declaredAt > version.payload.publishedAt ||
        typeof lineage.assumption !== 'string' || !lineage.assumption.trim() || lineage.assumption.length > 4096 ||
        !state.versions.some(version => version.payload.descriptor.id === lineage.targetStreamId && version.payload.descriptor.kind === 'observation') || !Array.isArray(lineage.timestamps) ||
        lineage.timestamps.length < 1 || lineage.timestamps.length > 64 || lineage.timestamps.length !== lineage.values?.length) {
      throw new Error('Invalid scenario declaration');
    }
    timestamps = lineage.timestamps; values = lineage.values.map(Number); availableAt = lineage.declaredAt;
  } else {
    requireHash(lineage.resultHash); requireHash(lineage.runHash); requireHash(lineage.sourceRoomRoot);
    const { source } = await forecastOrigin(state, store, lineage);
    const result = source.results.find(result => result.recordHash === lineage.resultHash);
    const run = source.runs.find(run => run.recordHash === lineage.runHash);
    if (!result || !run || !await verifyRecord(result, RESULT_SCHEMA) || !await verifyRecord(run, RUN_SCHEMA) ||
        result.payload.runHash !== run.recordHash || result.payload.completedAt > version.payload.publishedAt ||
        descriptor.unit !== run.payload.snapshot.unit || lineage.projection !== 'median' ||
        canonicalize(lineage.quantileLevels) !== canonicalize(run.payload.quantiles)) throw new Error('Invalid issued forecast lineage');
    const dependencies = executionDependencies(run.payload);
    for (const hash of dependencies) {
      const input = source.versions.find(version => version.recordHash === hash);
      if (!input || !rightsAllow(input.payload.descriptor.rights, 'derivatives', at) ||
          (descriptor.rights.share && !rightsAllow(input.payload.descriptor.rights, 'share', at))) throw new Error('Forecast derivation permission rejected');
      restrictRights(input.payload.descriptor, descriptor, at);
    }
    timestamps = result.payload.output.timestamps; values = result.payload.output.point; availableAt = result.payload.completedAt;
  }
  for (let i = 0; i < timestamps.length; i++) {
    requireInstant(timestamps[i]);
    if (!Number.isFinite(values[i]) || (i > 0 && timestamps[i] <= timestamps[i - 1])) throw new Error('Invalid typed stream periods/values');
  }
  if (rows && (rows.length !== timestamps.length || rows.some((row, i) => row.eventTime !== timestamps[i] ||
      row.value === null || Number(row.value) !== values[i] || row.quality !== 'estimated' ||
      row.sourceRelease !== availableAt || row.releasePrecision !== 'instant'))) throw new Error('Typed stream bytes differ from their issued forecast or assumption');
}

export async function publishForecastStream(service: RoomService, roomId: string, resultHash: string, streamId: string, name: string) {
  const state = await service.get(roomId);
  const result = state.results.find(result => result.recordHash === resultHash);
  const run = state.runs.find(run => run.recordHash === result?.payload.runHash);
  if (!result || !run) throw new Error('Missing retained forecast');
  const inputs = executionDependencies(run.payload).map(hash => {
    const version = state.versions.find(version => version.recordHash === hash);
    if (!version) throw new Error('Missing forecast derivation input');
    return version.payload.descriptor;
  });
  const target = inputs.filter(descriptor => descriptor.id === run.payload.snapshot.streamId).at(-1);
  if (!target) throw new Error('Missing target descriptor');
  const expiry = inputs.map(descriptor => descriptor.rights.expiresAt).filter((value): value is string => value !== null).sort()[0] ?? null;
  // Every exact input remains reachable through the run's lineage. The output
  // takes the common permissions; a private covariate still permits local use.
  const descriptor: StreamDescriptor = { ...target, id: streamId, name, kind: 'forecast', rights: {
    ...target.rights, share: inputs.every(input => input.rights.share), execute: inputs.every(input => input.rights.execute),
    derivatives: inputs.every(input => input.rights.derivatives), expiresAt: expiry,
    attribution: [...new Set(inputs.map(input => input.rights.attribution))].join('; '),
  } };
  const lineage: StreamLineage = { kind: 'forecast', sourceRoomRoot: state.room.recordHash,
    runHash: run.recordHash, resultHash, projection: 'median', quantileLevels: run.payload.quantiles };
  return service.publish(roomId, descriptor, result.payload.output.timestamps.map((eventTime, i) => ({ eventTime,
    value: String(result.payload.output.point[i]), quality: 'estimated', sourceRelease: result.payload.completedAt, releasePrecision: 'instant' })), { lineage });
}

export async function publishScenario(service: RoomService, roomId: string, streamId: string, assumption: string,
  timestamps: string[], values: string[], unit?: string, targetStreamId?: string) {
  const state = await service.get(roomId);
  const target = state.versions.find(version => version.payload.descriptor.id === (targetStreamId ?? state.room.payload.target.streamId));
  if (!target) throw new Error('Missing target descriptor');
  const declaredAt = utcNow();
  const lineage: StreamLineage = { kind: 'scenario', assumption, author: service.identity.keyId, declaredAt,
    targetStreamId: target.payload.descriptor.id, timestamps, values };
  return service.publish(roomId, { ...target.payload.descriptor, id: streamId, name: assumption.slice(0, 120),
    unit: unit ?? target.payload.descriptor.unit, kind: 'scenario' }, timestamps.map((eventTime, i) => ({
      eventTime, value: values[i], quality: 'estimated', sourceRelease: declaredAt, releasePrecision: 'instant' })), { lineage });
}

export async function availableStreamHead(state: RoomState, store: RoomStore, streamId: string, cutoff: string) {
  const versions = state.versions.filter(version => version.payload.descriptor.id === streamId && version.payload.publishedAt <= cutoff &&
    state.acquisitions.some(acquisition => acquisition.versionHash === version.recordHash && acquisition.committedAt <= cutoff));
  if (versions.at(-1)?.payload.descriptor.kind !== 'forecast') return versions.at(-1);
  const ordered = await Promise.all(versions.map(async version => {
    const lineage = version.payload.lineage;
    if (lineage?.kind !== 'forecast') throw new Error('Forecast head is missing its original run');
    const { run } = await forecastOrigin(state, store, lineage);
    return { version, order: [run.payload.snapshot.timestamps.at(-1)!, run.payload.issuedAt, run.recordHash, lineage.resultHash, version.recordHash].join('|') };
  }));
  // Retrying an older run retains its output, but cannot roll a current forecast
  // dependency back to an older origin. Ties have one immutable, declared order.
  return ordered.sort((a, b) => a.order.localeCompare(b.order)).at(-1)?.version;
}

export async function futureValues(state: RoomState, store: RoomStore, streamId: string, kind: 'forecast' | 'scenario', cutoff: string, timestamps: string[], at = Date.now()) {
  const version = await availableStreamHead(state, store, streamId, cutoff);
  if (!version || version.payload.descriptor.kind !== kind || !rightsAllow(version.payload.descriptor.rights, 'execute', at)) throw new Error('No authorized, available typed future input');
  const rows = await readVersionRows(version, store);
  await validateTypedVersion(state, version, rows, store);
  const values = timestamps.map(time => { const row = rows.find(row => row.eventTime === time);
    if (!row || row.value === null) throw new Error('Future input does not cover the required horizon'); return Number(row.value); });
  return { version, values };
}
