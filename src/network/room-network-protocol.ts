import { requireHash, requireInstant } from '../rooms/types.ts';
import { verifyRecord, type SignedRecord } from '../lib/signed-record.ts';

export const NETWORK_REQUEST_SCHEMA = 'd4da.room-network-request/v1';
export const ROOM_SIGNAL_SCHEMA = 'd4da.room-signal/v1';
export const NETWORK_PATH = '/api/room-network';
export const SIGNAL_TTL_MS = 120000;
const RECORD_FIELDS = ['schema', 'payload', 'recordHash', 'issuer', 'publicKey', 'signatureDomain', 'signature'];
function fields(value: object, permitted: string[]) {
  if (!value || Array.isArray(value) || Object.keys(value).length !== permitted.length ||
      Object.keys(value).some(key => !permitted.includes(key))) throw new Error('Unexpected connection record fields');
}
export interface RoomSignal {
  channel: string; from: string; to: string; exchange: string;
  kind: 'offer' | 'answer' | 'restart'; sdp: RTCSessionDescriptionInit | null;
  createdAt: string; expiresAt: string;
}
export interface NetworkRequest {
  peerId: string; nonce: string; issuedAt: string; expiresAt: string;
  operation: 'rtc' | 'publish' | 'poll'; channel: string | null;
  signal: SignedRecord<RoomSignal> | null; acknowledgements: string[]; rejections: string[];
}
export function requireChannel(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw new Error('Invalid connection channel');
}
export function requireConnectionPeer(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[0-9a-f]{40}$/.test(value)) throw new Error('Invalid connection peer');
}
export function requirePeerOwner(peer: string, issuer: string) {
  requireConnectionPeer(peer); requireHash(issuer);
  // A 128-bit signing-key prefix plus a 32-bit per-tab nonce preserves the
  // existing 20-byte network ID without a mutable server registration table.
  if (!peer.startsWith(issuer.slice(7, 39))) throw new Error('Connection identity does not match its signing key');
}
export async function validateRoomSignal(record: SignedRecord<RoomSignal>, now = Date.now()) {
  fields(record, RECORD_FIELDS);
  if (!await verifyRecord(record, ROOM_SIGNAL_SCHEMA)) throw new Error('Invalid connection signal signature');
  const p = record.payload;
  fields(p, ['channel', 'from', 'to', 'exchange', 'kind', 'sdp', 'createdAt', 'expiresAt']);
  requireChannel(p.channel); requirePeerOwner(p.from, record.issuer); requireConnectionPeer(p.to);
  requireInstant(p.createdAt); requireInstant(p.expiresAt);
  if (!/^[0-9a-f-]{36}$/.test(p.exchange) || p.from === p.to ||
      Date.parse(p.createdAt) > now + 10000 || Date.parse(p.expiresAt) <= now ||
      Date.parse(p.expiresAt) <= Date.parse(p.createdAt) || Date.parse(p.expiresAt) - Date.parse(p.createdAt) > SIGNAL_TTL_MS ||
      !['offer', 'answer', 'restart'].includes(p.kind)) throw new Error('Invalid or expired connection signal');
  if (p.kind === 'restart' ? p.sdp !== null : (!p.sdp || p.sdp.type !== p.kind ||
      typeof p.sdp.sdp !== 'string' || !p.sdp.sdp || p.sdp.sdp.length > 64000 ||
      Object.keys(p.sdp).some(key => !['type', 'sdp'].includes(key)))) throw new Error('Invalid connection description');
}
export async function validateNetworkRequest(record: SignedRecord<NetworkRequest>, now = Date.now()) {
  fields(record, RECORD_FIELDS);
  if (!await verifyRecord(record, NETWORK_REQUEST_SCHEMA)) throw new Error('Invalid network request signature');
  const p = record.payload;
  fields(p, ['peerId', 'nonce', 'issuedAt', 'expiresAt', 'operation', 'channel', 'signal', 'acknowledgements', 'rejections']);
  requirePeerOwner(p.peerId, record.issuer); requireInstant(p.issuedAt); requireInstant(p.expiresAt);
  if (!/^[0-9a-f-]{36}$/.test(p.nonce) || Date.parse(p.issuedAt) > now + 10000 ||
      Date.parse(p.expiresAt) <= now || Date.parse(p.expiresAt) <= Date.parse(p.issuedAt) || Date.parse(p.expiresAt) - Date.parse(p.issuedAt) > 30000 ||
      !['rtc', 'publish', 'poll'].includes(p.operation) || !Array.isArray(p.acknowledgements) ||
      p.acknowledgements.length > 32 || !Array.isArray(p.rejections) || p.rejections.length > 32) throw new Error('Invalid or expired network request');
  for (const hash of p.acknowledgements) requireHash(hash);
  for (const hash of p.rejections) {
    requireHash(hash); if (p.acknowledgements.includes(hash)) throw new Error('Ambiguous signal disposition');
  }
  if (p.operation === 'rtc') {
    if (p.channel !== null || p.signal !== null || p.acknowledgements.length || p.rejections.length) throw new Error('Unexpected credential request fields');
  } else {
    requireChannel(p.channel);
    if (p.operation === 'publish') {
      if (!p.signal || p.acknowledgements.length || p.rejections.length) throw new Error('Missing connection signal');
      await validateRoomSignal(p.signal, now);
      if (p.signal.issuer !== record.issuer || p.signal.payload.from !== p.peerId || p.signal.payload.channel !== p.channel) {
        throw new Error('Connection signal ownership mismatch');
      }
    } else if (p.signal !== null) throw new Error('Unexpected polling payload');
  }
}
