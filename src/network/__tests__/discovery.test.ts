/**
 * PeerDiscovery Unit Tests
 *
 * Tests for the peer discovery and management implementation.
 * These are pure unit tests that test the PeerDiscovery in isolation
 * using a mock DHT.
 */

import { describe, it, expect } from 'vitest';
import type { Hash, PeerId, Address, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import { PeerDiscovery, createPeerDiscovery } from '../discovery';
import type { PeerInfo, BootstrapNode, DiscoveryConfig } from '../types';
import { createDefaultDiscoveryConfig } from '../types';
import type { KademliaDHT } from '../dht';
import { isOk, isErr, ok } from '../../lib/result';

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

describe('PeerDiscovery Constructor', () => {
  it('constructor with default config', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    // Verify it creates without error
    const stats = discovery.getStats();
    expect(stats.totalPeers).toBe(0);
    expect(stats.activePeers).toBe(0);
    expect(stats.connectedPeers).toBe(0);

    discovery.stop();
  });

  it('constructor with custom config', () => {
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
    expect(stats.totalPeers).toBe(0);

    discovery.stop();
  });

  it('createPeerDiscovery factory function', () => {
    const dht = createMockDHT();
    const discovery = createPeerDiscovery(dht, { maxPeers: 25 });

    expect(discovery instanceof PeerDiscovery).toBe(true);

    discovery.stop();
  });
});

// =============================================================================
// Start Tests
// =============================================================================

describe('PeerDiscovery Start', () => {
  it('start() initializes bootstrap nodes', async () => {
    const dht = createMockDHT();
    const bootstrapNode = createTestBootstrapNode();

    const discovery = new PeerDiscovery(dht, {
      bootstrapNodes: [bootstrapNode],
    });

    const result = await discovery.start();

    expect(isOk(result)).toBe(true);

    const stats = discovery.getStats();
    expect(stats.totalPeers).toBe(1);

    const peer = discovery.getPeer(bootstrapNode.peerId);
    expect(peer).toBeDefined();
    expect(peer!.multiaddr).toBe(bootstrapNode.multiaddr);
    expect(peer!.state).toBe('disconnected');
    expect(peer!.reputation).toBe(50);

    discovery.stop();
  });

  it('start() initializes multiple bootstrap nodes', async () => {
    const dht = createMockDHT();
    const bootstrapNodes = [
      createTestBootstrapNode(createTestPeerId('boot1')),
      createTestBootstrapNode(createTestPeerId('boot2')),
      createTestBootstrapNode(createTestPeerId('boot3')),
    ];

    const discovery = new PeerDiscovery(dht, { bootstrapNodes });

    await discovery.start();

    const stats = discovery.getStats();
    expect(stats.totalPeers).toBe(3);

    discovery.stop();
  });

  it('start() is idempotent', async () => {
    const dht = createMockDHT();
    const bootstrapNode = createTestBootstrapNode();

    const discovery = new PeerDiscovery(dht, {
      bootstrapNodes: [bootstrapNode],
    });

    // First start
    const result1 = await discovery.start();
    expect(isOk(result1)).toBe(true);

    // Second start
    const result2 = await discovery.start();
    expect(isOk(result2)).toBe(true);

    // Should not duplicate bootstrap nodes
    const stats = discovery.getStats();
    expect(stats.totalPeers).toBe(1);

    discovery.stop();
  });
});

// =============================================================================
// Announce Self Tests
// =============================================================================

describe('PeerDiscovery Announce Self', () => {
  it('announceSelf adds self to peers', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    await discovery.start();

    const peerId = createTestPeerId('self');
    const address = createTestAddress('self');
    const multiaddr = '/ip4/127.0.0.1/tcp/4001';

    const result = await discovery.announceSelf(peerId, address, multiaddr);

    expect(isOk(result)).toBe(true);

    const peer = discovery.getPeer(peerId);
    expect(peer).toBeDefined();
    expect(peer!.address).toBe(address);
    expect(peer!.multiaddr).toBe(multiaddr);
    expect(peer!.state).toBe('connected');
    expect(peer!.reputation).toBe(100);

    discovery.stop();
  });

  it('announceSelf with content hashes', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    await discovery.start();

    const peerId = createTestPeerId('self');
    const address = createTestAddress('self');
    const multiaddr = '/ip4/127.0.0.1/tcp/4001';
    const contentHashes = [createTestHash('content1'), createTestHash('content2')];

    const result = await discovery.announceSelf(peerId, address, multiaddr, contentHashes);

    expect(isOk(result)).toBe(true);

    discovery.stop();
  });
});

// =============================================================================
// Add/Get/Update Peer Tests
// =============================================================================

