/**
 * PeerRelaySignaling Unit Tests
 *
 * Tests for the PeerRelaySignaling class which handles:
 * - Peer-to-peer signaling relay network
 * - Message routing through connected peers
 * - Relay announcement and bootstrap
 * - Direct and gossip message delivery
 *
 * Note: These tests mock DHT and WebRTC APIs.
 */

import {
  PeerRelaySignaling,
  createPeerRelaySignaling,
  getPeerRelaySignaling,
  initPeerRelaySignaling,
  type PeerRelayHandlers,
  type RelayMessage,
  type PeerConnectionInfo,
} from '../peer-relay-signaling';
import type { PeerId, Hash } from '../../catalog/types';
import type { Result } from '../../lib/result';
import { ok, err } from '../../lib/result';
import type { KademliaDHT } from '../dht';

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
// Mock DHT
// =============================================================================

class MockDHT implements Partial<KademliaDHT> {
  private store = new Map<string, string>();
  putCalls: Array<{ key: Hash; value: string }> = [];
  getCalls: string[] = [];

  async put(key: Hash, value: string, _ttl?: number): Promise<Result<void, Error>> {
    this.putCalls.push({ key, value });
    this.store.set(key, value);
    return ok(undefined);
  }

  async get(key: Hash): Promise<Result<string | null, Error>> {
    this.getCalls.push(key);
    return ok(this.store.get(key) ?? null);
  }

  reset(): void {
    this.store.clear();
    this.putCalls = [];
    this.getCalls = [];
  }
}

// =============================================================================
// Mock RTCDataChannel
// =============================================================================

class MockRTCDataChannel {
  label: string;
  readyState: RTCDataChannelState = 'open';
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;

  sentMessages: string[] = [];

  constructor(label: string = 'test') {
    this.label = label;
  }

  send(data: string): void {
    if (this.readyState !== 'open') {
      throw new Error('Channel not open');
    }
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = 'closed';
    this.onclose?.();
  }

  simulateMessage(data: string): void {
    const event = new MessageEvent('message', { data });
    this.onmessage?.(event);
  }
}

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

// =============================================================================
// Tests: PeerRelaySignaling Class
// =============================================================================

await test('PeerRelaySignaling: should create instance', () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);

  assertExists(signaling, 'Should create signaling');
  assertEqual(signaling.isRunning(), false, 'Should not be running initially');
  assertEqual(signaling.getPeerId(), peerId, 'Should have correct peer ID');
  assertEqual(signaling.getConnectedPeersCount(), 0, 'Should have no connected peers');
});

await test('PeerRelaySignaling: should start successfully', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  const result = await signaling.start();

  assert(result.ok, 'Should start successfully');
  assertEqual(signaling.isRunning(), true, 'Should be running after start');

  signaling.stop();
});

await test('PeerRelaySignaling: should announce as relay on start', async () => {
  const dht = new MockDHT();
  const peerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht as unknown as KademliaDHT, peerId);
  await signaling.start();

  // Should have announced as relay
  const relayPut = dht.putCalls.find(c => c.key.includes('relay/'));
  assertExists(relayPut, 'Should announce as relay');
  assert(relayPut.key.includes(peerId), 'Relay key should contain peer ID');

  const relayInfo = JSON.parse(relayPut.value);
  assertEqual(relayInfo.peerId, peerId, 'Relay info should contain peer ID');

  signaling.stop();
});

await test('PeerRelaySignaling: should stop successfully', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();
  assertEqual(signaling.isRunning(), true, 'Should be running');

  signaling.stop();

  assertEqual(signaling.isRunning(), false, 'Should not be running after stop');
});

await test('PeerRelaySignaling: should not start twice', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);

  const first = await signaling.start();
  const second = await signaling.start();

  assert(first.ok, 'First start should succeed');
  assert(second.ok, 'Second start should succeed (idempotent)');

  signaling.stop();
});

