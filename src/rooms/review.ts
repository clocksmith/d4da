import { canonicalize, signRecord, verifyRecord, type SignedRecord } from '../lib/signed-record';
import { allowed, authorityAt, currentPolicy, requireAllowed } from './policy';
import { readVersionRows, RoomService, utcNow } from './room';
import type { RoomStore } from './store';
import { REVIEW_SCHEMA, requireInstant, type ForecastReview, type RoomState } from './types';
import { firstRetainedOutcomes, prospectiveOutcome } from './outcomes';

export function forecastScore(actual: number, point: number, quantiles: number[], levels: number[]) {
  if (![actual, point, ...quantiles].every(Number.isFinite) || quantiles.length !== levels.length) throw new Error('Invalid score inputs');
  const pinball = quantiles.reduce((sum, value, i) => { const error = actual - value;
    return sum + Math.max(levels[i] * error, (levels[i] - 1) * error); }, 0) / levels.length;
  return { actual, mae: Math.abs(actual - point), pinball,
    covered: actual >= quantiles[0] && actual <= quantiles.at(-1)!, intervalWidth: quantiles.at(-1)! - quantiles[0] };
}

export async function validateReview(state: RoomState, record: SignedRecord<ForecastReview>, store?: RoomStore): Promise<void> {
  const review = record.payload;
  if (!await verifyRecord(record, REVIEW_SCHEMA) || review.roomId !== state.room.payload.id) throw new Error('Invalid review signature');
  requireInstant(review.reviewedAt); requireInstant(review.expiresAt);
  const policyIndex = state.policies.findIndex(p => p.recordHash === review.policyHash);
  if (policyIndex < 0 || !allowed(authorityAt(state, Date.parse(review.reviewedAt), review.policyHash), record.issuer, 'review', Date.parse(review.reviewedAt)) ||
      review.expiresAt <= review.reviewedAt || review.reason.length < 1 || review.reason.length > 4096 ||
      !['admitted', 'rejected', 'disputed', 'revoked'].includes(review.decision) ||
      !['prospective', 'retrospective'].includes(review.evaluation) || typeof review.outcomeRuleConfirmed !== 'boolean' ||
      (review.decision === 'admitted' && !review.outcomeRuleConfirmed)) throw new Error('Review authority or admission contract rejected');
  const result = state.results.find(r => r.recordHash === review.resultHash);
  const run = state.runs.find(r => r.recordHash === result?.payload.runHash);
  const version = state.versions.find(v => v.recordHash === review.outcomeVersion);
  if (!result || !run || !version || result.payload.completedAt > review.reviewedAt || version.payload.publishedAt > review.reviewedAt ||
      review.scope.streamId !== run.payload.snapshot.streamId || review.scope.modelHash !== run.payload.modelHash ||
      review.scope.executor !== result.payload.executor || review.scope.horizon < 1 || review.scope.horizon > run.payload.horizon ||
      version.payload.descriptor.id !== review.scope.streamId || version.payload.descriptor.kind !== 'observation' ||
      version.payload.descriptor.unit !== run.payload.snapshot.unit) throw new Error('Review does not bind its result, outcome, scope and time');
  if (review.supersedes !== null) {
    const previous = state.reviews.find(r => r.recordHash === review.supersedes);
    if (!previous || previous.payload.resultHash !== review.resultHash || previous.payload.scope.horizon !== review.scope.horizon ||
        previous.payload.reviewedAt > review.reviewedAt || state.reviews.some(r => r.recordHash !== record.recordHash && r.payload.supersedes === review.supersedes)) {
      throw new Error('Conflicting or missing review correction chain');
    }
  } else if (state.reviews.some(r => r.recordHash !== record.recordHash && r.payload.resultHash === review.resultHash &&
    r.payload.scope.horizon === review.scope.horizon && r.payload.supersedes === null)) throw new Error('Review requires an explicit correction');
  if (review.decision === 'revoked' && review.supersedes === null) throw new Error('Revocation must name the reviewed record');
  if (store) {
    const row = (await readVersionRows(version, store)).find(r => r.id === review.outcomeRevision);
    const index = review.scope.horizon - 1;
    if (!row || row.value === null || row.eventTime !== result.payload.output.timestamps[index]) throw new Error('Wrong outcome revision/period');
    if (review.decision === 'admitted') {
      const original = (await firstRetainedOutcomes(state, store, review.scope.streamId, review.reviewedAt)).get(row.eventTime);
      if (!original || original.versionHash !== version.recordHash || original.row.id !== row.id) {
        throw new Error('Admission must use the first retained outcome; a later revision cannot replace the scoring rule');
      }
    }
    const score = forecastScore(Number(row.value), result.payload.output.point[index], result.payload.output.quantiles[index], run.payload.quantiles);
    if (canonicalize(score) !== canonicalize({ actual: review.actual, mae: review.mae, pinball: review.pinball,
      covered: review.covered, intervalWidth: review.intervalWidth })) throw new Error('Review metrics do not follow from its retained outcome');
    if (review.evaluation === 'prospective' && !prospectiveOutcome({ row, versionHash: version.recordHash,
      publishedAt: version.payload.publishedAt }, result.payload.completedAt, run.payload.snapshot.cutoff)) {
      throw new Error('Outcome was available before the claimed prospective result');
    }
  }
}

