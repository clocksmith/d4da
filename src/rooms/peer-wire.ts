import { canonicalize, parseCanonical, signRecord, verifyRecord, type SignedRecord, type SigningIdentity } from '../lib/signed-record';

export interface RoomTransport {
  peerId: string;
  peers(): string[];
  send(peer: string, data: string | ArrayBuffer): boolean;
  subscribe(listener: (peer: string, data: string | ArrayBuffer) => void): () => void;
  bufferedBytes(peer: string): number;
}
export interface RoomControl {
  kind: 'discover' | 'head' | 'get' | 'ready' | 'error' | 'receipt' | 'job' | 'job-result';
  roomId: string;
  policyHash: string | null;
  requestId: string;
  fromPeer: string;
  toPeer: string;
  expiresAt: string;
  body: unknown;
}
export const CONTROL_SCHEMA = 'd4da.room-control/v1';
export const CONTROL_LIMIT = 64 * 1024;
export const FRAME_BYTES = 16 * 1024;
const HEADER_BYTES = 44;

export async function signControl(identity: SigningIdentity, control: RoomControl): Promise<string> {
  const text = canonicalize(await signRecord(CONTROL_SCHEMA, control, identity));
  if (new TextEncoder().encode(text).length > CONTROL_LIMIT) throw new Error('Room control exceeds its byte bound');
  return text;
}

export async function readControl(text: string, from: string, to: string): Promise<SignedRecord<RoomControl>> {
  const record = parseCanonical<SignedRecord<RoomControl>>(text, CONTROL_LIMIT);
  if (!await verifyRecord(record, CONTROL_SCHEMA)) throw new Error('Room control signature rejected');
  const p = record.payload;
  if (p.fromPeer !== from || p.toPeer !== to || typeof p.roomId !== 'string' || p.roomId.length > 128 ||
      !/^[0-9a-f-]{36}$/.test(p.requestId) || !['discover', 'head', 'get', 'ready', 'error', 'receipt', 'job', 'job-result'].includes(p.kind) ||
      !Number.isFinite(Date.parse(p.expiresAt)) || Date.parse(p.expiresAt) <= Date.now() || Date.parse(p.expiresAt) > Date.now() + 60000) {
    throw new Error('Room control recipient, request or lease rejected');
  }
  return record;
}

export function encodeFrame(requestId: string, offset: number, bytes: Uint8Array): ArrayBuffer {
  if (bytes.length > FRAME_BYTES || !/^[0-9a-f-]{36}$/.test(requestId)) throw new Error('Invalid room frame');
  const frame = new Uint8Array(HEADER_BYTES + bytes.length);
  frame.set([68, 52, 82, 49]); frame.set(new TextEncoder().encode(requestId), 4);
  new DataView(frame.buffer).setUint32(40, offset, true); frame.set(bytes, HEADER_BYTES);
  return frame.buffer;
}

export function decodeFrame(buffer: ArrayBuffer): { requestId: string; offset: number; bytes: Uint8Array } {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < HEADER_BYTES + 1 || buffer.byteLength > HEADER_BYTES + FRAME_BYTES) throw new Error('Room frame size rejected');
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 68 || bytes[1] !== 52 || bytes[2] !== 82 || bytes[3] !== 49) throw new Error('Unknown room binary protocol');
  return { requestId: new TextDecoder().decode(bytes.subarray(4, 40)), offset: new DataView(buffer).getUint32(40, true), bytes: bytes.subarray(HEADER_BYTES) };
}

export async function sendFrames(transport: RoomTransport, peer: string, requestId: string, bytes: Uint8Array,
  assertAllowed: () => Promise<void>): Promise<void> {
  const deadline = Date.now() + 30000;
  for (let offset = 0; offset < bytes.length; offset += FRAME_BYTES) {
    while (transport.bufferedBytes(peer) > 256 * 1024) {
      if (Date.now() >= deadline || !transport.peers().includes(peer)) throw new Error('Peer transfer backpressure timeout');
      await new Promise(resolve => setTimeout(resolve, 4));
    }
    await assertAllowed();
    if (!transport.send(peer, encodeFrame(requestId, offset, bytes.subarray(offset, offset + FRAME_BYTES)))) throw new Error('Peer disappeared while serving');
  }
}
