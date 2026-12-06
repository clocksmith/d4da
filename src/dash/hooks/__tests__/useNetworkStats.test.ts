/**
 * useNetworkStats Hook Unit Tests
 *
 * Tests for the network stats type definitions and data structures:
 * - DHTStats, DiscoveryStats, TransferStats, MeshStats, ReceiptStats, StorageStats
 * - NetworkStats aggregate type
 * - UseNetworkStatsResult interface
 */

import { describe, it, expect } from 'vitest';
import { readNetworkStats } from '../useNetworkStats';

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
// DHTStats Interface
// =============================================================================

describe('DHTStats', () => {
  it('should have correct structure', () => {
    const stats = createMockDHTStats();

    expect(typeof stats.nodeId).toBe('string');
    expect(typeof stats.bootstrapped).toBe('boolean');
    expect(typeof stats.routingTableSize).toBe('number');
    expect(typeof stats.bucketCount).toBe('number');
    expect(typeof stats.contentHashes).toBe('number');
    expect(typeof stats.totalProviders).toBe('number');
    expect(typeof stats.kvStoreSize).toBe('number');
  });

  it('should serialize to JSON correctly', () => {
    const stats = createMockDHTStats();
    const json = JSON.stringify(stats);
    const parsed = JSON.parse(json) as DHTStats;

    expect(parsed.nodeId).toBe(stats.nodeId);
    expect(parsed.bootstrapped).toBe(stats.bootstrapped);
    expect(parsed.routingTableSize).toBe(stats.routingTableSize);
  });

  it('should handle not bootstrapped state', () => {
    const stats = createMockDHTStats({
      bootstrapped: false,
      routingTableSize: 0,
      bucketCount: 0,
    });

    expect(stats.bootstrapped).toBe(false);
    expect(stats.routingTableSize).toBe(0);
  });
});

// =============================================================================
// DiscoveryStats Interface
// =============================================================================

describe('DiscoveryStats', () => {
  it('should have correct structure', () => {
    const stats = createMockDiscoveryStats();

    expect(typeof stats.totalPeers).toBe('number');
    expect(typeof stats.activePeers).toBe('number');
    expect(typeof stats.connectedPeers).toBe('number');
    expect(typeof stats.avgReputation).toBe('number');
  });

  it('should handle fractional avgReputation', () => {
    const stats = createMockDiscoveryStats({ avgReputation: 72.35 });

    expect(stats.avgReputation).toBe(72.35);
  });

  it('should handle zero peers', () => {
    const stats = createMockDiscoveryStats({
      totalPeers: 0,
      activePeers: 0,
      connectedPeers: 0,
      avgReputation: 0,
    });

    expect(stats.totalPeers).toBe(0);
    expect(stats.avgReputation).toBe(0);
  });
});

// =============================================================================
// TransferStats Interface
// =============================================================================

describe('TransferStats', () => {
  it('should have correct structure', () => {
    const stats = createMockTransferStats();

    expect(typeof stats.totalRequests).toBe('number');
    expect(typeof stats.successfulTransfers).toBe('number');
    expect(typeof stats.failedTransfers).toBe('number');
    expect(typeof stats.totalBytesReceived).toBe('number');
    expect(typeof stats.successRate).toBe('number');
  });

  it('successRate should be between 0 and 1', () => {
    const stats = createMockTransferStats({ successRate: 0.95 });

    expect(stats.successRate >= 0 && stats.successRate <= 1).toBe(true);
  });

  it('should calculate correct success rate', () => {
    const stats = createMockTransferStats({
      totalRequests: 100,
      successfulTransfers: 80,
      failedTransfers: 20,
      successRate: 0.8,
    });

    const calculated = stats.successfulTransfers / stats.totalRequests;
    expect(calculated).toBe(stats.successRate);
  });

  it('should handle large byte counts', () => {
    const stats = createMockTransferStats({
      totalBytesReceived: 10737418240, // 10GB
    });

    expect(stats.totalBytesReceived).toBe(10737418240);
  });
});

// =============================================================================
// MeshStats Interface
// =============================================================================

