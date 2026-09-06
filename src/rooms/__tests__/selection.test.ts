import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSigningIdentity } from '../../lib/signed-record';
import { issueComparison, BaselineExecutor, executeForecastRun, validateForecastHistory } from '../forecast';
import { reviewForecast } from '../review';
import { selectForecastModel } from '../selection';
import { readVersionRows, RoomService, snapshot, utcNow } from '../room';
import { MemoryRoomStore } from '../store';
import { firstRetainedOutcomes, prospectiveOutcome } from '../outcomes';
import type { ModelId } from '../types';
import { roomFixture } from './fixture';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const models: ModelId[] = ['last-value', 'seasonal-naive', 'seasonal-regression'];
const baseline = new BaselineExecutor();
async function scoredHistory() {
  const f = await roomFixture();
  for (let index = 0; index < 6; index++) {
    const compared = await issueComparison(f.service, f.id, baseline, models);
    vi.setSystemTime(Date.now() + 86400000);
    const version = await f.service.publish(f.id, f.descriptor, [{ eventTime: compared.results[0].payload.output.timestamps[0],
      value: String(15 + index), quality: 'reported', sourceRelease: utcNow(), releasePrecision: 'instant' }]);
    const row = (await readVersionRows(version!, f.store))[0];
    for (const result of compared.results) await reviewForecast(f.service, f.id, result.recordHash, version!.recordHash, row.id, {
      decision: 'admitted', reason: 'Controlled original edition', outcomeRuleConfirmed: true, evaluation: 'retrospective' });
    vi.setSystemTime(Date.now() + 1000);
  }
  const candidates = await Promise.all(models.map(async model => ({ model, modelHash: await baseline.modelHash(model) })));
  return { ...f, candidates };
}

