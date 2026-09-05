import { getSigningIdentity } from '../lib/signed-record';
import { RoomService } from './room';
import { IndexedRoomStore } from './store';

export type PortableRequest = { kind: 'export' | 'fork'; roomId: string } | { kind: 'import'; file: Blob };
export type PortableReply = { ok: true; blob: Blob } | { ok: true; roomId: string } | { ok: false; error: string };

self.onmessage = async (event: MessageEvent<PortableRequest>) => {
  try {
    const service = new RoomService(new IndexedRoomStore(), await getSigningIdentity());
    const request = event.data;
    let reply: PortableReply;
    if (request.kind === 'export') {
      reply = { ok: true, blob: new Blob([await service.export(request.roomId)], { type: 'application/json' }) };
    } else if (request.kind === 'fork') {
      reply = { ok: true, roomId: (await service.fork(request.roomId)).room.payload.id };
    } else if (request.kind === 'import' && request.file instanceof Blob && request.file.size <= 128 * 1024 * 1024) {
      reply = { ok: true, roomId: (await service.import(await request.file.text())).room.payload.id };
    } else throw new Error('Invalid portable room request');
    self.postMessage(reply);
  } catch (error) { self.postMessage({ ok: false, error: String(error) } satisfies PortableReply); }
};
