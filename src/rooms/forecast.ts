import { canonicalize, digestRecord, signRecord, verifyRecord, type SignedRecord } from '../lib/signed-record';
import { currentPolicy, requireAllowed, rightsAllow } from './policy';
import { RoomService, snapshot, utcNow } from './room';
import { bindExperiment, conditionedModelHash, CONDITIONING_SCHEMA } from './experiments';
import { requireExecutionInputs } from './execution-inputs';
import { RUN_SCHEMA, RESULT_SCHEMA, REVIEW_SCHEMA, requireHash, requireInstant, type ExecutionCosts,
  type ForecastOutput, type ForecastResult, type ForecastRun, type ModelId, type RoomState } from './types';

export const RUNNER_VERSION = 'd4da.forecast-runner/v1';
export const QUANTILES = [0.1, 0.5, 0.9];

export interface ForecastExecutor {
  modelHash(model: ModelId): Promise<string>;
  execute(run: ForecastRun, signal?: AbortSignal, binding?: { assignmentHash: string }): Promise<{ output: ForecastOutput; backend: string; costs: ExecutionCosts; modelReceipt?: Record<string, unknown> }>;
}

function quantile(values: number[], q: number): number {
  const ordered = [...values].sort((a, b) => a - b);
  const position = (ordered.length - 1) * q;
  const low = Math.floor(position);
  return ordered[low] + (ordered[Math.ceil(position)] - ordered[low]) * (position - low);
}

function solve(a: number[][], b: number[]): number[] {
  const matrix = a.map((row, i) => [...row, b[i]]);
  for (let column = 0; column < b.length; column++) {
    let pivot = column;
    for (let i = column + 1; i < b.length; i++) if (Math.abs(matrix[i][column]) > Math.abs(matrix[pivot][column])) pivot = i;
    [matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]];
    const divisor = matrix[column][column];
    if (Math.abs(divisor) < 1e-12) throw new Error('Baseline regression is singular');
    for (let j = column; j <= b.length; j++) matrix[column][j] /= divisor;
    for (let i = 0; i < b.length; i++) if (i !== column) {
      const factor = matrix[i][column];
      for (let j = column; j <= b.length; j++) matrix[i][j] -= factor * matrix[column][j];
    }
  }
  return matrix.map(row => row[b.length]);
}

export function baselineForecast(run: ForecastRun): ForecastOutput {
  if (!['last-value', 'seasonal-naive', 'seasonal-regression'].includes(run.model)) throw new Error('The requested model is not a statistical baseline');
  const values = [...run.snapshot.values];
  if (values.length < 8) throw new Error('At least eight eligible observations are required');
  const predicted: number[] = [];
  let residuals: number[] = [];
  if (run.model === 'seasonal-regression') {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const scale = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) || 1;
    const normalized = values.map(v => (v - mean) / scale);
    const covariates = (run.conditioning?.covariates ?? []).map(covariate => {
      const mean = covariate.history.values.reduce((sum, value) => sum + value, 0) / values.length;
      const scale = Math.sqrt(covariate.history.values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) || 1;
      return [...covariate.history.values, ...covariate.values].map(value => (value - mean) / scale);
    });
    const features = (i: number, previous: number) => [1, i / values.length, previous,
      Math.sin(2 * Math.PI * i / run.season), Math.cos(2 * Math.PI * i / run.season),
      Math.sin(4 * Math.PI * i / run.season), Math.cos(4 * Math.PI * i / run.season), ...covariates.map(values => values[i])];
    const width = 7 + covariates.length;
    const a = Array.from({ length: width }, (_, i) => Array.from({ length: width }, (_, j) => i === j ? 0.1 : 0));
    const b = new Array<number>(width).fill(0);
    for (let i = 1; i < normalized.length; i++) {
      const f = features(i, normalized[i - 1]);
      for (let j = 0; j < width; j++) {
        b[j] += f[j] * normalized[i];
        for (let k = 0; k < width; k++) a[j][k] += f[j] * f[k];
      }
    }
    const weights = solve(a, b);
    const predict = (i: number, previous: number) => features(i, previous).reduce((sum, f, j) => sum + f * weights[j], 0);
    residuals = normalized.slice(1).map((v, i) => (v - predict(i + 1, normalized[i])) * scale);
    for (let h = 0; h < run.horizon; h++) {
      const y = predict(values.length + h, normalized.at(-1)!);
      normalized.push(y);
      predicted.push(y * scale + mean);
    }
  } else {
    const lag = run.model === 'seasonal-naive' ? run.season : 1;
    if (values.length <= lag) throw new Error('Insufficient history for the seasonal baseline');
    residuals = values.slice(lag).map((v, i) => v - values[i]);
    for (let h = 0; h < run.horizon; h++) {
      const y = values[values.length - lag];
      predicted.push(y);
      values.push(y);
    }
  }
  const outputs = predicted.map((prediction, h) => run.quantiles.map(q => prediction + quantile(residuals, q) * Math.sqrt(h + 1)));
  const last = Date.parse(run.snapshot.timestamps.at(-1)!);
  return { timestamps: predicted.map((_, h) => new Date(last + (h + 1) * run.stepMs).toISOString()),
    point: outputs.map(q => q[run.quantiles.indexOf(0.5)]), quantiles: outputs };
}

