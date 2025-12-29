/**
 * useNetworkStats Hook Unit Tests
 *
 * Tests for the network stats type definitions and data structures:
 * - DHTStats, DiscoveryStats, TransferStats, MeshStats, ReceiptStats, StorageStats
 * - NetworkStats aggregate type
 * - UseNetworkStatsResult interface
 */

import type {
  DHTStats,
  DiscoveryStats,
  TransferStats,
  MeshStats,
  ReceiptStats,
  StorageStats,
  NetworkStats,
  UseNetworkStatsResult,
} from '../useNetworkStats';
import type { NetworkState } from '../../../network/manager';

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

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({ name, passed: true, duration: performance.now() - start });
  } catch (error) {
    results.push({
      name,
      passed: false,
      error: error instanceof Error ? error.message : String(error),
      duration: performance.now() - start,
    });
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertExists<T>(value: T | null | undefined, message: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(`${message}: value is ${value}`);
  }
}

// =============================================================================
// Mock Data Factories
// =============================================================================

function createMockDHTStats(overrides?: Partial<DHTStats>): DHTStats {
  return {
    nodeId: 'QmPeer123',
    bootstrapped: true,
    routingTableSize: 100,
    bucketCount: 20,
    contentHashes: 50,
    totalProviders: 25,
    kvStoreSize: 1000,
    ...overrides,
  };
}

function createMockDiscoveryStats(overrides?: Partial<DiscoveryStats>): DiscoveryStats {
  return {
    totalPeers: 100,
    activePeers: 50,
    connectedPeers: 25,
    avgReputation: 75.5,
    ...overrides,
  };
}

function createMockTransferStats(overrides?: Partial<TransferStats>): TransferStats {
  return {
    totalRequests: 1000,
    successfulTransfers: 950,
    failedTransfers: 50,
    totalBytesReceived: 10485760, // 10MB
    successRate: 0.95,
    ...overrides,
  };
}

function createMockMeshStats(overrides?: Partial<MeshStats>): MeshStats {
  return {
    directPeers: 5,
    knownPeers: 20,
    messagesRelayed: 500,
    isBootstrapped: true,
    ...overrides,
  };
}

function createMockReceiptStats(overrides?: Partial<ReceiptStats>): ReceiptStats {
  return {
    total: 100,
    settled: 90,
    unsettled: 10,
    totalSizeBytes: 512000,
    ...overrides,
  };
}

function createMockStorageStats(overrides?: Partial<StorageStats>): StorageStats {
  return {
    totalItems: 500,
    totalBytes: 52428800, // 50MB
    cacheHitRate: 0.85,
    ...overrides,
  };
}

function createMockNetworkStats(overrides?: Partial<NetworkStats>): NetworkStats {
  return {
    state: 'connected' as NetworkState,
    peerId: 'QmPeer123',
    dht: createMockDHTStats(),
    discovery: createMockDiscoveryStats(),
    transfer: createMockTransferStats(),
    mesh: createMockMeshStats(),
    receipts: createMockReceiptStats(),
    storage: createMockStorageStats(),
    servedContent: 42,
    timestamp: Date.now(),
    ...overrides,
  };
}

// =============================================================================
// Tests: DHTStats Interface
// =============================================================================

await test('DHTStats: should have correct structure', () => {
  const stats = createMockDHTStats();

  assertEqual(typeof stats.nodeId, 'string', 'nodeId should be string');
  assertEqual(typeof stats.bootstrapped, 'boolean', 'bootstrapped should be boolean');
  assertEqual(typeof stats.routingTableSize, 'number', 'routingTableSize should be number');
  assertEqual(typeof stats.bucketCount, 'number', 'bucketCount should be number');
  assertEqual(typeof stats.contentHashes, 'number', 'contentHashes should be number');
  assertEqual(typeof stats.totalProviders, 'number', 'totalProviders should be number');
  assertEqual(typeof stats.kvStoreSize, 'number', 'kvStoreSize should be number');
});

await test('DHTStats: should serialize to JSON correctly', () => {
  const stats = createMockDHTStats();
  const json = JSON.stringify(stats);
  const parsed = JSON.parse(json) as DHTStats;

  assertEqual(parsed.nodeId, stats.nodeId, 'nodeId should survive roundtrip');
  assertEqual(parsed.bootstrapped, stats.bootstrapped, 'bootstrapped should survive roundtrip');
  assertEqual(parsed.routingTableSize, stats.routingTableSize, 'routingTableSize should survive roundtrip');
});