await test('PeerRelaySignaling: should register peer connection', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const connected: PeerId[] = [];

  const signaling = new PeerRelaySignaling(dht, peerId, {
    onPeerConnected: (peer) => connected.push(peer),
  });

  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  assertEqual(signaling.getConnectedPeersCount(), 1, 'Should have one connected peer');
  assertEqual(connected.length, 1, 'Should trigger onPeerConnected');
  assertEqual(connected[0], remotePeerId, 'Should connect correct peer');

  signaling.stop();
});

await test('PeerRelaySignaling: should send offer directly to connected peer', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  const result = await signaling.sendOffer(remotePeerId, 'test-sdp-offer');

  assert(result.ok, 'Should send offer successfully');
  assertEqual(channel.sentMessages.length, 1, 'Should send one message');

  const message = JSON.parse(channel.sentMessages[0]) as { type: string; from?: PeerId; to?: PeerId };
  assertEqual(message.type, 'relay-offer', 'Should be relay-offer type');
  assertEqual(message.from, peerId, 'Should be from local peer');
  assertEqual(message.to, remotePeerId, 'Should be to remote peer');

  signaling.stop();
});

await test('PeerRelaySignaling: should send answer directly to connected peer', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  const result = await signaling.sendAnswer(remotePeerId, 'test-sdp-answer');

  assert(result.ok, 'Should send answer successfully');

  const message: RelayMessage = JSON.parse(channel.sentMessages[0]);
  assertEqual(message.type, 'relay-answer', 'Should be relay-answer type');

  signaling.stop();
});

await test('PeerRelaySignaling: should send ICE candidate directly to connected peer', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  const candidate: RTCIceCandidateInit = {
    candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };

  const result = await signaling.sendIceCandidate(remotePeerId, candidate);

  assert(result.ok, 'Should send ICE candidate successfully');

  const message: RelayMessage = JSON.parse(channel.sentMessages[0]);
  assertEqual(message.type, 'relay-ice', 'Should be relay-ice type');

  signaling.stop();
});

await test('PeerRelaySignaling: should gossip message when no direct connection', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const targetPeerId = generatePeerId();
  const relayPeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  // Register a relay peer (not the target)
  const relayChannel = new MockRTCDataChannel();
  signaling.registerPeerConnection(relayPeerId, relayChannel as unknown as RTCDataChannel);

  // Send to target (not directly connected)
  const result = await signaling.sendOffer(targetPeerId, 'test-sdp');

  assert(result.ok, 'Should gossip offer successfully');
  assertEqual(relayChannel.sentMessages.length, 1, 'Should gossip via relay');

  signaling.stop();
});

await test('PeerRelaySignaling: should fail gossip with no peers', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const targetPeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const result = await signaling.sendOffer(targetPeerId, 'test-sdp');

  assert(!result.ok, 'Should fail with no peers to relay');

  signaling.stop();
});

await test('PeerRelaySignaling: should receive offer via handler', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const offers: Array<{ from: PeerId; sdp: string }> = [];

  const signaling = new PeerRelaySignaling(dht, peerId, {
    onOffer: (from, sdp) => offers.push({ from, sdp }),
  });

  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  // Simulate receiving an offer
  const offerMessage: RelayMessage = {
    type: 'relay-offer',
    from: remotePeerId,
    to: peerId,
    sdp: 'incoming-sdp-offer',
    hops: 0,
    messageId: 'msg-123',
  };

  channel.simulateMessage(JSON.stringify(offerMessage));

  assertEqual(offers.length, 1, 'Should receive one offer');
  assertEqual(offers[0].from, remotePeerId, 'Offer should be from remote peer');
  assertEqual(offers[0].sdp, 'incoming-sdp-offer', 'Should have correct SDP');

  signaling.stop();
});

await test('PeerRelaySignaling: should receive answer via handler', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const answers: Array<{ from: PeerId; sdp: string }> = [];

  const signaling = new PeerRelaySignaling(dht, peerId, {
    onAnswer: (from, sdp) => answers.push({ from, sdp }),
  });

  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  const answerMessage: RelayMessage = {
    type: 'relay-answer',
    from: remotePeerId,
    to: peerId,
    sdp: 'incoming-sdp-answer',
    hops: 0,
    messageId: 'msg-456',
  };

  channel.simulateMessage(JSON.stringify(answerMessage));

  assertEqual(answers.length, 1, 'Should receive one answer');

  signaling.stop();
});

