import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canSaveReview,
  createLatestGuard,
  findSupersededReview,
  findTargetStream,
  formatOutcomeLabel,
  reviewSessionKey,
  selectForecastOptions,
  selectOutcomeOptions,
  type ReviewOutcome,
} from '../room-review-model';
import type { RoomState } from '../../../rooms/types';

// The room policy below is valid from 2026-10-01 to 2026-12-31, so the tests run on a date inside it.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-15T00:00:00.000Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

function makeRoom(accountKeyId = 'key-a'): RoomState {
  const createdAt = '2026-10-01T00:00:00.000Z';
  const expiresAt = '2026-12-31T00:00:00.000Z';
  return {
    room: {
      schema: 'd4da.room/v1',
      recordHash: 'room-hash-1',
      issuer: accountKeyId,
      publicKey: 'pk',
      signatureDomain: 'd4da.record/v1',
      signature: 'sig',
      payload: {
        id: 'room-1',
        title: 'Review Trial Room',
        question: 'Forecast check',
        owner: accountKeyId,
        createdAt,
        forkOf: null,
        target: { streamId: 'stream-1', unit: 'MW', horizon: 2, stepMs: 86400000, season: 7, outcomeRule: 'first-published' },
      },
    },
    policies: [{
      schema: 'd4da.room-policy/v1',
      recordHash: 'pol-1',
      issuer: accountKeyId,
      publicKey: 'pk',
      signatureDomain: 'd4da.record/v1',
      signature: 'sig',
      payload: {
        roomId: 'room-1',
        epoch: 1,
        previous: null,
        visibility: 'local',
        members: [{ keyId: accountKeyId, actions: ['read', 'contribute', 'review'] }],
        publicRead: false,
        publicServe: false,
        allowJobs: false,
        createdAt,
        expiresAt,
        maxArtifactBytes: 1024 * 1024,
        maxJobMs: 10000,
      },
    }],
    versions: [],
    acquisitions: [],
    runs: [{
      schema: 'd4da.forecast-run/v1',
      recordHash: 'run-1',
      issuer: accountKeyId,
      publicKey: 'pk',
      signatureDomain: 'd4da.record/v1',
      signature: 'sig',
      payload: {
        roomId: 'room-1',
        policyHash: 'pol-1',
        issuedAt: createdAt,
        snapshot: {
          streamId: 'stream-1',
          versionHashes: ['v1'],
          revisionIds: ['r1'],
          timestamps: ['2026-10-01T00:00:00.000Z'],
          values: [10],
          cutoff: createdAt,
          cutoffMode: 'room-observed',
          unit: 'MW',
          conversion: 'decimal-to-float64/v1',
          excluded: [],
        },
        snapshotHash: 'snap-1',
        model: 'seasonal-naive',
        modelHash: 'mh-1',
        runnerVersion: '1',
        horizon: 2,
        stepMs: 86400000,
        season: 7,
        quantiles: [0.1, 0.9],
        scenario: null,
        updatePolicy: 'manual',
        dependencies: [],
      },
    }],
    results: [{
      schema: 'd4da.forecast-result/v1',
      recordHash: 'res-1',
      issuer: accountKeyId,
      publicKey: 'pk',
      signatureDomain: 'd4da.record/v1',
      signature: 'sig',
      payload: {
        roomId: 'room-1',
        runHash: 'run-1',
        attemptId: 'att-1',
        completedAt: '2026-10-02T00:00:00.000Z',
        executor: 'local',
        execution: 'local',
        backend: 'cpu',
        output: {
          timestamps: ['2026-10-03T00:00:00.000Z', '2026-10-04T00:00:00.000Z'],
          point: [11, 12],
          quantiles: [[9, 13], [10, 14]],
        },
        costs: {
          durationMs: 10,
          preparationMs: 1,
          inputBytes: 10,
          modelBytes: 10,
          outputBytes: 10,
          retries: 0,
          replicas: 1,
          verificationMs: 1,
          relayBytes: null,
          energyJoules: null,
        },
        acceptance: 'accepted',
        comparison: null,
        poolday: null,
      },
    }],
    reviews: [{
      schema: 'd4da.forecast-review/v1',
      recordHash: 'rev-1',
      issuer: accountKeyId,
      publicKey: 'pk',
      signatureDomain: 'd4da.record/v1',
      signature: 'sig',
      payload: {
        roomId: 'room-1',
        policyHash: 'pol-1',
        resultHash: 'res-1',
        outcomeVersion: 'v1',
        outcomeRevision: 'out-1',
        actual: 11,
        mae: 0.25,
        pinball: 0.1,
        covered: true,
        intervalWidth: 4,
        decision: 'admitted',
        reason: 'initial check',
        scope: { streamId: 'stream-1', modelHash: 'mh-1', horizon: 1, executor: 'local' },
        reviewedAt: '2026-10-05T00:00:00.000Z',
        expiresAt,
        supersedes: null,
        outcomeRuleConfirmed: true,
        evaluation: 'retrospective',
      },
    }],
    failures: [],
    outbox: [],
  };
}

