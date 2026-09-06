import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSigningIdentity, digestBytes } from '../../lib/signed-record';
import { STARTER_ROOMS, loadStarterSource, openStarterRoom } from '../starters';
import { MemoryRoomStore } from '../store';
import { RoomService, snapshot } from '../room';
import { BaselineExecutor, issueComparison } from '../forecast';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
function serveCaptures(corrupt = false) {
  vi.stubGlobal('fetch', async (url: string) => {
    const bytes = await readFile(new URL('../../..' + '/public' + url, import.meta.url));
    if (corrupt) bytes[bytes.length - 2] ^= 1;
    return new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
  });
}
describe('Captured starter rooms', () => {
  it.each(STARTER_ROOMS)('$id composes source verification, room custody and all baseline forecasts', async starter => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-07T12:00:00Z'));
    serveCaptures();
    const service = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const created = await openStarterRoom(service, starter);
    const room = await service.get(created.room.payload.id);
    const source = await loadStarterSource(starter.id);
    expect(room.versions[0].payload.sourceArtifactHash).toBe(await digestBytes(source.raw));
    const input = await snapshot(room, service.store, starter.descriptor.id, '2026-09-07T12:00:00.000Z');
    expect(input.values).toEqual(source.rows.map(row => Number(row.value)));
    expect(source.rows.every(row => row.sourceRelease === null && row.releasePrecision === 'unknown')).toBe(true);
    expect(room.policies.at(-1)?.payload.visibility).toBe('local');
    const result = await issueComparison(service, created.room.payload.id, new BaselineExecutor(), ['last-value', 'seasonal-naive', 'seasonal-regression']);
    expect(result.failures).toEqual([]);
    expect((await service.get(created.room.payload.id)).results).toHaveLength(3);
  });
  it('rejects altered source bytes before creating a room', async () => {
    serveCaptures(true);
    const service = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    await expect(openStarterRoom(service, STARTER_ROOMS[1])).rejects.toThrow('digest');
    expect(await service.store.list()).toEqual([]);
  });
});
