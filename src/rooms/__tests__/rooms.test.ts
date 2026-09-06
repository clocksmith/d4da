import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSigningIdentity, signRecord, verifyRecord, canonicalize, parseCanonical, digestBytes, digestRecord } from '../../lib/signed-record';
import { RoomService, readVersionRows, snapshot } from '../room';
import { MemoryRoomStore } from '../store';
import { currentPolicy } from '../policy';
import { issueForecast, issueComparison, prepareForecastRuns, executeForecastRun, BaselineExecutor, baselineForecast, validateForecastHistory } from '../forecast';
import { parseSeriesCsv, csvDescriptor } from '../csv';
import { reviewForecast, admittedReviews } from '../review';
import { DELIVERY_SCHEMA, validateCustodyRecord } from '../custody';
import type { RoomState } from '../types';

import { roomFixture as fixture } from './fixture';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('composed room contracts', () => {
  it('rejects non-text imported failures before persisting or rendering them', async () => {
    const { service, id } = await fixture();
    await service.recordFailure(id, 'forecast', new Error('Retained local failure'));
    const text = await service.export(id);
    const valid = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    expect((await valid.import(text)).failures[0].reason).toBe('Error: Retained local failure');
    for (const field of ['reason', 'operation', 'at', 'reference']) {
      const bundle = JSON.parse(text);
      bundle.state.failures[0][field] = { type: 'div', props: { children: 'not a failure string' } };
      const invalid = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
      await expect(invalid.import(canonicalize(bundle))).rejects.toThrow();
      expect(await invalid.store.list()).toEqual([]);
    }
  });
  it('rejects an outsider-signed local result through full portable import', async () => {
    const { service, id } = await fixture();
    await issueForecast(service, id, new BaselineExecutor(), 'last-value');
    const outsider = await createSigningIdentity();
    const bundle = JSON.parse(await service.export(id));
    const result = bundle.state.results[0];
    bundle.state.results[0] = await signRecord(result.schema, { ...result.payload, executor: outsider.keyId }, outsider);
    const importer = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    await expect(importer.import(canonicalize(bundle))).rejects.toThrow(/Unauthorized forecast result contributor/);
    expect(await importer.store.list()).toEqual([]);
  });

  it('does not admit a completed local computation cancelled while awaiting the room lock', async () => {
    const { service, id } = await fixture();
    const executor = new BaselineExecutor(), controller = new AbortController();
    const [run] = await prepareForecastRuns(service, id, executor, ['last-value']);
    let release!: () => void, reached!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const arrived = new Promise<void>(resolve => { reached = resolve; });
    const blocker = service.mutate(id, async () => { reached(); await held; });
    await arrived;
    let queued!: () => void;
    const waiting = new Promise<void>(resolve => { queued = resolve; });
    const mutate = service.mutate.bind(service);
    vi.spyOn(service, 'mutate').mockImplementation((roomId, action, options) => {
      const result = mutate(roomId, action, options); if (options?.signal === controller.signal) queued(); return result;
    });
    const attempt = executeForecastRun(service, run, executor, { signal: controller.signal });
    const rejection = expect(attempt).rejects.toThrow(/cancel/i);
    await waiting;
    controller.abort(new Error('Forecast cancelled while waiting for room lock')); release();
    await blocker; await rejection;
    const state = await service.get(id);
    expect(state.results).toEqual([]);
    expect(state.failures.at(-1)?.operation).toBe('forecast');
  });

  it('preserves results before revocation and rejects post-revocation use of an older grant', async () => {
    const { service, id, store } = await fixture();
    const contributor = new RoomService(store, await createSigningIdentity());
    const granted = await service.setPolicy(id, { ...currentPolicy(await service.get(id)).payload,
      members: [{ keyId: contributor.identity.keyId, actions: ['read', 'contribute'] }] });
    vi.setSystemTime(new Date('2026-09-01T12:01:00.000Z'));
    await issueForecast(contributor, id, new BaselineExecutor(), 'last-value');
    vi.setSystemTime(new Date('2026-09-01T12:02:00.000Z'));
    await service.setPolicy(id, { ...currentPolicy(await service.get(id)).payload, members: [] });
    const state = await service.get(id);
    await validateForecastHistory(state, store);
    state.results[0] = await signRecord(state.results[0].schema, { ...state.results[0].payload,
      policyHash: granted.recordHash, completedAt: '2026-09-01T12:03:00.000Z' }, contributor.identity);
    await expect(validateForecastHistory(state, store)).rejects.toThrow(/permission was not in force/);
  });

  it('applies the same historical revocation rule to signed custody receipts', async () => {
    const { service, id } = await fixture();
    const receiver = await createSigningIdentity();
    const publicPolicy = await service.setPolicy(id, { ...currentPolicy(await service.get(id)).payload,
      visibility: 'public', publicRead: true, publicServe: true });
    const payload = { roomId: id, policyHash: publicPolicy.recordHash, receiver: receiver.keyId,
      sender: service.identity.keyId, manifestHash: await digestRecord('fixture'), acceptedAt: '2026-09-01T12:01:00.000Z' };
    const receipt = await signRecord(DELIVERY_SCHEMA, payload, receiver);
    vi.setSystemTime(new Date('2026-09-01T12:02:00.000Z'));
    await service.setPolicy(id, { ...publicPolicy.payload, visibility: 'local', publicRead: false, publicServe: false });
    const state = await service.get(id);
    await validateCustodyRecord(state, receipt);
    const late = await signRecord(DELIVERY_SCHEMA, { ...payload, acceptedAt: '2026-09-01T12:03:00.000Z' }, receiver);
    await expect(validateCustodyRecord(state, late)).rejects.toThrow(/permission was not in force/);
  });

  it('rejects signed snapshots that select superseded rows or omit eligible observations', async () => {
    const { service, store, descriptor, id, rows } = await fixture();
    vi.setSystemTime(new Date('2026-09-02T12:00:00.000Z'));
    await service.publish(id, descriptor, [{ ...rows[0], value: '100' }]);
    await issueForecast(service, id, new BaselineExecutor(), 'last-value');
    const state = await service.get(id);
    const originalRow = (await readVersionRows(state.versions[0], store))[0];
    for (const omit of [false, true]) {
      const candidate = structuredClone(state); candidate.results = [];
      const run = candidate.runs[0].payload;
      if (omit) {
        run.snapshot.values.shift(); run.snapshot.timestamps.shift(); run.snapshot.revisionIds.shift();
      } else {
        run.snapshot.values[0] = Number(originalRow.value); run.snapshot.revisionIds[0] = originalRow.id;
      }
      run.snapshotHash = await digestRecord(run.snapshot);
      candidate.runs[0] = await signRecord(candidate.runs[0].schema, run, service.identity);
      await expect(validateForecastHistory(candidate, store)).rejects.toThrow(/selection/);
    }
  });
  it('signs exact data, rejects modified statements and ambiguous encodings', async () => {
    const identity = await createSigningIdentity();
    const record = await signRecord('test/v1', { value: '0.10000000000000000001' }, identity);
    expect(await verifyRecord(record, 'test/v1')).toBe(true);
    expect(await verifyRecord({ ...record, payload: { value: '0.1' } }, 'test/v1')).toBe(false);
    expect(() => parseCanonical('{"x":1,"x":1}')).toThrow();
    expect(() => canonicalize({ value: Infinity })).toThrow();
    expect(() => canonicalize('\ud800')).toThrow();
  });

  it('preserves cutoffs, correction lineage, retractions and exact decimals across export/fork/import', async () => {
    const { service, store, descriptor, id, rows } = await fixture();
    const cutoff = new Date().toISOString();
    const before = await snapshot(await service.get(id), store, descriptor.id, cutoff);
    vi.setSystemTime(new Date('2026-09-02T12:00:00.000Z'));
    await service.publish(id, descriptor, [{ ...rows[0], value: '0.10000000000000000001', sourceRelease: '2026-09-02T00:00:00.000Z', releasePrecision: 'instant' }]);
    await service.publish(id, descriptor, [{ ...rows[1], value: null, quality: 'retracted' }]);
    const current = await service.get(id);
    expect((await snapshot(current, store, descriptor.id, cutoff)).values).toEqual(before.values);
    const latest = await snapshot(current, store, descriptor.id, new Date().toISOString());
    expect(latest.values[0]).toBe(0.1); expect(latest.values).toHaveLength(13);
    const original = await readVersionRows(current.versions[0], store);
    const correction = await readVersionRows(current.versions[1], store);
    expect(correction[0].supersedes).toBe(original[0].id);
    expect(correction[0].value).toBe('0.10000000000000000001');
    const fork = await service.fork(id);
    const text = await service.export(fork.room.payload.id);
    const importer = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const imported = await importer.import(text);
    expect(imported.parentBundle).toBeDefined();
    expect((await readVersionRows(imported.versions[1], importer.store))[0].value).toBe('0.10000000000000000001');
    const malformed = JSON.parse(text); malformed.state.versions[0].payload.sequence = 9;
    await expect(new RoomService(new MemoryRoomStore(), await createSigningIdentity()).import(canonicalize(malformed))).rejects.toThrow();
  });

  it('freezes a run, validates real model outputs, and makes admission/revocation explicit', async () => {
    const { service, store, descriptor, id } = await fixture();
    const result = await issueForecast(service, id, new BaselineExecutor(), 'seasonal-naive');
    const frozen = await service.get(id);
    await validateForecastHistory(frozen, store);
    expect(() => baselineForecast({ ...frozen.runs[0].payload, model: 'chronos-bolt-tiny' })).toThrow(/not a statistical baseline/);
    vi.setSystemTime(new Date('2026-09-03T12:00:00.000Z'));
    const version = await service.publish(id, descriptor, [{ eventTime: result.payload.output.timestamps[0], value: '8', quality: 'reported',
      sourceRelease: '2026-09-03T11:00:00.000Z', releasePrecision: 'instant' }]);
    const row = (await readVersionRows(version!, store))[0];
    await expect(reviewForecast(service, id, result.recordHash, version!.recordHash, row.id, {
      decision: 'admitted', reason: 'Unconfirmed edition', outcomeRuleConfirmed: false, evaluation: 'retrospective',
    })).rejects.toThrow(/admission/);
    const review = await reviewForecast(service, id, result.recordHash, version!.recordHash, row.id, {
      decision: 'admitted', reason: 'Original outcome confirmed in this controlled fixture', outcomeRuleConfirmed: true, evaluation: 'retrospective',
    });
    vi.setSystemTime(new Date('2026-09-03T13:00:00.000Z'));
    expect(admittedReviews(await service.get(id))).toHaveLength(1);
    await reviewForecast(service, id, result.recordHash, version!.recordHash, row.id, { decision: 'revoked',
      reason: 'Withdraw prior admission', supersedes: review.recordHash, outcomeRuleConfirmed: true, evaluation: 'retrospective' });
    vi.setSystemTime(new Date('2026-09-03T14:00:00.000Z'));
    const after = await service.get(id);
    expect(admittedReviews(after)).toHaveLength(0);
    expect(after.reviews).toHaveLength(2);
    await validateForecastHistory(after, store);
    const forged: RoomState = structuredClone(after);
    forged.results[0] = await signRecord(forged.results[0].schema, { ...forged.results[0].payload,
      output: { ...forged.results[0].payload.output, quantiles: [[3, 2, 1]] } }, service.identity);
    await expect(validateForecastHistory(forged, store)).rejects.toThrow(/quantiles/);
  });

  it('checks permissions, byte ownership and CSV quoting', async () => {
    const { service, store, descriptor, id, rows } = await fixture();
    expect(parseSeriesCsv('date,value\r\n"2026-01-01","1.25"\r\n')[0].value).toBe('1.25');
    expect(() => parseSeriesCsv('date,value\n"unclosed,2')).toThrow();
    const input = new Uint8Array([1, 2, 3]); const hash = await digestBytes(input);
    const write = store.putBytes(hash, input); input.fill(0); await write;
    expect(await store.getBytes(hash)).toEqual(new Uint8Array([1, 2, 3]));
    await service.publish(id, { ...descriptor, rights: { ...descriptor.rights, share: false } }, [{ ...rows[0], value: '42' }]);
    await expect(service.export(id)).rejects.toThrow(/permission/);
    const observer = new RoomService(store, await createSigningIdentity());
    await expect(observer.publish(id, descriptor, rows)).rejects.toThrow(/permission/);
    expect(currentPolicy(await service.get(id)).payload.visibility).toBe('local');
  });

  it('keeps every comparison on one frozen input while a new release arrives', async () => {
    const { service, id, descriptor, rows } = await fixture();
    const before = await service.get(id);
    const result = await issueComparison(service, id, new BaselineExecutor(), ['last-value', 'seasonal-naive'], {
      prepare: async model => {
        if (model === 'last-value') {
          vi.setSystemTime(new Date('2026-09-02T12:00:00.000Z'));
          await service.publish(id, descriptor, [{ ...rows[0], value: '999' }]);
        }
      },
    });
    expect(result.results).toHaveLength(2);
    const after = await service.get(id);
    expect(after.versions).toHaveLength(2);
    expect(new Set(after.runs.map(r => r.payload.snapshotHash)).size).toBe(1);
    expect(after.runs[0].payload.dependencies).toEqual([before.versions[0].recordHash]);
    await validateForecastHistory(after, service.store);
  });

  it('retains explicit release-metadata corrections and never acquires missing imported bytes', async () => {
    const { service, id, descriptor, rows } = await fixture();
    vi.setSystemTime(new Date('2026-09-02T12:00:00.000Z'));
    const changed = { ...rows[0], sourceRelease: '2026-08-18T09:00:00.000Z', releasePrecision: 'instant' as const };
    expect(await service.publish(id, descriptor, [changed])).toBeNull();
    expect(await service.publish(id, descriptor, [changed], { correctReleaseMetadata: true })).not.toBeNull();
    const importer = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const metadata = await service.export(id, 'metadata-only');
    const imported = await importer.import(metadata);
    expect(imported.acquisitions).toEqual([]);
    await expect(snapshot(imported, importer.store, descriptor.id, new Date().toISOString())).rejects.toThrow(/No eligible/);
    await expect(importer.import(metadata)).rejects.toThrow(/already exists/);
  });
});
