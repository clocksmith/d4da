import { MeshSignaling } from '../network/mesh-signaling';
import type { PeerId } from '../catalog/types';
import type { RoomTransport } from './peer-wire';

export function roomPeerId(value: string): PeerId {
  if (!/^[0-9a-f]{40}$/.test(value)) throw new Error('Peer connection ID must be 40 hexadecimal characters');
  return value as PeerId;
}

export function createRoomMesh(options: { discovery: boolean; changed?: () => void }) {
  const id = roomPeerId(Array.from(crypto.getRandomValues(new Uint8Array(20)), n => n.toString(16).padStart(2, '0')).join(''));
  const mesh = new MeshSignaling(id, { onPeerConnected: options.changed, onPeerDisconnected: options.changed });
  const transport: RoomTransport = { peerId: id, peers: () => mesh.getConnectedPeers(),
    send: (peer, data) => mesh.sendToPeer(roomPeerId(peer), data),
    bufferedBytes: peer => mesh.bufferedBytes(roomPeerId(peer)), subscribe: listener => mesh.subscribeMessages(listener) };
  return { mesh, transport, start: () => options.discovery ? mesh.start() : Promise.resolve(true), close: () => mesh.stop() };
}
