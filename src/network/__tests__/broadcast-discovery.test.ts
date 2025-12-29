/**
 * BroadcastDiscovery Unit Tests
 *
 * Tests for the BroadcastDiscovery class which handles:
 * - BroadcastChannel-based peer discovery between browser tabs
 * - Peer announcement and heartbeat
 * - WebRTC signaling relay via BroadcastChannel
 * - Stale peer cleanup
 *
 * Note: These tests mock BroadcastChannel since no browser API is available.
 */

import {
  BroadcastDiscovery,
  getBroadcastDiscovery,
  initBroadcastDiscovery,
  type BroadcastPeer,
  type BroadcastMessage,
  type BroadcastDiscoveryHandlers,
} from '../broadcast-discovery';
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
// Mock BroadcastChannel
// =============================================================================

/**
 * Mock BroadcastChannel for testing without browser API.
 */
class MockBroadcastChannel {
  static instances: MockBroadcastChannel[] = [];
  static messageHistory: BroadcastMessage[] = [];

  name: string;
  onmessage: ((event: MessageEvent) => void) | null = null;
  private closed = false;

  constructor(name: string) {
    this.name = name;
    MockBroadcastChannel.instances.push(this);
  }

  postMessage(message: BroadcastMessage): void {
    if (this.closed) return;
    MockBroadcastChannel.messageHistory.push(message);

    // Deliver to all other channels with same name
    for (const channel of MockBroadcastChannel.instances) {
      if (channel !== this && channel.name === this.name && !channel.closed && channel.onmessage) {
        const event = new MessageEvent('message', { data: message });
        channel.onmessage(event);
      }
    }
  }

  close(): void {
    this.closed = true;
    const idx = MockBroadcastChannel.instances.indexOf(this);
    if (idx >= 0) {
      MockBroadcastChannel.instances.splice(idx, 1);
    }
  }

  static reset(): void {
    MockBroadcastChannel.instances = [];
    MockBroadcastChannel.messageHistory = [];
  }

  static simulateMessage(channelName: string, message: BroadcastMessage): void {
    for (const channel of MockBroadcastChannel.instances) {
      if (channel.name === channelName && !channel.closed && channel.onmessage) {
        const event = new MessageEvent('message', { data: message });
        channel.onmessage(event);
      }
    }
  }
}

// Install mock
const originalBroadcastChannel = (globalThis as { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
(globalThis as { BroadcastChannel: typeof MockBroadcastChannel }).BroadcastChannel = MockBroadcastChannel as unknown as typeof BroadcastChannel;

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// =============================================================================
// Tests: BroadcastDiscovery Class
// =============================================================================

await test('BroadcastDiscovery: should create instance with peer ID', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();
  const discovery = new BroadcastDiscovery(peerId);

  assert(discovery !== null, 'Discovery should be created');
  assertEqual(discovery.isRunning(), false, 'Should not be running initially');
  assertEqual(discovery.getPeerCount(), 0, 'Should have no peers initially');
});

await test('BroadcastDiscovery: should start and create BroadcastChannel', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();
  const discovery = new BroadcastDiscovery(peerId);

  const started = discovery.start();

  assertEqual(started, true, 'Should start successfully');
  assertEqual(discovery.isRunning(), true, 'Should be running after start');
  assertEqual(MockBroadcastChannel.instances.length, 1, 'Should create one BroadcastChannel');

  discovery.stop();
});

await test('BroadcastDiscovery: should send announce message on start', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();
  const discovery = new BroadcastDiscovery(peerId);

  discovery.start();

  assert(MockBroadcastChannel.messageHistory.length > 0, 'Should send at least one message');
  const announceMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'announce');
  assertExists(announceMsg, 'Should send announce message');
  assertEqual((announceMsg as { type: 'announce'; peerId: PeerId }).peerId, peerId, 'Announce should contain peer ID');

  discovery.stop();
});

await test('BroadcastDiscovery: should not start twice', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();
  const discovery = new BroadcastDiscovery(peerId);

  const first = discovery.start();
  const second = discovery.start();

  assertEqual(first, true, 'First start should succeed');
  assertEqual(second, true, 'Second start should return true (idempotent)');
  assertEqual(MockBroadcastChannel.instances.length, 1, 'Should only have one channel');

  discovery.stop();
});