describe('MeshStats', () => {
  it('should have correct structure', () => {
    const stats = createMockMeshStats();

    expect(typeof stats.directPeers).toBe('number');
    expect(typeof stats.knownPeers).toBe('number');
    expect(typeof stats.messagesRelayed).toBe('number');
    expect(typeof stats.isBootstrapped).toBe('boolean');
  });

  it('should handle not bootstrapped', () => {
    const stats = createMockMeshStats({
      isBootstrapped: false,
      directPeers: 0,
      knownPeers: 0,
    });

    expect(stats.isBootstrapped).toBe(false);
  });
});

// =============================================================================
// ReceiptStats Interface
// =============================================================================

describe('ReceiptStats', () => {
  it('should have correct structure', () => {
    const stats = createMockReceiptStats();

    expect(typeof stats.total).toBe('number');
    expect(typeof stats.settled).toBe('number');
    expect(typeof stats.unsettled).toBe('number');
    expect(typeof stats.totalSizeBytes).toBe('number');
  });

  it('settled + unsettled should equal total', () => {
    const stats = createMockReceiptStats({
      total: 100,
      settled: 90,
      unsettled: 10,
    });

    expect(stats.settled + stats.unsettled).toBe(stats.total);
  });

  it('should handle all settled', () => {
    const stats = createMockReceiptStats({
      total: 50,
      settled: 50,
      unsettled: 0,
    });

    expect(stats.unsettled).toBe(0);
  });
});

// =============================================================================
// StorageStats Interface
// =============================================================================

describe('StorageStats', () => {
  it('should have correct structure', () => {
    const stats = createMockStorageStats();

    expect(typeof stats.totalItems).toBe('number');
    expect(typeof stats.totalBytes).toBe('number');
  });

  it('cacheHitRate should be optional', () => {
    const withRate = createMockStorageStats({ cacheHitRate: 0.9 });
    const withoutRate = createMockStorageStats({ cacheHitRate: undefined });

    expect(withRate.cacheHitRate).toBe(0.9);
    expect(withoutRate.cacheHitRate).toBe(undefined);
  });

  it('should handle empty storage', () => {
    const stats = createMockStorageStats({
      totalItems: 0,
      totalBytes: 0,
    });

    expect(stats.totalItems).toBe(0);
    expect(stats.totalBytes).toBe(0);
  });
});

// =============================================================================
// NetworkStats Interface
// =============================================================================

describe('NetworkStats', () => {
  it('should have correct structure', () => {
    const stats = createMockNetworkStats();

    expect(typeof stats.state).toBe('string');
    expect(typeof stats.servedContent).toBe('number');
    expect(typeof stats.timestamp).toBe('number');
  });

  it('peerId should be nullable', () => {
    const connected = createMockNetworkStats({ peerId: 'QmPeer123' });
    const disconnected = createMockNetworkStats({ peerId: null, state: 'disconnected' as NetworkState });

    expect(connected.peerId).toBe('QmPeer123');
    expect(disconnected.peerId).toBe(null);
  });

  it('optional stats should be undefined when unavailable', () => {
    const stats: NetworkStats = {
      state: 'connecting' as NetworkState,
      peerId: null,
      servedContent: 0,
      timestamp: Date.now(),
      // All optional stats undefined
    };

    expect(stats.dht).toBe(undefined);
    expect(stats.discovery).toBe(undefined);
    expect(stats.transfer).toBe(undefined);
    expect(stats.mesh).toBe(undefined);
    expect(stats.receipts).toBe(undefined);
    expect(stats.storage).toBe(undefined);
  });

  it('should serialize to JSON correctly', () => {
    const stats = createMockNetworkStats();
    const json = JSON.stringify(stats);
    const parsed = JSON.parse(json) as NetworkStats;

    expect(parsed.state).toBe(stats.state);
    expect(parsed.peerId).toBe(stats.peerId);
    expect(parsed.servedContent).toBe(stats.servedContent);
  });
});

// =============================================================================
// UseNetworkStatsResult Interface
// =============================================================================