export function validateOutput(run: ForecastRun, output: ForecastOutput): void {
  if (!output || !Array.isArray(output.point) || output.point.length !== run.horizon ||
      !Array.isArray(output.timestamps) || output.timestamps.length !== run.horizon ||
      !Array.isArray(output.quantiles) || output.quantiles.length !== run.horizon) throw new Error('Wrong forecast shape');
  const last = Date.parse(run.snapshot.timestamps.at(-1)!);
  for (let h = 0; h < run.horizon; h++) {
    requireInstant(output.timestamps[h]);
    if (Date.parse(output.timestamps[h]) !== last + (h + 1) * run.stepMs || !Number.isFinite(output.point[h])) throw new Error('Invalid forecast period/value');
    const q = output.quantiles[h];
    if (!Array.isArray(q) || q.length !== run.quantiles.length || q.some((v, i) => !Number.isFinite(v) || (i > 0 && v < q[i - 1]))) {
      throw new Error('Invalid or crossed quantiles');
    }
    if (q[run.quantiles.indexOf(0.5)] !== output.point[h]) throw new Error('Point forecast must be the median');
  }
}

export async function validateRun(run: ForecastRun): Promise<void> {
  requireInstant(run.issuedAt);
  requireInstant(run.snapshot.cutoff);
  requireHash(run.modelHash);
  if (run.conditioning) {
    if (run.model !== 'seasonal-regression' || run.conditioning.schema !== CONDITIONING_SCHEMA || !run.subscription ||
        !Array.isArray(run.conditioning.covariates) || run.conditioning.covariates.length < 1 || run.conditioning.covariates.length > 4) {
      throw new Error('This runner does not accept the declared conditioning inputs');
    }
    for (const covariate of run.conditioning.covariates) if (!['forecast', 'scenario'].includes(covariate.futureKind) ||
      canonicalize(covariate.history.timestamps) !== canonicalize(run.snapshot.timestamps) ||
      covariate.history.values.length !== run.snapshot.values.length || covariate.history.values.some(value => !Number.isFinite(value)) ||
      covariate.timestamps.length !== run.horizon || covariate.values.length !== run.horizon || covariate.values.some(value => !Number.isFinite(value)) ||
      covariate.timestamps.some((time, h) => Date.parse(time) !== Date.parse(run.snapshot.timestamps.at(-1)!) + (h + 1) * run.stepMs)) {
      throw new Error('Invalid frozen covariate calendar or values');
    }
  }
  if (run.selection) {
    const { decisionHash, ...decision } = run.selection;
    if (decision.schema !== 'd4da.model-selection/v1' || decisionHash !== await digestRecord(decision) ||
        decision.cutoff !== run.snapshot.cutoff || decision.chosen !== run.model) throw new Error('Invalid frozen selection identity');
  }
  if (run.snapshotHash !== await digestRecord(run.snapshot) || run.snapshot.cutoff > run.issuedAt ||
      run.runnerVersion !== RUNNER_VERSION || !['last-value', 'seasonal-naive', 'seasonal-regression', 'chronos-bolt-tiny'].includes(run.model) ||
      !Number.isInteger(run.horizon) || run.horizon < 1 || run.horizon > 64 ||
      !Number.isSafeInteger(run.stepMs) || run.stepMs <= 0 || !Number.isInteger(run.season) || run.season < 1 || run.season > 2048 ||
      canonicalize(run.quantiles) !== canonicalize(QUANTILES) || run.snapshot.values.length < 8 || run.snapshot.values.length > 100000 ||
      run.snapshot.timestamps.length !== run.snapshot.values.length || run.snapshot.revisionIds.length !== run.snapshot.values.length ||
      run.snapshot.values.some(v => !Number.isFinite(v)) || run.scenario !== null) throw new Error('Invalid frozen forecast request');
  for (let i = 0; i < run.snapshot.timestamps.length; i++) {
    requireInstant(run.snapshot.timestamps[i]);
    if (run.snapshot.timestamps[i] > run.snapshot.cutoff || (i > 0 && Date.parse(run.snapshot.timestamps[i]) - Date.parse(run.snapshot.timestamps[i - 1]) !== run.stepMs)) {
      throw new Error('Input must use the declared regular calendar without future observations');
    }
  }
}

