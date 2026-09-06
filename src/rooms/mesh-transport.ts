import { MeshSignaling } from '../network/mesh-signaling';
import type { PeerId } from '../catalog/types';
import type { RoomTransport } from './peer-wire';
import type { SigningIdentity, SignedRecord } from '../lib/signed-record';
import { RoomNetworkClient } from '../network/room-network-client';
import { requireChannel, type RoomSignal } from '../network/room-network-protocol';

export interface RoomRendezvous {
  channel: string; expiresAt: string;
}

export function roomPeerId(value: string): PeerId {
  if (!/^[0-9a-f]{40}$/.test(value)) throw new Error('Peer connection ID must be 40 hexadecimal characters');
  return value as PeerId;
}

export function createRoomMesh(options: { discovery: boolean; changed?: () => void; identity?: SigningIdentity }) {
  const random = (size: number) => Array.from(crypto.getRandomValues(new Uint8Array(size)), n => n.toString(16).padStart(2, '0')).join('');
  const id = roomPeerId(options.identity ? options.identity.keyId.slice(7, 39) + random(4) : random(20));
  const network: RoomNetworkClient | null = options.identity ? new RoomNetworkClient(options.identity, id, options.changed, undefined,
    (record, failure) => {
      if (awaiting.get(record.payload.to) !== record.payload.exchange) return;
      clearAwaiting(record.payload.to); mesh.closeDirectConnection(roomPeerId(record.payload.to)); error(failure);
    }) : null;
  const channels = new Map<string, RoomRendezvous>();
  const awaiting = new Map<string, string>();
  const negotiating = new Map<string, Promise<void>>();
  const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const reconnectAttempts = new Map<string, number>();
  let closed = false;
  const invitations = new Map<string, RoomRendezvous>();
  const stopInvitations = new Map<string, () => void>();
  const status = { error: '', recoveries: 0 };
  const changed = () => options.changed?.();
  const error = (value: Error) => { status.error = value.message; changed(); };
  function clearAwaiting(peer: string) {
    const exchange = awaiting.get(peer);
    awaiting.delete(peer);
    if (exchange) network?.discardExchange(peer, exchange);
  }
  const mesh = new MeshSignaling(id, { onPeerConnected: peer => {
    reconnectAttempts.delete(peer); status.error = ''; changed();
  }, onPeerDisconnected: peer => {
    clearAwaiting(peer); changed();
    if (!closed && channels.has(peer) && !reconnectTimers.has(peer) && (reconnectAttempts.get(peer) ?? 0) < 3) {
      reconnectAttempts.set(peer, (reconnectAttempts.get(peer) ?? 0) + 1);
      reconnectTimers.set(peer, setTimeout(() => { reconnectTimers.delete(peer); void recover(peer).catch(error); }, 1000));
    }
  }, onError: error, onPeerRecoveryNeeded: recover, onNetworkStats: changed },
    network ? force => network.rtcConfiguration(force) : undefined, { legacyDiscovery: false });
  const transport: RoomTransport = { peerId: id, peers: () => mesh.getConnectedPeers(),
    send: (peer, data) => mesh.sendToPeer(roomPeerId(peer), data),
    bufferedBytes: peer => mesh.bufferedBytes(roomPeerId(peer)), subscribe: listener => mesh.subscribeMessages(listener) };
  async function offer(peer: string, restart: boolean) {
    if (closed) throw new Error('Room connection is closed');
    if (negotiating.has(peer)) return negotiating.get(peer);
    if (awaiting.has(peer)) return;
    const rendezvous = channels.get(peer);
    if (!network || !rendezvous || Date.parse(rendezvous.expiresAt) <= Date.now()) throw new Error('Peer signaling lease expired; exchange a new invitation');
    const task = (async () => {
      const sdp = restart ? await mesh.restartDirectOffer(roomPeerId(peer)) : await mesh.createDirectOffer(roomPeerId(peer));
      const exchange = crypto.randomUUID(); awaiting.set(peer, exchange);
      try { await network.send({ channel: rendezvous.channel, to: peer, exchange, kind: 'offer', sdp }); }
      catch (failure) {
        if (awaiting.get(peer) === exchange) { clearAwaiting(peer); mesh.closeDirectConnection(roomPeerId(peer)); }
        throw failure;
      }
    })();
    negotiating.set(peer, task);
    try { await task; } finally { if (negotiating.get(peer) === task) negotiating.delete(peer); }
  }
  async function recover(peer: string) {
    const rendezvous = channels.get(peer);
    if (!network || !rendezvous) throw new Error('Peer interrupted; exchange a new connection message');
    status.recoveries++; changed();
    // Exactly one endpoint initiates an automatic restart. The other requests
    // it through the same signed signaling channel, preventing offer glare.
    if (id < peer) await offer(peer, true);
    else await network.send({ channel: rendezvous.channel, to: peer, exchange: crypto.randomUUID(), kind: 'restart', sdp: null });
  }
  function listen(rendezvous: RoomRendezvous, allowed: (peer: string) => boolean | Promise<boolean>) {
    if (!network) throw new Error('Room signing identity is required for automatic connections');
    requireChannel(rendezvous.channel);
    const until = Date.parse(rendezvous.expiresAt);
    return network.listen(rendezvous.channel, until, async (record: SignedRecord<RoomSignal>) => {
      const p = record.payload;
      if (!await allowed(p.from)) throw new Error('Connection invitation is no longer permitted');
      channels.set(p.from, rendezvous);
      if (p.kind === 'offer') {
        const sdp = await mesh.acceptDirectOffer(roomPeerId(p.from), p.sdp!, true);
        if (closed || Date.parse(rendezvous.expiresAt) <= Date.now() || !await allowed(p.from)) throw new Error('Connection permission changed during preparation');
        clearAwaiting(p.from);
        await network.send({ channel: p.channel, to: p.from, exchange: p.exchange, kind: 'answer', sdp });
      } else if (p.kind === 'answer') {
        if (awaiting.get(p.from) !== p.exchange) return;
        await mesh.acceptDirectAnswer(roomPeerId(p.from), p.sdp!); clearAwaiting(p.from);
      } else if (id < p.from) await offer(p.from, true);
    });
  }
  function invitation(roomId: string, until: string, allowed: () => boolean | Promise<boolean>): RoomRendezvous {
    const previous = invitations.get(roomId);
    const value = { channel: previous?.channel ?? random(32), expiresAt: until };
    stopInvitations.get(roomId)?.();
    stopInvitations.set(roomId, listen(value, allowed)); invitations.set(roomId, value); return value;
  }
  function attach(rendezvous: RoomRendezvous, peer: string) {
    roomPeerId(peer);
    listen(rendezvous, from => from === peer); channels.set(peer, rendezvous);
  }
  async function connect(rendezvous: RoomRendezvous, peer: string) {
    attach(rendezvous, peer);
    if (transport.peers().includes(peer)) return;
    await offer(peer, false);
  }
  return { mesh, transport, network, status, invitation, attach, connect, reconnect: recover,
    stopInvitation: (roomId: string) => { stopInvitations.get(roomId)?.(); stopInvitations.delete(roomId); invitations.delete(roomId); },
    start: () => options.discovery ? mesh.start() : Promise.resolve(true),
    close: () => { closed = true; network?.close(); mesh.stop();
      for (const timer of reconnectTimers.values()) clearTimeout(timer);
      reconnectTimers.clear(); channels.clear(); awaiting.clear(); invitations.clear(); } };
}