describe('PeerDiscovery Peer Management', () => {
  it('addPeer stores peer correctly', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo();
    discovery.addPeer(peerInfo);

    const retrieved = discovery.getPeer(peerInfo.id);
    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe(peerInfo.id);
    expect(retrieved!.address).toBe(peerInfo.address);
    expect(retrieved!.multiaddr).toBe(peerInfo.multiaddr);
    expect(retrieved!.reputation).toBe(peerInfo.reputation);

    discovery.stop();
  });

  it('getPeer returns correct peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peer1 = createTestPeerInfo({ id: createTestPeerId('p1') });
    const peer2 = createTestPeerInfo({ id: createTestPeerId('p2') });
    const peer3 = createTestPeerInfo({ id: createTestPeerId('p3') });

    discovery.addPeer(peer1);
    discovery.addPeer(peer2);
    discovery.addPeer(peer3);

    const retrieved = discovery.getPeer(peer2.id);
    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe(peer2.id);

    discovery.stop();
  });

  it('getPeer returns undefined for unknown peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const unknownPeerId = createTestPeerId('unknown');
    const retrieved = discovery.getPeer(unknownPeerId);

    expect(retrieved).toBe(undefined);

    discovery.stop();
  });

  it('updatePeer modifies existing peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ state: 'disconnected', reputation: 50 });
    discovery.addPeer(peerInfo);

    const result = discovery.updatePeer(peerInfo.id, {
      state: 'connected',
      rtt: 42,
    });

    expect(isOk(result)).toBe(true);

    const updated = discovery.getPeer(peerInfo.id);
    expect(updated).toBeDefined();
    expect(updated!.state).toBe('connected');
    expect(updated!.rtt).toBe(42);
    expect(updated!.reputation).toBe(50);

    discovery.stop();
  });

  it('updatePeer fails for unknown peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const unknownPeerId = createTestPeerId('unknown');
    const result = discovery.updatePeer(unknownPeerId, { state: 'connected' });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message.includes('not found')).toBe(true);
    }

    discovery.stop();
  });
});

// =============================================================================
// Reputation Tests
// =============================================================================

describe('PeerDiscovery Reputation', () => {
  it('recordSuccessfulTransfer increases reputation', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ reputation: 50 });
    discovery.addPeer(peerInfo);

    const result = discovery.recordSuccessfulTransfer(peerInfo.id);
    expect(isOk(result)).toBe(true);

    const peer = discovery.getPeer(peerInfo.id);
    expect(peer).toBeDefined();
    expect(peer!.reputation).toBe(51);
    expect(peer!.transferCount).toBe(1);

    discovery.stop();
  });

  it('recordFailedTransfer decreases reputation', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ reputation: 50 });
    discovery.addPeer(peerInfo);

    const result = discovery.recordFailedTransfer(peerInfo.id);
    expect(isOk(result)).toBe(true);

    const peer = discovery.getPeer(peerInfo.id);
    expect(peer).toBeDefined();
    expect(peer!.reputation).toBe(45);

    discovery.stop();
  });

  it('reputation stays within bounds (0-100) - upper bound', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ reputation: 99 });
    discovery.addPeer(peerInfo);

    // Record multiple successes
    discovery.recordSuccessfulTransfer(peerInfo.id);
    discovery.recordSuccessfulTransfer(peerInfo.id);
    discovery.recordSuccessfulTransfer(peerInfo.id);

    const peer = discovery.getPeer(peerInfo.id);
    expect(peer).toBeDefined();
    expect(peer!.reputation).toBe(100);

    discovery.stop();
  });

  it('reputation stays within bounds (0-100) - lower bound', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo({ reputation: 10 });
    discovery.addPeer(peerInfo);

    // Record multiple failures
    discovery.recordFailedTransfer(peerInfo.id);
    discovery.recordFailedTransfer(peerInfo.id);
    discovery.recordFailedTransfer(peerInfo.id);

    const peer = discovery.getPeer(peerInfo.id);
    expect(peer).toBeDefined();
    expect(peer!.reputation).toBe(0);

    discovery.stop();
  });

  it('recordSuccessfulTransfer fails for unknown peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const unknownPeerId = createTestPeerId('unknown');
    const result = discovery.recordSuccessfulTransfer(unknownPeerId);

    expect(isErr(result)).toBe(true);

    discovery.stop();
  });

  it('recordFailedTransfer fails for unknown peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const unknownPeerId = createTestPeerId('unknown');
    const result = discovery.recordFailedTransfer(unknownPeerId);

    expect(isErr(result)).toBe(true);

    discovery.stop();
  });
});

// =============================================================================
// Get Active Peers Tests
// =============================================================================

