import { canonicalize, digestRecord, signRecord, verifyRecord, type SignedRecord } from '../lib/signed-record';
import { allowed, authorityAt, currentPolicy, requireAllowed, rightsAllow } from './policy';
import { RoomService, snapshot, snapshotVersions, utcNow } from './room';
import { availableStreamHead, forecastOrigin, futureValues } from './typed-streams';
import { freezeAvailability, withDeclaredAvailability } from './availability';
import type { RoomStore } from './store';
import { requireInstant, type ForecastCovariate, type ForecastExperiment, type ForecastRun, type InputSnapshot, type RoomState } from './types';

export const EXPERIMENT_SCHEMA = 'd4da.forecast-experiment/v1';
export const CONDITIONING_SCHEMA = 'd4da.ridge-covariates/v1';
export const conditionedModelHash = (baseHash: string) => digestRecord({ baseHash, conditioning: CONDITIONING_SCHEMA,
  uncertainty: 'conditional-on-input-medians', ridge: 0.1 });

export async function validateExperiments(state: RoomState) {
  const records = state.experiments ?? [];
  if (!Array.isArray(records) || records.length > 32) throw new Error('Experiment count exceeds the room budget');
  const graph = new Map<string, string[]>();
  const hashes = new Set<string>();
  for (const record of records) {
    const e = record.payload;
    requireInstant(e.createdAt);
    if (hashes.has(record.recordHash) || !await verifyRecord(record, EXPERIMENT_SCHEMA) || e.roomId !== state.room.payload.id ||
        !allowed(authorityAt(state, Date.parse(e.createdAt), e.policyHash), record.issuer, 'contribute', Date.parse(e.createdAt)) ||
        typeof e.name !== 'string' || !e.name.trim() || e.name.length > 120 || typeof e.outputStreamId !== 'string' ||
        !e.outputStreamId || e.outputStreamId.length > 256 || graph.has(e.outputStreamId) ||
        !['last-value', 'seasonal-naive', 'seasonal-regression', 'chronos-bolt-tiny'].includes(e.model) ||
        !Array.isArray(e.covariates) || e.covariates.length > 4 || (e.covariates.length > 0 && e.model !== 'seasonal-regression') ||
        !Number.isInteger(e.coalesceMs) || e.coalesceMs < 0 || e.coalesceMs > 5000 ||
        !Number.isInteger(e.maxBatches) || e.maxBatches < 1 || e.maxBatches > 128 ||
        !Number.isInteger(e.maxCascadeDepth) || e.maxCascadeDepth < 1 || e.maxCascadeDepth > 8 ||
        state.versions.some(version => version.payload.descriptor.id === e.outputStreamId && version.payload.descriptor.kind !== 'forecast')) {
      throw new Error('Invalid experiment authority, output, runner or resource contract');
    }
    hashes.add(record.recordHash);
    for (const binding of e.covariates) if (!['forecast', 'scenario'].includes(binding.kind) ||
      typeof binding.historyStreamId !== 'string' || !binding.historyStreamId || typeof binding.futureStreamId !== 'string' || !binding.futureStreamId) {
      throw new Error('Invalid typed experiment input');
    }
    if (e.targetStreamId !== undefined && (typeof e.targetStreamId !== 'string' || !e.targetStreamId)) throw new Error('Invalid experiment target');
    graph.set(e.outputStreamId, [e.targetStreamId ?? state.room.payload.target.streamId, ...e.covariates.flatMap(binding => [binding.historyStreamId, binding.futureStreamId])]);
  }
  const visiting = new Set<string>(), depths = new Map<string, number>();
  const visit = (id: string): number => {
    if (visiting.has(id)) throw new Error('Forecast subscription cycle');
    if (depths.has(id)) return depths.get(id)!;
    visiting.add(id);
    const depth = graph.has(id) ? 1 + Math.max(0, ...(graph.get(id) ?? []).map(visit)) : 0;
    if (depth > 8) throw new Error('Forecast subscription graph exceeds depth budget');
    visiting.delete(id); depths.set(id, depth);
    return depth;
  };
  for (const id of graph.keys()) visit(id);
}

export async function createExperiment(service: RoomService, roomId: string,
  input: Omit<ForecastExperiment, 'roomId' | 'policyHash' | 'createdAt'>): Promise<SignedRecord<ForecastExperiment>> {
  return service.mutate(roomId, async state => {
    requireAllowed(state, service.identity.keyId, 'contribute');
    const record = await signRecord(EXPERIMENT_SCHEMA, { ...input, roomId,
      policyHash: currentPolicy(state).recordHash, createdAt: utcNow() }, service.identity);
    state.experiments = [...state.experiments ?? [], record];
    await validateExperiments(state);
    state.outbox.push({ id: crypto.randomUUID(), kind: 'experiment', hash: record.recordHash });
    return record;
  });
}

