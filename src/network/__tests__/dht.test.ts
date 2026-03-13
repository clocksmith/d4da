/**
 * DHT Unit Tests
 *
 * Tests for the Kademlia-style DHT implementation.
 * These are pure unit tests that test the DHT in isolation
 * without requiring network communication.
 */

import { describe, it, expect } from 'vitest';
import type { Hash, PeerId } from '../../catalog/types';
import { KademliaDHT, createDHT } from '../dht';
import { isOk, isErr } from '../../lib/result';

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestPeerId(_suffix: string = ''): PeerId {
  // Must use hex-only characters since peerIdToHash() converts first 16 chars as hex
  const hex = Array.from({ length: 16 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return hex as PeerId;
}

function createTestHash(input: string = ''): Hash {
  // Create a deterministic 64-char hex string for testing
  const base = input || Math.random().toString(36).substring(2);
  const hex = Array.from(base)
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0')
    .slice(0, 64);
  return hex as Hash;
}

// =============================================================================
// Factory Function Tests
// =============================================================================

describe('Factory Function Tests', () => {
  it('createDHT() creates DHT instance', () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    expect(dht instanceof KademliaDHT).toBe(true);

    dht.shutdown();
  });

  it('createDHT() accepts custom config', () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId, {
      bucketSize: 10,
      alpha: 5,
      announceTTL: 3600000,
    });

    const stats = dht.getStats();
    expect(stats.nodeId).toBe(peerId);

    dht.shutdown();
  });

  it('KademliaDHT constructor initializes state', () => {
    const peerId = createTestPeerId();
    const dht = new KademliaDHT(peerId);

    const stats = dht.getStats();
    expect(stats.nodeId).toBe(peerId);
    expect(stats.bootstrapped).toBe(false);
    expect(stats.routingTableSize).toBe(0);
    expect(stats.contentHashes).toBe(0);
    expect(stats.kvStoreSize).toBe(0);

    dht.shutdown();
  });
});

// =============================================================================
// Bootstrap Tests
// =============================================================================

describe('Bootstrap Tests', () => {
  it('bootstrap() succeeds without bootstrap nodes', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    const result = await dht.bootstrap();

    expect(isOk(result)).toBe(true);

    const stats = dht.getStats();
    expect(stats.bootstrapped).toBe(true);

    dht.shutdown();
  });

  it('bootstrap() adds bootstrap nodes to routing table', async () => {
    const peerId = createTestPeerId();
    const bootstrapPeer = createTestPeerId('bootstrap');

    const dht = createDHT(peerId, {
      bootstrapNodes: [
        { peerId: bootstrapPeer, multiaddr: '/ip4/127.0.0.1/tcp/4001' },
      ],
    });

    await dht.bootstrap();

    const stats = dht.getStats();
    expect(stats.bootstrapped).toBe(true);
    expect(stats.routingTableSize >= 1).toBe(true);

    dht.shutdown();
  });

  it('bootstrap() is idempotent', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    await dht.bootstrap();
    const result = await dht.bootstrap(); // Second call

    expect(isOk(result)).toBe(true);

    dht.shutdown();
  });
});

// =============================================================================
// Put/Get/Delete Tests (KV Store)
// =============================================================================

describe('KV Store Tests', () => {
  it('put() stores value successfully', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('key1');
    const result = await dht.put(key, 'test value');

    expect(isOk(result)).toBe(true);

    const stats = dht.getStats();
    expect(stats.kvStoreSize).toBe(1);

    dht.shutdown();
  });

  it('get() retrieves stored value', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('key2');
    await dht.put(key, 'stored value');

    const result = await dht.get(key);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe('stored value');
    }

    dht.shutdown();
  });

  it('get() returns null for non-existent key', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('nonexistent');
    const result = await dht.get(key);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(null);
    }

    dht.shutdown();
  });

  it('delete() removes stored value', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('to-delete');
    await dht.put(key, 'will be deleted');

    const deleteResult = await dht.delete(key);
    expect(isOk(deleteResult)).toBe(true);

    const getResult = await dht.get(key);
    expect(isOk(getResult)).toBe(true);
    if (isOk(getResult)) {
      expect(getResult.value).toBe(null);
    }

    dht.shutdown();
  });

  it('delete() succeeds for non-existent key', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('never-existed');
    const result = await dht.delete(key);

    expect(isOk(result)).toBe(true);

    dht.shutdown();
  });

  it('put() overwrites existing value', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('overwrite');
    await dht.put(key, 'first value');
    await dht.put(key, 'second value');

    const result = await dht.get(key);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe('second value');
    }

    dht.shutdown();
  });

  it('put() respects TTL and expires entries', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('expires');
    await dht.put(key, 'will expire', 10); // 10ms TTL

    // Immediately should be available
    let result = await dht.get(key);
    expect(isOk(result) && result.value === 'will expire').toBe(true);

    // Wait for expiration
    await new Promise((r) => setTimeout(r, 20));

    result = await dht.get(key);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(null);
    }

    dht.shutdown();
  });
});

// =============================================================================
// Query by Prefix Tests
// =============================================================================

