import { canonicalize, digestRecord } from '../lib/signed-record';
import { authorityAt, currentPolicy } from './policy';
import { admittedReviews } from './review';
import { readVersionRows } from './room';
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
  const policyHash = currentPolicy(authorityAt(state, Date.parse(cutoff))).recordHash;
  const byModel = new Map(candidates.map(candidate => [candidate.model, new Map<string, Sample>()]));
  const candidateHashes = new Set(candidates.map(candidate => candidate.modelHash));
  const reviews = admittedReviews(state, cutoff).filter(review => review.payload.evaluation === policy.evaluation && review.payload.outcomeRuleConfirmed);
  // Rolling selection sees available outcomes without the review mechanism. Its
  // window, candidate set and paired-case requirement match the admitted selector.
  const outcomes = new Map<string, { value: number; hash: string; publishedAt: string; revision: string }>();
  if (policy.mode === 'rolling') for (const version of state.versions) {
    if (version.payload.descriptor.id !== input.streamId || version.payload.descriptor.kind !== 'observation' || version.payload.publishedAt >= cutoff) continue;
    for (const row of await readVersionRows(version, store)) {
      if (row.eventTime >= cutoff || row.value === null || outcomes.has(row.eventTime)) continue;
      outcomes.set(row.eventTime, { value: Number(row.value), hash: version.recordHash, revision: row.id, publishedAt: version.payload.publishedAt });
    }
  }
  if (policy.mode !== 'fixed') for (const result of [...state.results].sort((a, b) => a.recordHash.localeCompare(b.recordHash))) {
    const run = state.runs.find(run => run.recordHash === result.payload.runHash);
    if (!run || run.payload.snapshot.streamId !== input.streamId || run.payload.snapshot.unit !== input.unit ||
        run.payload.snapshot.cutoff >= cutoff || result.payload.completedAt >= cutoff || !candidateHashes.has(run.payload.modelHash)) continue;
    const samples = byModel.get(run.payload.model);
    if (!samples) continue;
    for (let lead = 0; lead < run.payload.horizon; lead++) {
      const period = result.payload.output.timestamps[lead];
      if (period >= cutoff) continue;
      const review = reviews.find(review => review.payload.resultHash === result.recordHash && review.payload.scope.horizon === lead + 1);
      const outcome = outcomes.get(period);
      let error: number, hashes: string[];
      if (policy.mode === 'rolling') {
        if (!outcome || (policy.evaluation === 'prospective' && result.payload.completedAt >= outcome.publishedAt)) continue;
        error = Math.abs(outcome.value - result.payload.output.point[lead]);
        hashes = [run.recordHash, result.recordHash, outcome.hash, outcome.revision];
      } else {
        if (!review) continue;
        error = review.payload.mae;
        hashes = [run.recordHash, result.recordHash, review.recordHash, review.payload.outcomeVersion, review.payload.outcomeRevision];
      }
      // Replicas/local reproduction cannot multiply a scored information set.
      const key = run.payload.snapshotHash + ':' + period + ':' + (lead + 1);
      if (!samples.has(key)) samples.set(key, { key, period, origin: run.payload.snapshot.timestamps.at(-1)!,
        outcomeRevision: policy.mode === 'rolling' ? outcome!.revision : review!.payload.outcomeRevision,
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
    reason: policy.mode === 'fixed' ? 'Pinned no-history choice' : enough ? 'Lowest paired-window MAE; ties follow the pinned candidate order'
      : 'Fewer than four comparable completed periods; pinned no-history choice' };
  return { ...payload, decisionHash: await digestRecord(payload) };
}

export async function validateSelection(state: RoomState, store: RoomStore, run: ForecastRun) {
  if (!run.selection) return;
  const expected = await selectForecastModel(state, store, run.snapshot,
    run.selection.candidates.map(({ model, modelHash }) => ({ model, modelHash })), run.selection.policy);
  if (canonicalize(expected) !== canonicalize(run.selection) || expected.chosen !== run.model ||
      expected.candidates.find(candidate => candidate.model === run.model)?.modelHash !== run.modelHash) {
    throw new Error('Model selection does not follow from its retained cutoff and evidence');
  }
}