describe('UseNetworkStatsResult', () => {
  it('should have correct structure', () => {
    const result: UseNetworkStatsResult = {
      stats: createMockNetworkStats(),
      isLoading: false,
      error: null,
      refresh: () => {},
    };

    expect(result.stats).toBeDefined();
    expect(result.isLoading).toBe(false);
    expect(result.error).toBe(null);
    expect(typeof result.refresh).toBe('function');
  });

  it('should handle loading state', () => {
    const result: UseNetworkStatsResult = {
      stats: null,
      isLoading: true,
      error: null,
      refresh: () => {},
    };

    expect(result.stats).toBe(null);
    expect(result.isLoading).toBe(true);
  });

  it('should handle error state', () => {
    const error = new Error('Network unavailable');
    const result: UseNetworkStatsResult = {
      stats: null,
      isLoading: false,
      error: error,
      refresh: () => {},
    };

    expect(result.stats).toBe(null);
    expect(result.isLoading).toBe(false);
    expect(result.error?.message).toBe('Network unavailable');
  });
});

// =============================================================================
// NetworkState Type
// =============================================================================

describe('NetworkState', () => {
  it('should support disconnected', () => {
    const stats = createMockNetworkStats({ state: 'disconnected' as NetworkState });
    expect(stats.state).toBe('disconnected');
  });

  it('should support connecting', () => {
    const stats = createMockNetworkStats({ state: 'connecting' as NetworkState });
    expect(stats.state).toBe('connecting');
  });

  it('should support connected', () => {
    const stats = createMockNetworkStats({ state: 'connected' as NetworkState });
    expect(stats.state).toBe('connected');
  });
});

// =============================================================================
// Stats Aggregation
// =============================================================================

describe('Stats Aggregation', () => {
  it('calculating totals', () => {
    const stats = createMockNetworkStats();

    const totalTransferBytes = stats.transfer?.totalBytesReceived ?? 0;
    const storageBytes = stats.storage?.totalBytes ?? 0;
    const receiptBytes = stats.receipts?.totalSizeBytes ?? 0;

    const totalBytes = totalTransferBytes + storageBytes + receiptBytes;

    expect(totalBytes).toBeGreaterThan(0);
    expect(totalBytes).toBe(10485760 + 52428800 + 512000);
  });

  it('peer counts', () => {
    const stats = createMockNetworkStats();

    const discoveryPeers = stats.discovery?.totalPeers ?? 0;
    const meshDirect = stats.mesh?.directPeers ?? 0;
    const meshKnown = stats.mesh?.knownPeers ?? 0;

    expect(discoveryPeers >= 0).toBe(true);
    expect(meshDirect <= meshKnown).toBe(true);
  });
});

// =============================================================================
// Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('all stats at zero', () => {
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

    expect(stats.dht?.routingTableSize).toBe(0);
    expect(stats.transfer?.totalRequests).toBe(0);
    expect(stats.servedContent).toBe(0);
  });

  it('very high values', () => {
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

    expect(stats.transfer?.totalBytesReceived).toBe(10995116277760);
    expect(stats.storage?.totalBytes).toBe(109951162777600);
  });
});

// =============================================================================
// readNetworkStats
// =============================================================================

describe('readNetworkStats', () => {
  it('waits for the asynchronous receipt totals the network actually returns', async () => {
    const stats = await readNetworkStats({
      getStats: () => ({ state: 'connected' as NetworkState, peerId: 'QmSelf', servedContent: 2 }),
      getReceiptStats: async () => ({ total: 5, settled: 3, unsettled: 2, totalSizeBytes: 640 }),
      getStorageStats: async () => ({ totalItems: 4, totalBytes: 2048 }),
    });
    // Before the fix this field held a Promise, so the Receipts card always read "0 / 0 settled".
    expect(stats.receipts).toEqual({ total: 5, settled: 3, unsettled: 2, totalSizeBytes: 640 });
    expect(stats.receipts?.total).toBe(5);
    expect(stats.storage?.totalItems).toBe(4);
    expect(stats.servedContent).toBe(2);
  });

  it('reads the live counters after the slow reads finish', async () => {
    let peers = 1;
    const pending = readNetworkStats({
      getStats: () => ({ state: 'connected' as NetworkState, peerId: 'QmSelf', servedContent: peers }),
      getStorageStats: async () => {
        await new Promise(resolve => setTimeout(resolve, 5));
        return { totalItems: 0, totalBytes: 0 };
      },
    });
    peers = 9;
    expect((await pending).servedContent).toBe(9);
  });
});