export async function experimentHeads(state: RoomState, store: RoomStore, experiment: ForecastExperiment, cutoff = utcNow()): Promise<string[]> {
  return Promise.all([experiment.targetStreamId ?? state.room.payload.target.streamId, ...experiment.covariates.flatMap(binding => [binding.historyStreamId, binding.futureStreamId])]
    .map(async id => (await availableStreamHead(state, store, id, cutoff))?.recordHash ?? 'missing:' + id));
}

export async function bindExperiment(state: RoomState, store: RoomStore, input: InputSnapshot, experimentHash: string,
  frozen?: { run: ForecastRun; at: number }) {
  await validateExperiments(state);
  const record = state.experiments?.find(record => record.recordHash === experimentHash);
  if (!record || record.payload.createdAt > input.cutoff) throw new Error('Experiment was not available at the input cutoff');
  const descriptor = state.versions.find(version => version.payload.descriptor.id === input.streamId)?.payload.descriptor;
  if (!descriptor || descriptor.kind !== 'observation' || input.streamId !== (record.payload.targetStreamId ?? state.room.payload.target.streamId)) throw new Error('Experiment target binding changed');
  const target = { ...state.room.payload.target, stepMs: descriptor.stepMs ?? state.room.payload.target.stepMs };
  const last = Date.parse(input.timestamps.at(-1)!);
  const timestamps = Array.from({ length: target.horizon }, (_, h) => new Date(last + (h + 1) * target.stepMs).toISOString());
  const covariates: ForecastCovariate[] = [];
  let cascadeDepth = 1;
  for (const [index, definition] of record.payload.covariates.entries()) {
    const declared = frozen?.run.conditioning?.covariates[index]?.history;
    const prefix = declared?.versionHashes.map((hash, i) => {
      const version = state.versions.find(version => version.recordHash === hash);
      if (!version || version.payload.descriptor.id !== definition.historyStreamId || version.payload.sequence !== i + 1 ||
          Date.parse(version.payload.publishedAt) > frozen!.at || (input.cutoffMode === 'room-observed' &&
          !state.acquisitions.some(a => a.versionHash === hash && a.committedAt <= input.cutoff))) throw new Error('Invalid frozen covariate version prefix');
      return version;
    });
    const history = prefix ? await snapshotVersions(prefix, store, definition.historyStreamId, input.cutoff, input.cutoffMode)
      : await snapshot(state, store, definition.historyStreamId, input.cutoff, input.cutoffMode);
    if (declared && canonicalize(declared) !== canonicalize(history)) throw new Error('Covariate snapshot differs from its exact frozen prefix');
    for (const hash of history.versionHashes) {
      const version = state.versions.find(version => version.recordHash === hash)!;
      if (version.payload.descriptor.kind !== 'observation' || !rightsAllow(version.payload.descriptor.rights, 'execute', frozen?.at)) throw new Error('Covariate history is not permitted observations');
    }
    if (canonicalize(history.timestamps) !== canonicalize(input.timestamps)) throw new Error('Covariate history must match the target calendar and context');
    const future = await futureValues(state, store, definition.futureStreamId, definition.kind, input.cutoff, timestamps, frozen?.at);
    if (future.version.payload.descriptor.unit !== history.unit) throw new Error('Covariate history/future unit mismatch');
    const lineage = future.version.payload.lineage;
    if (lineage?.kind === 'scenario' && lineage.targetStreamId !== definition.historyStreamId) throw new Error('Scenario describes another historical variable');
    const origin = lineage?.kind === 'forecast' ? await forecastOrigin(state, store, lineage) : undefined;
    if (origin && origin.run.payload.snapshot.streamId !== definition.historyStreamId) throw new Error('Forecast input describes another historical variable');
    const parent = origin?.run.payload.subscription;
    cascadeDepth = Math.max(cascadeDepth, (parent?.cascadeDepth ?? 0) + 1);
    covariates.push({ history, futureVersionHash: future.version.recordHash, futureKind: definition.kind, timestamps, values: future.values });
  }
  if (cascadeDepth > record.payload.maxCascadeDepth) throw new Error('Forecast cascade depth budget reached');
  const subscription = { experimentHash, inputHeads: await experimentHeads(state, store, record.payload, input.cutoff), cascadeDepth,
    availability: freezeAvailability(state, input.cutoff) };
  return { record, subscription, ...(covariates.length ? { conditioning: { schema: CONDITIONING_SCHEMA, covariates } satisfies NonNullable<ForecastRun['conditioning']> } : {}) };
}

export async function validateConditioning(state: RoomState, store: RoomStore, run: ForecastRun) {
  if (!run.subscription) {
    if (run.conditioning) throw new Error('Conditioned run lacks its experiment contract');
    return;
  }
  const historical = withDeclaredAvailability(state, run.subscription.availability, run.snapshot.cutoff);
  const expected = await bindExperiment(historical, store, run.snapshot, run.subscription.experimentHash, { run, at: Date.parse(run.issuedAt) });
  if (expected.record.payload.model !== run.model || canonicalize(expected.subscription) !== canonicalize(run.subscription) ||
      canonicalize(expected.conditioning ?? null) !== canonicalize(run.conditioning ?? null)) throw new Error('Typed input bindings differ from the frozen experiment');
}
