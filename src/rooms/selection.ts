import { canonicalize, digestRecord } from '../lib/signed-record';
import { authorityAt, currentPolicy } from './policy';
import { admittedReviews } from './review';
import { firstRetainedOutcomes, prospectiveOutcome, type RetainedOutcome } from './outcomes';
import { freezeAvailability, withDeclaredAvailability } from './availability';
import type { RoomStore } from './store';
import type { ForecastRun, InputSnapshot, ModelId, ModelSelection, RoomState, SelectionPolicy } from './types';

type Sample = { key: string; origin: string; period: string; outcomeRevision: string; error: number; hashes: string[]; context: number[] };

function distance(left: number[], right: number[]): number {
  const normalize = (values: number[]) => {
    const tail = values.slice(-8), mean = tail.reduce((sum, v) => sum + v, 0) / tail.length;
    const scale = Math.sqrt(tail.reduce((sum, v) => sum + (v - mean) ** 2, 0) / tail.length) || 1;
    return tail.map(v => (v - mean) / scale);
  };
  const a = normalize(left), b = normalize(right);
  return a.length === 8 && b.length === 8 ? a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0) / 8 : Infinity;
}

/** Derive from admitted original records each time; never cache an independent reputation ledger. */
export async function selectForecastModel(state: RoomState, store: RoomStore, input: InputSnapshot,
  candidates: { model: ModelId; modelHash: string }[], policy: SelectionPolicy): Promise<ModelSelection> {
  if (!['fixed', 'rolling', 'admitted', 'analog'].includes(policy.mode) || !Number.isInteger(policy.window) ||
      policy.window < 4 || policy.window > 128 || !['prospective', 'retrospective'].includes(policy.evaluation) ||
      candidates.length < 1 || candidates.length > 4 || new Set(candidates.map(c => c.model)).size !== candidates.length) {
    throw new Error('Invalid model selection policy/candidate set');
  }
  const cutoff = input.cutoff;
  // A reproducible bounded history is preferable to silently truncating a comparison.
  if (state.runs.length > 4096 || state.results.length > 8192 || state.reviews.length > 16384) {
    throw new Error('Selection history exceeds its declared evaluation budget');
  }
  const policyHash = currentPolicy(state).recordHash;
  const availability = freezeAvailability(state, cutoff);
  const availableVersions = new Set(availability.map(a => a.versionHash));
  const availableRecords = { runs: state.runs.filter(r => r.payload.issuedAt < cutoff).map(r => r.recordHash).sort(),
    results: state.results.filter(r => r.payload.completedAt < cutoff).map(r => r.recordHash).sort(),
    reviews: state.reviews.filter(r => r.payload.reviewedAt < cutoff).map(r => r.recordHash).sort() };
  const byModel = new Map(candidates.map(candidate => [candidate.model, new Map<string, Sample>()]));
  const candidateHashes = new Set(candidates.map(candidate => candidate.modelHash));
  const reviews = new Map(admittedReviews(state, cutoff).filter(review => review.payload.evaluation === policy.evaluation &&
    review.payload.outcomeRuleConfirmed && availableVersions.has(review.payload.outcomeVersion))
    .map(review => [review.payload.resultHash + ':' + review.payload.scope.horizon, review]));
  // Rolling selection sees available outcomes without the review mechanism. Its
  // window, candidate set and paired-case requirement match the admitted selector.
  const outcomes = policy.mode === 'rolling' ? await firstRetainedOutcomes(state, store, input.streamId, cutoff, availableVersions) : new Map<string, RetainedOutcome>();
  const runs = new Map(state.runs.map(run => [run.recordHash, run]));
  if (policy.mode !== 'fixed') for (const result of [...state.results].sort((a, b) => a.recordHash.localeCompare(b.recordHash))) {
    const run = runs.get(result.payload.runHash);
    if (!run || run.payload.snapshot.streamId !== input.streamId || run.payload.snapshot.unit !== input.unit ||
        run.payload.snapshot.cutoff >= cutoff || result.payload.completedAt >= cutoff || !candidateHashes.has(run.payload.modelHash)) continue;
    const samples = byModel.get(run.payload.model);
    if (!samples) continue;
    for (let lead = 0; lead < run.payload.horizon; lead++) {
      const period = result.payload.output.timestamps[lead];
      if (period >= cutoff) continue;
      const review = reviews.get(result.recordHash + ':' + (lead + 1));
      const outcome = outcomes.get(period);
      let error: number, hashes: string[];
      if (policy.mode === 'rolling') {
        if (!outcome || (policy.evaluation === 'prospective' && !prospectiveOutcome(outcome, result.payload.completedAt, run.payload.snapshot.cutoff))) continue;
        error = Math.abs(Number(outcome.row.value) - result.payload.output.point[lead]);
        hashes = [run.recordHash, result.recordHash, outcome.versionHash, outcome.row.id];
      } else {
        if (!review) continue;
        error = review.payload.mae;
        hashes = [run.recordHash, result.recordHash, review.recordHash, review.payload.outcomeVersion, review.payload.outcomeRevision];
      }
      // Replicas/local reproduction cannot multiply a scored information set.
      const key = run.payload.snapshotHash + ':' + period + ':' + (lead + 1);
      if (!samples.has(key)) samples.set(key, { key, period, origin: run.payload.snapshot.timestamps.at(-1)!,
        outcomeRevision: policy.mode === 'rolling' ? outcome!.row.id : review!.payload.outcomeRevision,
        error, hashes, context: run.payload.snapshot.values });
    }
  }
  const first = byModel.get(candidates[0].model)!;
  let cases = [...first.values()].filter(sample => candidates.every(candidate =>
    byModel.get(candidate.model)!.get(sample.key)?.outcomeRevision === sample.outcomeRevision));
  cases.sort((a, b) => policy.mode === 'analog'
    ? distance(a.context, input.values) - distance(b.context, input.values) || b.period.localeCompare(a.period) || a.key.localeCompare(b.key)
    : b.period.localeCompare(a.period) || a.key.localeCompare(b.key));
  // One forecast origin per outcome period. Overlapping horizons do not inflate sample size.
  const periods = new Set<string>();
  cases = cases.filter(sample => { if (periods.has(sample.period)) return false; periods.add(sample.period); return true; }).slice(0, policy.window);
  const enough = cases.length >= 4;
  const scored = candidates.map(candidate => ({ ...candidate, score: enough ? cases.reduce((sum, sample) =>
    sum + byModel.get(candidate.model)!.get(sample.key)!.error, 0) / cases.length : null, samples: cases.length }));
  const chosen = enough ? [...scored].sort((a, b) => a.score! - b.score! || candidates.findIndex(c => c.model === a.model) - candidates.findIndex(c => c.model === b.model))[0].model : candidates[0].model;
  const payload = { schema: 'd4da.model-selection/v1' as const, policy, cutoff, policyHash, candidates: scored,
    chosen, cases: cases.map(sample => sample.key), historyHashes: [...new Set(cases.flatMap(sample =>
      candidates.flatMap(candidate => byModel.get(candidate.model)!.get(sample.key)!.hashes)))].sort(),
    availability, availableRecords,
    reason: policy.mode === 'fixed' ? 'Pinned no-history choice' : enough ? 'Lowest paired-window MAE; ties follow the pinned candidate order'
      : 'Fewer than four comparable completed periods; pinned no-history choice' };
  return { ...payload, decisionHash: await digestRecord(payload) };
}

export async function validateSelection(state: RoomState, store: RoomStore, run: ForecastRun) {
  if (!run.selection) return;
  const declared = run.selection.availableRecords;
  const historical = withDeclaredAvailability({ ...state, ...authorityAt(state, Date.parse(run.issuedAt), run.selection.policyHash) },
    run.selection.availability, run.snapshot.cutoff);
  for (const field of ['runs', 'results', 'reviews'] as const) {
    if (!Array.isArray(declared[field]) || new Set(declared[field]).size !== declared[field].length ||
        declared[field].some(hash => !state[field].some(record => record.recordHash === hash))) throw new Error('Missing frozen selection history closure');
    Object.assign(historical, { [field]: state[field].filter(record => declared[field].includes(record.recordHash)) });
  }
  const expected = await selectForecastModel(historical, store, run.snapshot,
    run.selection.candidates.map(({ model, modelHash }) => ({ model, modelHash })), run.selection.policy);
  if (canonicalize(expected) !== canonicalize(run.selection) || expected.chosen !== run.model ||
      expected.candidates.find(candidate => candidate.model === run.model)?.modelHash !== run.modelHash) {
    throw new Error('Model selection does not follow from its retained cutoff and evidence');
  }
}
