import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSigningIdentity, fromBase64 } from '../../lib/signed-record';
import { RoomPeers } from '../peers';
import { mergePeerRoom } from '../peer-inventory';
import { currentPolicy } from '../policy';
import { RoomService, snapshot, utcNow } from '../room';
import { MemoryRoomStore } from '../store';
import type { RoomBundle } from '../types';
import { roomFixture, RoomTestLink } from './fixture';

const cleanup: (() => void)[] = [];
afterEach(() => { for (const close of cleanup.splice(0)) close(); vi.useRealTimers(); vi.restoreAllMocks(); });
async function connected() {
  const f = await roomFixture();
  await f.service.setPolicy(f.id, { ...currentPolicy(await f.service.get(f.id)).payload, visibility: 'public', publicRead: true, publicServe: true });
  const receiver = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
  const a = new RoomTestLink('owner'), b = new RoomTestLink('receiver'); a.other = b; b.other = a;
  const ownerPeers = new RoomPeers(f.service, a), receiverPeers = new RoomPeers(receiver, b);
  cleanup.push(() => { ownerPeers.close(); receiverPeers.close(); });
  await ownerPeers.enable(f.id);
  return { ...f, receiver, a, b, ownerPeers, receiverPeers, root: (await f.service.get(f.id)).room.recordHash };
}

describe('room update and seed acceptance across the real protocol owners', () => {
  it('repairs a disconnected history gap, deduplicates delivery and rejects a signed publisher conflict atomically', async () => {
    const f = await connected();
    await f.receiverPeers.sync(f.id, f.root);
    const original = await f.receiver.get(f.id);
    const divergent = new RoomService(new MemoryRoomStore(), f.service.identity);
    await divergent.import(await f.service.export(f.id));
    f.b.connected = false;
    await expect(f.receiverPeers.sync(f.id, f.root)).rejects.toThrow();
    vi.setSystemTime(Date.now() + 1000);
    await f.service.publish(f.id, f.descriptor, [{ ...f.rows[0], value: '200' }]);
    await f.service.publish(f.id, f.descriptor, [{ ...f.rows[1], value: null, quality: 'retracted' }]);
    f.b.connected = true;
    await f.receiverPeers.sync(f.id, f.root); await f.receiverPeers.sync(f.id, f.root);
    const accepted = await f.receiver.get(f.id);
    expect(accepted.versions).toHaveLength(3); expect(accepted.versions[0]).toEqual(original.versions[0]);
    const reordered = structuredClone(await f.service.get(f.id)); reordered.versions.reverse();
    await mergePeerRoom(f.receiver, reordered);
    const input = await snapshot(await f.receiver.get(f.id), f.receiver.store, f.descriptor.id, utcNow());
    expect(input.values[0]).toBe(200); expect(input.values).not.toContain(2);
    await divergent.publish(f.id, f.descriptor, [{ ...f.rows[0], value: '999' }]);
    const bundle: RoomBundle = JSON.parse(await divergent.export(f.id));
    for (const artifact of bundle.artifacts) await f.receiver.store.putBytes(artifact.hash, fromBase64(artifact.bytes));
    const before = await f.receiver.get(f.id);
    await expect(mergePeerRoom(f.receiver, bundle.state)).rejects.toThrow();
    expect(await f.receiver.get(f.id)).toEqual(before);
  });

  it('expires seed permission before the next inventory and keeps imported rooms off by default', async () => {
    const f = await connected();
    const until = new Date(Date.now() + 1000).toISOString();
    await f.ownerPeers.enable(f.id, until);
    expect(f.ownerPeers.retention(f.id)).toBe(until);
    await f.receiverPeers.sync(f.id, f.root);
    expect(f.receiverPeers.retention(f.id)).toBeNull();
    vi.setSystemTime(Date.now() + 1001);
    expect(f.ownerPeers.retention(f.id)).toBeNull();
    await expect(f.receiverPeers.sync(f.id, f.root)).rejects.toThrow();
    await f.ownerPeers.enable(f.id);
    await f.receiverPeers.sync(f.id, f.root);
    expect((await f.receiver.get(f.id)).versions).toHaveLength(1);
  });
});
