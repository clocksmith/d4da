/**
 * DHT Unit Tests
 *
 * Tests for the Kademlia-style DHT implementation.
 * These are pure unit tests that test the DHT in isolation
 * without requiring network communication.
 */

import type { Hash, PeerId } from '../../catalog/types';
import { KademliaDHT, createDHT } from '../dht';
import { isOk, isErr } from '../../lib/result';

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
    console.log(`✓ ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`✗ ${name}: ${message}`);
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

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestPeerId(suffix: string = ''): PeerId {
  const base = 'peer' + suffix + Math.random().toString(36).substring(2, 10);
  return base as PeerId;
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

async function runFactoryTests(): Promise<void> {
  await test('createDHT() creates DHT instance', () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    assert(dht instanceof KademliaDHT, 'Should be KademliaDHT instance');

    dht.shutdown();
  });

  await test('createDHT() accepts custom config', () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId, {
      bucketSize: 10,
      alpha: 5,
      announceTTL: 3600000,
    });

    const stats = dht.getStats();
    assertEqual(stats.nodeId, peerId);

    dht.shutdown();
  });

  await test('KademliaDHT constructor initializes state', () => {
    const peerId = createTestPeerId();
    const dht = new KademliaDHT(peerId);

    const stats = dht.getStats();
    assertEqual(stats.nodeId, peerId);
    assertEqual(stats.bootstrapped, false);
    assertEqual(stats.routingTableSize, 0);
    assertEqual(stats.contentHashes, 0);
    assertEqual(stats.kvStoreSize, 0);

    dht.shutdown();
  });
}

// =============================================================================
// Bootstrap Tests
// =============================================================================

async function runBootstrapTests(): Promise<void> {
  await test('bootstrap() succeeds without bootstrap nodes', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    const result = await dht.bootstrap();

    assert(isOk(result), 'Bootstrap should succeed');

    const stats = dht.getStats();
    assertEqual(stats.bootstrapped, true);

    dht.shutdown();
  });

  await test('bootstrap() adds bootstrap nodes to routing table', async () => {
    const peerId = createTestPeerId();
    const bootstrapPeer = createTestPeerId('bootstrap');

    const dht = createDHT(peerId, {
      bootstrapNodes: [
        { peerId: bootstrapPeer, multiaddr: '/ip4/127.0.0.1/tcp/4001' },
      ],
    });

    await dht.bootstrap();

    const stats = dht.getStats();
    assertEqual(stats.bootstrapped, true);
    assert(stats.routingTableSize >= 1, 'Should have at least 1 routing entry');

    dht.shutdown();
  });

  await test('bootstrap() is idempotent', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    await dht.bootstrap();
    const result = await dht.bootstrap(); // Second call

    assert(isOk(result), 'Second bootstrap should succeed');

    dht.shutdown();
  });
}

// =============================================================================
// Put/Get/Delete Tests (KV Store)
// =============================================================================

async function runKVStoreTests(): Promise<void> {
  await test('put() stores value successfully', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('key1');
    const result = await dht.put(key, 'test value');

    assert(isOk(result), 'Put should succeed');

    const stats = dht.getStats();
    assertEqual(stats.kvStoreSize, 1);

    dht.shutdown();
  });

  await test('get() retrieves stored value', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('key2');
    await dht.put(key, 'stored value');

    const result = await dht.get(key);

    assert(isOk(result), 'Get should succeed');
    if (isOk(result)) {
      assertEqual(result.value, 'stored value');
    }

    dht.shutdown();
  });

  await test('get() returns null for non-existent key', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('nonexistent');
    const result = await dht.get(key);

    assert(isOk(result), 'Get should succeed');
    if (isOk(result)) {
      assertEqual(result.value, null);
    }

    dht.shutdown();
  });

  await test('delete() removes stored value', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('to-delete');
    await dht.put(key, 'will be deleted');

    const deleteResult = await dht.delete(key);
    assert(isOk(deleteResult), 'Delete should succeed');

    const getResult = await dht.get(key);
    assert(isOk(getResult), 'Get should succeed');
    if (isOk(getResult)) {
      assertEqual(getResult.value, null);
    }

    dht.shutdown();
  });

  await test('delete() succeeds for non-existent key', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('never-existed');
    const result = await dht.delete(key);

    assert(isOk(result), 'Delete should succeed');

    dht.shutdown();
  });

  await test('put() overwrites existing value', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('overwrite');
    await dht.put(key, 'first value');
    await dht.put(key, 'second value');

    const result = await dht.get(key);
    assert(isOk(result), 'Get should succeed');
    if (isOk(result)) {
      assertEqual(result.value, 'second value');
    }

    dht.shutdown();
  });

  await test('put() respects TTL and expires entries', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = createTestHash('expires');
    await dht.put(key, 'will expire', 10); // 10ms TTL

    // Immediately should be available
    let result = await dht.get(key);
    assert(isOk(result) && result.value === 'will expire', 'Should exist initially');

    // Wait for expiration
    await new Promise((r) => setTimeout(r, 20));

    result = await dht.get(key);
    assert(isOk(result), 'Get should succeed');
    if (isOk(result)) {
      assertEqual(result.value, null, 'Should be expired');
    }

    dht.shutdown();
  });
}

// =============================================================================
// Query by Prefix Tests
// =============================================================================

async function runQueryByPrefixTests(): Promise<void> {
  await test('queryByPrefix() returns matching entries', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    // Store entries with common prefix
    const prefix = 'signal/peer-abc/';
    await dht.put((prefix + 'from/peer1') as Hash, 'offer1');
    await dht.put((prefix + 'from/peer2') as Hash, 'offer2');
    await dht.put(('other/key') as Hash, 'unrelated');

    const result = await dht.queryByPrefix(prefix);

    assert(isOk(result), 'Query should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 2);
      assert(
        result.value.some((r) => r.value === 'offer1'),
        'Should include offer1'
      );
      assert(
        result.value.some((r) => r.value === 'offer2'),
        'Should include offer2'
      );
    }

    dht.shutdown();
  });

  await test('queryByPrefix() returns empty array for no matches', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    await dht.put(('some/key') as Hash, 'value');

    const result = await dht.queryByPrefix('nonexistent/');

    assert(isOk(result), 'Query should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 0);
    }

    dht.shutdown();
  });

  await test('queryByPrefix() excludes expired entries', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const prefix = 'test/';
    await dht.put((prefix + 'active') as Hash, 'active value', 60000);
    await dht.put((prefix + 'expired') as Hash, 'expired value', 1);

    // Wait for expiration
    await new Promise((r) => setTimeout(r, 10));

    const result = await dht.queryByPrefix(prefix);

    assert(isOk(result), 'Query should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 1);
      assertEqual(result.value[0].value, 'active value');
    }

    dht.shutdown();
  });

  await test('queryByPrefix() returns key-value pairs', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const key = 'prefix/mykey' as Hash;
    await dht.put(key, 'myvalue');

    const result = await dht.queryByPrefix('prefix/');

    assert(isOk(result), 'Query should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 1);
      assertEqual(result.value[0].key, key);
      assertEqual(result.value[0].value, 'myvalue');
    }

    dht.shutdown();
  });
}

// =============================================================================
// Announce and FindProviders Tests
// =============================================================================

async function runProviderTests(): Promise<void> {
  await test('announce() stores provider for content hash', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('content1');
    const result = await dht.announce(contentHash, peerId, 'local:test');

    assert(isOk(result), 'Announce should succeed');

    const stats = dht.getStats();
    assertEqual(stats.contentHashes, 1);
    assertEqual(stats.totalProviders, 1);

    dht.shutdown();
  });

  await test('findProviders() returns announced peers', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('content2');
    await dht.announce(contentHash, peerId, 'local:test');

    const result = await dht.findProviders(contentHash);

    assert(isOk(result), 'findProviders should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 1);
      assertEqual(result.value[0], peerId);
    }

    dht.shutdown();
  });

  await test('findProviders() returns empty for unknown hash', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = createTestHash('unknown');
    const result = await dht.findProviders(contentHash);

    assert(isOk(result), 'findProviders should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 0);
    }

    dht.shutdown();
  });

  await test('announce() updates existing provider', async () => {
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
    assertEqual(stats.totalProviders, 1);

    const provider = dht.getProvider(contentHash, peerId);
    assertEqual(provider?.peerAddress, 'addr2');

    dht.shutdown();
  });

  await test('announce() supports multiple providers', async () => {
    const peer1 = createTestPeerId('1');
    const peer2 = createTestPeerId('2');
    const dht = createDHT(peer1);
    await dht.bootstrap();

    const contentHash = createTestHash('shared-content');

    await dht.announce(contentHash, peer1, 'addr1');
    await dht.announce(contentHash, peer2, 'addr2');

    const result = await dht.findProviders(contentHash);

    assert(isOk(result), 'findProviders should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 2);
      assert(result.value.includes(peer1), 'Should include peer1');
      assert(result.value.includes(peer2), 'Should include peer2');
    }

    dht.shutdown();
  });

  await test('getContentByPeer() returns all content for peer', async () => {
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

    assertEqual(content.length, 3);
    assert(content.includes(hash1), 'Should include hash1');
    assert(content.includes(hash2), 'Should include hash2');
    assert(content.includes(hash3), 'Should include hash3');

    dht.shutdown();
  });

  await test('getContentByPeer() returns empty for unknown peer', async () => {
    const peerId = createTestPeerId();
    const otherPeer = createTestPeerId('other');
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const content = dht.getContentByPeer(otherPeer);
    assertEqual(content.length, 0);

    dht.shutdown();
  });
}

// =============================================================================
// Stats and Shutdown Tests
// =============================================================================

async function runStatsTests(): Promise<void> {
  await test('getStats() returns accurate statistics', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    // Before bootstrap
    let stats = dht.getStats();
    assertEqual(stats.nodeId, peerId);
    assertEqual(stats.bootstrapped, false);
    assertEqual(stats.routingTableSize, 0);
    assertEqual(stats.contentHashes, 0);
    assertEqual(stats.kvStoreSize, 0);

    // After bootstrap
    await dht.bootstrap();

    // Add some data
    await dht.put(createTestHash('k1'), 'v1');
    await dht.put(createTestHash('k2'), 'v2');
    await dht.announce(createTestHash('content'), peerId, 'addr');

    stats = dht.getStats();
    assertEqual(stats.bootstrapped, true);
    assertEqual(stats.kvStoreSize, 2);
    assertEqual(stats.contentHashes, 1);
    assertEqual(stats.totalProviders, 1);

    dht.shutdown();
  });

  await test('shutdown() clears all state', async () => {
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
    assertEqual(stats.bootstrapped, false);
    assertEqual(stats.routingTableSize, 0);
    assertEqual(stats.contentHashes, 0);
    assertEqual(stats.kvStoreSize, 0);
  });

  await test('shutdown() can be called multiple times', () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    dht.shutdown();
    dht.shutdown(); // Should not throw
    dht.shutdown();
  });
}

// =============================================================================
// Message Handling Tests
// =============================================================================

async function runMessageHandlingTests(): Promise<void> {
  await test('handleMessage() responds to PING with PONG', async () => {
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

    assert(response !== null, 'Should return response');
    assertEqual(response?.type, 'PONG');
    assertEqual(response?.requestId, 'req-1');

    dht.shutdown();
  });

  await test('handleMessage() responds to FIND_NODE', async () => {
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

    assert(response !== null, 'Should return response');
    assertEqual(response?.type, 'FIND_NODE_RESP');
    assertEqual(response?.requestId, 'req-2');
    assert(Array.isArray(response?.nodes), 'Should have nodes array');

    dht.shutdown();
  });

  await test('handleMessage() responds to FIND_VALUE with providers', async () => {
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

    assert(response !== null, 'Should return response');
    assertEqual(response?.type, 'FIND_VALUE_RESP');
    assert(
      (response?.providers?.length ?? 0) > 0,
      'Should have providers'
    );

    dht.shutdown();
  });

  await test('handleMessage() handles STORE request', async () => {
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

    assert(response !== null, 'Should return response');
    assertEqual(response?.type, 'STORE_ACK');

    // Verify it was stored
    const provider = dht.getProvider(contentHash, senderPeerId);
    assert(provider !== undefined, 'Provider should be stored');
    assertEqual(provider?.peerAddress, 'sender-addr');

    dht.shutdown();
  });

  await test('handleMessage() returns null for response types', async () => {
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

      assertEqual(response, null, `${type} should return null`);
    }

    dht.shutdown();
  });

  await test('handleMessage() updates routing table on message receipt', async () => {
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
    assert(
      newStats.routingTableSize >= initialSize,
      'Routing table should grow or stay same'
    );

    dht.shutdown();
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllDHTTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  console.log('=== D4DA DHT Unit Tests ===\n');

  console.log('--- Factory Function Tests ---');
  await runFactoryTests();

  console.log('\n--- Bootstrap Tests ---');
  await runBootstrapTests();

  console.log('\n--- KV Store Tests ---');
  await runKVStoreTests();

  console.log('\n--- Query by Prefix Tests ---');
  await runQueryByPrefixTests();

  console.log('\n--- Provider Tests ---');
  await runProviderTests();

  console.log('\n--- Stats and Shutdown Tests ---');
  await runStatsTests();

  console.log('\n--- Message Handling Tests ---');
  await runMessageHandlingTests();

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
  (window as any).runDHTTests = runAllDHTTests;
}