await test('DHTStats: should handle not bootstrapped state', () => {
  const stats = createMockDHTStats({
    bootstrapped: false,
    routingTableSize: 0,
    bucketCount: 0,
  });

  assertEqual(stats.bootstrapped, false, 'Should accept not bootstrapped');
  assertEqual(stats.routingTableSize, 0, 'Should accept zero routing table');
});

// =============================================================================
// Tests: DiscoveryStats Interface
// =============================================================================

await test('DiscoveryStats: should have correct structure', () => {
  const stats = createMockDiscoveryStats();

  assertEqual(typeof stats.totalPeers, 'number', 'totalPeers should be number');
  assertEqual(typeof stats.activePeers, 'number', 'activePeers should be number');
  assertEqual(typeof stats.connectedPeers, 'number', 'connectedPeers should be number');
  assertEqual(typeof stats.avgReputation, 'number', 'avgReputation should be number');
});

await test('DiscoveryStats: should handle fractional avgReputation', () => {
  const stats = createMockDiscoveryStats({ avgReputation: 72.35 });

  assertEqual(stats.avgReputation, 72.35, 'Should handle fractional reputation');
});

await test('DiscoveryStats: should handle zero peers', () => {
  const stats = createMockDiscoveryStats({
    totalPeers: 0,
    activePeers: 0,
    connectedPeers: 0,
    avgReputation: 0,
  });

  assertEqual(stats.totalPeers, 0, 'Should accept zero total peers');
  assertEqual(stats.avgReputation, 0, 'Should accept zero reputation');
});

// =============================================================================
// Tests: TransferStats Interface
// =============================================================================

await test('TransferStats: should have correct structure', () => {
  const stats = createMockTransferStats();

  assertEqual(typeof stats.totalRequests, 'number', 'totalRequests should be number');
  assertEqual(typeof stats.successfulTransfers, 'number', 'successfulTransfers should be number');
  assertEqual(typeof stats.failedTransfers, 'number', 'failedTransfers should be number');
  assertEqual(typeof stats.totalBytesReceived, 'number', 'totalBytesReceived should be number');
  assertEqual(typeof stats.successRate, 'number', 'successRate should be number');
});

await test('TransferStats: successRate should be between 0 and 1', () => {
  const stats = createMockTransferStats({ successRate: 0.95 });

  assert(stats.successRate >= 0 && stats.successRate <= 1, 'successRate should be 0-1');
});

await test('TransferStats: should calculate correct success rate', () => {
  const stats = createMockTransferStats({
    totalRequests: 100,
    successfulTransfers: 80,
    failedTransfers: 20,
    successRate: 0.8,
  });

  const calculated = stats.successfulTransfers / stats.totalRequests;
  assertEqual(calculated, stats.successRate, 'Success rate should match calculation');
});

await test('TransferStats: should handle large byte counts', () => {
  const stats = createMockTransferStats({
    totalBytesReceived: 10737418240, // 10GB
  });

  assertEqual(stats.totalBytesReceived, 10737418240, 'Should handle 10GB');
});

// =============================================================================
// Tests: MeshStats Interface
// =============================================================================

await test('MeshStats: should have correct structure', () => {
  const stats = createMockMeshStats();

  assertEqual(typeof stats.directPeers, 'number', 'directPeers should be number');
  assertEqual(typeof stats.knownPeers, 'number', 'knownPeers should be number');
  assertEqual(typeof stats.messagesRelayed, 'number', 'messagesRelayed should be number');
  assertEqual(typeof stats.isBootstrapped, 'boolean', 'isBootstrapped should be boolean');
});

await test('MeshStats: should handle not bootstrapped', () => {
  const stats = createMockMeshStats({
    isBootstrapped: false,
    directPeers: 0,
    knownPeers: 0,
  });

  assertEqual(stats.isBootstrapped, false, 'Should accept not bootstrapped');
});

// =============================================================================
// Tests: ReceiptStats Interface
// =============================================================================

await test('ReceiptStats: should have correct structure', () => {
  const stats = createMockReceiptStats();

  assertEqual(typeof stats.total, 'number', 'total should be number');
  assertEqual(typeof stats.settled, 'number', 'settled should be number');
  assertEqual(typeof stats.unsettled, 'number', 'unsettled should be number');
  assertEqual(typeof stats.totalSizeBytes, 'number', 'totalSizeBytes should be number');
});