await test('BroadcastDiscovery: should stop and close channel', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();
  const discovery = new BroadcastDiscovery(peerId);

  discovery.start();
  assertEqual(discovery.isRunning(), true, 'Should be running');

  discovery.stop();

  assertEqual(discovery.isRunning(), false, 'Should not be running after stop');
});

await test('BroadcastDiscovery: should discover peer on announce', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();
  const discovered: PeerId[] = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onPeerDiscovered: (peerId) => discovered.push(peerId),
  });

  discovery.start();

  // Simulate announce from another peer
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: peerId2,
    tabId: 'tab-123',
  });

  assertEqual(discovered.length, 1, 'Should discover one peer');
  assertEqual(discovered[0], peerId2, 'Should discover correct peer');
  assertEqual(discovery.getPeerCount(), 1, 'Should have one peer');
  assert(discovery.getPeers().includes(peerId2), 'Peer list should contain new peer');

  discovery.stop();
});

await test('BroadcastDiscovery: should not discover self', async () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();
  const discovered: PeerId[] = [];

  const discovery = new BroadcastDiscovery(peerId, {
    onPeerDiscovered: (id) => discovered.push(id),
  });

  discovery.start();

  // Get tabId from the announce message
  const announceMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'announce') as { type: 'announce'; tabId: string };
  assertExists(announceMsg, 'Should have announce message');

  // Simulate announce with same tabId (our own message)
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: peerId,
    tabId: announceMsg.tabId,
  });

  assertEqual(discovered.length, 0, 'Should not discover self');
  assertEqual(discovery.getPeerCount(), 0, 'Should have no peers');

  discovery.stop();
});

await test('BroadcastDiscovery: should handle ping/pong', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId1);
  discovery.start();

  // First announce peer2 so it gets added
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: peerId2,
    tabId: 'tab-2',
  });

  assertEqual(discovery.getPeerCount(), 1, 'Should have one peer after announce');

  // Clear history to check for pong
  MockBroadcastChannel.messageHistory = [];

  // Simulate ping from peer2
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'ping',
    from: peerId2,
    tabId: 'tab-2',
  });

  // Check that pong was sent
  const pongMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'pong');
  assertExists(pongMsg, 'Should send pong response');

  discovery.stop();
});

await test('BroadcastDiscovery: should handle bye message', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();
  const lost: PeerId[] = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onPeerLost: (peerId) => lost.push(peerId),
  });

  discovery.start();

  // Announce peer2
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: peerId2,
    tabId: 'tab-2',
  });

  assertEqual(discovery.getPeerCount(), 1, 'Should have one peer');

  // Peer2 sends bye
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'bye',
    peerId: peerId2,
    tabId: 'tab-2',
  });

  assertEqual(discovery.getPeerCount(), 0, 'Should have no peers after bye');
  assertEqual(lost.length, 1, 'Should trigger onPeerLost');
  assertEqual(lost[0], peerId2, 'Should report correct peer lost');

  discovery.stop();
});

await test('BroadcastDiscovery: should send WebRTC offer', () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId1);
  discovery.start();

  MockBroadcastChannel.messageHistory = [];

  const sdp = 'v=0\r\no=- test SDP offer';
  discovery.sendOffer(peerId2, sdp);

  const offerMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'offer');
  assertExists(offerMsg, 'Should send offer message');
  assertEqual((offerMsg as { from: PeerId }).from, peerId1, 'Offer should be from local peer');
  assertEqual((offerMsg as { to: PeerId }).to, peerId2, 'Offer should be to target peer');
  assertEqual((offerMsg as { sdp: string }).sdp, sdp, 'Offer should contain SDP');

  discovery.stop();
});

await test('BroadcastDiscovery: should send WebRTC answer', () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId1);
  discovery.start();

  MockBroadcastChannel.messageHistory = [];

  const sdp = 'v=0\r\no=- test SDP answer';
  discovery.sendAnswer(peerId2, sdp);

  const answerMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'answer');
  assertExists(answerMsg, 'Should send answer message');
  assertEqual((answerMsg as { from: PeerId }).from, peerId1, 'Answer should be from local peer');
  assertEqual((answerMsg as { to: PeerId }).to, peerId2, 'Answer should be to target peer');

  discovery.stop();
});

