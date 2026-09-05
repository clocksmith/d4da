import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSigningIdentity, signRecord, verifyRecord, canonicalize, parseCanonical, digestBytes } from '../../lib/signed-record';
import { RoomService, readVersionRows, snapshot } from '../room';
import { MemoryRoomStore } from '../store';
import { currentPolicy } from '../policy';
import { issueForecast, issueComparison, BaselineExecutor, baselineForecast, validateForecastHistory } from '../forecast';
import { parseSeriesCsv, csvDescriptor } from '../csv';
import { reviewForecast, admittedReviews } from '../review';
import type { RoomState } from '../types';

async function fixture() {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-01T12:00:00.000Z'));
  const store = new MemoryRoomStore();
  const service = new RoomService(store, await createSigningIdentity());
  const descriptor = csvDescriptor('owned.csv', 'count', 86400000, true, 'urn:test:redistribution-granted');
  const state = await service.create({ title: 'Demand', question: 'What comes next?', target: { streamId: descriptor.id, unit: 'count',
    stepMs: 86400000, horizon: 1, season: 7, outcomeRule: 'first-published' } });
  const id = state.room.payload.id;
  const rows = parseSeriesCsv('date,value,source_release\n' + Array.from({ length: 14 }, (_, i) =>
    `2026-08-${String(i + 18).padStart(2, '0')},${i + 1},2026-08-${String(i + 18).padStart(2, '0')}`).join('\n'));
  await service.publish(id, descriptor, rows);
  return { service, store, descriptor, id, rows };
}

afterEach(() => vi.useRealTimers());

describe('composed room contracts', () => {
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
