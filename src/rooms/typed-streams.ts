import { canonicalize, verifyRecord, type SignedRecord } from '../lib/signed-record';
import { rightsAllow } from './policy';
import { readVersionRows, RoomService, utcNow } from './room';
import { reconstruct } from './artifacts';
import type { RoomStore } from './store';
import { RESULT_SCHEMA, RUN_SCHEMA, requireHash, requireInstant, type ObservationRevision, type RoomBundle,
  type RoomState, type StreamDescriptor, type StreamLineage, type StreamVersion } from './types';

export async function validateTypedVersion(state: RoomState, version: SignedRecord<StreamVersion>, rows?: ObservationRevision[], store?: RoomStore) {
  const { descriptor, lineage } = version.payload;
  if (descriptor.kind === 'observation') {
    if (lineage !== undefined) throw new Error('Observations cannot acquire forecast/scenario lineage');
    return;
  }
  if (!lineage || lineage.kind !== descriptor.kind) throw new Error('Typed stream is missing its declared lineage');
  let timestamps: string[], values: number[], availableAt: string;
  if (lineage.kind === 'scenario') {
    requireInstant(lineage.declaredAt);
    if (lineage.author !== version.issuer || lineage.declaredAt > version.payload.publishedAt ||
        typeof lineage.assumption !== 'string' || !lineage.assumption.trim() || lineage.assumption.length > 4096 ||
        lineage.targetStreamId !== state.room.payload.target.streamId || !Array.isArray(lineage.timestamps) ||
        lineage.timestamps.length < 1 || lineage.timestamps.length > 64 || lineage.timestamps.length !== lineage.values?.length) {
      throw new Error('Invalid scenario declaration');
    }
    timestamps = lineage.timestamps; values = lineage.values.map(Number); availableAt = lineage.declaredAt;
  } else {
    requireHash(lineage.resultHash); requireHash(lineage.runHash); requireHash(lineage.sourceRoomRoot);
    let source = state;
    // Forks retain the parent's signed room closure; foreign URLs alone are never lineage.
    if (lineage.sourceRoomRoot !== state.room.recordHash) {
      if (!state.parentBundle || !store) throw new Error('Missing forecast source room closure');
      const parent = JSON.parse(new TextDecoder().decode(await reconstruct(state.parentBundle, store))) as RoomBundle;
      source = parent.state;
      if (parent.schema !== 'd4da.room-bundle/v1' || source.room.recordHash !== lineage.sourceRoomRoot) throw new Error('Wrong forecast parent');
    }
    const result = source.results.find(result => result.recordHash === lineage.resultHash);
    const run = source.runs.find(run => run.recordHash === lineage.runHash);
    if (!result || !run || !await verifyRecord(result, RESULT_SCHEMA) || !await verifyRecord(run, RUN_SCHEMA) ||
        result.payload.runHash !== run.recordHash || result.payload.completedAt > version.payload.publishedAt ||
        descriptor.unit !== run.payload.snapshot.unit || lineage.projection !== 'median' ||
        canonicalize(lineage.quantileLevels) !== canonicalize(run.payload.quantiles)) throw new Error('Invalid issued forecast lineage');
    for (const hash of run.payload.dependencies) {
      const input = source.versions.find(version => version.recordHash === hash);
      if (!input || !rightsAllow(input.payload.descriptor.rights, 'derivatives') ||
          (descriptor.rights.share && !rightsAllow(input.payload.descriptor.rights, 'share'))) throw new Error('Forecast derivation permission rejected');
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
  const target = state.versions.find(version => version.payload.descriptor.id === run.payload.snapshot.streamId);
  if (!target) throw new Error('Missing target descriptor');
  const descriptor: StreamDescriptor = { ...target.payload.descriptor, id: streamId, name, kind: 'forecast' };
  const lineage: StreamLineage = { kind: 'forecast', sourceRoomRoot: state.room.recordHash,
    runHash: run.recordHash, resultHash, projection: 'median', quantileLevels: run.payload.quantiles };
  return service.publish(roomId, descriptor, result.payload.output.timestamps.map((eventTime, i) => ({ eventTime,
    value: String(result.payload.output.point[i]), quality: 'estimated', sourceRelease: result.payload.completedAt, releasePrecision: 'instant' })), { lineage });
}

export async function publishScenario(service: RoomService, roomId: string, streamId: string, assumption: string,
  timestamps: string[], values: string[], unit?: string) {
  const state = await service.get(roomId);
  const target = state.versions.find(version => version.payload.descriptor.id === state.room.payload.target.streamId);
  if (!target) throw new Error('Missing target descriptor');
  const declaredAt = utcNow();
  const lineage: StreamLineage = { kind: 'scenario', assumption, author: service.identity.keyId, declaredAt,
    targetStreamId: state.room.payload.target.streamId, timestamps, values };
  return service.publish(roomId, { ...target.payload.descriptor, id: streamId, name: assumption.slice(0, 120),
    unit: unit ?? target.payload.descriptor.unit, kind: 'scenario' }, timestamps.map((eventTime, i) => ({
      eventTime, value: values[i], quality: 'estimated', sourceRelease: declaredAt, releasePrecision: 'instant' })), { lineage });
}

export async function futureValues(state: RoomState, store: RoomStore, streamId: string, kind: 'forecast' | 'scenario', cutoff: string, timestamps: string[]) {
  const version = state.versions.filter(version => version.payload.descriptor.id === streamId && version.payload.publishedAt <= cutoff &&
    state.acquisitions.some(acquisition => acquisition.versionHash === version.recordHash && acquisition.committedAt <= cutoff)).at(-1);
  if (!version || version.payload.descriptor.kind !== kind || !rightsAllow(version.payload.descriptor.rights, 'execute')) throw new Error('No authorized, available typed future input');
  const rows = await readVersionRows(version, store);
  await validateTypedVersion(state, version, rows, store);
  const values = timestamps.map(time => { const row = rows.find(row => row.eventTime === time);
    if (!row || row.value === null) throw new Error('Future input does not cover the required horizon'); return Number(row.value); });
  return { version, values };
}
