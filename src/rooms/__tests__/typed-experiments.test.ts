import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalize, createSigningIdentity, digestRecord, signRecord } from '../../lib/signed-record';
import { createExperiment, validateExperiments } from '../experiments';
import { BaselineExecutor, executeForecastRun, issueForecast, prepareForecastRuns, validateForecastHistory } from '../forecast';
import { currentPolicy } from '../policy';
import { RoomService, readVersionRows, snapshot } from '../room';
import { MemoryRoomStore } from '../store';
import { availableStreamHead, futureValues, publishForecastStream, publishScenario } from '../typed-streams';
import { RoomUpdates } from '../updates';
import { buildHead, authorizedBytes, mergePeerRoom } from '../peer-inventory';
import type { ForecastExperiment, RoomBundle } from '../types';
import { roomFixture } from './fixture';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const tomorrow = '2026-09-01T00:00:00.000Z';
const config = (name: string): Omit<ForecastExperiment, 'roomId' | 'createdAt' | 'policyHash'> => ({ name,
  outputStreamId: 'forecast:' + name, model: 'seasonal-regression', covariates: [], coalesceMs: 0, maxBatches: 2, maxCascadeDepth: 4 });
async function until(predicate: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 400; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw new Error('Subscription did not reach its asserted durable state');
}
async function conditioned() {
  const f = await roomFixture();
  const driver = { ...f.descriptor, id: 'observed:driver', name: 'Driver' };
  await f.service.publish(f.id, driver, f.rows.map((row, i) => ({ ...row, value: String([2, 7, 1, 9, 4, 6, 3][i % 7]) })));
  await f.service.publish(f.id, f.descriptor, f.rows.map((row, i) => ({ ...row, value: String(3 * [2, 7, 1, 9, 4, 6, 3][i % 7] + i * .1) })));
  await publishScenario(f.service, f.id, 'scenario:driver', 'Driver rises to 50', [tomorrow], ['50'], driver.unit, driver.id);
  const experiment = await createExperiment(f.service, f.id, { ...config('conditional'), covariates: [
    { historyStreamId: driver.id, futureStreamId: 'scenario:driver', kind: 'scenario' }] });
  return { ...f, driver, experiment };
}

