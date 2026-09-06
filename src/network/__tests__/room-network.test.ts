import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { createHmac } from 'node:crypto';
import { createRoomNetworkHandler } from '../../../server/room-network.mjs';
import { canonicalize, createSigningIdentity, signRecord, type SigningIdentity, type SignedRecord } from '../../lib/signed-record';
import { NETWORK_REQUEST_SCHEMA, ROOM_SIGNAL_SCHEMA, type NetworkRequest, type RoomSignal } from '../room-network-protocol';
import { validateRtcConfiguration } from '../rtc-config';
import { RoomNetworkClient } from '../room-network-client';

const servers: Server[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } });
const peer = (identity: SigningIdentity, suffix = '00000001') => identity.keyId.slice(7, 39) + suffix;
async function serverFixture(env: Record<string, string> = {}) {
  const handler = createRoomNetworkHandler({ env });
  const server = createServer((req, res) => handler(req, res, () => { res.writeHead(404); res.end(); })); servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('Missing server address');
  const url = 'http://127.0.0.1:' + address.port + '/api/room-network';
  async function post(identity: SigningIdentity, payload: Partial<NetworkRequest> = {}) {
    const time = Date.now();
    const record = await signRecord(NETWORK_REQUEST_SCHEMA, { peerId: peer(identity), nonce: crypto.randomUUID(),
      issuedAt: new Date(time).toISOString(), expiresAt: new Date(time + 30000).toISOString(), operation: 'rtc', channel: null,
      signal: null, acknowledgements: [], rejections: [], ...payload } satisfies NetworkRequest, identity);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: canonicalize(record) });
  }
  return { url, post };
}