await test('BroadcastDiscovery: should send ICE candidate', () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId1);
  discovery.start();

  MockBroadcastChannel.messageHistory = [];

  const candidate: RTCIceCandidateInit = {
    candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };
  discovery.sendIceCandidate(peerId2, candidate);

  const iceMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'ice');
  assertExists(iceMsg, 'Should send ICE message');
  assertEqual((iceMsg as { from: PeerId }).from, peerId1, 'ICE should be from local peer');
  assertEqual((iceMsg as { to: PeerId }).to, peerId2, 'ICE should be to target peer');

  discovery.stop();
});

await test('BroadcastDiscovery: should receive WebRTC offer', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();
  const offers: Array<{ from: PeerId; sdp: string }> = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onOffer: (from, sdp) => offers.push({ from, sdp }),
  });

  discovery.start();

  const sdp = 'v=0\r\no=- test SDP offer from peer2';
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'offer',
    from: peerId2,
    to: peerId1,
    sdp,
  });

  assertEqual(offers.length, 1, 'Should receive one offer');
  assertEqual(offers[0].from, peerId2, 'Offer should be from peer2');
  assertEqual(offers[0].sdp, sdp, 'Offer should contain correct SDP');

  discovery.stop();
});

await test('BroadcastDiscovery: should ignore offers to other peers', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();
  const peerId3 = generatePeerId();
  const offers: Array<{ from: PeerId; sdp: string }> = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onOffer: (from, sdp) => offers.push({ from, sdp }),
  });

  discovery.start();

  // Offer to peer3, not peer1
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'offer',
    from: peerId2,
    to: peerId3,
    sdp: 'v=0\r\no=- SDP',
  });

  assertEqual(offers.length, 0, 'Should not receive offer to other peer');

  discovery.stop();
});

await test('BroadcastDiscovery: should receive WebRTC answer', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();
  const answers: Array<{ from: PeerId; sdp: string }> = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onAnswer: (from, sdp) => answers.push({ from, sdp }),
  });

  discovery.start();

  const sdp = 'v=0\r\no=- test SDP answer';
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'answer',
    from: peerId2,
    to: peerId1,
    sdp,
  });

  assertEqual(answers.length, 1, 'Should receive one answer');
  assertEqual(answers[0].from, peerId2, 'Answer should be from peer2');

  discovery.stop();
});

await test('BroadcastDiscovery: should receive ICE candidate', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();
  const candidates: Array<{ from: PeerId; candidate: RTCIceCandidateInit }> = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onIceCandidate: (from, candidate) => candidates.push({ from, candidate }),
  });

  discovery.start();

  const candidate: RTCIceCandidateInit = {
    candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };

  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'ice',
    from: peerId2,
    to: peerId1,
    candidate,
  });

  assertEqual(candidates.length, 1, 'Should receive one ICE candidate');
  assertEqual(candidates[0].from, peerId2, 'ICE should be from peer2');

  discovery.stop();
});

await test('BroadcastDiscovery: should update peer on ping', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId1);
  discovery.start();

  // Announce peer2
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: peerId2,
    tabId: 'tab-2',
  });

  assertEqual(discovery.getPeerCount(), 1, 'Should have one peer');

  // Send ping - should not add duplicate
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'ping',
    from: peerId2,
    tabId: 'tab-2',
  });

  assertEqual(discovery.getPeerCount(), 1, 'Should still have one peer');

  discovery.stop();
});

await test('BroadcastDiscovery: should add unknown peer on ping', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();
  const discovered: PeerId[] = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onPeerDiscovered: (peerId) => discovered.push(peerId),
  });

  discovery.start();

  // Send ping from unknown peer - should discover them
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'ping',
    from: peerId2,
    tabId: 'tab-2',
  });

  assertEqual(discovery.getPeerCount(), 1, 'Should have one peer');
  assertEqual(discovered.length, 1, 'Should trigger discovery');
  assertEqual(discovered[0], peerId2, 'Should discover correct peer');

  discovery.stop();
});

// =============================================================================
// Tests: Module Functions
// =============================================================================

await test('initBroadcastDiscovery: should create and start global instance', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();

  const discovery = initBroadcastDiscovery(peerId);

  assertExists(discovery, 'Should create discovery');
  assertEqual(discovery?.isRunning(), true, 'Should be running');

  const global = getBroadcastDiscovery();
  assertEqual(global, discovery, 'Should be accessible via getter');

  discovery?.stop();
});

