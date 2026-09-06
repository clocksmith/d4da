import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { startRun, finishRun } from './run-evidence.mjs';
import { createSigningIdentity, digestBytes, digestRecord } from '../src/lib/signed-record';
import { RoomService, readVersionRows, utcNow } from '../src/rooms/room';
import { MemoryRoomStore } from '../src/rooms/store';
import { BaselineExecutor, issueComparison } from '../src/rooms/forecast';
import { forecastScore, reviewForecast } from '../src/rooms/review';
import { EIA_DESCRIPTOR, createEiaRoom } from '../src/rooms/eia';
import fixture from '../src/rooms/eia-fixture.json';
import type { ModelId, ModelSelection, ObservationRevision, SelectionPolicy } from '../src/rooms/types';

const models: ModelId[] = ['last-value', 'seasonal-naive', 'seasonal-regression'];
const modes: SelectionPolicy['mode'][] = ['fixed', 'rolling', 'admitted', 'analog'];
const plan = { schema: 'd4da.history-evaluation/v1', fixtureHash: fixture.hash, sourceArtifactHash: fixture.sourceArtifactHash,
  warmupPeriods: 16, heldOutPeriods: 52, window: 12, models, modes, horizon: 1, season: 52,
  evaluation: 'retrospective', clock: 'Actual local execution/acquisition times; no simulated historical release instants',
  sample: 'Last 68 complete observations from the pinned revised EIA fixture, in order; first 16 warm the selectors',
  information: 'Only each prefix enters RoomStore and each issued model snapshot. Every selector sees the same candidate set and completed outcomes.',
  review: 'Scripted confirmation of the first retained numeric edition in this revised fixture; not proof of the original EIA release edition',
  expiry: 'All reviewed history is created during this run; abort if its 30-day lease expires',
  budget: 'Three candidate forecasts and one actual selected execution per selector per origin. Count all seven executions, all reviews and selection overhead.',
  stop: 'Exactly 52 subsequent held-out periods after warmup, or stop invalid on the first protocol/oracle failure; no retries or retuning',
  advantageRule: 'At least 5% lower paired held-out MAE than both fixed and rolling, with no worse mean pinball loss; descriptive, no significance or general skill claim',
  network: 'No providers or network scheduler in this domain-selection experiment; capacity and provider-routing advantages remain untested' };