describe('room-review-model', () => {
  it('builds session keys, forecast options, and filtered outcome options', () => {
    const room = makeRoom('acct-a');
    expect(reviewSessionKey('room-1', 'acct-a')).toBe('room-1:acct-a');
    expect(selectForecastOptions(room)).toEqual([
      { hash: 'res-1', label: 'seasonal-naive · 2026-10-03 · issued 2026-10-02T00:00:00.000Z' },
    ]);
    expect(findTargetStream(room, 'res-1')).toBe('stream-1');
    expect(findTargetStream(room, 'missing')).toBeUndefined();

    const outcomes: ReviewOutcome[] = [
      { version: 'v1', revision: 'o1', time: '2026-10-03T00:00:00.000Z', value: '11.2', publishedAt: '2026-10-03T01:00:00.000Z' },
      { version: 'v1', revision: 'o2', time: '2026-10-09T00:00:00.000Z', value: '99.0', publishedAt: '2026-10-09T01:00:00.000Z' },
    ];
    expect(selectOutcomeOptions(room, 'res-1', outcomes).map(o => o.revision)).toEqual(['o1']);
    expect(formatOutcomeLabel(outcomes[0])).toBe('2026-10-03 · 11.2 · retained 2026-10-03T01:00:00.000Z');
    expect(findSupersededReview(room, 'res-1', 1)).toBe('rev-1');
    expect(findSupersededReview(room, 'res-1', 2)).toBeUndefined();
  });

  it('enforces save gating and latest-read invalidation', () => {
    const room = makeRoom('acct-a');
    expect(canSaveReview({ room, accountKeyId: 'acct-a', busy: false, submitting: false, outcomeId: 'o1', decision: 'admitted', confirmed: false })).toBe(false);
    expect(canSaveReview({ room, accountKeyId: 'acct-a', busy: false, submitting: false, outcomeId: 'o1', decision: 'admitted', confirmed: true })).toBe(true);
    expect(canSaveReview({ room, accountKeyId: 'acct-a', busy: false, submitting: false, outcomeId: 'o1', decision: 'rejected', confirmed: false })).toBe(true);
    expect(canSaveReview({ room, accountKeyId: 'acct-a', busy: false, submitting: true, outcomeId: 'o1', decision: 'admitted', confirmed: true })).toBe(false);
    expect(canSaveReview({ room, accountKeyId: 'acct-other', busy: false, submitting: false, outcomeId: 'o1', decision: 'admitted', confirmed: true })).toBe(false);

    vi.setSystemTime(Date.parse('2026-12-31T00:00:00.000Z'));
    expect(canSaveReview({ room, accountKeyId: 'acct-a', busy: false, submitting: false, outcomeId: 'o1', decision: 'admitted', confirmed: true })).toBe(false);

    const guard = createLatestGuard();
    const first = guard.next();
    expect(guard.isCurrent(first)).toBe(true);
    const second = guard.next();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
    guard.invalidate();
    expect(guard.isCurrent(second)).toBe(false);
  });
});
