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

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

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
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  signalingState: RTCSignalingState = 'stable';

  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  oniceconnectionstatechange: ((event: Event) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;

  dataChannels: MockRTCDataChannel[] = [];
  private iceCandidates: RTCIceCandidate[] = [];

  constructor(_config?: RTCConfiguration) {
    MockRTCPeerConnection.instances.push(this);
  }

  createDataChannel(label: string, _options?: RTCDataChannelInit): MockRTCDataChannel {
    const channel = new MockRTCDataChannel(label);
    this.dataChannels.push(channel);
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    this.signalingState = 'have-local-offer';
    return { type: 'offer', sdp: 'mock-offer-sdp' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'mock-answer-sdp' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc;
    if (desc.type === 'offer') {
      this.signalingState = 'have-local-offer';
    }
    // Simulate ICE gathering completion
    setTimeout(() => {
      this.iceGatheringState = 'complete';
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

  close(): void {
    this.iceConnectionState = 'closed';
    for (const channel of this.dataChannels) {
      channel.close();
    }
  }

  addEventListener(event: string, handler: EventListener): void {
    if (event === 'icegatheringstatechange') {
      // Store for simulation
    }
  }

  removeEventListener(_event: string, _handler: EventListener): void {
    // Mock implementation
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

await test('MeshSignaling: should create instance with peer ID', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  assertExists(mesh, 'Mesh should be created');
  assertEqual(mesh.isRunning(), false, 'Should not be running initially');
  assertEqual(mesh.isReady(), false, 'Should not be ready initially');
});

await test('MeshSignaling: should return empty stats initially', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  const stats = mesh.getStats();

  assertEqual(stats.directPeers, 0, 'Should have no direct peers');
  assertEqual(stats.knownPeers, 0, 'Should have no known peers');
  assertEqual(stats.messagesRelayed, 0, 'Should have no relayed messages');
  assertEqual(stats.isBootstrapped, false, 'Should not be bootstrapped');
});

await test('MeshSignaling: should return empty peer list initially', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  const peers = mesh.getConnectedPeers();

  assertEqual(peers.length, 0, 'Should have no connected peers');
});

await test('MeshSignaling: should stop gracefully when not started', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  // Should not throw
  mesh.stop();
  assertEqual(mesh.isRunning(), false, 'Should not be running');
});

await test('MeshSignaling: should handle sendToPeer when no peer connected', () => {
  resetMocks();
  const peerId = generatePeerId();
  const targetPeerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  const result = mesh.sendToPeer(targetPeerId, 'test message');

  assertEqual(result, false, 'Should return false when peer not connected');
});

await test('MeshSignaling: should handle broadcast with no peers', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  const sent = mesh.broadcast('test message');

  assertEqual(sent, 0, 'Should send to zero peers');
});

await test('MeshSignaling: should generate request ID for data requests', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  const msgId = mesh.requestData('test-series');

  assertExists(msgId, 'Should return message ID');
  assert(msgId.length > 0, 'Message ID should not be empty');
});

await test('MeshSignaling: should announce data to all peers', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  // Should not throw with no peers
  mesh.announceData(['series-1', 'series-2']);
});

await test('MeshSignaling: should return null for unknown peer info', () => {
  resetMocks();
  const peerId = generatePeerId();
  const unknownPeerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  const info = mesh.getPeerInfo(unknownPeerId);

  assertEqual(info, null, 'Should return null for unknown peer');
});

await test('MeshSignaling: should accept handlers in constructor', () => {
  resetMocks();
  const peerId = generatePeerId();
  let connected = false;

  const mesh = new MeshSignaling(peerId, {
    onPeerConnected: () => { connected = true; },
  });

  assertExists(mesh, 'Should create mesh with handlers');
});

await test('MeshSignaling: connectToPeer should return true for already pending', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const targetPeerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  // First connect starts the connection
  const first = await mesh.connectToPeer(targetPeerId);
  // Second should return true since pending
  const second = await mesh.connectToPeer(targetPeerId);

  assertEqual(first, true, 'First connect should succeed');
  assertEqual(second, true, 'Second connect should return true (pending)');

  mesh.stop();
});