await test('PeerRelaySignaling: should receive ICE candidate via handler', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const candidates: Array<{ from: PeerId; candidate: RTCIceCandidateInit }> = [];

  const signaling = new PeerRelaySignaling(dht, peerId, {
    onIceCandidate: (from, candidate) => candidates.push({ from, candidate }),
  });

  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  const iceMessage: RelayMessage = {
    type: 'relay-ice',
    from: remotePeerId,
    to: peerId,
    candidate: { candidate: 'test-ice', sdpMid: '0', sdpMLineIndex: 0 },
    hops: 0,
    messageId: 'msg-789',
  };

  channel.simulateMessage(JSON.stringify(iceMessage));

  assertEqual(candidates.length, 1, 'Should receive one ICE candidate');

  signaling.stop();
});

await test('PeerRelaySignaling: should relay messages not for us', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();
  const targetPeerId = generatePeerId();
  const relayPeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  // Register two peers
  const senderChannel = new MockRTCDataChannel();
  const relayChannel = new MockRTCDataChannel();
  signaling.registerPeerConnection(senderPeerId, senderChannel as unknown as RTCDataChannel);
  signaling.registerPeerConnection(relayPeerId, relayChannel as unknown as RTCDataChannel);

  // Receive message for someone else
  const message: RelayMessage = {
    type: 'relay-offer',
    from: senderPeerId,
    to: targetPeerId, // Not us!
    sdp: 'relay-this-sdp',
    hops: 0,
    messageId: 'relay-msg',
  };

  senderChannel.simulateMessage(JSON.stringify(message));

  // Should relay to other peer
  assertEqual(relayChannel.sentMessages.length, 1, 'Should relay to other peer');

  const relayedMsg = JSON.parse(relayChannel.sentMessages[0]) as { hops?: number };
  assertEqual(relayedMsg.hops, 1, 'Should increment hops');

  signaling.stop();
});

await test('PeerRelaySignaling: should not relay messages at max hops', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();
  const targetPeerId = generatePeerId();
  const relayPeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const senderChannel = new MockRTCDataChannel();
  const relayChannel = new MockRTCDataChannel();
  signaling.registerPeerConnection(senderPeerId, senderChannel as unknown as RTCDataChannel);
  signaling.registerPeerConnection(relayPeerId, relayChannel as unknown as RTCDataChannel);

  // Message at max hops (5)
  const message: RelayMessage = {
    type: 'relay-offer',
    from: senderPeerId,
    to: targetPeerId,
    sdp: 'max-hops-sdp',
    hops: 5, // MAX_RELAY_HOPS
    messageId: 'max-hops-msg',
  };

  senderChannel.simulateMessage(JSON.stringify(message));

  // Should NOT relay
  assertEqual(relayChannel.sentMessages.length, 0, 'Should not relay at max hops');

  signaling.stop();
});

await test('PeerRelaySignaling: should dedupe messages', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const offers: Array<{ from: PeerId; sdp: string }> = [];

  const signaling = new PeerRelaySignaling(dht, peerId, {
    onOffer: (from, sdp) => offers.push({ from, sdp }),
  });

  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  const message: RelayMessage = {
    type: 'relay-offer',
    from: remotePeerId,
    to: peerId,
    sdp: 'duplicate-sdp',
    hops: 0,
    messageId: 'same-msg-id',
  };

  // Send same message twice
  channel.simulateMessage(JSON.stringify(message));
  channel.simulateMessage(JSON.stringify(message));

  assertEqual(offers.length, 1, 'Should only process once (dedupe)');

  signaling.stop();
});

await test('PeerRelaySignaling: should handle peer disconnect', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const disconnected: PeerId[] = [];

  const signaling = new PeerRelaySignaling(dht, peerId, {
    onPeerDisconnected: (peer) => disconnected.push(peer),
  });

  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);
  assertEqual(signaling.getConnectedPeersCount(), 1, 'Should have one peer');

  // Close channel
  channel.close();

  assertEqual(signaling.getConnectedPeersCount(), 0, 'Should have no peers after close');
  assertEqual(disconnected.length, 1, 'Should trigger onPeerDisconnected');
  assertEqual(disconnected[0], remotePeerId, 'Should disconnect correct peer');

  signaling.stop();
});