describe('actual signed room network HTTP boundary', () => {
  it('issues expiring Reploid-compatible TURN credentials without returning the shared secret', async () => {
    const secret = 'qualification-secret-that-is-not-a-production-secret';
    const { post } = await serverFixture({ D4DA_TURN_HOST: '127.0.0.1', D4DA_TURN_SHARED_SECRET: secret,
      D4DA_TURN_URLS: 'turn:127.0.0.1:34780?transport=udp,turn:127.0.0.1:34780?transport=tcp' });
    const identity = await createSigningIdentity(), response = await post(identity);
    expect(response.status).toBe(200); expect(response.headers.get('Cache-Control')).toBe('no-store');
    const bytes = await response.text(); expect(bytes).not.toContain(secret);
    const configuration = validateRtcConfiguration(JSON.parse(bytes));
    const turn = configuration.rtcConfig.iceServers![0];
    expect(turn.credential).toBe(createHmac('sha1', secret).update(turn.username!).digest('base64'));
    expect(Number(turn.username!.split(':')[0]) * 1000).toBe(Date.parse(configuration.expiresAt));
    expect(configuration.configured).toBe(true);
  });
  it('rejects forged identities, expired credentials requests, bad signatures and arbitrary payloads', async () => {
    const { post, url } = await serverFixture(); const identity = await createSigningIdentity();
    expect((await post(identity, { peerId: 'f'.repeat(40) })).status).toBe(400);
    expect((await post(identity, { expiresAt: new Date(Date.now() - 1).toISOString() })).status).toBe(400);
    expect((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"signal":"not signed"}' })).status).toBe(400);
    expect((await fetch(url)).status).toBe(405);
    expect((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(90000) })).status).toBe(413);
  });
  it('repeats signals until the correct recipient acknowledges them and bounds the payload to SDP', async () => {
    const { post } = await serverFixture(); const a = await createSigningIdentity(), b = await createSigningIdentity();
    const channel = 'a'.repeat(64), time = Date.now();
    const signal = await signRecord(ROOM_SIGNAL_SCHEMA, { channel, from: peer(a), to: peer(b), exchange: crypto.randomUUID(), kind: 'offer',
      sdp: { type: 'offer', sdp: 'v=0\r\n' }, createdAt: new Date(time).toISOString(), expiresAt: new Date(time + 120000).toISOString() } satisfies RoomSignal, a);
    expect((await post(a, { operation: 'publish', channel, signal })).status).toBe(200);
    for (let i = 0; i < 2; i++) {
      const response = await post(b, { operation: 'poll', channel });
      expect((await response.json()).signals).toEqual([signal]);
    }
    await post(a, { operation: 'poll', channel, acknowledgements: [signal.recordHash] });
    expect((await (await post(a, { operation: 'publish', channel, signal })).json()).delivered).toBe(false);
    expect((await (await post(b, { operation: 'poll', channel: 'b'.repeat(64) })).json()).signals).toEqual([]);
    expect((await (await post(b, { operation: 'poll', channel, acknowledgements: [signal.recordHash] })).json()).signals).toEqual([]);
    expect((await (await post(a, { operation: 'publish', channel, signal })).json()).delivered).toBe(true);
    const tampered = structuredClone(signal); tampered.payload.to = peer(a);
    expect((await post(a, { operation: 'publish', channel, signal: tampered })).status).toBe(400);
    const extra = await signRecord(ROOM_SIGNAL_SCHEMA, { ...signal.payload, sdp: { ...signal.payload.sdp, input: [1, 2, 3] } }, a);
    expect((await post(a, { operation: 'publish', channel, signal: extra as SignedRecord<RoomSignal> })).status).toBe(400);
    const outer = await signRecord(ROOM_SIGNAL_SCHEMA, { ...signal.payload, data: [1, 2, 3] }, a);
    expect((await post(a, { operation: 'publish', channel, signal: outer })).status).toBe(400);
    const rejected = await signRecord(ROOM_SIGNAL_SCHEMA, { ...signal.payload, exchange: crypto.randomUUID() }, a);
    await post(a, { operation: 'publish', channel, signal: rejected });
    await post(b, { operation: 'poll', channel, rejections: [rejected.recordHash] });
    const disposition = await (await post(a, { operation: 'publish', channel, signal: rejected })).json();
    expect(disposition).toMatchObject({ rejected: true, delivered: false });
  });
  it('fails closed when relay-only is requested without credentials, and refreshes per-session configuration', async () => {
    const { url } = await serverFixture(); const identity = await createSigningIdentity();
    const requests: number[] = [];
    const client = new RoomNetworkClient(identity, peer(identity), () => {}, async (_url, init) => { requests.push(Date.now()); return fetch(url, init); });
    try {
      expect((await client.rtcConfiguration()).iceTransportPolicy).toBe('all');
      await client.rtcConfiguration(); expect(requests).toHaveLength(1);
      await client.rtcConfiguration(true); expect(requests).toHaveLength(2);
      client.setRelayOnly(true);
      await expect(client.rtcConfiguration()).rejects.toThrow(/Relay-only/);
    } finally { client.close(); }
    await expect(client.rtcConfiguration()).rejects.toThrow(/closed/);
  });
  it('applies later valid signals after malformed and consumer-rejected entries, and acknowledges only after application', async () => {
    const sender = await createSigningIdentity(), receiver = await createSigningIdentity(), channel = 'c'.repeat(64);
    const time = Date.now();
    const makeSignal = () => signRecord(ROOM_SIGNAL_SCHEMA, { channel, from: peer(sender), to: peer(receiver),
      exchange: crypto.randomUUID(), kind: 'offer', sdp: { type: 'offer', sdp: 'v=0\r\n' },
      createdAt: new Date(time).toISOString(), expiresAt: new Date(time + 120000).toISOString() } satisfies RoomSignal, sender);
    const rejected = await makeSignal(), valid = await makeSignal();
    const requests: NetworkRequest[] = [], applied: string[] = [];
    let release!: () => void;
    const applying = new Promise<void>(resolve => { release = resolve; });
    const client = new RoomNetworkClient(receiver, peer(receiver), () => {}, async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as SignedRecord<NetworkRequest>;
      requests.push(request.payload);
      return Response.json({ signals: requests.length === 1 ? [null, { recordHash: 'invalid' }, rejected, valid] : [] });
    });
    try {
      client.listen(channel, time + 60000, async record => {
        if (record.recordHash === rejected.recordHash) throw new Error('Deliberately rejected stale exchange');
        applied.push(record.recordHash); await applying;
      });
      await vi.waitFor(() => expect(applied).toEqual([valid.recordHash]));
      expect(requests).toHaveLength(1); expect(requests[0].acknowledgements).toEqual([]);
      release();
      await vi.waitFor(() => expect(requests).toHaveLength(2), { timeout: 4000 });
      expect(requests[1].acknowledgements).toEqual([valid.recordHash]);
      expect(requests[1].rejections).toEqual([rejected.recordHash]);
      expect(client.status.rejectedSignals).toBe(3);
    } finally { release(); client.close(); }
  });
  it('does not accept a configuration after close even when a fetch ignores cancellation', async () => {
    const identity = await createSigningIdentity();
    let release!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { release = resolve; });
    let requested = false;
    const client = new RoomNetworkClient(identity, peer(identity), () => {}, async () => { requested = true; return pending; });
    const result = client.rtcConfiguration();
    const rejected = expect(result).rejects.toThrow(/closed/);
    await vi.waitFor(() => expect(requested).toBe(true)); client.close();
    release(Response.json({ configured: false, expiresAt: new Date(Date.now() + 60000).toISOString(), rtcConfig: { iceServers: [] } }));
    await rejected;
    expect(client.status.configured).toBe(false);
  });
  it('pages escaped SDP records by encoded bytes so the receiver can acknowledge the entire mailbox', async () => {
    const { post } = await serverFixture(), sender = await createSigningIdentity(), receiver = await createSigningIdentity();
    const channel = 'd'.repeat(64), time = Date.now(), signals: SignedRecord<RoomSignal>[] = [];
    for (let i = 0; i < 8; i++) {
      const signal = await signRecord(ROOM_SIGNAL_SCHEMA, { channel, from: peer(sender), to: peer(receiver), exchange: crypto.randomUUID(),
        kind: 'offer', sdp: { type: 'offer', sdp: 'a'.repeat(50000) + '\\'.repeat(13000) },
        createdAt: new Date(time).toISOString(), expiresAt: new Date(time + 120000).toISOString() } satisfies RoomSignal, sender);
      expect((await post(sender, { operation: 'publish', channel, signal })).status).toBe(200); signals.push(signal);
    }
    const first = await (await post(receiver, { operation: 'poll', channel })).text();
    expect(new TextEncoder().encode(first).length).toBeLessThanOrEqual(500000);
    const page = JSON.parse(first) as { signals: SignedRecord<RoomSignal>[] };
    expect(page.signals.length).toBeGreaterThan(0); expect(page.signals.length).toBeLessThan(8);
    const second = await (await post(receiver, { operation: 'poll', channel, acknowledgements: page.signals.map(signal => signal.recordHash) })).json();
    expect([...page.signals, ...second.signals]).toEqual(signals);
  });
  it('still polls and applies incoming signals while an outgoing destination repeatedly returns 429', async () => {
    const sender = await createSigningIdentity(), receiver = await createSigningIdentity(), channel = 'e'.repeat(64), time = Date.now();
    const incoming = await signRecord(ROOM_SIGNAL_SCHEMA, { channel, from: peer(sender), to: peer(receiver), exchange: crypto.randomUUID(),
      kind: 'restart', sdp: null, createdAt: new Date(time).toISOString(), expiresAt: new Date(time + 120000).toISOString() } satisfies RoomSignal, sender);
    let published = 0, applied = 0;
    const client = new RoomNetworkClient(receiver, peer(receiver), () => {}, async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as SignedRecord<NetworkRequest>;
      if (request.payload.operation === 'publish') { published++; return Response.json({ error: 'Full destination' }, { status: 429 }); }
      return Response.json({ signals: published > 0 && !applied ? [incoming] : [] });
    });
    try {
      client.listen(channel, time + 60000, async () => { applied++; });
      await client.send({ channel, to: peer(sender), exchange: crypto.randomUUID(), kind: 'restart', sdp: null });
      await vi.waitFor(() => expect(applied).toBe(1), { timeout: 5000 });
      expect(published).toBeGreaterThan(0); expect(client.status.retries).toBeGreaterThan(0);
    } finally { client.close(); }
  });
});