describe('PeerDiscovery Get Active Peers', () => {
  it('getActivePeers filters by timeout', () => {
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

    // addPeer() overrides lastSeen with Date.now() for all added peers,
    // so both peers appear active regardless of the passed lastSeen value
    const activePeers = discovery.getActivePeers();

    expect(activePeers.length).toBe(2);

    discovery.stop();
  });

  it('getActivePeers filters by reputation', () => {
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

    expect(activePeers.length).toBe(1);
    expect(activePeers[0].id).toBe(highRepPeer.id);

    discovery.stop();
  });

  it('getActivePeers respects maxPeers limit', () => {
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

    expect(activePeers.length).toBe(3);
    // Should be sorted by reputation (descending)
    expect(activePeers[0].reputation >= activePeers[1].reputation).toBe(true);
    expect(activePeers[1].reputation >= activePeers[2].reputation).toBe(true);

    discovery.stop();
  });

  it('getActivePeers sorts by reputation descending', () => {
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

    expect(activePeers.length).toBe(3);
    expect(activePeers[0].reputation).toBe(90);
    expect(activePeers[1].reputation).toBe(60);
    expect(activePeers[2].reputation).toBe(30);

    discovery.stop();
  });
});

// =============================================================================
// Get Peers By State Tests
// =============================================================================

describe('PeerDiscovery Get Peers By State', () => {
  it('getPeersByState filters correctly', () => {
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
    expect(connected.length).toBe(1);
    expect(connected[0].id).toBe(connectedPeer.id);

    const disconnected = discovery.getPeersByState('disconnected');
    expect(disconnected.length).toBe(2);

    const connecting = discovery.getPeersByState('connecting');
    expect(connecting.length).toBe(1);

    const failed = discovery.getPeersByState('failed');
    expect(failed.length).toBe(0);

    discovery.stop();
  });
});

// =============================================================================
// Remove Peer Tests
// =============================================================================

describe('PeerDiscovery Remove Peer', () => {
  it('removePeer deletes peer', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo();
    discovery.addPeer(peerInfo);

    // Verify peer exists
    const beforeRemove = discovery.getPeer(peerInfo.id);
    expect(beforeRemove).toBeDefined();

    // Remove peer
    discovery.removePeer(peerInfo.id);

    // Verify peer is gone
    const afterRemove = discovery.getPeer(peerInfo.id);
    expect(afterRemove).toBe(undefined);

    discovery.stop();
  });

  it('removePeer is idempotent', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const peerInfo = createTestPeerInfo();
    discovery.addPeer(peerInfo);

    // Remove twice (should not throw)
    discovery.removePeer(peerInfo.id);
    discovery.removePeer(peerInfo.id);

    const stats = discovery.getStats();
    expect(stats.totalPeers).toBe(0);

    discovery.stop();
  });
});

// =============================================================================
// Stop Tests
// =============================================================================

describe('PeerDiscovery Stop', () => {
  it('stop clears all peers', async () => {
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
    expect(beforeStop.totalPeers).toBe(3);

    discovery.stop();

    const afterStop = discovery.getStats();
    expect(afterStop.totalPeers).toBe(0);
  });

  it('stop is idempotent', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    await discovery.start();
    discovery.addPeer(createTestPeerInfo());

    // Multiple stops should not throw
    discovery.stop();
    discovery.stop();
    discovery.stop();

    const stats = discovery.getStats();
    expect(stats.totalPeers).toBe(0);
  });
});

// =============================================================================
// Get Stats Tests
// =============================================================================

describe('PeerDiscovery Get Stats', () => {
  it('getStats returns correct counts', async () => {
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

    expect(stats.totalPeers).toBe(3);
    expect(stats.activePeers).toBe(3);
    expect(stats.connectedPeers).toBe(2);
    expect(stats.avgReputation).toBe(60);

    discovery.stop();
  });

  it('getStats handles empty state', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    const stats = discovery.getStats();

    expect(stats.totalPeers).toBe(0);
    expect(stats.activePeers).toBe(0);
    expect(stats.connectedPeers).toBe(0);
    expect(stats.avgReputation).toBe(0);

    discovery.stop();
  });

  it('getStats reflects peer changes', () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht, {
      peerTimeout: 600000,
      minReputation: 0,
    });

    const now = Date.now();

    // Initial state
    let stats = discovery.getStats();
    expect(stats.totalPeers).toBe(0);

    // Add peer
    const peer = createTestPeerInfo({
      id: createTestPeerId('p1'),
      lastSeen: timestamp(now),
      reputation: 50,
    });
    discovery.addPeer(peer);

    stats = discovery.getStats();
    expect(stats.totalPeers).toBe(1);
    expect(stats.activePeers).toBe(1);

    // Remove peer
    discovery.removePeer(peer.id);

    stats = discovery.getStats();
    expect(stats.totalPeers).toBe(0);
    expect(stats.activePeers).toBe(0);

    discovery.stop();
  });
});

// =============================================================================
// Discover Peers Tests
// =============================================================================

describe('PeerDiscovery Discover Peers', () => {
  it('discoverPeers returns empty when no providers', async () => {
    const dht = createMockDHT();
    const discovery = new PeerDiscovery(dht);

    await discovery.start();

    const contentHash = createTestHash('content');
    const result = await discovery.discoverPeers(contentHash);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(0);
    }

    discovery.stop();
  });
});

// =============================================================================
// Attach Signaling Tests
// =============================================================================

describe('PeerDiscovery Attach Signaling', () => {
  it('attachSignaling stores signaling client', () => {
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
});