await test('initBroadcastDiscovery: should replace existing instance', () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const first = initBroadcastDiscovery(peerId1);
  assertExists(first, 'Should create first instance');

  const second = initBroadcastDiscovery(peerId2);
  assertExists(second, 'Should create second instance');

  assertEqual(first?.isRunning(), false, 'First should be stopped');
  assertEqual(second?.isRunning(), true, 'Second should be running');

  const global = getBroadcastDiscovery();
  assertEqual(global, second, 'Global should be second instance');

  second?.stop();
});

await test('initBroadcastDiscovery: should support handlers', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const discovered: PeerId[] = [];

  const discovery = initBroadcastDiscovery(peerId, {
    onPeerDiscovered: (peer) => discovered.push(peer),
  });

  assertExists(discovery, 'Should create discovery');

  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: remotePeerId,
    tabId: 'tab-remote',
  });

  assertEqual(discovered.length, 1, 'Should call handler');

  discovery?.stop();
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('BroadcastDiscovery: should handle multiple peers', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peers = [generatePeerId(), generatePeerId(), generatePeerId()];
  const discovered: PeerId[] = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onPeerDiscovered: (peerId) => discovered.push(peerId),
  });

  discovery.start();

  // Announce all peers
  for (let i = 0; i < peers.length; i++) {
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: peers[i],
      tabId: `tab-${i}`,
    });
  }

  assertEqual(discovery.getPeerCount(), 3, 'Should have three peers');
  assertEqual(discovered.length, 3, 'Should discover three peers');

  for (const peer of peers) {
    assert(discovery.getPeers().includes(peer), `Should include ${peer}`);
  }

  discovery.stop();
});

await test('BroadcastDiscovery: should handle duplicate announcements', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();
  const discovered: PeerId[] = [];

  const discovery = new BroadcastDiscovery(peerId1, {
    onPeerDiscovered: (peerId) => discovered.push(peerId),
  });

  discovery.start();

  // Announce same peer twice
  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: peerId2,
    tabId: 'tab-2',
  });

  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: peerId2,
    tabId: 'tab-2',
  });

  assertEqual(discovery.getPeerCount(), 1, 'Should have one peer');
  assertEqual(discovered.length, 1, 'Should only discover once');

  discovery.stop();
});

await test('BroadcastDiscovery: should clear peers on stop', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId1);
  discovery.start();

  MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
    type: 'announce',
    peerId: peerId2,
    tabId: 'tab-2',
  });

  assertEqual(discovery.getPeerCount(), 1, 'Should have one peer');

  discovery.stop();

  assertEqual(discovery.getPeerCount(), 0, 'Should have no peers after stop');
  assertEqual(discovery.getPeers().length, 0, 'Peer list should be empty');
});

await test('BroadcastDiscovery: should send bye on stop', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId);
  discovery.start();

  MockBroadcastChannel.messageHistory = [];
  discovery.stop();

  const byeMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'bye');
  assertExists(byeMsg, 'Should send bye message on stop');
  assertEqual((byeMsg as { peerId: PeerId }).peerId, peerId, 'Bye should contain peer ID');
});

await test('BroadcastDiscovery: should handle stop when not running', () => {
  MockBroadcastChannel.reset();
  const peerId = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId);

  // Should not throw
  discovery.stop();
  assertEqual(discovery.isRunning(), false, 'Should not be running');
});

await test('BroadcastDiscovery: pong throttling should work', async () => {
  MockBroadcastChannel.reset();
  const peerId1 = generatePeerId();
  const peerId2 = generatePeerId();

  const discovery = new BroadcastDiscovery(peerId1);
  discovery.start();

  MockBroadcastChannel.messageHistory = [];

  // Send multiple pings rapidly
  for (let i = 0; i < 5; i++) {
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'ping',
      from: peerId2,
      tabId: 'tab-2',
    });
  }

  // Should only get one pong due to throttling
  const pongs = MockBroadcastChannel.messageHistory.filter(m => m.type === 'pong');
  assertEqual(pongs.length, 1, 'Should only send one pong due to throttling');

  discovery.stop();
});

// =============================================================================
// Test Summary
// =============================================================================

console.log('\n========================================');
console.log('BroadcastDiscovery Test Results');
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

// Restore original BroadcastChannel
if (originalBroadcastChannel) {
  (globalThis as { BroadcastChannel: typeof BroadcastChannel }).BroadcastChannel = originalBroadcastChannel;
}

export { results };