await test('ReceiptStats: settled + unsettled should equal total', () => {
  const stats = createMockReceiptStats({
    total: 100,
    settled: 90,
    unsettled: 10,
  });

  assertEqual(stats.settled + stats.unsettled, stats.total, 'settled + unsettled = total');
});

await test('ReceiptStats: should handle all settled', () => {
  const stats = createMockReceiptStats({
    total: 50,
    settled: 50,
    unsettled: 0,
  });

  assertEqual(stats.unsettled, 0, 'Should handle zero unsettled');
});

// =============================================================================
// Tests: StorageStats Interface
// =============================================================================

await test('StorageStats: should have correct structure', () => {
  const stats = createMockStorageStats();

  assertEqual(typeof stats.totalItems, 'number', 'totalItems should be number');
  assertEqual(typeof stats.totalBytes, 'number', 'totalBytes should be number');
});

await test('StorageStats: cacheHitRate should be optional', () => {
  const withRate = createMockStorageStats({ cacheHitRate: 0.9 });
  const withoutRate = createMockStorageStats({ cacheHitRate: undefined });

  assertEqual(withRate.cacheHitRate, 0.9, 'Should have rate when provided');
  assertEqual(withoutRate.cacheHitRate, undefined, 'Should accept undefined rate');
});

await test('StorageStats: should handle empty storage', () => {
  const stats = createMockStorageStats({
    totalItems: 0,
    totalBytes: 0,
  });

  assertEqual(stats.totalItems, 0, 'Should handle zero items');
  assertEqual(stats.totalBytes, 0, 'Should handle zero bytes');
});

// =============================================================================
// Tests: NetworkStats Interface
// =============================================================================

await test('NetworkStats: should have correct structure', () => {
  const stats = createMockNetworkStats();

  assertEqual(typeof stats.state, 'string', 'state should be string');
  assertEqual(typeof stats.servedContent, 'number', 'servedContent should be number');
  assertEqual(typeof stats.timestamp, 'number', 'timestamp should be number');
});

await test('NetworkStats: peerId should be nullable', () => {
  const connected = createMockNetworkStats({ peerId: 'QmPeer123' });
  const disconnected = createMockNetworkStats({ peerId: null, state: 'disconnected' as NetworkState });

  assertEqual(connected.peerId, 'QmPeer123', 'Should have peerId when connected');
  assertEqual(disconnected.peerId, null, 'Should be null when disconnected');
});

await test('NetworkStats: optional stats should be undefined when unavailable', () => {
  const stats: NetworkStats = {
    state: 'connecting' as NetworkState,
    peerId: null,
    servedContent: 0,
    timestamp: Date.now(),
    // All optional stats undefined
  };

  assertEqual(stats.dht, undefined, 'dht should be undefined');
  assertEqual(stats.discovery, undefined, 'discovery should be undefined');
  assertEqual(stats.transfer, undefined, 'transfer should be undefined');
  assertEqual(stats.mesh, undefined, 'mesh should be undefined');
  assertEqual(stats.receipts, undefined, 'receipts should be undefined');
  assertEqual(stats.storage, undefined, 'storage should be undefined');
});

await test('NetworkStats: should serialize to JSON correctly', () => {
  const stats = createMockNetworkStats();
  const json = JSON.stringify(stats);
  const parsed = JSON.parse(json) as NetworkStats;

  assertEqual(parsed.state, stats.state, 'state should survive roundtrip');
  assertEqual(parsed.peerId, stats.peerId, 'peerId should survive roundtrip');
  assertEqual(parsed.servedContent, stats.servedContent, 'servedContent should survive roundtrip');
});

// =============================================================================
// Tests: UseNetworkStatsResult Interface
// =============================================================================

await test('UseNetworkStatsResult: should have correct structure', () => {
  const result: UseNetworkStatsResult = {
    stats: createMockNetworkStats(),
    isLoading: false,
    error: null,
    refresh: () => {},
  };

  assertExists(result.stats, 'Should have stats');
  assertEqual(result.isLoading, false, 'isLoading should be false');
  assertEqual(result.error, null, 'error should be null');
  assertEqual(typeof result.refresh, 'function', 'refresh should be function');
});