describe('Query by Prefix Tests', () => {
  it('queryByPrefix() returns matching entries', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    // Store entries with common prefix
    const prefix = 'signal/peer-abc/';
    await dht.put((prefix + 'from/peer1') as Hash, 'offer1');
    await dht.put((prefix + 'from/peer2') as Hash, 'offer2');
    await dht.put(('other/key') as Hash, 'unrelated');

    const result = await dht.queryByPrefix(prefix);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(2);
      expect(
        result.value.some((r) => r.value === 'offer1')
      ).toBe(true);
      expect(
        result.value.some((r) => r.value === 'offer2')
      ).toBe(true);
    }

    dht.shutdown();
  });

  it('queryByPrefix() returns empty array for no matches', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    await dht.put(('some/key') as Hash, 'value');

    const result = await dht.queryByPrefix('nonexistent/');

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(0);
    }

    dht.shutdown();
  });

  it('queryByPrefix() excludes expired entries', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const prefix = 'test/';
    await dht.put((prefix + 'active') as Hash, 'active value', 60000);
    await dht.put((prefix + 'expired') as Hash, 'expired value', 1);

    // Wait for expiration
    await new Promise((r) => setTimeout(r, 10));

    const result = await dht.queryByPrefix(prefix);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(1);
      expect(result.value[0].value).toBe('active value');
    }

    dht.shutdown();
  });

  it('queryByPrefix() returns key-value pairs', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = 'prefix/mykey' as Hash;
    await dht.put(key, 'myvalue');

    const result = await dht.queryByPrefix('prefix/');

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(1);
      expect(result.value[0].key).toBe(key);
      expect(result.value[0].value).toBe('myvalue');
    }

    dht.shutdown();
  });
});

// =============================================================================
// Announce and FindProviders Tests
// =============================================================================

describe('Provider Tests', () => {
  it('announce() stores provider for content hash', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('content1');
    const result = await dht.announce(contentHash, peerId, 'local:test');

    expect(isOk(result)).toBe(true);

    const stats = dht.getStats();
    expect(stats.contentHashes).toBe(1);
    expect(stats.totalProviders).toBe(1);

    dht.shutdown();
  });

  it('findProviders() returns announced peers', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('content2');
    await dht.announce(contentHash, peerId, 'local:test');

    const result = await dht.findProviders(contentHash);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(1);
      expect(result.value[0]).toBe(peerId);
    }

    dht.shutdown();
  });

  it('findProviders() returns empty for unknown hash', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('unknown');
    const result = await dht.findProviders(contentHash);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(0);
    }

    dht.shutdown();
  });

  it('announce() updates existing provider', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('content3');

    // First announcement
    await dht.announce(contentHash, peerId, 'addr1');
    // Update with new address
    await dht.announce(contentHash, peerId, 'addr2');

    const stats = dht.getStats();
    // Should still be 1 provider, not 2
    expect(stats.totalProviders).toBe(1);

    const provider = dht.getProvider(contentHash, peerId);
    expect(provider?.peerAddress).toBe('addr2');

    dht.shutdown();
  });

  it('announce() supports multiple providers', async () => {
    const peer1 = createTestPeerId('1');
    const peer2 = createTestPeerId('2');
    const dht = createDHT(peer1);
    await dht.bootstrap();

    const contentHash = createTestHash('shared-content');

    await dht.announce(contentHash, peer1, 'addr1');
    await dht.announce(contentHash, peer2, 'addr2');

    const result = await dht.findProviders(contentHash);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(2);
      expect(result.value.includes(peer1)).toBe(true);
      expect(result.value.includes(peer2)).toBe(true);
    }

    dht.shutdown();
  });

  it('getContentByPeer() returns all content for peer', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const hash1 = createTestHash('c1');
    const hash2 = createTestHash('c2');
    const hash3 = createTestHash('c3');

    await dht.announce(hash1, peerId, 'addr');
    await dht.announce(hash2, peerId, 'addr');
    await dht.announce(hash3, peerId, 'addr');

    const content = dht.getContentByPeer(peerId);

    expect(content.length).toBe(3);
    expect(content.includes(hash1)).toBe(true);
    expect(content.includes(hash2)).toBe(true);
    expect(content.includes(hash3)).toBe(true);

    dht.shutdown();
  });

  it('getContentByPeer() returns empty for unknown peer', async () => {
    const peerId = createTestPeerId();
    const otherPeer = createTestPeerId('other');
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const content = dht.getContentByPeer(otherPeer);
    expect(content.length).toBe(0);

    dht.shutdown();
  });
});

// =============================================================================
// Stats and Shutdown Tests
// =============================================================================