describe('selection derived from exact admitted history', () => {
  it('compares the same paired outcomes with no-history, rolling, admitted and analog controls', async () => {
    const f = await scoredHistory();
    const state = await f.service.get(f.id);
    const input = await snapshot(state, f.store, f.descriptor.id, utcNow());
    const fixed = await selectForecastModel(state, f.store, input, f.candidates, { mode: 'fixed', window: 6, evaluation: 'retrospective' });
    const rolling = await selectForecastModel(state, f.store, input, f.candidates, { mode: 'rolling', window: 6, evaluation: 'retrospective' });
    const admitted = await selectForecastModel(state, f.store, input, f.candidates, { mode: 'admitted', window: 6, evaluation: 'retrospective' });
    const analog = await selectForecastModel(state, f.store, input, f.candidates, { mode: 'analog', window: 6, evaluation: 'retrospective' });
    expect(fixed.chosen).toBe('last-value'); expect(fixed.cases).toHaveLength(0);
    expect(rolling.cases).toHaveLength(6);
    expect(rolling.cases).toEqual(admitted.cases);
    expect(rolling.candidates).toEqual(admitted.candidates);
    expect([...analog.cases].sort()).toEqual([...admitted.cases].sort());
    for (const candidate of admitted.candidates) {
      const reviews = state.reviews.filter(review => review.payload.scope.modelHash === candidate.modelHash);
      expect(candidate.score).toBeCloseTo(reviews.reduce((sum, review) => sum + review.payload.mae, 0) / 6, 12);
    }
    // This is a retrospective fixture, never a claimed prospective history advantage.
    const prospective = await selectForecastModel(state, f.store, input, f.candidates, { mode: 'admitted', window: 6, evaluation: 'prospective' });
    expect(prospective.cases).toHaveLength(0);
  });

  it('changes the next decision after revocation while old decisions survive sync and import', async () => {
    const f = await scoredHistory();
    const selected = await issueComparison(f.service, f.id, baseline, models, { selection: { mode: 'admitted', window: 6, evaluation: 'retrospective' } });
    expect(selected.results).toHaveLength(1);
    const previous = await f.service.get(f.id);
    const decision = previous.runs.at(-1)!.payload.selection!;
    const review = previous.reviews[0];
    vi.setSystemTime(Date.now() + 1000);
    await reviewForecast(f.service, f.id, review.payload.resultHash, review.payload.outcomeVersion, review.payload.outcomeRevision, {
      decision: 'revoked', reason: 'Withdraw this controlled admission', outcomeRuleConfirmed: true,
      evaluation: 'retrospective', supersedes: review.recordHash });
    vi.setSystemTime(Date.now() + 1000);
    const later = await f.service.get(f.id);
    const input = await snapshot(later, f.store, f.descriptor.id, utcNow());
    const next = await selectForecastModel(later, f.store, input, f.candidates, { mode: 'admitted', window: 6, evaluation: 'retrospective' });
    expect(next.cases).toHaveLength(5); expect(next.decisionHash).not.toBe(decision.decisionHash);
    await validateForecastHistory(later, f.store);
    const importer = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const imported = await importer.import(await f.service.export(f.id));
    expect(imported.runs.at(-1)!.payload.selection).toEqual(decision);
    await validateForecastHistory(imported, importer.store);
  });

  it('prevents replicas from inflating the number of scored periods', async () => {
    const f = await scoredHistory();
    const original = (await f.service.get(f.id)).runs[0];
    const duplicate = await executeForecastRun(f.service, original, baseline);
    const state = await f.service.get(f.id);
    const review = state.reviews[0];
    await reviewForecast(f.service, f.id, duplicate.recordHash, review.payload.outcomeVersion, review.payload.outcomeRevision, {
      decision: 'admitted', reason: 'Same completed case, repeated execution', outcomeRuleConfirmed: true, evaluation: 'retrospective' });
    vi.setSystemTime(Date.now() + 1000);
    const later = await f.service.get(f.id);
    const decision = await selectForecastModel(later, f.store, await snapshot(later, f.store, f.descriptor.id, utcNow()), f.candidates,
      { mode: 'admitted', window: 6, evaluation: 'retrospective' });
    expect(decision.cases).toHaveLength(6);
    expect(decision.candidates.every(candidate => candidate.samples === 6)).toBe(true);
  });

  it('rejects admission against a corrected edition even with a signed confirmation', async () => {
    const f = await scoredHistory();
    const state = await f.service.get(f.id), previous = state.reviews[0];
    const old = state.versions.find(version => version.recordHash === previous.payload.outcomeVersion)!;
    const row = (await readVersionRows(old, f.store))[0];
    const corrected = await f.service.publish(f.id, f.descriptor, [{ ...row, value: '999' }]);
    const revised = (await readVersionRows(corrected!, f.store))[0];
    await expect(reviewForecast(f.service, f.id, previous.payload.resultHash, corrected!.recordHash, revised.id, {
      decision: 'admitted', reason: 'A different edition would alter the apparent winner', outcomeRuleConfirmed: true,
      evaluation: 'retrospective', supersedes: previous.recordHash })).rejects.toThrow(/first retained outcome/);
  });

  it('does not call a late acquisition prospective when the source release preceded execution', () => {
    expect(prospectiveOutcome({ versionHash: 'unused', publishedAt: '2026-09-03T00:00:00.000Z', row: {
      id: 'unused', eventTime: '2026-09-02T00:00:00.000Z', value: '1', quality: 'reported', supersedes: null,
      sourceRelease: '2026-09-01T10:00:00.000Z', releasePrecision: 'instant' } }, '2026-09-01T12:00:00.000Z', '2026-09-01T00:00:00.000Z')).toBe(false);
  });
  it('does not use an end-of-day bound or unknown publication as proof of a prospective result', () => {
    const outcome = { versionHash: 'unused', publishedAt: '2026-09-04T00:00:00.000Z', row: {
      id: 'unused', eventTime: '2026-09-02T00:00:00.000Z', value: '1', quality: 'reported' as const, supersedes: null,
      sourceRelease: '2026-09-03T23:59:59.999Z', releasePrecision: 'day' as const } };
    expect(prospectiveOutcome(outcome, '2026-09-03T16:00:00.000Z', '2026-09-01T00:00:00.000Z')).toBe(false);
    expect(prospectiveOutcome(outcome, '2026-09-02T16:00:00.000Z', '2026-09-01T00:00:00.000Z')).toBe(true);
    const unknown = { ...outcome, row: { ...outcome.row, sourceRelease: null, releasePrecision: 'unknown' as const } };
    expect(prospectiveOutcome(unknown, '2026-09-02T16:00:00.000Z', '2026-09-01T00:00:00.000Z')).toBe(false);
    expect(prospectiveOutcome(unknown, '2026-09-01T16:00:00.000Z', '2026-09-01T00:00:00.000Z')).toBe(false);
  });
  it('scores the first numeric estimate after a missing placeholder, keeping later corrections separate', async () => {
    const f = await roomFixture();
    const eventTime = '2026-09-01T00:00:00.000Z';
    await f.service.publish(f.id, f.descriptor, [{ eventTime, value: null, quality: 'missing', sourceRelease: null, releasePrecision: 'unknown' }]);
    const first = await f.service.publish(f.id, f.descriptor, [{ eventTime, value: '20', quality: 'reported', sourceRelease: null, releasePrecision: 'unknown' }]);
    const later = await f.service.publish(f.id, f.descriptor, [{ eventTime, value: '30', quality: 'reported', sourceRelease: null, releasePrecision: 'unknown' }]);
    const state = await f.service.get(f.id);
    const outcome = (await firstRetainedOutcomes(state, f.store, f.descriptor.id, utcNow())).get(eventTime);
    expect(outcome?.versionHash).toBe(first!.recordHash); expect(outcome?.row.value).toBe('20');
    const onlyCorrection = await firstRetainedOutcomes(state, f.store, f.descriptor.id, utcNow(), new Set([later!.recordHash]));
    expect(onlyCorrection.has(eventTime)).toBe(false);
  });
});