await test('UseNetworkStatsResult: should handle loading state', () => {
  const result: UseNetworkStatsResult = {
    stats: null,
    isLoading: true,
    error: null,
    refresh: () => {},
  };

  assertEqual(result.stats, null, 'stats should be null while loading');
  assertEqual(result.isLoading, true, 'isLoading should be true');
});

await test('UseNetworkStatsResult: should handle error state', () => {
  const error = new Error('Network unavailable');
  const result: UseNetworkStatsResult = {
    stats: null,
    isLoading: false,
    error: error,
    refresh: () => {},
  };

  assertEqual(result.stats, null, 'stats should be null on error');
  assertEqual(result.isLoading, false, 'isLoading should be false');
  assertEqual(result.error?.message, 'Network unavailable', 'Should have error message');
});

// =============================================================================
// Tests: NetworkState Type
// =============================================================================

await test('NetworkState: should support disconnected', () => {
  const stats = createMockNetworkStats({ state: 'disconnected' as NetworkState });
  assertEqual(stats.state, 'disconnected', 'Should accept disconnected');
});

await test('NetworkState: should support connecting', () => {
  const stats = createMockNetworkStats({ state: 'connecting' as NetworkState });
  assertEqual(stats.state, 'connecting', 'Should accept connecting');
});

await test('NetworkState: should support connected', () => {
  const stats = createMockNetworkStats({ state: 'connected' as NetworkState });
  assertEqual(stats.state, 'connected', 'Should accept connected');
});

// =============================================================================
// Tests: Stats Aggregation
// =============================================================================

await test('Stats aggregation: calculating totals', () => {
  const stats = createMockNetworkStats();

  // Calculate some aggregate metrics
  const totalTransferBytes = stats.transfer?.totalBytesReceived ?? 0;
  const storageBytes = stats.storage?.totalBytes ?? 0;
  const receiptBytes = stats.receipts?.totalSizeBytes ?? 0;

  const totalBytes = totalTransferBytes + storageBytes + receiptBytes;

  assert(totalBytes > 0, 'Total bytes should be positive');
  assertEqual(totalBytes, 10485760 + 52428800 + 512000, 'Should calculate correct total');
});

await test('Stats aggregation: peer counts', () => {
  const stats = createMockNetworkStats();

  const discoveryPeers = stats.discovery?.totalPeers ?? 0;
  const meshDirect = stats.mesh?.directPeers ?? 0;
  const meshKnown = stats.mesh?.knownPeers ?? 0;

  assert(discoveryPeers >= 0, 'Discovery peers should be non-negative');
  assert(meshDirect <= meshKnown, 'Direct peers should not exceed known peers');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('Edge case: all stats at zero', () => {
  const stats = createMockNetworkStats({
    dht: createMockDHTStats({
      routingTableSize: 0,
      bucketCount: 0,
      contentHashes: 0,
      totalProviders: 0,
      kvStoreSize: 0,
    }),
    discovery: createMockDiscoveryStats({
      totalPeers: 0,
      activePeers: 0,
      connectedPeers: 0,
      avgReputation: 0,
    }),
    transfer: createMockTransferStats({
      totalRequests: 0,
      successfulTransfers: 0,
      failedTransfers: 0,
      totalBytesReceived: 0,
      successRate: 0,
    }),
    servedContent: 0,
  });

  assertEqual(stats.dht?.routingTableSize, 0, 'Should handle zero DHT size');
  assertEqual(stats.transfer?.totalRequests, 0, 'Should handle zero requests');
  assertEqual(stats.servedContent, 0, 'Should handle zero served content');
});

await test('Edge case: very high values', () => {
  const stats = createMockNetworkStats({
    transfer: createMockTransferStats({
      totalRequests: 1000000,
      successfulTransfers: 999000,
      failedTransfers: 1000,
      totalBytesReceived: 10995116277760, // 10TB
      successRate: 0.999,
    }),
    storage: createMockStorageStats({
      totalItems: 1000000,
      totalBytes: 109951162777600, // 100TB
    }),
  });

  assertEqual(stats.transfer?.totalBytesReceived, 10995116277760, 'Should handle 10TB');
  assertEqual(stats.storage?.totalBytes, 109951162777600, 'Should handle 100TB');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('useNetworkStats Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter((r) => !r.passed)) {
    console.log(`  [×] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