await test('PeerRelaySignaling: should close all connections on stop', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const channels = [
    new MockRTCDataChannel(),
    new MockRTCDataChannel(),
    new MockRTCDataChannel(),
  ];

  for (let i = 0; i < channels.length; i++) {
    signaling.registerPeerConnection(generatePeerId(), channels[i] as unknown as RTCDataChannel);
  }

  assertEqual(signaling.getConnectedPeersCount(), 3, 'Should have three peers');

  signaling.stop();

  assertEqual(signaling.getConnectedPeersCount(), 0, 'Should have no peers after stop');
});

// =============================================================================
// Tests: Factory Functions
// =============================================================================

await test('createPeerRelaySignaling: should create instance', () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();

  const signaling = createPeerRelaySignaling(dht, peerId);

  assertExists(signaling, 'Should create signaling');
  assertEqual(signaling.getPeerId(), peerId, 'Should have correct peer ID');
});

await test('createPeerRelaySignaling: should accept handlers', () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();

  const signaling = createPeerRelaySignaling(dht, peerId, {
    onOffer: () => {},
  });

  assertExists(signaling, 'Should create signaling with handlers');
});

await test('initPeerRelaySignaling: should create and start global instance', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();

  const result = await initPeerRelaySignaling(dht, peerId);

  assert(result.ok, 'Should initialize successfully');
  if (!result.ok) return;
  assertExists(result.value, 'Should return signaling instance');
  assertEqual(result.value.isRunning(), true, 'Should be running');

  const global = getPeerRelaySignaling();
  assertEqual(global, result.value, 'Should be accessible via getter');

  result.value.stop();
});

await test('initPeerRelaySignaling: should replace existing instance', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const first = await initPeerRelaySignaling(dht, peerId1);
  assert(first.ok, 'First should succeed');
  const firstValue = first.ok ? first.value : null;

  const second = await initPeerRelaySignaling(dht, peerId2);
  assert(second.ok, 'Second should succeed');
  const secondValue = second.ok ? second.value : null;

  assertEqual(firstValue?.isRunning(), false, 'First should be stopped');
  assertEqual(secondValue?.isRunning(), true, 'Second should be running');

  secondValue?.stop();
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('PeerRelaySignaling: should handle closed channel on send', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const channel = new MockRTCDataChannel();
  channel.readyState = 'closed';
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  const result = await signaling.sendOffer(remotePeerId, 'test-sdp');

  assert(!result.ok, 'Should fail on closed channel');

  signaling.stop();
});

await test('PeerRelaySignaling: should update lastSeen on message', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  // Simulate message to update lastSeen
  const message: RelayMessage = {
    type: 'relay-offer',
    from: remotePeerId,
    to: peerId,
    sdp: 'test',
    hops: 0,
    messageId: 'update-lastseen',
  };

  channel.simulateMessage(JSON.stringify(message));

  // Peer should still be connected
  assertEqual(signaling.getConnectedPeersCount(), 1, 'Peer should still be connected');

  signaling.stop();
});

await test('PeerRelaySignaling: should generate unique message IDs', async () => {
  const dht = new MockDHT() as unknown as KademliaDHT;
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const signaling = new PeerRelaySignaling(dht, peerId);
  await signaling.start();

  const channel = new MockRTCDataChannel();
  signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

  // Send multiple messages
  await signaling.sendOffer(remotePeerId, 'sdp-1');
  await signaling.sendOffer(remotePeerId, 'sdp-2');
  await signaling.sendOffer(remotePeerId, 'sdp-3');

  const messageIds = channel.sentMessages.map(m => (JSON.parse(m) as RelayMessage).messageId);
  const uniqueIds = new Set(messageIds);

  assertEqual(uniqueIds.size, 3, 'All message IDs should be unique');

  signaling.stop();
});

// =============================================================================
// Test Summary
// =============================================================================

console.log('\n========================================');
console.log('PeerRelaySignaling Test Results');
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

export { results };