/** Admission is an explicit reviewer action, never a side effect of receiving a result. */
export async function reviewForecast(service: RoomService, roomId: string, resultHash: string, outcomeVersion: string,
  outcomeRevision: string, options: { decision: ForecastReview['decision']; reason: string;
    outcomeRuleConfirmed: boolean; supersedes?: string; evaluation: ForecastReview['evaluation'] }) {
  return service.mutate(roomId, async state => {
    requireAllowed(state, service.identity.keyId, 'review');
    const result = state.results.find(r => r.recordHash === resultHash);
    const run = state.runs.find(r => r.recordHash === result?.payload.runHash);
    const version = state.versions.find(v => v.recordHash === outcomeVersion);
    if (!result || !run || !version) throw new Error('Missing review dependencies');
    const row = (await readVersionRows(version, service.store)).find(r => r.id === outcomeRevision);
    const index = result.payload.output.timestamps.indexOf(row?.eventTime ?? '');
    if (!row || row.value === null || index < 0) throw new Error('No eligible outcome for this forecast');
    const score = forecastScore(Number(row.value), result.payload.output.point[index], result.payload.output.quantiles[index], run.payload.quantiles);
    const record = await signRecord(REVIEW_SCHEMA, { roomId, policyHash: currentPolicy(state).recordHash, resultHash,
      outcomeVersion, outcomeRevision, ...score, decision: options.decision, reason: options.reason,
      scope: { streamId: run.payload.snapshot.streamId, modelHash: run.payload.modelHash, horizon: index + 1, executor: result.payload.executor },
      reviewedAt: utcNow(), expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(), supersedes: options.supersedes ?? null,
      outcomeRuleConfirmed: options.outcomeRuleConfirmed, evaluation: options.evaluation } satisfies ForecastReview, service.identity);
    await validateReview(state, record, service.store);
    state.reviews.push(record);
    state.outbox.push({ id: crypto.randomUUID(), kind: 'review', hash: record.recordHash });
    return record;
  });
}

export function admittedReviews(state: RoomState, cutoff = utcNow()): SignedRecord<ForecastReview>[] {
  const history = state.reviews.filter(r => r.payload.reviewedAt < cutoff);
  const superseded = new Set(history.map(r => r.payload.supersedes).filter(Boolean));
  return history.filter(r => !superseded.has(r.recordHash) && r.payload.decision === 'admitted' && r.payload.expiresAt > cutoff &&
    allowed(authorityAt(state, Date.parse(cutoff)), r.issuer, 'review', Date.parse(cutoff)));
}
