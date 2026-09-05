import { canonicalize, digestRecord, signRecord, verifyRecord, type SignedRecord } from '../lib/signed-record';
import { allowed, authorityAt, currentPolicy, requireAllowed, rightsAllow } from './policy';
import { RoomService, snapshot, utcNow } from './room';
import { futureValues } from './typed-streams';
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
    graph.set(e.outputStreamId, [state.room.payload.target.streamId, ...e.covariates.flatMap(binding => [binding.historyStreamId, binding.futureStreamId])]);
  }
  const visiting = new Set<string>(), done = new Set<string>();
  const visit = (id: string, depth: number) => {
    if (visiting.has(id)) throw new Error('Forecast subscription cycle');
    if (depth > 8) throw new Error('Forecast subscription graph exceeds depth budget');
    if (done.has(id)) return;
    visiting.add(id);
    for (const dependency of graph.get(id) ?? []) visit(dependency, depth + 1);
    visiting.delete(id); done.add(id);
  };
  for (const id of graph.keys()) visit(id, 0);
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

export function experimentHeads(state: RoomState, experiment: ForecastExperiment, cutoff = utcNow()): string[] {
  return [state.room.payload.target.streamId, ...experiment.covariates.flatMap(binding => [binding.historyStreamId, binding.futureStreamId])]
    .map(id => state.versions.filter(version => version.payload.descriptor.id === id && version.payload.publishedAt <= cutoff &&
      state.acquisitions.some(acquisition => acquisition.versionHash === version.recordHash && acquisition.committedAt <= cutoff)).at(-1)?.recordHash ?? 'missing:' + id);
}

export async function bindExperiment(state: RoomState, store: RoomStore, input: InputSnapshot, experimentHash: string) {
  await validateExperiments(state);
  const record = state.experiments?.find(record => record.recordHash === experimentHash);
  if (!record || record.payload.createdAt > input.cutoff) throw new Error('Experiment was not available at the input cutoff');
  const target = state.room.payload.target;
  const last = Date.parse(input.timestamps.at(-1)!);
  const timestamps = Array.from({ length: target.horizon }, (_, h) => new Date(last + (h + 1) * target.stepMs).toISOString());
  const covariates: ForecastCovariate[] = [];
  let cascadeDepth = 1;
  for (const definition of record.payload.covariates) {
    const history = await snapshot(state, store, definition.historyStreamId, input.cutoff, input.cutoffMode);
    for (const hash of history.versionHashes) {
      const version = state.versions.find(version => version.recordHash === hash)!;
      if (version.payload.descriptor.kind !== 'observation' || !rightsAllow(version.payload.descriptor.rights, 'execute')) throw new Error('Covariate history is not permitted observations');
    }
    if (canonicalize(history.timestamps) !== canonicalize(input.timestamps)) throw new Error('Covariate history must match the target calendar and context');
    const future = await futureValues(state, store, definition.futureStreamId, definition.kind, input.cutoff, timestamps);
    if (future.version.payload.descriptor.unit !== history.unit) throw new Error('Covariate history/future unit mismatch');
    const lineage = future.version.payload.lineage;
    const parent = lineage?.kind === 'forecast' ? state.runs.find(run => run.recordHash === lineage.runHash)?.payload.subscription : undefined;
    cascadeDepth = Math.max(cascadeDepth, (parent?.cascadeDepth ?? 0) + 1);
    covariates.push({ history, futureVersionHash: future.version.recordHash, futureKind: definition.kind, timestamps, values: future.values });
  }
  if (cascadeDepth > record.payload.maxCascadeDepth) throw new Error('Forecast cascade depth budget reached');
  const subscription = { experimentHash, inputHeads: experimentHeads(state, record.payload, input.cutoff), cascadeDepth };
  return { record, subscription, ...(covariates.length ? { conditioning: { schema: CONDITIONING_SCHEMA, covariates } } : {}) };
}

export async function validateConditioning(state: RoomState, store: RoomStore, run: ForecastRun) {
  if (!run.subscription) {
    if (run.conditioning) throw new Error('Conditioned run lacks its experiment contract');
    return;
  }
  // Reconstruct the declared cutoff's acquisitions from the signed version prefix;
  // receiver acquisition clocks after import do not rewrite the issuer's decision.
  const historical = { ...state, acquisitions: state.versions.filter(version => version.payload.publishedAt <= run.snapshot.cutoff)
    .map(version => ({ versionHash: version.recordHash, committedAt: version.payload.publishedAt, receiver: '', via: 'file' as const })) };
  const expected = await bindExperiment(historical, store, run.snapshot, run.subscription.experimentHash);
  if (expected.record.payload.model !== run.model || canonicalize(expected.subscription) !== canonicalize(run.subscription) ||
      canonicalize(expected.conditioning ?? null) !== canonicalize(run.conditioning ?? null)) throw new Error('Typed input bindings differ from the frozen experiment');
}