export async function qualifyHistory() {
const run = await startRun(process.cwd(), 'forecast-history', process.argv, plan);
await fs.writeFile(path.join(run.directory, 'plan.json'), JSON.stringify(plan, null, 2) + '\n', { flag: 'wx' });
const cases: { period: string; heldOut: boolean; scores: Record<string, ReturnType<typeof forecastScore>>;
  decisions: Record<string, ModelSelection>; costs: Record<string, number> }[] = [];
let outcome: Record<string, unknown> = { status: 'running' };
try {
  const bytes = await fs.readFile('public' + fixture.path);
  if (await digestBytes(bytes) !== plan.fixtureHash) throw new Error('Pinned fixture bytes changed');
  await fs.writeFile(path.join(run.directory, 'input.json'), bytes, { flag: 'wx' });
  const source: { rows: Omit<ObservationRevision, 'id' | 'supersedes'>[]; temporalLimit: string } = JSON.parse(bytes.toString());
  const initial = source.rows.length - plan.warmupPeriods - plan.heldOutPeriods;
  if (initial < plan.season * 2) throw new Error('Insufficient baseline context');
  const service = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
  const room = await createEiaRoom(service), id = room.room.payload.id;
  await service.publish(id, EIA_DESCRIPTOR, source.rows.slice(0, initial), { sourceReleaseLabel: source.temporalLimit });
  const executor = new BaselineExecutor();
  const started = performance.now();
  for (let index = initial; index < source.rows.length; index++) {
    await pause(2); // Strictly later cutoff than the preceding admitted record.
    const cutoff = utcNow(), before = await service.get(id), originStart = performance.now();
    const compared = await issueComparison(service, id, executor, models, { cutoff });
    if (compared.failures.length || compared.results.length !== models.length) throw new Error('Candidate execution failed');
    const selected = [], decisions: Record<string, ModelSelection> = {}, scores: Record<string, ReturnType<typeof forecastScore>> = {};
    const costs: Record<string, number> = { candidateExecutionMs: compared.results.reduce((sum, result) => sum + result.payload.costs.durationMs, 0),
      selectedExecutionMs: 0, selectionAndProtocolMs: 0, scriptedReviewMs: 0, modelExecutions: models.length + modes.length };
    for (const mode of modes) {
      const start = performance.now();
      const chosen = await issueComparison(service, id, executor, models, { cutoff, selection: { mode, window: plan.window, evaluation: 'retrospective' } });
      if (chosen.failures.length || chosen.results.length !== 1) throw new Error('Selector execution failed: ' + mode);
      const result = chosen.results[0], state = await service.get(id);
      const issued = state.runs.find(run => run.recordHash === result.payload.runHash)!;
      if (!issued.payload.selection) throw new Error('Selected execution lacks its retained decision');
      decisions[mode] = issued.payload.selection;
      if (issued.payload.selection.availableRecords.results.some(hash => !before.results.some(result => result.recordHash === hash))) {
        throw new Error('Current-origin output leaked into selection history');
      }
      costs.selectedExecutionMs += result.payload.costs.durationMs;
      costs.selectionAndProtocolMs += performance.now() - start - result.payload.costs.durationMs;
      selected.push({ mode, result, issued });
    }
    if (JSON.stringify(decisions.rolling.cases) !== JSON.stringify(decisions.admitted.cases) ||
      JSON.stringify(decisions.rolling.candidates) !== JSON.stringify(decisions.admitted.candidates)) throw new Error('Rolling/admitted controls have unequal paired eligibility or scoring');
    const next = source.rows[index];
    if (compared.results.some(result => result.payload.output.timestamps[0] !== next.eventTime)) throw new Error('Pinned source calendar has a gap');
    const published = await service.publish(id, EIA_DESCRIPTOR, [next], { sourceReleaseLabel: source.temporalLimit });
    if (!published) throw new Error('Outcome did not create its own retained version');
    const row = (await readVersionRows(published, service.store))[0];
    const reviewStart = performance.now();
    for (const result of compared.results) await reviewForecast(service, id, result.recordHash, published.recordHash, row.id, {
      decision: 'admitted', reason: 'First retained numeric edition in the pinned revised-history evaluation fixture; retrospective only.',
      outcomeRuleConfirmed: true, evaluation: 'retrospective' });
    costs.scriptedReviewMs = performance.now() - reviewStart;
    for (const { mode, result, issued } of selected) scores[mode] = forecastScore(Number(row.value), result.payload.output.point[0],
      result.payload.output.quantiles[0], issued.payload.quantiles);
    costs.totalOriginMs = performance.now() - originStart;
    const entry = { period: next.eventTime, heldOut: index >= initial + plan.warmupPeriods, scores, decisions, costs };
    cases.push(entry);
    await fs.appendFile(path.join(run.directory, 'cases.ndjson'), JSON.stringify(entry) + '\n');
    if (cases.length % 4 === 0) console.log(JSON.stringify({ completedOrigins: cases.length, totalOrigins: plan.warmupPeriods + plan.heldOutPeriods }));
    if (performance.now() - started >= 30 * 86400000) throw new Error('Review expiry invalidates the common eligible history');
  }
  const heldOut = cases.filter(entry => entry.heldOut);
  if (heldOut.length !== plan.heldOutPeriods) throw new Error('Held-out stopping rule was not met');
  const metrics = Object.fromEntries(modes.map(mode => [mode, { mae: heldOut.reduce((sum, item) => sum + item.scores[mode].mae, 0) / heldOut.length,
    pinball: heldOut.reduce((sum, item) => sum + item.scores[mode].pinball, 0) / heldOut.length,
    coverage: heldOut.filter(item => item.scores[mode].covered).length / heldOut.length,
    meanIntervalWidth: heldOut.reduce((sum, item) => sum + item.scores[mode].intervalWidth, 0) / heldOut.length }]));
  const advantage = Object.fromEntries(['admitted', 'analog'].map(mode => [mode, ['fixed', 'rolling'].every(control =>
    metrics[mode].mae <= metrics[control].mae * 0.95 && metrics[mode].pinball <= metrics[control].pinball)]));
  const portable = await service.export(id);
  await fs.writeFile(path.join(run.directory, 'room.d4da.json'), portable, { flag: 'wx' });
  const imported = await new RoomService(new MemoryRoomStore(), await createSigningIdentity()).import(portable);
  outcome = { status: 'passed', conclusion: 'Protocol, matched eligibility, held-out stopping rule and portable replay passed; advantages are reported separately.',
    metrics, advantage, periods: heldOut.length, totalElapsedMs: performance.now() - started,
    costs: Object.fromEntries(Object.keys(cases[0].costs).map(key => [key, cases.reduce((sum, item) => sum + item.costs[key], 0)])),
    unmeasured: ['Human review time', 'Energy', 'Independent retention', 'Provider scheduling and network costs'],
    topology: 'One local JavaScript baseline executor; no GPU model or peers in this experiment',
    roomHash: await digestBytes(new TextEncoder().encode(portable)), importedRuns: imported.runs.length,
    caseHash: await digestRecord(cases), limitation: source.temporalLimit };
} catch (error) {
  outcome = { status: 'failed', failure: String(error instanceof Error ? error.stack : error), completedOrigins: cases.length };
  process.exitCode = 1;
} finally {
  await finishRun(run, outcome);
  console.log(JSON.stringify({ directory: run.directory, ...outcome }));
}
}