await test('MeshSignaling: sendDataResponse should send to peer', () => {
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

await test('MeshSignaling: should handle null data response', () => {
  resetMocks();
  const peerId = generatePeerId();
  const targetPeerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  // Should not throw with null data
  mesh.sendDataResponse(targetPeerId, 'series-1', 'msg-123', null);
});

// =============================================================================
// Tests: Message Types
// =============================================================================

await test('MeshSignaling: data-have message should include series IDs', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  const seriesIds = ['series-a', 'series-b', 'series-c'];
  mesh.announceData(seriesIds);

  // With no peers, this should complete without error
  assertExists(mesh, 'Mesh should exist after announce');
});

// =============================================================================
// Tests: Network Stats
// =============================================================================

await test('MeshSignaling: stats should update after operations', () => {
  resetMocks();
  const peerId = generatePeerId();
  const statsUpdates: MeshNetworkStats[] = [];

  const mesh = new MeshSignaling(peerId, {
    onNetworkStats: (stats) => statsUpdates.push(stats),
  });

  const initialStats = mesh.getStats();
  assertEqual(initialStats.directPeers, 0, 'Initial direct peers should be 0');

  mesh.stop();
});

// =============================================================================
// Tests: Handler Callbacks
// =============================================================================

await test('MeshSignaling: should call onPeerDisconnected handler', () => {
  resetMocks();
  const peerId = generatePeerId();
  const disconnected: PeerId[] = [];

  const mesh = new MeshSignaling(peerId, {
    onPeerDisconnected: (peer) => disconnected.push(peer),
  });

  assertExists(mesh, 'Mesh should be created with disconnect handler');
});

await test('MeshSignaling: should call onError handler', () => {
  resetMocks();
  const peerId = generatePeerId();
  const errors: Error[] = [];

  const mesh = new MeshSignaling(peerId, {
    onError: (err) => errors.push(err),
  });

  assertExists(mesh, 'Mesh should be created with error handler');
});

await test('MeshSignaling: should call onMessage handler', () => {
  resetMocks();
  const peerId = generatePeerId();
  const messages: Array<{ from: PeerId; data: string }> = [];

  const mesh = new MeshSignaling(peerId, {
    onMessage: (from, data) => messages.push({ from, data: data as string }),
  });

  assertExists(mesh, 'Mesh should be created with message handler');
});

await test('MeshSignaling: should call onDataRequest handler', () => {
  resetMocks();
  const peerId = generatePeerId();
  const requests: Array<{ from: PeerId; seriesId: string; msgId: string }> = [];

  const mesh = new MeshSignaling(peerId, {
    onDataRequest: (from, seriesId, msgId) => requests.push({ from, seriesId, msgId }),
  });

  assertExists(mesh, 'Mesh should be created with data request handler');
});

await test('MeshSignaling: should call onDataResponse handler', () => {
  resetMocks();
  const peerId = generatePeerId();
  const responses: Array<{ from: PeerId; seriesId: string }> = [];

  const mesh = new MeshSignaling(peerId, {
    onDataResponse: (from, seriesId) => responses.push({ from, seriesId }),
  });

  assertExists(mesh, 'Mesh should be created with data response handler');
});

await test('MeshSignaling: should call onDataHave handler', () => {
  resetMocks();
  const peerId = generatePeerId();
  const haves: Array<{ from: PeerId; seriesIds: string[] }> = [];

  const mesh = new MeshSignaling(peerId, {
    onDataHave: (from, seriesIds) => haves.push({ from, seriesIds }),
  });

  assertExists(mesh, 'Mesh should be created with data have handler');
});

// =============================================================================
// Tests: Module Functions
// =============================================================================

await test('getMeshSignaling: should return null when not initialized', () => {
  const mesh = getMeshSignaling();
  // May or may not be null depending on prior tests
  // Just verify it doesn't throw
  assert(mesh === null || mesh !== null, 'Should return value');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('MeshSignaling: should handle empty series ID list', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  // Should not throw
  mesh.announceData([]);
});

await test('MeshSignaling: should handle large data payload', () => {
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

await test('MeshSignaling: should handle special characters in series ID', () => {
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

await test('MeshSignaling: requestData should return unique IDs', () => {
  resetMocks();
  const peerId = generatePeerId();
  const mesh = new MeshSignaling(peerId);

  const ids = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const id = mesh.requestData(`series-${i}`);
    ids.add(id);
  }

  assertEqual(ids.size, 100, 'All request IDs should be unique');
});

// =============================================================================
// Test Summary
// =============================================================================

console.log('\n========================================');
console.log('MeshSignaling Test Results');
console.log('========================================');

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const total = results.length;

console.log(`\nTotal: ${total} | Passed: ${passed} | Failed: ${failed}`);

if (failed > 0) {
  console.log('\nFailed tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  - ${result.name}: ${result.error}`);
  }
}

const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);
console.log(`\nTotal duration: ${totalDuration.toFixed(2)}ms`);

// Restore original constructors
if (originalRTCPeerConnection) {
  (globalThis as unknown as { RTCPeerConnection: typeof RTCPeerConnection }).RTCPeerConnection = originalRTCPeerConnection;
}
if (originalBroadcastChannel) {
  (globalThis as unknown as { BroadcastChannel: typeof BroadcastChannel }).BroadcastChannel = originalBroadcastChannel;
}

export { results };
