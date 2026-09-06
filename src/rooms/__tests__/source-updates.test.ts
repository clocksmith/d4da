import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import catalog from '../starter-catalog.json';
import { createSigningIdentity, digestBytes } from '../../lib/signed-record';
import { STARTER_ROOMS, openStarterRoom } from '../starters';
import { RoomService } from '../room';
import { MemoryRoomStore } from '../store';
import { BaselineExecutor, issueComparison } from '../forecast';
import { refreshRoomSource, roomSource } from '../source-updates';
import { parseSourcePairs, sourceRows } from '../source-data';
import { sourceRequest } from '../source-requests';
import { RoomUpdates } from '../updates';

const now = new Date('2026-09-10T12:00:00Z');
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
async function capture(path: string) { return new Uint8Array(await readFile(new URL('../../..' + '/public' + path, import.meta.url))); }
async function receipt(id: string, raw: Uint8Array, corruptHash = false) {
  const request = sourceRequest(id);
  return new Response(new Uint8Array(raw), { headers: { 'Content-Type': 'application/json', 'X-D4DA-Source-URL': request.url,
    'X-D4DA-Source-Fetched-At': now.toISOString(), 'X-D4DA-Source-Through': request.through!,
    'X-D4DA-Source-Hash': corruptHash ? 'sha256:wrong' : await digestBytes(raw) } });
}
function revised(id: string, raw: Uint8Array) {
  const text = new TextDecoder().decode(raw);
  if (id.includes('attention')) { const data = JSON.parse(text); data.items[0].views += 11; return new TextEncoder().encode(JSON.stringify(data)); }
  if (id === 'weather') { const data = JSON.parse(text); data.daily.temperature_2m_mean[0] += 1; return new TextEncoder().encode(JSON.stringify(data)); }
  const lines = text.split(/\r?\n/), fields = lines[1].split(',');
  const index = id === 'eur-usd' ? 7 : 1; fields[index] = String(Number(fields[index]) + 1); lines[1] = fields.join(',');
  return new TextEncoder().encode(lines.join('\n'));
}

describe('Source updates through real room publication', () => {
  it.each(catalog)('$id retains corrections, original forecasts, exact origin bytes, and idempotent refresh', async entry => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(now);
    const original = await capture(entry.sourcePath); let raw = original;
    vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/') ? receipt(entry.id, raw) : new Response(await capture(url)));
    const service = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const starter = STARTER_ROOMS.find(starter => starter.id === entry.id)!;
    const created = await openStarterRoom(service, starter), id = created.room.payload.id;
    await issueComparison(service, id, new BaselineExecutor(), ['last-value']);
    const originalRun = (await service.get(id)).runs[0];
    // A repeat release can also complete a previously unfinished WTI week.
    await refreshRoomSource(service, id);
    const before = await service.get(id), versions = before.versions.length;
    raw = revised(entry.id, original);
    const version = await refreshRoomSource(service, id);
    expect(version).not.toBeNull();
    const state = await service.get(id);
    expect(state.versions.length).toBe(versions + 1);
    expect(state.runs[0]).toEqual(originalRun);
    expect(version!.payload.sourceArtifactHash).toBe(await digestBytes(raw));
    expect(await service.store.getBytes(await digestBytes(raw))).toEqual(raw);
    expect(await refreshRoomSource(service, id)).toBeNull();
    expect((await service.get(id)).versions.length).toBe(versions + 1);
    await issueComparison(service, id, new BaselineExecutor(), ['last-value']);
    const later = (await service.get(id)).runs.at(-1)!;
    expect(later.payload.snapshotHash).not.toBe(originalRun.payload.snapshotHash);
    expect(later.payload.snapshot.values[0]).not.toBe(originalRun.payload.snapshot.values[0]);
  });

  it('accepted source corrections trigger automatic forecasts while earlier runs stay pinned', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(now);
    const entry = catalog[0], original = await capture(entry.sourcePath); let raw = original;
    vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/') ? receipt(entry.id, raw) : new Response(await capture(url)));
    const service = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const id = (await openStarterRoom(service, STARTER_ROOMS[1])).room.payload.id;
    const updates = new RoomUpdates(service, id, new BaselineExecutor(), ['last-value'], { coalesceMs: 1, maxBatches: 3 });
    const until = async (count: number) => { for (let i = 0; i < 200; i++) { if ((await service.get(id)).results.length >= count) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('Automatic forecast missing'); };
    try {
      await updates.start(); await until(1);
      const first = (await service.get(id)).runs[0]; raw = revised(entry.id, original);
      await refreshRoomSource(service, id); await until(2);
      const state = await service.get(id); expect(state.runs[0]).toEqual(first);
      expect(state.runs[1].payload.snapshotHash).not.toBe(first.payload.snapshotHash);
    } finally { updates.stop(); }
  });

  it('rejects wrong hashes, malformed data, cancellation and modified source identity without publishing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(now);
    const entry = catalog[0], raw = await capture(entry.sourcePath);
    vi.stubGlobal('fetch', async (url: string) => new Response(await capture(url)));
    const service = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const id = (await openStarterRoom(service, STARTER_ROOMS[1])).room.payload.id;
    const before = await service.get(id);
    vi.stubGlobal('fetch', async () => receipt(entry.id, raw, true));
    await expect(refreshRoomSource(service, id)).rejects.toThrow('receipt');
    vi.stubGlobal('fetch', async () => receipt(entry.id, new TextEncoder().encode('observation_date,WRONG\n2026-09-01,1\n')));
    await expect(refreshRoomSource(service, id)).rejects.toThrow('schema');
    const abort = new AbortController(); abort.abort();
    await expect(refreshRoomSource(service, id, abort.signal)).rejects.toThrow();
    expect((await service.get(id)).versions).toEqual(before.versions);
    const altered = structuredClone(before); altered.versions[0].payload.descriptor.unit = 'wrong';
    expect(roomSource(altered)).toBeUndefined();
  });
});

describe('Publisher parsing and completed periods', () => {
  it('reproduces each captured history with the shared source parser', async () => {
    for (const entry of catalog) {
      const parsed = sourceRows(entry, parseSourcePairs(entry, await capture(entry.sourcePath)));
      const expected = JSON.parse(new TextDecoder().decode(await capture(entry.path)));
      expect(parsed).toEqual(expected.rows);
    }
  });
  it('retains exact decimals, rejects calendar gaps and invalid values, and omits incomplete weeks', () => {
    const daily = catalog[0], weekly = catalog[1];
    expect(sourceRows(daily, [['2026-09-01', '1.0000000000000001']])[0].value).toBe('1.0000000000000001');
    expect(() => sourceRows(daily, [['2026-09-01', '1'], ['2026-09-03', '2']])).toThrow('gap');
    expect(() => sourceRows(daily, [['2026-09-01', '1'], ['2026-09-02', ''], ['2026-09-03', '2']])).toThrow('Missing');
    expect(sourceRows(weekly, [['2026-08-28', '10'], ['2026-09-01', '11']], '2026-09-03')).toHaveLength(1);
    expect(sourceRows(weekly, [['2026-08-28', '10'], ['2026-09-01', '11']], '2026-09-04').at(-1)?.value).toBe('11');
    expect(() => parseSourcePairs(daily, new TextEncoder().encode('observation_date,DFF\n2026-09-01,NaN'))).toThrow('value');
  });
});
