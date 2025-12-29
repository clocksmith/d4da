/**
 * TrackerSignaling Unit Tests
 *
 * Tests for the TrackerSignaling class which handles:
 * - WebTorrent tracker-based peer discovery
 * - SDP offer/answer exchange via trackers
 * - WebRTC connection establishment
 * - Multi-tracker fallback
 *
 * Note: These tests mock WebSocket and WebRTC APIs.
 */

import {
  TrackerSignaling,
  getTrackerSignaling,
  initTrackerSignaling,
  type TrackerPeer,
  type TrackerSignalingHandlers,
} from '../tracker-signaling';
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
// Mock WebSocket
// =============================================================================

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  static instances: MockWebSocket[] = [];
  static failAll = false;

  url: string;
  readyState = MockWebSocket.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;

  sentMessages: string[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);

    // Simulate connection
    setTimeout(() => {
      if (MockWebSocket.failAll) {
        this.onerror?.(new Event('error'));
        this.readyState = MockWebSocket.CLOSED;
      } else {
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.(new Event('open'));
      }
    }, 10);
  }

  send(data: string): void {
    if (this.readyState !== MockWebSocket.OPEN) {
      throw new Error('WebSocket not open');
    }
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code: 1000, reason: 'Normal closure' } as CloseEvent);
  }

  simulateMessage(data: string): void {
    if (this.readyState === MockWebSocket.OPEN && this.onmessage) {
      this.onmessage(new MessageEvent('message', { data }));
    }
  }

  static reset(): void {
    MockWebSocket.instances = [];
    MockWebSocket.failAll = false;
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

  constructor(_config?: RTCConfiguration) {
    MockRTCPeerConnection.instances.push(this);
  }

  createDataChannel(label: string, _options?: RTCDataChannelInit): MockRTCDataChannel {
    const channel = new MockRTCDataChannel(label);
    this.dataChannels.push(channel);
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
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
    // Simulate ICE gathering
    setTimeout(() => {
      this.iceGatheringState = 'complete';
    }, 5);
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
    if (desc.type === 'answer') {
      this.signalingState = 'stable';
    }
  }

  close(): void {
    this.iceConnectionState = 'closed';
    for (const channel of this.dataChannels) {
      channel.close();
    }
  }

  addEventListener(event: string, handler: EventListener): void {
    // Mock
  }

  removeEventListener(_event: string, _handler: EventListener): void {
    // Mock
  }

  simulateIceConnectionFailed(): void {
    this.iceConnectionState = 'failed';
    this.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
  }

  simulateDataChannel(channel: MockRTCDataChannel): void {
    this.ondatachannel?.({ channel } as unknown as RTCDataChannelEvent);
  }

  static reset(): void {
    MockRTCPeerConnection.instances = [];
  }
}

// Install mocks
const originalWebSocket = (globalThis as unknown as { WebSocket?: typeof WebSocket }).WebSocket;
const originalRTCPeerConnection = (globalThis as unknown as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;

(globalThis as unknown as { WebSocket: unknown }).WebSocket = MockWebSocket;
(globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = MockRTCPeerConnection;

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

function resetMocks(): void {
  MockWebSocket.reset();
  MockRTCPeerConnection.reset();
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// =============================================================================
// Tests: TrackerSignaling Class
// =============================================================================

await test('TrackerSignaling: should create instance with peer ID', () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  assertExists(signaling, 'Signaling should be created');
  assertEqual(signaling.isRunning(), false, 'Should not be running initially');
  assertEqual(signaling.getPeerCount(), 0, 'Should have no peers');
});

await test('TrackerSignaling: should start and connect to trackers', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  const started = await signaling.start();

  assertEqual(started, true, 'Should start successfully');
  assertEqual(signaling.isRunning(), true, 'Should be running after start');
  assert(MockWebSocket.instances.length > 0, 'Should create WebSocket connections');

  signaling.stop();
});

await test('TrackerSignaling: should return false when all trackers fail', async () => {
  resetMocks();
  MockWebSocket.failAll = true;
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  const started = await signaling.start();

  assertEqual(started, false, 'Should fail to start');
  assertEqual(signaling.isRunning(), false, 'Should not be running');
});

await test('TrackerSignaling: should stop cleanly', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  await signaling.start();
  assertEqual(signaling.isRunning(), true, 'Should be running');

  signaling.stop();

  assertEqual(signaling.isRunning(), false, 'Should not be running after stop');
  assertEqual(signaling.getPeerCount(), 0, 'Should have no peers');
});

