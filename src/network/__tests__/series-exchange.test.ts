import { describe, expect, it, vi } from 'vitest';
import type { PeerId } from '../../catalog/types';
import { MeshSignaling } from '../mesh-signaling';
import { SeriesExchange } from '../series-exchange';
import { createVerifiedData, serializeForTransfer, type VerifiedDataPacket, type VerifiedSeriesData } from '../verified-data';

const peerId = (value: string) => value as PeerId;

describe('composed mesh -> explorer acceptance -> accepted registry', () => {
  async function fixture() {
    const receiver = peerId('receiver'), good = peerId('good'), bad = peerId('bad');
    const mesh = new MeshSignaling(receiver);
    let requestId = '';
    vi.spyOn(mesh, 'sendToPeer').mockImplementation((_peer, data) => {
      if (typeof data === 'string') requestId = JSON.parse(data).msgId;
      return true;
    });
    const saved: VerifiedSeriesData[] = [];
    const exchange = new SeriesExchange(mesh, receiver, () => true, { getBySeries: () => null, store: value => saved.push(value) });
    const data = await createVerifiedData({ seriesId: 'target', timestamps: [1, 2], values: [3, 4],
      sourcePeerId: good, provider: 'fixture', license: 'cc0', shareable: true });
    const packet = serializeForTransfer(data, good);
    const start = (timeoutMs = 2000) => exchange.request('target', { peers: [good, bad], timeoutMs, expectedHash: data.contentHash });
    const deliver = (changes: Record<string, unknown> = {}, from = good) => {
      // The transport boundary receives actual serialized mesh messages. No helper substitution.
      mesh['handleMeshMessage'](from, JSON.stringify({ type: 'data-response', from, to: receiver,
        seriesId: 'target', msgId: requestId, data: { timestamps: [1, 2], values: [3, 4] }, verified: packet, ...changes }));
    };
    return { saved, exchange, packet, start, deliver, good, bad };
  }
  it.each(['series', 'request', 'digest', 'signature', 'missing-signature', 'payload', 'sender', 'rights'])('rejects %s then accepts a valid peer without poisoning request deduplication', async fault => {
    const f = await fixture();
    const result = f.start();
    const packet: VerifiedDataPacket = structuredClone(f.packet);
    const change: Record<string, unknown> = {};
    if (fault === 'series') change.seriesId = 'other';
    if (fault === 'request') change.msgId = 'other';
    if (fault === 'digest') packet.hash = '0'.repeat(64) as typeof packet.hash;
    if (fault === 'signature' && packet.proof) packet.proof.signature = 'invalid';
    if (fault === 'missing-signature') delete packet.proof;
    if (fault === 'payload') change.data = { timestamps: [1, 2], values: [30, 40] };
    if (fault === 'sender') packet.senderPeerId = f.bad;
    if (fault === 'rights') packet.attestation.shareable = false;
    f.deliver({ ...change, verified: packet });
    await new Promise(resolve => setTimeout(resolve, 15));
    expect(f.saved).toHaveLength(0);
    f.deliver();
    expect(await result).toEqual({ timestamps: [1, 2], values: [3, 4], peerId: f.good });
    expect(f.saved).toHaveLength(1);
    f.deliver();
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(f.saved).toHaveLength(1);
    f.exchange.close();
  });
  it('rejects expired and unrequested sender responses', async () => {
    const f = await fixture(); const response = f.start(10);
    f.deliver({}, peerId('outside-request'));
    expect(await response).toBeNull();
    f.deliver(); await new Promise(resolve => setTimeout(resolve, 5));
    expect(f.saved).toHaveLength(0); f.exchange.close();
  });
});