describe('typed streams through real room contracts', () => {
  it('uses the declared future input numerically and preserves exact conditioning through export/import', async () => {
    const f = await conditioned();
    const baseline = await issueForecast(f.service, f.id, new BaselineExecutor(), 'seasonal-regression');
    const result = await issueForecast(f.service, f.id, new BaselineExecutor(), 'seasonal-regression', { experimentHash: f.experiment.recordHash });
    expect(Math.abs(result.payload.output.point[0] - baseline.payload.output.point[0])).toBeGreaterThan(20);
    const state = await f.service.get(f.id);
    expect(state.runs.at(-1)?.payload.conditioning?.covariates[0].values).toEqual([50]);
    expect(state.runs.at(-1)?.payload.modelHash).not.toBe(state.runs[0].payload.modelHash);
    await validateForecastHistory(state, f.store);
    const imported = await new RoomService(new MemoryRoomStore(), await createSigningIdentity()).import(await f.service.export(f.id));
    expect(imported.runs.at(-1)?.payload).toEqual(state.runs.at(-1)?.payload);
  });

  it('rejects conditioning for the univariate Doppler Pack and mismatched historical variables', async () => {
    const f = await conditioned();
    await expect(createExperiment(f.service, f.id, { ...config('wrong-pack'), model: 'chronos-bolt-tiny',
      covariates: f.experiment.payload.covariates })).rejects.toThrow(/runner/);
    const wrong = await createExperiment(f.service, f.id, { ...config('wrong-variable'), covariates: [
      { historyStreamId: f.descriptor.id, futureStreamId: 'scenario:driver', kind: 'scenario' }] });
    await expect(issueForecast(f.service, f.id, new BaselineExecutor(), 'seasonal-regression', { experimentHash: wrong.recordHash })).rejects.toThrow(/another historical variable/);
    expect((await f.service.get(f.id)).runs).toHaveLength(0);
  });

  it('retains full forecast uncertainty and rejects a forged point projection at acceptance', async () => {
    const f = await roomFixture();
    const result = await issueForecast(f.service, f.id, new BaselineExecutor(), 'last-value');
    const version = await publishForecastStream(f.service, f.id, result.recordHash, 'forecast:saved', 'Saved');
    expect(version?.payload.lineage).toMatchObject({ kind: 'forecast', resultHash: result.recordHash, quantileLevels: [.1, .5, .9] });
    expect((await readVersionRows(version!, f.store))[0].quality).toBe('estimated');
    expect((await f.service.get(f.id)).results[0].payload.output.quantiles).toEqual(result.payload.output.quantiles);
    await expect(f.service.publish(f.id, version!.payload.descriptor, [{ eventTime: tomorrow, value: '999', quality: 'estimated',
      sourceRelease: result.payload.completedAt, releasePrecision: 'instant' }], { lineage: version!.payload.lineage })).rejects.toThrow(/bytes differ/);
    expect((await f.service.get(f.id)).versions).toHaveLength(2);
    const same = await publishForecastStream(f.service, f.id, result.recordHash, 'forecast:saved', 'Saved');
    expect(same?.recordHash).toBe(version?.recordHash);
  });

  it.each(['room-observed', 'source-vintage'] as const)('freezes covariate prefixes under later revisions in %s mode', async cutoffMode => {
    const f = await conditioned();
    await issueForecast(f.service, f.id, new BaselineExecutor(), 'seasonal-regression', { experimentHash: f.experiment.recordHash, cutoffMode });
    const frozen = (await f.service.get(f.id)).runs[0].payload;
    vi.setSystemTime(new Date('2026-09-02T12:00:00.000Z'));
    await f.service.publish(f.id, f.driver, [{ ...f.rows[0], value: '9999' }]);
    await validateForecastHistory(await f.service.get(f.id), f.store);
    expect((await f.service.get(f.id)).runs[0].payload).toEqual(frozen);
  });

  it('binds execution permission at issue, after preparation, and result acceptance', async () => {
    const f = await roomFixture();
    const expiresAt = '2026-09-01T12:01:00.000Z';
    await f.service.publish(f.id, { ...f.descriptor, rights: { ...f.descriptor.rights, expiresAt } }, [{ ...f.rows[0], value: '2' }]);
    const result = await issueForecast(f.service, f.id, new BaselineExecutor(), 'last-value');
    const state = await f.service.get(f.id);
    vi.setSystemTime(new Date('2026-09-01T12:02:00.000Z'));
    await validateForecastHistory(state, f.store);
    await expect(executeForecastRun(f.service, state.runs[0], new BaselineExecutor())).rejects.toThrow(/execution permission/);
    expect((await f.service.get(f.id)).results[0].recordHash).toBe(result.recordHash);
  });

  it('rejects signed imported runs over shareable but non-executable inputs', async () => {
    const f = await roomFixture();
    const [original] = await prepareForecastRuns(f.service, f.id, new BaselineExecutor(), ['last-value']);
    const state = await f.service.get(f.id);
    const version = state.versions[0];
    state.versions[0] = await signRecord(version.schema, { ...version.payload, descriptor: { ...version.payload.descriptor,
      rights: { ...version.payload.descriptor.rights, execute: false } } }, f.service.identity);
    const input = { ...original.payload.snapshot, versionHashes: [state.versions[0].recordHash] };
    state.runs[0] = await signRecord(original.schema, { ...original.payload, snapshot: input, snapshotHash: await digestRecord(input),
      dependencies: input.versionHashes }, f.service.identity);
    await expect(validateForecastHistory(state, f.store)).rejects.toThrow(/execution permission/);
  });

  it('preserves scenario and forecast origins across two forks made by different owners', async () => {
    const f = await conditioned();
    const result = await issueForecast(f.service, f.id, new BaselineExecutor(), 'seasonal-regression', { experimentHash: f.experiment.recordHash });
    await publishForecastStream(f.service, f.id, result.recordHash, 'forecast:parent', 'Parent result');
    await f.service.setPolicy(f.id, { ...currentPolicy(await f.service.get(f.id)).payload, visibility: 'public', publicRead: true, publicServe: true });
    const second = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    await second.import(await f.service.export(f.id));
    const fork = await second.fork(f.id);
    await second.setPolicy(fork.room.payload.id, { ...currentPolicy(fork).payload, visibility: 'public', publicRead: true, publicServe: true });
    const third = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    await third.import(await second.export(fork.room.payload.id));
    const last = await third.fork(fork.room.payload.id);
    const exportText = await third.export(last.room.payload.id);
    const imported = await new RoomService(new MemoryRoomStore(), await createSigningIdentity()).import(exportText);
    expect(imported.versions.some(version => version.payload.lineage?.kind === 'forecast')).toBe(true);
    expect(imported.versions.find(version => version.payload.lineage?.kind === 'scenario')?.payload.lineage).toMatchObject({ author: f.service.identity.keyId });
  });
});