export interface ForecastOptions {
  experimentHash?: string;
  selection?: import('./types').SelectionPolicy;
  compareWith?: string;
  signal?: AbortSignal;
  cutoff?: string;
  cutoffMode?: 'room-observed' | 'source-vintage';
  updatePolicy?: 'manual' | 'release';
  prepare?: (model: ModelId, signal?: AbortSignal) => Promise<void>;
}

/** Freeze the information set once, before model preparation or execution. */
export async function prepareForecastRuns(service: RoomService, id: string, executor: ForecastExecutor, models: ModelId[],
  options: ForecastOptions = {}): Promise<SignedRecord<ForecastRun>[]> {
  if (!models.length || models.length > 4 || new Set(models).size !== models.length) throw new Error('Invalid comparison models');
  if (options.signal?.aborted) throw new Error('Forecast cancelled');
  return service.mutate(id, async state => {
    requireAllowed(state, service.identity.keyId, 'contribute');
    let target = state.room.payload.target;
    if (options.experimentHash) {
      const specification = state.experiments?.find(record => record.recordHash === options.experimentHash)?.payload;
      if (!specification) throw new Error('Missing experiment');
      const streamId = specification.targetStreamId ?? target.streamId;
      const descriptor = state.versions.find(version => version.payload.descriptor.id === streamId)?.payload.descriptor;
      if (!descriptor) throw new Error('Missing experiment target');
      target = { ...target, streamId, unit: descriptor.unit, stepMs: descriptor.stepMs ?? target.stepMs };
    }
    const versions = state.versions.filter(v => v.payload.descriptor.id === target.streamId);
    if (!versions.length || versions.some(v => !rightsAllow(v.payload.descriptor.rights, 'execute'))) throw new Error('Missing or unpermitted forecast inputs');
    if (versions.some(v => v.payload.descriptor.kind !== 'observation' || v.payload.descriptor.unit !== target.unit)) throw new Error('Target kind/unit mismatch');
    const input = await snapshot(state, service.store, target.streamId, options.cutoff ?? utcNow(), options.cutoffMode);
    const snapshotHash = await digestRecord(input);
    const experiment = options.experimentHash ? await bindExperiment(state, service.store, input, options.experimentHash) : undefined;
    if (experiment && (models.length !== 1 || models[0] !== experiment.record.payload.model || options.selection)) throw new Error('Experiment model contract differs from requested execution');
    if (experiment && state.runs.filter(run => run.payload.subscription?.experimentHash === options.experimentHash).length >= experiment.record.payload.maxBatches) {
      throw new Error('Persisted experiment execution budget reached');
    }
    if (experiment && state.runs.some(run => run.payload.subscription?.experimentHash === options.experimentHash &&
      canonicalize(run.payload.subscription?.inputHeads) === canonicalize(experiment.subscription.inputHeads))) {
      throw new Error('Experiment already has a frozen attempt for these inputs');
    }
    const records: SignedRecord<ForecastRun>[] = [];
    const candidates = await Promise.all(models.map(async model => ({ model, modelHash: await executor.modelHash(model) })));
    const selection = options.selection ? await (await import('./selection')).selectForecastModel(state, service.store, input, candidates, options.selection) : undefined;
    for (const model of selection ? [selection.chosen] : models) {
      const run: ForecastRun = { roomId: id, policyHash: currentPolicy(state).recordHash, issuedAt: utcNow(), snapshot: input,
        snapshotHash, model, modelHash: await executor.modelHash(model), runnerVersion: RUNNER_VERSION,
        horizon: target.horizon, stepMs: target.stepMs, season: target.season, quantiles: QUANTILES, scenario: null,
        updatePolicy: options.updatePolicy ?? 'manual', dependencies: input.versionHashes,
        ...(selection ? { selection } : {}),
        ...(experiment ? { subscription: experiment.subscription, ...(experiment.conditioning ? { conditioning: experiment.conditioning } : {}) } : {}) };
      if (run.conditioning) run.modelHash = await conditionedModelHash(run.modelHash);
      await validateRun(run);
      requireExecutionInputs(state, run);
      const signed = await signRecord(RUN_SCHEMA, run, service.identity);
      state.runs.push(signed); records.push(signed);
      state.outbox.push({ id: crypto.randomUUID(), kind: 'run', hash: signed.recordHash });
    }
    return records;
  }, { signal: options.signal });
}

