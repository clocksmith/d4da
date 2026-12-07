import { allowed } from '../../rooms/policy';
import { reviewForecast } from '../../rooms/review';
import type { RoomService } from '../../rooms/room';
import type { ForecastReview, RoomState } from '../../rooms/types';

export interface ReviewOutcome {
  readonly version: string;
  readonly revision: string;
  readonly time: string;
  readonly value: string;
  readonly publishedAt: string;
}

export interface ForecastOption {
  readonly hash: string;
  readonly label: string;
}

export interface SubmitReviewParams {
  readonly service: RoomService;
  readonly roomId: string;
  readonly resultHash: string;
  readonly outcomeVersion: string;
  readonly outcomeRevision: string;
  readonly decision: ForecastReview['decision'];
  readonly reason: string;
  readonly outcomeRuleConfirmed: boolean;
  readonly evaluation: ForecastReview['evaluation'];
  readonly supersedes?: string;
}

export function reviewSessionKey(roomId: string, accountKeyId: string): string {
  return `${roomId}:${accountKeyId}`;
}

export function selectForecastOptions(room: RoomState): ForecastOption[] {
  return room.results.map(result => {
    const model = room.runs.find(run => run.recordHash === result.payload.runHash)?.payload.model ?? '';
    const date = result.payload.output.timestamps[0]?.slice(0, 10) ?? '';
    return {
      hash: result.recordHash,
      label: `${model} · ${date} · issued ${result.payload.completedAt}`,
    };
  });
}

export function findTargetStream(room: RoomState, resultHash: string): string | undefined {
  const result = room.results.find(item => item.recordHash === resultHash);
  if (!result) return undefined;
  return room.runs.find(run => run.recordHash === result.payload.runHash)?.payload.snapshot.streamId;
}

export function selectOutcomeOptions(
  room: RoomState,
  resultHash: string,
  outcomes: readonly ReviewOutcome[],
): ReviewOutcome[] {
  const result = room.results.find(item => item.recordHash === resultHash);
  return result ? outcomes.filter(row => result.payload.output.timestamps.includes(row.time)) : [];
}

export function formatOutcomeLabel(outcome: ReviewOutcome): string {
  return `${outcome.time.slice(0, 10)} · ${outcome.value} · retained ${outcome.publishedAt}`;
}

export function findSupersededReview(room: RoomState, resultHash: string, lead: number): string | undefined {
  return room.reviews
    .filter(review => review.payload.resultHash === resultHash && review.payload.scope.horizon === lead)
    .at(-1)?.recordHash;
}

export function canSaveReview(params: {
  readonly room: RoomState;
  readonly accountKeyId: string;
  readonly busy: boolean;
  readonly submitting: boolean;
  readonly outcomeId: string;
  readonly decision: ForecastReview['decision'];
  readonly confirmed: boolean;
}): boolean {
  const { room, accountKeyId, busy, submitting, outcomeId, decision, confirmed } = params;
  return !busy && !submitting && allowed(room, accountKeyId, 'review') && outcomeId !== '' && (decision !== 'admitted' || confirmed);
}

export function createLatestGuard() {
  let current = 0;
  return {
    next(): number {
      current += 1;
      return current;
    },
    isCurrent(token: number): boolean {
      return token === current;
    },
    invalidate(): void {
      current += 1;
    },
  };
}

export async function submitDefaultReview(params: SubmitReviewParams): Promise<void> {
  await reviewForecast(
    params.service,
    params.roomId,
    params.resultHash,
    params.outcomeVersion,
    params.outcomeRevision,
    {
      decision: params.decision,
      reason: params.reason,
      outcomeRuleConfirmed: params.outcomeRuleConfirmed,
      evaluation: params.evaluation,
      supersedes: params.supersedes,
    },
  );
}
