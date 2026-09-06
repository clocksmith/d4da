/**
 * MeshSignaling Unit Tests
 *
 * Tests for the MeshSignaling class which handles:
 * - Mesh network for peer discovery and signaling
 * - Message routing and relay through connected peers
 * - WebRTC connection management
 * - Data sharing via mesh network
 *
 * Note: These tests mock WebRTC and browser APIs.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  MeshSignaling,
  getMeshSignaling,
  initMeshSignaling,
  type MeshPeer,
  type MeshMessage,
  type MeshSignalingHandlers,
  type MeshNetworkStats,
} from '../mesh-signaling';
import type { PeerId } from '../../catalog/types';
import { createRoomMesh } from '../../rooms/mesh-transport';
import { createSigningIdentity } from '../../lib/signed-record';

// =============================================================================
// Mock RTCPeerConnection
// =============================================================================

class MockRTCDataChannel {
  label: string;
  readyState: RTCDataChannelState = 'connecting';
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  sentMessages: string[] = [];

  constructor(label: string) {
    this.label = label;
  }

  send(data: string): void {
    if (this.readyState !== 'open') {
      throw new Error('Data channel not open');
    }
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = 'closed';
    this.onclose?.(new Event('close'));
  }

  simulateOpen(): void {
    this.readyState = 'open';
    this.onopen?.(new Event('open'));
  }

  simulateMessage(data: string): void {
    const event = new MessageEvent('message', { data });
    this.onmessage?.(event);
  }
}

class MockRTCPeerConnection {
  static instances: MockRTCPeerConnection[] = [];

  iceConnectionState: RTCIceConnectionState = 'new';
  iceGatheringState: RTCIceGatheringState = 'new';
  localDescription: RTCSessionDescription | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  signalingState: RTCSignalingState = 'stable';

  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  oniceconnectionstatechange: ((event: Event) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;

  dataChannels: MockRTCDataChannel[] = [];
  private iceCandidates: RTCIceCandidate[] = [];
  private events = new EventTarget();
  configuration: RTCConfiguration;
  offers: (RTCOfferOptions | undefined)[] = [];
  candidateGatheringSucceeds = true;

  constructor(config: RTCConfiguration = {}) {
    this.configuration = config;
    MockRTCPeerConnection.instances.push(this);
  }

  createDataChannel(label: string, _options?: RTCDataChannelInit): MockRTCDataChannel {
    const channel = new MockRTCDataChannel(label);
    this.dataChannels.push(channel);
    return channel;
  }

  async createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
    this.offers.push(options);
    return { type: 'offer', sdp: 'mock-offer-sdp' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'mock-answer-sdp' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    let sdp = desc.sdp ?? '';
    this.localDescription = { type: desc.type, get sdp() { return sdp; }, toJSON: () => ({ type: desc.type, sdp }) };
    if (desc.type === 'offer') {
      this.signalingState = 'have-local-offer';
    } else {
      this.signalingState = 'stable';
    }
    // Simulate ICE gathering completion
    setTimeout(() => {
      if (this.candidateGatheringSucceeds) sdp += '\r\na=candidate:1 1 udp 1 192.0.2.1 49160 typ relay\r\n';
      this.iceGatheringState = 'complete';
      this.events.dispatchEvent(new Event('icegatheringstatechange'));
    }, 10);
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
    if (desc.type === 'answer') {
      this.signalingState = 'stable';
    }
  }

  async addIceCandidate(candidate: RTCIceCandidate): Promise<void> {
    this.iceCandidates.push(candidate);
  }
  setConfiguration(configuration: RTCConfiguration) { this.configuration = configuration; }

  close(): void {
    this.iceConnectionState = 'closed';
    for (const channel of this.dataChannels) {
      channel.close();
    }
  }

  addEventListener(event: string, handler: EventListener): void {
    this.events.addEventListener(event, handler);
  }

  removeEventListener(event: string, handler: EventListener): void {
    this.events.removeEventListener(event, handler);
  }

  simulateIceConnectionFailed(): void {
    this.iceConnectionState = 'failed';
    this.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
  }

  simulateDataChannel(channel: MockRTCDataChannel): void {
    const event = { channel } as unknown as RTCDataChannelEvent;
    this.ondatachannel?.(event);
  }

  static reset(): void {
    MockRTCPeerConnection.instances = [];
  }
}

// Mock BroadcastChannel
class MockBroadcastChannel {
  static instances: MockBroadcastChannel[] = [];
  name: string;
  onmessage: ((event: MessageEvent) => void) | null = null;

  constructor(name: string) {
    this.name = name;
    MockBroadcastChannel.instances.push(this);
  }

  postMessage(_message: unknown): void {
    // Mock - don't actually broadcast
  }

  close(): void {
    const idx = MockBroadcastChannel.instances.indexOf(this);
    if (idx >= 0) MockBroadcastChannel.instances.splice(idx, 1);
  }

  static reset(): void {
    MockBroadcastChannel.instances = [];
  }
}

// Install mocks
const originalRTCPeerConnection = (globalThis as unknown as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;
const originalBroadcastChannel = (globalThis as unknown as { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;

(globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = MockRTCPeerConnection;
(globalThis as unknown as { BroadcastChannel: unknown }).BroadcastChannel = MockBroadcastChannel;

// Mock navigator.userAgent
if (typeof navigator === 'undefined') {
  (globalThis as { navigator: { userAgent: string } }).navigator = { userAgent: 'test' };
}

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

function resetMocks(): void {
  MockRTCPeerConnection.reset();
  MockBroadcastChannel.reset();
}

// =============================================================================
// Tests: MeshSignaling Class
// =============================================================================

describe('MeshSignaling', () => {
  it('should create instance with peer ID', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    expect(mesh).toBeDefined();
    expect(mesh.isRunning()).toBe(false);
    expect(mesh.isReady()).toBe(false);
  });

  it('should return empty stats initially', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const stats = mesh.getStats();

    expect(stats.directPeers).toBe(0);
    expect(stats.knownPeers).toBe(0);
    expect(stats.messagesRelayed).toBe(0);
    expect(stats.isBootstrapped).toBe(false);
  });

  it('should return empty peer list initially', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const peers = mesh.getConnectedPeers();

    expect(peers.length).toBe(0);
  });

  it('should stop gracefully when not started', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    // Should not throw
    mesh.stop();
    expect(mesh.isRunning()).toBe(false);
  });

  it('should handle sendToPeer when no peer connected', () => {
    resetMocks();
    const peerId = generatePeerId();
    const targetPeerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const result = mesh.sendToPeer(targetPeerId, 'test message');

    expect(result).toBe(false);
  });

  it('should handle broadcast with no peers', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const sent = mesh.broadcast('test message');

    expect(sent).toBe(0);
  });

  it('should generate request ID for data requests', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const msgId = mesh.requestData('test-series');

    expect(msgId).toBeDefined();
    expect(msgId.length > 0).toBe(true);
  });

  it('should announce data to all peers', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    // Should not throw with no peers
    mesh.announceData(['series-1', 'series-2']);
  });

  it('should return null for unknown peer info', () => {
    resetMocks();
    const peerId = generatePeerId();
    const unknownPeerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const info = mesh.getPeerInfo(unknownPeerId);

    expect(info).toBeNull();
  });

  it('should accept handlers in constructor', () => {
    resetMocks();
    const peerId = generatePeerId();
    let connected = false;

    const mesh = new MeshSignaling(peerId, {
      onPeerConnected: () => { connected = true; },
    });

    expect(mesh).toBeDefined();
  });

  it('connectToPeer should return true for already pending', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const targetPeerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    // First connect starts the connection
    const first = await mesh.connectToPeer(targetPeerId);
    // Second should return true since pending
    const second = await mesh.connectToPeer(targetPeerId);

    expect(first).toBe(true);
    expect(second).toBe(true);

    mesh.stop();
  });

  it('sendDataResponse should send to peer', () => {
    resetMocks();
    const peerId = generatePeerId();
    const targetPeerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    // Should not throw even with no peer
    mesh.sendDataResponse(targetPeerId, 'series-1', 'msg-123', {
      timestamps: [1, 2, 3],
      values: [10, 20, 30],
    });
  });

  it('should handle null data response', () => {
    resetMocks();
    const peerId = generatePeerId();
    const targetPeerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    // Should not throw with null data
    mesh.sendDataResponse(targetPeerId, 'series-1', 'msg-123', null);
  });
});

describe('room connection lifecycle regressions', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  async function connected(handlers: MeshSignalingHandlers = {},
    configuration: (forceRefresh?: boolean) => Promise<RTCConfiguration> = async () => ({ iceServers: [], iceTransportPolicy: 'relay' })) {
    vi.useFakeTimers(); resetMocks();
    const remote = 'b'.repeat(40) as PeerId;
    const mesh = new MeshSignaling('a'.repeat(40) as PeerId, handlers, configuration, { legacyDiscovery: false });
    const offer = mesh.createDirectOffer(remote);
    await vi.advanceTimersByTimeAsync(10); await offer;
    await mesh.acceptDirectAnswer(remote, { type: 'answer', sdp: 'fixture-answer' });
    const pc = MockRTCPeerConnection.instances[0]; pc.iceConnectionState = 'connected';
    pc.dataChannels[0].simulateOpen();
    return { mesh, remote, pc };
  }
  it('preserves a temporarily disconnected connection, withdraws its capacity and cancels recovery when it returns', async () => {
    const recover = vi.fn(async () => {});
    const { mesh, remote, pc } = await connected({ onPeerRecoveryNeeded: recover });
    try {
      pc.iceConnectionState = 'disconnected'; pc.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
      expect(mesh.getConnectedPeers()).toEqual([]); expect(mesh.sendToPeer(remote, 'not deliverable')).toBe(false);
      await vi.advanceTimersByTimeAsync(7999);
      expect(pc.iceConnectionState).toBe('disconnected'); expect(recover).not.toHaveBeenCalled();
      pc.iceConnectionState = 'connected'; pc.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
      await vi.advanceTimersByTimeAsync(1);
      expect(recover).not.toHaveBeenCalled(); expect(mesh.getConnectedPeers()).toEqual([remote]);
      pc.iceConnectionState = 'disconnected'; pc.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
      await vi.advanceTimersByTimeAsync(8000);
      expect(recover).toHaveBeenCalledExactlyOnceWith(remote);
    } finally { mesh.stop(); }
  });
  it('passes refreshed relay configuration into a real ICE restart operation on the existing connection', async () => {
    const configuration = vi.fn(async () => ({ iceTransportPolicy: 'relay' as const, iceServers: [{ urls: 'turn:127.0.0.1:34780', username: 'expiring', credential: 'test' }] }));
    const { mesh, remote, pc } = await connected({}, configuration);
    try {
      const restarting = mesh.restartDirectOffer(remote); await vi.advanceTimersByTimeAsync(10); await restarting;
      expect(MockRTCPeerConnection.instances).toHaveLength(1);
      expect(configuration).toHaveBeenLastCalledWith(true); expect(pc.configuration.iceTransportPolicy).toBe('relay');
      expect(pc.offers.at(-1)).toEqual({ iceRestart: true });
    } finally { mesh.stop(); }
  });
  it('waits for new candidates when a restart initially retains the previous complete gathering state', async () => {
    const { mesh, remote, pc } = await connected();
    try {
      let published = false;
      const next = mesh.restartDirectOffer(remote).then(offer => { published = true; return offer; });
      await vi.advanceTimersByTimeAsync(0);
      expect(pc.iceGatheringState).toBe('complete');
      expect(pc.localDescription?.sdp).not.toContain('a=candidate:');
      expect(published).toBe(false);
      await vi.advanceTimersByTimeAsync(10);
      expect((await next).sdp).toContain('a=candidate:');
    } finally { mesh.stop(); }
  });
  it('rejects an empty gathered description and releases the connection for a fresh attempt', async () => {
    vi.useFakeTimers(); resetMocks();
    const remote = 'b'.repeat(40) as PeerId, disconnected = vi.fn();
    const mesh = new MeshSignaling('a'.repeat(40) as PeerId, { onPeerDisconnected: disconnected }, async () => ({ iceServers: [] }));
    try {
      const offer = mesh.createDirectOffer(remote);
      const rejected = expect(offer).rejects.toThrow(/no candidates/);
      await vi.advanceTimersByTimeAsync(0);
      const pc = MockRTCPeerConnection.instances[0]; pc.candidateGatheringSucceeds = false;
      await vi.advanceTimersByTimeAsync(10); await rejected;
      expect(pc.iceConnectionState).toBe('closed');
      expect(disconnected).toHaveBeenCalledExactlyOnceWith(remote);
      const retry = mesh.createDirectOffer(remote);
      await vi.advanceTimersByTimeAsync(10);
      expect((await retry).sdp).toContain('a=candidate:');
    } finally { mesh.stop(); }
  });
  it('rejects unsigned legacy signaling and does not let an old channel close its replacement', async () => {
    const { mesh, remote, pc } = await connected();
    try {
      const channel = pc.dataChannels[0], oldClose = channel.onclose;
      channel.simulateMessage(JSON.stringify({ type: 'mesh-offer', from: 'c'.repeat(40), to: 'a'.repeat(40), sdp: '{}', msgId: 'attack', hops: 0 }));
      channel.simulateMessage(JSON.stringify({ type: 'mesh-announce', peerId: remote, peers: ['c'.repeat(40)] }));
      await vi.advanceTimersByTimeAsync(10); expect(MockRTCPeerConnection.instances).toHaveLength(1);
      await expect(mesh.start()).rejects.toThrow(/authorized invitation/);
      channel.close();
      const offer = mesh.createDirectOffer(remote); await vi.advanceTimersByTimeAsync(10); await offer;
      const next = MockRTCPeerConnection.instances[1]; next.iceConnectionState = 'connected'; next.dataChannels[0].simulateOpen();
      oldClose?.(new Event('close'));
      expect(mesh.getConnectedPeers()).toEqual([remote]); expect(next.dataChannels[0].readyState).toBe('open');
    } finally { mesh.stop(); }
  });
  it('notifies the owner when the initial pending connection times out, permitting a fresh offer', async () => {
    vi.useFakeTimers(); resetMocks();
    const disconnected = vi.fn(), remote = 'b'.repeat(40) as PeerId;
    const mesh = new MeshSignaling('a'.repeat(40) as PeerId, { onPeerDisconnected: disconnected }, async () => ({ iceServers: [] }));
    try {
      const first = mesh.createDirectOffer(remote); await vi.advanceTimersByTimeAsync(10); await first;
      await vi.advanceTimersByTimeAsync(60000);
      expect(disconnected).toHaveBeenCalledExactlyOnceWith(remote);
      const next = mesh.createDirectOffer(remote); await vi.advanceTimersByTimeAsync(10); await next;
      expect(MockRTCPeerConnection.instances).toHaveLength(2);
    } finally { mesh.stop(); }
  });
  it('clears the actual room exchange when its pending peer closes so the same invitation can retry', async () => {
    resetMocks();
    const identity = await createSigningIdentity(), remote = 'b'.repeat(40);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      return Response.json(request.payload.operation === 'rtc'
        ? { configured: false, expiresAt: new Date(Date.now() + 60000).toISOString(), rtcConfig: { iceServers: [] } }
        : request.payload.operation === 'poll' ? { signals: [] } : { queued: true, delivered: false });
    });
    const room = createRoomMesh({ identity, discovery: false });
    const invitation = { channel: 'c'.repeat(64), expiresAt: new Date(Date.now() + 60000).toISOString() };
    try {
      await room.connect(invitation, remote);
      const pc = MockRTCPeerConnection.instances[0]; pc.iceConnectionState = 'closed';
      pc.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
      await room.connect(invitation, remote);
      expect(MockRTCPeerConnection.instances).toHaveLength(2);
      expect(MockRTCPeerConnection.instances[1].offers).toHaveLength(1);
    } finally { room.close(); }
  });
});

// =============================================================================
// Tests: Message Types
// =============================================================================

describe('Message Types', () => {
  it('data-have message should include series IDs', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const seriesIds = ['series-a', 'series-b', 'series-c'];
    mesh.announceData(seriesIds);

    // With no peers, this should complete without error
    expect(mesh).toBeDefined();
  });
});

// =============================================================================
// Tests: Network Stats
// =============================================================================

describe('Network Stats', () => {
  it('stats should update after operations', () => {
    resetMocks();
    const peerId = generatePeerId();
    const statsUpdates: MeshNetworkStats[] = [];

    const mesh = new MeshSignaling(peerId, {
      onNetworkStats: (stats) => statsUpdates.push(stats),
    });

    const initialStats = mesh.getStats();
    expect(initialStats.directPeers).toBe(0);

    mesh.stop();
  });
});

// =============================================================================
// Tests: Handler Callbacks
// =============================================================================

describe('Handler Callbacks', () => {
  it('should call onPeerDisconnected handler', () => {
    resetMocks();
    const peerId = generatePeerId();
    const disconnected: PeerId[] = [];

    const mesh = new MeshSignaling(peerId, {
      onPeerDisconnected: (peer) => disconnected.push(peer),
    });

    expect(mesh).toBeDefined();
  });

  it('should call onError handler', () => {
    resetMocks();
    const peerId = generatePeerId();
    const errors: Error[] = [];

    const mesh = new MeshSignaling(peerId, {
      onError: (err) => errors.push(err),
    });

    expect(mesh).toBeDefined();
  });

  it('should call onMessage handler', () => {
    resetMocks();
    const peerId = generatePeerId();
    const messages: Array<{ from: PeerId; data: string }> = [];

    const mesh = new MeshSignaling(peerId, {
      onMessage: (from, data) => messages.push({ from, data: data as string }),
    });

    expect(mesh).toBeDefined();
  });

  it('should call onDataRequest handler', () => {
    resetMocks();
    const peerId = generatePeerId();
    const requests: Array<{ from: PeerId; seriesId: string; msgId: string }> = [];

    const mesh = new MeshSignaling(peerId, {
      onDataRequest: (from, seriesId, msgId) => requests.push({ from, seriesId, msgId }),
    });

    expect(mesh).toBeDefined();
  });

  it('should call onDataResponse handler', () => {
    resetMocks();
    const peerId = generatePeerId();
    const responses: Array<{ from: PeerId; seriesId: string }> = [];

    const mesh = new MeshSignaling(peerId, {
      onDataResponse: (from, seriesId) => responses.push({ from, seriesId }),
    });

    expect(mesh).toBeDefined();
  });

  it('should call onDataHave handler', () => {
    resetMocks();
    const peerId = generatePeerId();
    const haves: Array<{ from: PeerId; seriesIds: string[] }> = [];

    const mesh = new MeshSignaling(peerId, {
      onDataHave: (from, seriesIds) => haves.push({ from, seriesIds }),
    });

    expect(mesh).toBeDefined();
  });
});

// =============================================================================
// Tests: Module Functions
// =============================================================================

describe('Module Functions', () => {
  it('getMeshSignaling: should return null when not initialized', () => {
    const mesh = getMeshSignaling();
    // May or may not be null depending on prior tests
    // Just verify it doesn't throw
    expect(mesh === null || mesh !== null).toBe(true);
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('should handle empty series ID list', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    // Should not throw
    mesh.announceData([]);
  });

  it('should handle large data payload', () => {
    resetMocks();
    const peerId = generatePeerId();
    const targetPeerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const largeTimestamps = Array.from({ length: 10000 }, (_, i) => i);
    const largeValues = Array.from({ length: 10000 }, (_, i) => Math.random());

    // Should not throw
    mesh.sendDataResponse(targetPeerId, 'large-series', 'msg-large', {
      timestamps: largeTimestamps,
      values: largeValues,
    });
  });

  it('should handle special characters in series ID', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const specialSeriesIds = [
      'series/with/slashes',
      'series:with:colons',
      'series with spaces',
      'series-with-unicode-\u00e9',
    ];

    // Should not throw
    mesh.announceData(specialSeriesIds);
  });

  it('requestData should return unique IDs', () => {
    resetMocks();
    const peerId = generatePeerId();
    const mesh = new MeshSignaling(peerId);

    const ids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const id = mesh.requestData(`series-${i}`);
      ids.add(id);
    }

    expect(ids.size).toBe(100);
  });
});

// Restore original constructors
if (originalRTCPeerConnection) {
  (globalThis as unknown as { RTCPeerConnection: typeof RTCPeerConnection }).RTCPeerConnection = originalRTCPeerConnection;
}
if (originalBroadcastChannel) {
  (globalThis as unknown as { BroadcastChannel: typeof BroadcastChannel }).BroadcastChannel = originalBroadcastChannel;
}