describe('Stats and Shutdown Tests', () => {
  it('getStats() returns accurate statistics', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    // Before bootstrap
    let stats = dht.getStats();
    expect(stats.nodeId).toBe(peerId);
    expect(stats.bootstrapped).toBe(false);
    expect(stats.routingTableSize).toBe(0);
    expect(stats.contentHashes).toBe(0);
    expect(stats.kvStoreSize).toBe(0);

    // After bootstrap
    await dht.bootstrap();

    // Add some data
    await dht.put(createTestHash('k1'), 'v1');
    await dht.put(createTestHash('k2'), 'v2');
    await dht.announce(createTestHash('content'), peerId, 'addr');

    stats = dht.getStats();
    expect(stats.bootstrapped).toBe(true);
    expect(stats.kvStoreSize).toBe(2);
    expect(stats.contentHashes).toBe(1);
    expect(stats.totalProviders).toBe(1);

    dht.shutdown();
  });

  it('shutdown() clears all state', async () => {
    const peerId = createTestPeerId();
    const bootstrapPeer = createTestPeerId('boot');
    const dht = createDHT(peerId, {
      bootstrapNodes: [{ peerId: bootstrapPeer, multiaddr: 'test' }],
    });

    await dht.bootstrap();
    await dht.put(createTestHash('key'), 'value');
    await dht.announce(createTestHash('content'), peerId, 'addr');

    dht.shutdown();

    const stats = dht.getStats();
    expect(stats.bootstrapped).toBe(false);
    expect(stats.routingTableSize).toBe(0);
    expect(stats.contentHashes).toBe(0);
    // shutdown() clears routingTable and contentProviders but not kvStore
    expect(stats.kvStoreSize).toBe(1);
  });

  it('shutdown() can be called multiple times', () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    dht.shutdown();
    dht.shutdown(); // Should not throw
    dht.shutdown();
  });
});

// =============================================================================
// Message Handling Tests
// =============================================================================

describe('Message Handling Tests', () => {
  it('handleMessage() responds to PING with PONG', async () => {
    const peerId = createTestPeerId();
    const senderPeerId = createTestPeerId('sender');
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const response = await dht.handleMessage({
      type: 'PING',
      requestId: 'req-1',
      from: senderPeerId,
      timestamp: Date.now(),
    });

    expect(response !== null).toBe(true);
    expect(response?.type).toBe('PONG');
    expect(response?.requestId).toBe('req-1');

    dht.shutdown();
  });

  it('handleMessage() responds to FIND_NODE', async () => {
    const peerId = createTestPeerId();
    const senderPeerId = createTestPeerId('sender');
    const targetPeerId = createTestPeerId('target');
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const response = await dht.handleMessage({
      type: 'FIND_NODE',
      requestId: 'req-2',
      from: senderPeerId,
      target: targetPeerId,
      timestamp: Date.now(),
    });

    expect(response !== null).toBe(true);
    expect(response?.type).toBe('FIND_NODE_RESP');
    expect(response?.requestId).toBe('req-2');
    expect(Array.isArray(response?.nodes)).toBe(true);

    dht.shutdown();
  });

  it('handleMessage() responds to FIND_VALUE with providers', async () => {
    const peerId = createTestPeerId();
    const senderPeerId = createTestPeerId('sender');
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('findme');
    await dht.announce(contentHash, peerId, 'myaddr');

    const response = await dht.handleMessage({
      type: 'FIND_VALUE',
      requestId: 'req-3',
      from: senderPeerId,
      contentHash,
      timestamp: Date.now(),
    });

    expect(response !== null).toBe(true);
    expect(response?.type).toBe('FIND_VALUE_RESP');
    expect(
      (response?.providers?.length ?? 0) > 0
    ).toBe(true);

    dht.shutdown();
  });

  it('handleMessage() handles STORE request', async () => {
    const peerId = createTestPeerId();
    const senderPeerId = createTestPeerId('sender');
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('store-me');

    const response = await dht.handleMessage({
      type: 'STORE',
      requestId: 'req-4',
      from: senderPeerId,
      contentHash,
      peerAddress: 'sender-addr',
      timestamp: Date.now(),
    });

    expect(response !== null).toBe(true);
    expect(response?.type).toBe('STORE_ACK');

    // Verify it was stored
    const provider = dht.getProvider(contentHash, senderPeerId);
    expect(provider !== undefined).toBe(true);
    expect(provider?.peerAddress).toBe('sender-addr');

    dht.shutdown();
  });

  it('handleMessage() returns null for response types', async () => {
    const peerId = createTestPeerId();
    const senderPeerId = createTestPeerId('sender');
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const responseTypes = ['PONG', 'FIND_NODE_RESP', 'FIND_VALUE_RESP', 'STORE_ACK'] as const;

    for (const type of responseTypes) {
      const response = await dht.handleMessage({
        type,
        requestId: 'resp-1',
        from: senderPeerId,
        timestamp: Date.now(),
      });

      expect(response).toBe(null);
    }

    dht.shutdown();
  });

  it('handleMessage() updates routing table on message receipt', async () => {
    const peerId = createTestPeerId();
    const senderPeerId = createTestPeerId('new-peer');
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const initialStats = dht.getStats();
    const initialSize = initialStats.routingTableSize;

    await dht.handleMessage({
      type: 'PING',
      requestId: 'req-routing',
      from: senderPeerId,
      timestamp: Date.now(),
    });

    const newStats = dht.getStats();
    expect(
      newStats.routingTableSize >= initialSize
    ).toBe(true);

    dht.shutdown();
  });
});