describe('durable bounded subscriptions and source custody', () => {
  it('rejects cycles regardless of insertion order and bounds the longest path', async () => {
    const f = await roomFixture();
    await createExperiment(f.service, f.id, { ...config('a'), covariates: [{ historyStreamId: f.descriptor.id, futureStreamId: 'forecast:b', kind: 'forecast' }] });
    await expect(createExperiment(f.service, f.id, { ...config('b'), covariates: [{ historyStreamId: f.descriptor.id, futureStreamId: 'forecast:a', kind: 'forecast' }] })).rejects.toThrow(/cycle/);
    const state = await f.service.get(f.id); state.experiments = [];
    for (let i = 0; i < 9; i++) state.experiments.push(await signRecord('d4da.forecast-experiment/v1', { ...config(String(i)),
      roomId: f.id, createdAt: new Date().toISOString(), policyHash: currentPolicy(state).recordHash,
      covariates: i ? [{ historyStreamId: f.descriptor.id, futureStreamId: 'forecast:' + (i - 1), kind: 'forecast' as const }] : [],
    }, f.service.identity));
    await expect(validateExperiments(state)).rejects.toThrow(/depth budget/);
  });

  it('recovers result publication without repeated execution and retains its budget across restart', async () => {
    const f = await roomFixture();
    const experiment = await createExperiment(f.service, f.id, { ...config('recover'), model: 'last-value', maxBatches: 1 });
    await issueForecast(f.service, f.id, new BaselineExecutor(), 'last-value', { experimentHash: experiment.recordHash });
    const executor = new BaselineExecutor(); const executed = vi.spyOn(executor, 'execute');
    const updates = new RoomUpdates(f.service, f.id, executor, ['last-value'], { ...experiment.payload, experimentHash: experiment.recordHash });
    try {
      await updates.start();
      await until(async () => (await f.service.get(f.id)).versions.some(version => version.payload.descriptor.id === experiment.payload.outputStreamId));
      expect(executed).not.toHaveBeenCalled();
      vi.setSystemTime(new Date('2026-09-02T12:00:00.000Z'));
      await f.service.publish(f.id, f.descriptor, [{ ...f.rows[0], value: '20' }]);
      await until(() => updates.status.phase === 'limit');
      expect((await f.service.get(f.id)).runs).toHaveLength(1);
    } finally { updates.stop(); }
  });

  it('serializes competing subscriptions so a frozen input set is attempted once', async () => {
    const f = await roomFixture();
    const experiment = await createExperiment(f.service, f.id, config('one'));
    const attempts = await Promise.allSettled([0, 1].map(() => prepareForecastRuns(f.service, f.id, new BaselineExecutor(), ['seasonal-regression'], { experimentHash: experiment.recordHash })));
    expect(attempts.filter(attempt => attempt.status === 'fulfilled')).toHaveLength(1);
    expect((await f.service.get(f.id)).runs).toHaveLength(1);
  });
  it('does not loop on a failed recovery publication, and permits an explicit restart', async () => {
    const f = await roomFixture();
    const experiment = await createExperiment(f.service, f.id, { ...config('failed-publication'), model: 'last-value', maxBatches: 1 });
    const executor = new BaselineExecutor();
    await issueForecast(f.service, f.id, executor, 'last-value', { experimentHash: experiment.recordHash });
    const executed = vi.spyOn(executor, 'execute');
    const publish = vi.spyOn(f.service, 'publish').mockRejectedValue(new Error('Persistent quota failure'));
    const start = () => new RoomUpdates(f.service, f.id, executor, ['last-value'], { ...experiment.payload, experimentHash: experiment.recordHash });
    const first = start(); await first.start();
    try {
      await until(() => first.status.phase === 'failed');
      await new Promise(resolve => setTimeout(resolve, 30));
      expect(publish).toHaveBeenCalledTimes(1); expect(executed).not.toHaveBeenCalled();
    } finally { first.stop(); }
    publish.mockRestore();
    const restarted = start(); await restarted.start();
    try {
      await until(async () => (await f.service.get(f.id)).versions.some(version => version.payload.descriptor.id === experiment.payload.outputStreamId));
      expect(executed).not.toHaveBeenCalled(); expect((await f.service.get(f.id)).runs).toHaveLength(1);
    } finally { restarted.stop(); }
  });
  it('publishes private covariate forecasts locally with the earliest input expiry', async () => {
    const f = await roomFixture();
    const expiry = '2026-09-02T12:00:00.000Z';
    const driver = { ...f.descriptor, id: 'private:driver', rights: { ...f.descriptor.rights, share: false, expiresAt: expiry } };
    await f.service.publish(f.id, driver, f.rows);
    await publishScenario(f.service, f.id, 'scenario:private', 'Local scenario', [tomorrow], ['50'], driver.unit, driver.id);
    const experiment = await createExperiment(f.service, f.id, { ...config('private'), covariates: [
      { historyStreamId: driver.id, futureStreamId: 'scenario:private', kind: 'scenario' }] });
    const result = await issueForecast(f.service, f.id, new BaselineExecutor(), 'seasonal-regression', { experimentHash: experiment.recordHash });
    const published = await publishForecastStream(f.service, f.id, result.recordHash, experiment.payload.outputStreamId, 'Private projection');
    expect(published!.payload.descriptor.rights).toMatchObject({ share: false, execute: true, derivatives: true, expiresAt: expiry });
    await validateForecastHistory(await f.service.get(f.id), f.store);
    await expect(f.service.export(f.id)).rejects.toThrow('redistribution permission');
    await expect(f.service.export(f.id, 'metadata-only')).rejects.toThrow('redistribution permission');
  });
  it('retains a delayed old result without moving the consumable forecast head backward', async () => {
    const f = await roomFixture(), executor = new BaselineExecutor();
    const [oldRun] = await prepareForecastRuns(f.service, f.id, executor, ['last-value']);
    vi.setSystemTime(new Date('2026-09-02T12:00:00.000Z'));
    await f.service.publish(f.id, f.descriptor, [{ eventTime: tomorrow, value: '20', quality: 'reported', sourceRelease: null, releasePrecision: 'unknown' }]);
    const current = await issueForecast(f.service, f.id, executor, 'last-value');
    const head = await publishForecastStream(f.service, f.id, current.recordHash, 'forecast:delayed', 'Delayed evidence');
    const delayed = await executeForecastRun(f.service, oldRun, executor);
    await publishForecastStream(f.service, f.id, delayed.recordHash, 'forecast:delayed', 'Delayed evidence');
    const state = await f.service.get(f.id), cutoff = new Date().toISOString();
    expect((await availableStreamHead(state, f.store, 'forecast:delayed', cutoff))?.recordHash).toBe(head!.recordHash);
    expect((await futureValues(state, f.store, 'forecast:delayed', 'forecast', cutoff, current.payload.output.timestamps)).values).toEqual(current.payload.output.point);
    expect(state.results).toHaveLength(2);
    const importer = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const imported = await importer.import(await f.service.export(f.id));
    expect((await availableStreamHead(imported, importer.store, 'forecast:delayed', cutoff))?.recordHash).toBe(head!.recordHash);
  });

  it('retains unchanged raw source responses in peer inventories and successive portable copies', async () => {
    const f = await roomFixture();
    const raw = new TextEncoder().encode('{"response":"second edition, unchanged values"}');
    await f.service.publish(f.id, f.descriptor, f.rows, { sourceArtifact: raw, sourceReleaseLabel: 'second edition' });
    await f.service.setPolicy(f.id, { ...currentPolicy(await f.service.get(f.id)).payload, visibility: 'public', publicRead: true, publicServe: true });
    const state = await f.service.get(f.id);
    const hash = state.acquisitions.find(a => a.sourceArtifactHash)!.sourceArtifactHash!;
    const head = await buildHead(f.service, f.id);
    expect(head.sources.some(source => source.hash === hash)).toBe(true);
    expect(await authorizedBytes(f.service, state, head, hash)).toEqual(raw);
    const second = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    vi.setSystemTime(new Date('2026-09-02T12:00:00.000Z'));
    const imported = await second.import(await f.service.export(f.id));
    expect(imported.acquisitions.find(a => a.sourceArtifactHash)?.sourceAcquisition?.receiver).toBe(f.service.identity.keyId);
    await expect(snapshot(imported, second.store, f.descriptor.id, '2026-09-01T13:00:00.000Z')).rejects.toThrow(/No eligible/);
    const portable: RoomBundle = JSON.parse(await second.export(f.id));
    expect(portable.artifacts.some(artifact => artifact.hash === hash)).toBe(true);
    const merged = await mergePeerRoom(second, state);
    expect(merged.acquisitions.filter(a => a.sourceArtifactHash)).toHaveLength(1);
  });
});