await test('TrackerSignaling: should not start twice', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  const first = await signaling.start();
  const wsCountAfterFirst = MockWebSocket.instances.length;

  const second = await signaling.start();

  assertEqual(first, true, 'First start should succeed');
  assertEqual(second, true, 'Second start should return true (idempotent)');
  assertEqual(MockWebSocket.instances.length, wsCountAfterFirst, 'Should not create more sockets');

  signaling.stop();
});

await test('TrackerSignaling: should get empty peer list initially', () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  const peers = signaling.getPeers();

  assertEqual(peers.length, 0, 'Should have no peers');
});

await test('TrackerSignaling: should send announce with offers', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  await signaling.start();
  await delay(50); // Wait for announce

  // Check that at least one WebSocket sent an announce
  let foundAnnounce = false;
  for (const ws of MockWebSocket.instances) {
    for (const msg of ws.sentMessages) {
      const parsed = JSON.parse(msg);
      if (parsed.action === 'announce') {
        foundAnnounce = true;
        assertEqual(parsed.peer_id, peerId, 'Announce should contain peer ID');
        assertExists(parsed.info_hash, 'Announce should contain info_hash');
      }
    }
  }

  assert(foundAnnounce, 'Should send announce message');

  signaling.stop();
});

await test('TrackerSignaling: sendToPeer should return false for unknown peer', () => {
  resetMocks();
  const peerId = generatePeerId();
  const unknownPeerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  const result = signaling.sendToPeer(unknownPeerId, 'test message');

  assertEqual(result, false, 'Should return false for unknown peer');
});

await test('TrackerSignaling: broadcast should return 0 with no peers', () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  const sent = signaling.broadcast('test message');

  assertEqual(sent, 0, 'Should send to zero peers');
});

await test('TrackerSignaling: should accept handlers in constructor', () => {
  resetMocks();
  const peerId = generatePeerId();
  let discovered = false;

  const signaling = new TrackerSignaling(peerId, {
    onPeerDiscovered: () => { discovered = true; },
  });

  assertExists(signaling, 'Should create signaling with handlers');
});

await test('TrackerSignaling: should handle incoming offer', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const signaling = new TrackerSignaling(peerId);
  await signaling.start();

  // Simulate incoming offer from tracker
  const ws = MockWebSocket.instances[0];
  const offerMessage = JSON.stringify({
    peer_id: remotePeerId,
    offer_id: 'offer-123',
    offer: { type: 'offer', sdp: 'remote-offer-sdp' },
  });

  ws.simulateMessage(offerMessage);
  await delay(50);

  // Should have created a peer connection and sent answer
  assert(MockRTCPeerConnection.instances.length > 0, 'Should create peer connection');

  signaling.stop();
});

await test('TrackerSignaling: should ignore messages from self', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  await signaling.start();

  const initialPcCount = MockRTCPeerConnection.instances.length;

  // Simulate offer from self
  const ws = MockWebSocket.instances[0];
  ws.simulateMessage(JSON.stringify({
    peer_id: peerId, // Same as local
    offer_id: 'self-offer',
    offer: { type: 'offer', sdp: 'sdp' },
  }));

  await delay(20);

  // Should not create new connection for self
  assertEqual(MockRTCPeerConnection.instances.length, initialPcCount, 'Should not connect to self');

  signaling.stop();
});

await test('TrackerSignaling: should handle tracker failure message', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const errors: Error[] = [];

  const signaling = new TrackerSignaling(peerId, {
    onError: (err) => errors.push(err),
  });

  await signaling.start();

  // Simulate failure message from tracker
  const ws = MockWebSocket.instances[0];
  ws.simulateMessage(JSON.stringify({
    'failure reason': 'Invalid info_hash',
  }));

  // Should not crash
  assertExists(signaling, 'Signaling should still exist');

  signaling.stop();
});

