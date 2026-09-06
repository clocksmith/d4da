import { vi } from 'vitest';
import { createSigningIdentity } from '../../lib/signed-record';
import { RoomService } from '../room';
import { MemoryRoomStore } from '../store';
import { csvDescriptor, parseSeriesCsv } from '../csv';
import type { RoomTransport } from '../peer-wire';

/** Only the link is synthetic; callers exercise real signing/acceptance/storage. */
export class RoomTestLink implements RoomTransport {
  other!: RoomTestLink;
  connected = true;
  listeners = new Set<(peer: string, data: string | ArrayBuffer) => void>();
  intercept: ((data: string | ArrayBuffer) => boolean) | null = null;
  constructor(readonly peerId: string) {}
  peers() { return this.connected && this.other.connected ? [this.other.peerId] : []; }
  bufferedBytes() { return 0; }
  deliver(data: string | ArrayBuffer) { if (this.peers().length) for (const listener of this.other.listeners) listener(this.peerId, data); }
  send(_peer: string, data: string | ArrayBuffer) {
    if (!this.peers().length) return false;
    if (!this.intercept?.(data)) queueMicrotask(() => this.deliver(data)); return true;
  }
  subscribe(listener: (peer: string, data: string | ArrayBuffer) => void) {
    this.listeners.add(listener); return () => { this.listeners.delete(listener); };
  }
}

export async function roomFixture() {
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