export async function executeForecastRun(service: RoomService, record: SignedRecord<ForecastRun>, executor: ForecastExecutor,
  options: ForecastOptions = {}) {
  record = structuredClone(record);
  const id = record.payload.roomId;
  try {
    const state = await service.get(id);
    if (!await verifyRecord(record, RUN_SCHEMA, service.identity.keyId) || !state.runs.some(r => r.recordHash === record.recordHash)) {
      throw new Error('Only a retained, locally authorized run can execute');
    }
    requireAllowed(state, service.identity.keyId, 'contribute');
    if (options.signal?.aborted) throw new Error('Forecast cancelled');
    await options.prepare?.(record.payload.model, options.signal);
    options.signal?.throwIfAborted();
    const ready = await service.get(id);
    requireAllowed(ready, service.identity.keyId, 'contribute');
    requireExecutionInputs(ready, record.payload);
    const executed = await executor.execute(record.payload, options.signal);
    validateOutput(record.payload, executed.output);
    let comparison: ForecastResult['comparison'] = null;
    if (options.compareWith) {
      const reference = state.results.find(result => result.recordHash === options.compareWith);
      if (!reference || reference.payload.runHash !== record.recordHash) throw new Error('Comparison must use the same frozen run');
      let maxAbsoluteError = 0;
      for (let h = 0; h < record.payload.horizon; h++) for (let q = 0; q < record.payload.quantiles.length; q++) {
        const expected = reference.payload.output.quantiles[h][q];
        const error = Math.abs(executed.output.quantiles[h][q] - expected); maxAbsoluteError = Math.max(error, maxAbsoluteError);
        if (error > 0.002 + 0.0002 * Math.abs(expected)) throw new Error('Local reproduction differs from accepted peer quantiles');
      }
      comparison = { referenceHash: reference.recordHash, maxAbsoluteError };
    }
    if (options.signal?.aborted) throw new Error('Forecast cancelled');
    return await service.mutate(id, async state => {
      requireAllowed(state, service.identity.keyId, 'contribute');
      requireExecutionInputs(state, record.payload);
      const result = await signRecord(RESULT_SCHEMA, { roomId: id, policyHash: currentPolicy(state).recordHash,
        runHash: record.recordHash, attemptId: crypto.randomUUID(),
        completedAt: utcNow(), executor: service.identity.keyId, execution: 'local', ...executed,
        acceptance: 'accepted', comparison, poolday: null } satisfies ForecastResult, service.identity);
      state.results.push(result);
      state.outbox.push({ id: crypto.randomUUID(), kind: 'result', hash: result.recordHash });
      return result;
    }, { signal: options.signal });
  } catch (error) {
    await service.recordFailure(id, 'forecast', error, record.recordHash);
    throw error;
  }
}

export async function issueForecast(service: RoomService, id: string, executor: ForecastExecutor, model: ModelId,
  options: ForecastOptions = {}) {
  const [record] = await prepareForecastRuns(service, id, executor, [model], options);
  return executeForecastRun(service, record, executor, options);
}

export async function issueComparison(service: RoomService, id: string, executor: ForecastExecutor, models: ModelId[],
  options: ForecastOptions = {}) {
  const records = await prepareForecastRuns(service, id, executor, models, options);
  const results: SignedRecord<ForecastResult>[] = [];
  const failures: { model: ModelId; runHash: string; reason: string }[] = [];
  for (const record of records) {
    try { results.push(await executeForecastRun(service, record, executor, options)); }
    catch (error) { failures.push({ model: record.payload.model, runHash: record.recordHash, reason: String(error) }); }
  }
  return { results, failures };
}

export async function validateForecastHistory(state: RoomState, store?: import('./store').RoomStore): Promise<void> {
  const { validateHistory } = await import('./forecast-history');
  await validateHistory(state, store);
}

export class BaselineExecutor implements ForecastExecutor {
  async modelHash(model: ModelId) {
    if (!['last-value', 'seasonal-naive', 'seasonal-regression'].includes(model)) throw new Error('Model requires its qualified runner');
    return digestRecord({ model, runner: RUNNER_VERSION, ridge: 0.1, interval: 'empirical-residual-sqrt-horizon/v1' });
  }
  async execute(run: ForecastRun, signal?: AbortSignal) {
    await validateRun(run);
    const baseHash = await this.modelHash(run.model);
    if ((run.conditioning ? await conditionedModelHash(baseHash) : baseHash) !== run.modelHash) throw new Error('Baseline implementation identity mismatch');
    if (signal?.aborted) throw new Error('Forecast cancelled');
    const start = performance.now();
    const output = baselineForecast(run);
    validateOutput(run, output);
    return { output, backend: 'javascript-reference', costs: { durationMs: performance.now() - start,
      preparationMs: 0, inputBytes: new TextEncoder().encode(canonicalize(run.snapshot)).length, modelBytes: 0,
      outputBytes: new TextEncoder().encode(canonicalize(output)).length, retries: 0, replicas: 1,
      verificationMs: 0, relayBytes: 0, energyJoules: null } };
  }
}