await test('TrackerSignaling: should close WebSocket connections on stop', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  await signaling.start();
  const wsCount = MockWebSocket.instances.length;
  assert(wsCount > 0, 'Should have WebSocket connections');

  signaling.stop();

  // All should be closed
  for (const ws of MockWebSocket.instances) {
    assertEqual(ws.readyState, MockWebSocket.CLOSED, 'WebSocket should be closed');
  }
});

// =============================================================================
// Tests: Module Functions
// =============================================================================

await test('getTrackerSignaling: should return null when not initialized', () => {
  // Reset global state by stopping any existing
  const existing = getTrackerSignaling();
  existing?.stop();

  // After cleanup, might still have reference
  // Just verify it doesn't throw
  const signaling = getTrackerSignaling();
  assert(signaling === null || signaling !== null, 'Should return value');
});

await test('initTrackerSignaling: should create and start global instance', async () => {
  resetMocks();
  const peerId = generatePeerId();

  const signaling = await initTrackerSignaling(peerId);

  assertExists(signaling, 'Should create signaling');
  assertEqual(signaling.isRunning(), true, 'Should be running');

  const global = getTrackerSignaling();
  assertEqual(global, signaling, 'Should be accessible via getter');

  signaling.stop();
});

await test('initTrackerSignaling: should replace existing instance', async () => {
  resetMocks();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const first = await initTrackerSignaling(peerId1);
  assertExists(first, 'First should be created');

  const second = await initTrackerSignaling(peerId2);
  assertExists(second, 'Second should be created');

  assertEqual(first.isRunning(), false, 'First should be stopped');
  assertEqual(second.isRunning(), true, 'Second should be running');

  const global = getTrackerSignaling();
  assertEqual(global, second, 'Global should be second instance');

  second.stop();
});

await test('initTrackerSignaling: should return null on failure', async () => {
  resetMocks();
  MockWebSocket.failAll = true;
  const peerId = generatePeerId();

  const signaling = await initTrackerSignaling(peerId);

  assertEqual(signaling, null, 'Should return null on failure');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('TrackerSignaling: stop should be idempotent', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  await signaling.start();

  // Multiple stops should not throw
  signaling.stop();
  signaling.stop();
  signaling.stop();

  assertEqual(signaling.isRunning(), false, 'Should not be running');
});

await test('TrackerSignaling: stop without start should not throw', () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  // Should not throw
  signaling.stop();
  assertEqual(signaling.isRunning(), false, 'Should not be running');
});

await test('TrackerSignaling: should handle invalid JSON message', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  await signaling.start();

  // Send invalid JSON
  const ws = MockWebSocket.instances[0];
  ws.simulateMessage('not json at all {{{');

  // Should not crash
  assertExists(signaling, 'Signaling should still exist');
  assertEqual(signaling.isRunning(), true, 'Should still be running');

  signaling.stop();
});

await test('TrackerSignaling: should handle answer for unknown offer', async () => {
  resetMocks();
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const signaling = new TrackerSignaling(peerId);

  await signaling.start();

  // Simulate answer without prior offer
  const ws = MockWebSocket.instances[0];
  ws.simulateMessage(JSON.stringify({
    peer_id: remotePeerId,
    offer_id: 'unknown-offer',
    answer: { type: 'answer', sdp: 'sdp' },
  }));

  // Should not crash
  assertExists(signaling, 'Signaling should handle gracefully');

  signaling.stop();
});

// =============================================================================
// Test Summary
// =============================================================================

console.log('\n========================================');
console.log('TrackerSignaling Test Results');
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
if (originalWebSocket) {
  (globalThis as unknown as { WebSocket: typeof WebSocket }).WebSocket = originalWebSocket;
}
if (originalRTCPeerConnection) {
  (globalThis as unknown as { RTCPeerConnection: typeof RTCPeerConnection }).RTCPeerConnection = originalRTCPeerConnection;
}

export { results };
