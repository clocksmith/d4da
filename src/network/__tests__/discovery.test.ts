/**
 * PeerDiscovery Unit Tests
 *
 * Tests for the peer discovery and management implementation.
 * These are pure unit tests that test the PeerDiscovery in isolation
 * using a mock DHT.
 */

import type { Hash, PeerId, Address, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import { PeerDiscovery, createPeerDiscovery } from '../discovery';
import type { PeerInfo, BootstrapNode, DiscoveryConfig } from '../types';
import { createDefaultDiscoveryConfig } from '../types';
import type { KademliaDHT } from '../dht';
import { isOk, isErr, ok } from '../../lib/result';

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
    console.log(`+ ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`- ${name}: ${message}`);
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

function assertDefined<T>(value: T | undefined, message?: string): asserts value is T {
  if (value === undefined) {
    throw new Error(message ?? 'Expected value to be defined');
  }
}

// =============================================================================
// Mock Factory
// =============================================================================

/**
 * Create a mock KademliaDHT for testing.
 */
function createMockDHT(): KademliaDHT {
  return {
    findProviders: async () => ok([]),
    getProvider: () => null,
  } as unknown as KademliaDHT;
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestPeerId(suffix: string = ''): PeerId {
  const base = 'peer' + suffix + Math.random().toString(36).substring(2, 10);
  return base as PeerId;
}

function createTestAddress(suffix: string = ''): Address {
  const hex = '0x' + suffix.padEnd(40, 'a').substring(0, 40);
  return hex as Address;
}

function createTestHash(input: string = ''): Hash {
  const base = input || Math.random().toString(36).substring(2);
  const hex = Array.from(base)
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0')
    .slice(0, 64);
  return hex as Hash;
}

function createTestPeerInfo(overrides?: Partial<PeerInfo>): PeerInfo {
  return {
    id: createTestPeerId(),
    address: createTestAddress(),
    multiaddr: '/ip4/127.0.0.1/tcp/4001',
    lastSeen: timestamp(Date.now()),
    state: 'connected',
    transferCount: 0,
    reputation: 50,
    ...overrides,
  };
}

function createTestBootstrapNode(peerId?: PeerId): BootstrapNode {
  return {
    peerId: peerId ?? createTestPeerId('bootstrap'),
    multiaddr: '/ip4/192.168.1.1/tcp/4001',
    address: createTestAddress('boot'),
  };
}

// =============================================================================
// Constructor Tests
// =============================================================================

async function runConstructorTests(): Promise<void> {
  await test('constructor with default config', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    // Verify it creates without error
    const stats = discovery.getStats();
    assertEqual(stats.totalPeers, 0);
    assertEqual(stats.activePeers, 0);
    assertEqual(stats.connectedPeers, 0);

    discovery.stop();
  });

  await test('constructor with custom config', () => {
    const dht = createMockDHT();
    const bootstrapNode = createTestBootstrapNode();

    const discovery = new PeerDiscovery(dht, {
      bootstrapNodes: [bootstrapNode],
      maxPeers: 100,
      minReputation: 25,
      announceInterval: 60000,
      peerTimeout: 300000,
    });

    // Config should be accepted (no error)
    const stats = discovery.getStats();
    assertEqual(stats.totalPeers, 0);

    discovery.stop();
  });

  await test('createPeerDiscovery factory function', () => {
    const dht = createMockDHT();
    const discovery = createPeerDiscovery(dht, { maxPeers: 25 });

    assert(discovery instanceof PeerDiscovery, 'Should be PeerDiscovery instance');

    discovery.stop();
  });
}

// =============================================================================
// Start Tests
// =============================================================================

async function runStartTests(): Promise<void> {
  await test('start() initializes bootstrap nodes', async () => {
    const dht = createMockDHT();
    const bootstrapNode = createTestBootstrapNode();

    const discovery = new PeerDiscovery(dht, {
      bootstrapNodes: [bootstrapNode],
    });

    const result = await discovery.start();

    assert(isOk(result), 'Start should succeed');

    const stats = discovery.getStats();
    assertEqual(stats.totalPeers, 1, 'Should have 1 bootstrap peer');

    const peer = discovery.getPeer(bootstrapNode.peerId);
    assertDefined(peer, 'Bootstrap peer should exist');
    assertEqual(peer.multiaddr, bootstrapNode.multiaddr);
    assertEqual(peer.state, 'disconnected');
    assertEqual(peer.reputation, 50, 'Bootstrap nodes start with neutral reputation');

    discovery.stop();
  });

  await test('start() initializes multiple bootstrap nodes', async () => {
    const dht = createMockDHT();
    const bootstrapNodes = [
      createTestBootstrapNode(createTestPeerId('boot1')),
      createTestBootstrapNode(createTestPeerId('boot2')),
      createTestBootstrapNode(createTestPeerId('boot3')),
    ];

    const discovery = new PeerDiscovery(dht, { bootstrapNodes });

    await discovery.start();

    const stats = discovery.getStats();
    assertEqual(stats.totalPeers, 3, 'Should have 3 bootstrap peers');

    discovery.stop();
  });

  await test('start() is idempotent', async () => {
    const dht = createMockDHT();
    const bootstrapNode = createTestBootstrapNode();

    const discovery = new PeerDiscovery(dht, {
      bootstrapNodes: [bootstrapNode],
    });

    // First start
    const result1 = await discovery.start();
    assert(isOk(result1), 'First start should succeed');

    // Second start
    const result2 = await discovery.start();
    assert(isOk(result2), 'Second start should also succeed');

    // Should not duplicate bootstrap nodes
    const stats = discovery.getStats();
    assertEqual(stats.totalPeers, 1, 'Should still have only 1 peer');

    discovery.stop();
  });
}

// =============================================================================
// Announce Self Tests
// =============================================================================

async function runAnnounceSelfTests(): Promise<void> {
  await test('announceSelf adds self to peers', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    await discovery.start();

    const peerId = createTestPeerId('self');
    const address = createTestAddress('self');
    const multiaddr = '/ip4/127.0.0.1/tcp/4001';

    const result = await discovery.announceSelf(peerId, address, multiaddr);

    assert(isOk(result), 'Announce should succeed');

    const peer = discovery.getPeer(peerId);
    assertDefined(peer, 'Self should be in peers');
    assertEqual(peer.address, address);
    assertEqual(peer.multiaddr, multiaddr);
    assertEqual(peer.state, 'connected');
    assertEqual(peer.reputation, 100, 'Self should have max reputation');

    discovery.stop();
  });

  await test('announceSelf with content hashes', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    await discovery.start();

    const peerId = createTestPeerId('self');
    const address = createTestAddress('self');
    const multiaddr = '/ip4/127.0.0.1/tcp/4001';
    const contentHashes = [createTestHash('content1'), createTestHash('content2')];

    const result = await discovery.announceSelf(peerId, address, multiaddr, contentHashes);

    assert(isOk(result), 'Announce with hashes should succeed');

    discovery.stop();
  });
}

// =============================================================================
// Add/Get/Update Peer Tests
// =============================================================================

async function runPeerManagementTests(): Promise<void> {
  await test('addPeer stores peer correctly', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo();
    discovery.addPeer(peerInfo);

    const retrieved = discovery.getPeer(peerInfo.id);
    assertDefined(retrieved, 'Peer should be retrievable');
    assertEqual(retrieved.id, peerInfo.id);
    assertEqual(retrieved.address, peerInfo.address);
    assertEqual(retrieved.multiaddr, peerInfo.multiaddr);
    assertEqual(retrieved.reputation, peerInfo.reputation);

    discovery.stop();
  });

  await test('getPeer returns correct peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peer1 = createTestPeerInfo({ id: createTestPeerId('p1') });
    const peer2 = createTestPeerInfo({ id: createTestPeerId('p2') });
    const peer3 = createTestPeerInfo({ id: createTestPeerId('p3') });

    discovery.addPeer(peer1);
    discovery.addPeer(peer2);
    discovery.addPeer(peer3);

    const retrieved = discovery.getPeer(peer2.id);
    assertDefined(retrieved, 'Peer2 should be retrievable');
    assertEqual(retrieved.id, peer2.id);

    discovery.stop();
  });

  await test('getPeer returns undefined for unknown peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const unknownPeerId = createTestPeerId('unknown');
    const retrieved = discovery.getPeer(unknownPeerId);

    assertEqual(retrieved, undefined, 'Unknown peer should return undefined');

    discovery.stop();
  });

  await test('updatePeer modifies existing peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ state: 'disconnected', reputation: 50 });
    discovery.addPeer(peerInfo);

    const result = discovery.updatePeer(peerInfo.id, {
      state: 'connected',
      rtt: 42,
    });

    assert(isOk(result), 'Update should succeed');

    const updated = discovery.getPeer(peerInfo.id);
    assertDefined(updated, 'Peer should exist');
    assertEqual(updated.state, 'connected');
    assertEqual(updated.rtt, 42);
    assertEqual(updated.reputation, 50, 'Reputation should be unchanged');

    discovery.stop();
  });

  await test('updatePeer fails for unknown peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const unknownPeerId = createTestPeerId('unknown');
    const result = discovery.updatePeer(unknownPeerId, { state: 'connected' });

    assert(isErr(result), 'Update should fail for unknown peer');
    if (isErr(result)) {
      assert(result.error.message.includes('not found'), 'Error should mention not found');
    }

    discovery.stop();
  });
}

// =============================================================================
// Reputation Tests
// =============================================================================

async function runReputationTests(): Promise<void> {
  await test('recordSuccessfulTransfer increases reputation', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ reputation: 50 });
    discovery.addPeer(peerInfo);

    const result = discovery.recordSuccessfulTransfer(peerInfo.id);
    assert(isOk(result), 'Record should succeed');

    const peer = discovery.getPeer(peerInfo.id);
    assertDefined(peer, 'Peer should exist');
    assertEqual(peer.reputation, 51, 'Reputation should increase by 1');
    assertEqual(peer.transferCount, 1, 'Transfer count should increase');

    discovery.stop();
  });

  await test('recordFailedTransfer decreases reputation', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ reputation: 50 });
    discovery.addPeer(peerInfo);

    const result = discovery.recordFailedTransfer(peerInfo.id);
    assert(isOk(result), 'Record should succeed');

    const peer = discovery.getPeer(peerInfo.id);
    assertDefined(peer, 'Peer should exist');
    assertEqual(peer.reputation, 45, 'Reputation should decrease by 5 (failures hurt more)');

    discovery.stop();
  });

  await test('reputation stays within bounds (0-100) - upper bound', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ reputation: 99 });
    discovery.addPeer(peerInfo);

    // Record multiple successes
    discovery.recordSuccessfulTransfer(peerInfo.id);
    discovery.recordSuccessfulTransfer(peerInfo.id);
    discovery.recordSuccessfulTransfer(peerInfo.id);

    const peer = discovery.getPeer(peerInfo.id);
    assertDefined(peer, 'Peer should exist');
    assertEqual(peer.reputation, 100, 'Reputation should cap at 100');

    discovery.stop();
  });

  await test('reputation stays within bounds (0-100) - lower bound', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ reputation: 10 });
    discovery.addPeer(peerInfo);

    // Record multiple failures
    discovery.recordFailedTransfer(peerInfo.id);
    discovery.recordFailedTransfer(peerInfo.id);
    discovery.recordFailedTransfer(peerInfo.id);

    const peer = discovery.getPeer(peerInfo.id);
    assertDefined(peer, 'Peer should exist');
    assertEqual(peer.reputation, 0, 'Reputation should floor at 0');

    discovery.stop();
  });

  await test('recordSuccessfulTransfer fails for unknown peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const unknownPeerId = createTestPeerId('unknown');
    const result = discovery.recordSuccessfulTransfer(unknownPeerId);

    assert(isErr(result), 'Should fail for unknown peer');

    discovery.stop();
  });

  await test('recordFailedTransfer fails for unknown peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const unknownPeerId = createTestPeerId('unknown');
    const result = discovery.recordFailedTransfer(unknownPeerId);

    assert(isErr(result), 'Should fail for unknown peer');

    discovery.stop();
  });
}

// =============================================================================
// Get Active Peers Tests
// =============================================================================

async function runGetActivePeersTests(): Promise<void> {
  await test('getActivePeers filters by timeout', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht, {
      peerTimeout: 60000, // 1 minute
    });

    const now = Date.now();

    // Recent peer (within timeout)
    const recentPeer = createTestPeerInfo({
      id: createTestPeerId('recent'),
      lastSeen: timestamp(now - 30000), // 30 seconds ago
      reputation: 50,
    });

    // Stale peer (beyond timeout)
    const stalePeer = createTestPeerInfo({
      id: createTestPeerId('stale'),
      lastSeen: timestamp(now - 120000), // 2 minutes ago
      reputation: 50,
    });

    discovery.addPeer(recentPeer);
    discovery.addPeer(stalePeer);

    const activePeers = discovery.getActivePeers();

    assertEqual(activePeers.length, 1, 'Should have 1 active peer');
    assertEqual(activePeers[0].id, recentPeer.id, 'Active peer should be the recent one');

    discovery.stop();
  });

  await test('getActivePeers filters by reputation', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht, {
      minReputation: 30,
      peerTimeout: 600000, // 10 minutes
    });

    const now = Date.now();

    // High reputation peer
    const highRepPeer = createTestPeerInfo({
      id: createTestPeerId('highRep'),
      lastSeen: timestamp(now),
      reputation: 75,
    });

    // Low reputation peer
    const lowRepPeer = createTestPeerInfo({
      id: createTestPeerId('lowRep'),
      lastSeen: timestamp(now),
      reputation: 15,
    });

    discovery.addPeer(highRepPeer);
    discovery.addPeer(lowRepPeer);

    const activePeers = discovery.getActivePeers();

    assertEqual(activePeers.length, 1, 'Should have 1 active peer');
    assertEqual(activePeers[0].id, highRepPeer.id, 'Active peer should be high reputation');

    discovery.stop();
  });

  await test('getActivePeers respects maxPeers limit', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht, {
      maxPeers: 3,
      peerTimeout: 600000,
      minReputation: 0,
    });

    const now = Date.now();

    // Add 5 peers
    for (let i = 0; i < 5; i++) {
      const peer = createTestPeerInfo({
        id: createTestPeerId(`peer${i}`),
        lastSeen: timestamp(now),
        reputation: 50 + i * 10, // 50, 60, 70, 80, 90
      });
      discovery.addPeer(peer);
    }

    const activePeers = discovery.getActivePeers();

    assertEqual(activePeers.length, 3, 'Should limit to maxPeers');
    // Should be sorted by reputation (descending)
    assert(activePeers[0].reputation >= activePeers[1].reputation, 'Should be sorted by reputation');
    assert(activePeers[1].reputation >= activePeers[2].reputation, 'Should be sorted by reputation');

    discovery.stop();
  });

  await test('getActivePeers sorts by reputation descending', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht, {
      maxPeers: 50,
      peerTimeout: 600000,
      minReputation: 0,
    });

    const now = Date.now();

    const peer1 = createTestPeerInfo({
      id: createTestPeerId('low'),
      lastSeen: timestamp(now),
      reputation: 30,
    });
    const peer2 = createTestPeerInfo({
      id: createTestPeerId('high'),
      lastSeen: timestamp(now),
      reputation: 90,
    });
    const peer3 = createTestPeerInfo({
      id: createTestPeerId('mid'),
      lastSeen: timestamp(now),
      reputation: 60,
    });

    discovery.addPeer(peer1);
    discovery.addPeer(peer2);
    discovery.addPeer(peer3);

    const activePeers = discovery.getActivePeers();

    assertEqual(activePeers.length, 3);
    assertEqual(activePeers[0].reputation, 90, 'First should have highest reputation');
    assertEqual(activePeers[1].reputation, 60, 'Second should have middle reputation');
    assertEqual(activePeers[2].reputation, 30, 'Third should have lowest reputation');

    discovery.stop();
  });
}

// =============================================================================
// Get Peers By State Tests
// =============================================================================

async function runGetPeersByStateTests(): Promise<void> {
  await test('getPeersByState filters correctly', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const connectedPeer = createTestPeerInfo({
      id: createTestPeerId('connected'),
      state: 'connected',
    });
    const disconnectedPeer1 = createTestPeerInfo({
      id: createTestPeerId('disconnected1'),
      state: 'disconnected',
    });
    const disconnectedPeer2 = createTestPeerInfo({
      id: createTestPeerId('disconnected2'),
      state: 'disconnected',
    });
    const connectingPeer = createTestPeerInfo({
      id: createTestPeerId('connecting'),
      state: 'connecting',
    });

    discovery.addPeer(connectedPeer);
    discovery.addPeer(disconnectedPeer1);
    discovery.addPeer(disconnectedPeer2);
    discovery.addPeer(connectingPeer);

    const connected = discovery.getPeersByState('connected');
    assertEqual(connected.length, 1, 'Should have 1 connected peer');
    assertEqual(connected[0].id, connectedPeer.id);

    const disconnected = discovery.getPeersByState('disconnected');
    assertEqual(disconnected.length, 2, 'Should have 2 disconnected peers');

    const connecting = discovery.getPeersByState('connecting');
    assertEqual(connecting.length, 1, 'Should have 1 connecting peer');

    const failed = discovery.getPeersByState('failed');
    assertEqual(failed.length, 0, 'Should have 0 failed peers');

    discovery.stop();
  });
}

// =============================================================================
// Remove Peer Tests
// =============================================================================

async function runRemovePeerTests(): Promise<void> {
  await test('removePeer deletes peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo();
    discovery.addPeer(peerInfo);

    // Verify peer exists
    const beforeRemove = discovery.getPeer(peerInfo.id);
    assertDefined(beforeRemove, 'Peer should exist before removal');

    // Remove peer
    discovery.removePeer(peerInfo.id);

    // Verify peer is gone
    const afterRemove = discovery.getPeer(peerInfo.id);
    assertEqual(afterRemove, undefined, 'Peer should not exist after removal');

    discovery.stop();
  });

  await test('removePeer is idempotent', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo();
    discovery.addPeer(peerInfo);

    // Remove twice (should not throw)
    discovery.removePeer(peerInfo.id);
    discovery.removePeer(peerInfo.id);

    const stats = discovery.getStats();
    assertEqual(stats.totalPeers, 0);

    discovery.stop();
  });
}

// =============================================================================
// Stop Tests
// =============================================================================

async function runStopTests(): Promise<void> {
  await test('stop clears all peers', async () => {
    const dht = createMockDHT();
    const bootstrapNode = createTestBootstrapNode();
    const discovery = new PeerDiscovery(dht, {
      bootstrapNodes: [bootstrapNode],
    });

    await discovery.start();

    // Add more peers
    discovery.addPeer(createTestPeerInfo({ id: createTestPeerId('p1') }));
    discovery.addPeer(createTestPeerInfo({ id: createTestPeerId('p2') }));

    const beforeStop = discovery.getStats();
    assertEqual(beforeStop.totalPeers, 3, 'Should have 3 peers before stop');

    discovery.stop();

    const afterStop = discovery.getStats();
    assertEqual(afterStop.totalPeers, 0, 'Should have 0 peers after stop');
  });

  await test('stop is idempotent', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    await discovery.start();
    discovery.addPeer(createTestPeerInfo());

    // Multiple stops should not throw
    discovery.stop();
    discovery.stop();
    discovery.stop();

    const stats = discovery.getStats();
    assertEqual(stats.totalPeers, 0);
  });
}

// =============================================================================
// Get Stats Tests
// =============================================================================

async function runGetStatsTests(): Promise<void> {
  await test('getStats returns correct counts', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht, {
      peerTimeout: 600000,
      minReputation: 0,
      maxPeers: 100,
    });

    await discovery.start();

    const now = Date.now();

    // Add connected peer
    discovery.addPeer(
      createTestPeerInfo({
        id: createTestPeerId('connected1'),
        state: 'connected',
        lastSeen: timestamp(now),
        reputation: 80,
      })
    );

    // Add another connected peer
    discovery.addPeer(
      createTestPeerInfo({
        id: createTestPeerId('connected2'),
        state: 'connected',
        lastSeen: timestamp(now),
        reputation: 60,
      })
    );

    // Add disconnected peer (still within timeout, so active)
    discovery.addPeer(
      createTestPeerInfo({
        id: createTestPeerId('disconnected'),
        state: 'disconnected',
        lastSeen: timestamp(now),
        reputation: 40,
      })
    );

    const stats = discovery.getStats();

    assertEqual(stats.totalPeers, 3, 'Should have 3 total peers');
    assertEqual(stats.activePeers, 3, 'Should have 3 active peers (all recent)');
    assertEqual(stats.connectedPeers, 2, 'Should have 2 connected peers');
    assertEqual(stats.avgReputation, 60, 'Average reputation should be (80+60+40)/3 = 60');

    discovery.stop();
  });

  await test('getStats handles empty state', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const stats = discovery.getStats();

    assertEqual(stats.totalPeers, 0);
    assertEqual(stats.activePeers, 0);
    assertEqual(stats.connectedPeers, 0);
    assertEqual(stats.avgReputation, 0, 'Average should be 0 when no peers');

    discovery.stop();
  });

  await test('getStats reflects peer changes', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht, {
      peerTimeout: 600000,
      minReputation: 0,
    });

    const now = Date.now();

    // Initial state
    let stats = discovery.getStats();
    assertEqual(stats.totalPeers, 0);

    // Add peer
    const peer = createTestPeerInfo({
      id: createTestPeerId('p1'),
      lastSeen: timestamp(now),
      reputation: 50,
    });
    discovery.addPeer(peer);

    stats = discovery.getStats();
    assertEqual(stats.totalPeers, 1);
    assertEqual(stats.activePeers, 1);

    // Remove peer
    discovery.removePeer(peer.id);

    stats = discovery.getStats();
    assertEqual(stats.totalPeers, 0);
    assertEqual(stats.activePeers, 0);

    discovery.stop();
  });
}

// =============================================================================
// Discover Peers Tests
// =============================================================================

async function runDiscoverPeersTests(): Promise<void> {
  await test('discoverPeers returns empty when no providers', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    await discovery.start();

    const contentHash = createTestHash('content');
    const result = await discovery.discoverPeers(contentHash);

    assert(isOk(result), 'discoverPeers should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 0, 'Should return empty array');
    }

    discovery.stop();
  });
}

// =============================================================================
// Attach Signaling Tests
// =============================================================================

async function runAttachSignalingTests(): Promise<void> {
  await test('attachSignaling stores signaling client', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    // Mock signaling client
    const mockSignaling = {
      isReady: () => false,
      announce: () => {},
    };

    // Should not throw
    discovery.attachSignaling(mockSignaling as any);

    discovery.stop();
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllDiscoveryTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA PeerDiscovery Unit Tests ===\n');

  console.log('--- Constructor Tests ---');
  await runConstructorTests();

  console.log('\n--- Start Tests ---');
  await runStartTests();

  console.log('\n--- Announce Self Tests ---');
  await runAnnounceSelfTests();

  console.log('\n--- Peer Management Tests ---');
  await runPeerManagementTests();

  console.log('\n--- Reputation Tests ---');
  await runReputationTests();

  console.log('\n--- Get Active Peers Tests ---');
  await runGetActivePeersTests();

  console.log('\n--- Get Peers By State Tests ---');
  await runGetPeersByStateTests();

  console.log('\n--- Remove Peer Tests ---');
  await runRemovePeerTests();

  console.log('\n--- Stop Tests ---');
  await runStopTests();

  console.log('\n--- Get Stats Tests ---');
  await runGetStatsTests();

  console.log('\n--- Discover Peers Tests ---');
  await runDiscoverPeersTests();

  console.log('\n--- Attach Signaling Tests ---');
  await runAttachSignalingTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly
if (typeof window !== 'undefined') {
  (window as any).runDiscoveryTests = runAllDiscoveryTests;
}
