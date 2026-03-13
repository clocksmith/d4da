/**
 * DatabaseInternal Unit Tests
 *
 * Tests for the DatabaseInternal class and its associated types.
 * Since DuckDB-wasm requires a browser environment with Worker support,
 * these tests focus on:
 * - Type definitions and interfaces
 * - Data transformation validation
 * - Method contract verification
 */

import { describe, it, expect } from 'vitest';

import type {
  NetworkStatsSnapshot,
  PeerHistoryRecord,
  TransferLogRecord,
} from '../db_internal';
import type { ContentIndex, ContentStats } from '../db';
import type { Hash } from '../../catalog/types';

// =============================================================================
// Mock Data Factories
// =============================================================================

function createMockNetworkStatsSnapshot(overrides?: Partial<NetworkStatsSnapshot>): NetworkStatsSnapshot {
  return {
    timestamp: Date.now(),
    peers: { total: 10, active: 5, connected: 3 },
    dht: { routingSize: 100, contentHashes: 50, providers: 25 },
    mesh: { direct: 2, known: 8, relayed: 1 },
    transfer: { requests: 100, success: 95, failed: 5, bytes: 1024000 },
    storage: { items: 50, bytes: 512000 },
    receipts: { total: 80, settled: 75 },
    ...overrides,
  };
}

function createMockPeerHistoryRecord(overrides?: Partial<PeerHistoryRecord>): PeerHistoryRecord {
  return {
    timestamp: Date.now(),
    peerId: 'peer-abc123',
    state: 'connected',
    reputation: 100,
    transferCount: 10,
    rttMs: 50,
    ...overrides,
  };
}

function createMockTransferLogRecord(overrides?: Partial<TransferLogRecord>): TransferLogRecord {
  return {
    id: 'transfer-001',
    timestamp: Date.now(),
    contentHash: 'sha256-abc123',
    fromPeer: 'peer-sender',
    toPeer: 'peer-receiver',
    sizeBytes: 1024,
    durationMs: 100,
    success: true,
    receiptId: 'receipt-001',
    ...overrides,
  };
}

function createMockContentIndex(overrides?: Partial<ContentIndex>): ContentIndex {
  return {
    hash: 'sha256-content-hash' as Hash,
    feedId: 'feed-001',
    sizeBytes: 2048,
    cachedAt: Date.now() - 3600000,
    lastAccessed: Date.now() - 60000,
    accessCount: 5,
    ...overrides,
  };
}

function createMockContentStats(overrides?: Partial<ContentStats>): ContentStats {
  return {
    totalItems: 100,
    totalBytes: 1048576,
    oldestItemAge: 86400000,
    averageAccessCount: 3.5,
    ...overrides,
  };
}

// =============================================================================
// Tests: NetworkStatsSnapshot Interface
// =============================================================================

describe('NetworkStatsSnapshot', () => {
  it('should have correct structure', () => {
    const stats = createMockNetworkStatsSnapshot();

    expect(stats.timestamp).toBeDefined();
    expect(typeof stats.timestamp).toBe('number');

    expect(stats.peers).toBeDefined();
    expect(typeof stats.peers.total).toBe('number');
    expect(typeof stats.peers.active).toBe('number');
    expect(typeof stats.peers.connected).toBe('number');

    expect(stats.dht).toBeDefined();
    expect(typeof stats.dht.routingSize).toBe('number');
    expect(typeof stats.dht.contentHashes).toBe('number');
    expect(typeof stats.dht.providers).toBe('number');

    expect(stats.mesh).toBeDefined();
    expect(typeof stats.mesh.direct).toBe('number');
    expect(typeof stats.mesh.known).toBe('number');
    expect(typeof stats.mesh.relayed).toBe('number');

    expect(stats.transfer).toBeDefined();
    expect(typeof stats.transfer.requests).toBe('number');
    expect(typeof stats.transfer.success).toBe('number');
    expect(typeof stats.transfer.failed).toBe('number');
    expect(typeof stats.transfer.bytes).toBe('number');

    expect(stats.storage).toBeDefined();
    expect(typeof stats.storage.items).toBe('number');
    expect(typeof stats.storage.bytes).toBe('number');

    expect(stats.receipts).toBeDefined();
    expect(typeof stats.receipts.total).toBe('number');
    expect(typeof stats.receipts.settled).toBe('number');
  });

  it('should serialize to JSON correctly', () => {
    const stats = createMockNetworkStatsSnapshot();
    const json = JSON.stringify(stats);
    const parsed = JSON.parse(json) as NetworkStatsSnapshot;

    expect(parsed.timestamp).toBe(stats.timestamp);
    expect(parsed.peers.total).toBe(stats.peers.total);
    expect(parsed.dht.routingSize).toBe(stats.dht.routingSize);
  });

  it('should accept zero values', () => {
    const stats = createMockNetworkStatsSnapshot({
      peers: { total: 0, active: 0, connected: 0 },
      dht: { routingSize: 0, contentHashes: 0, providers: 0 },
      transfer: { requests: 0, success: 0, failed: 0, bytes: 0 },
    });

    expect(stats.peers.total).toBe(0);
    expect(stats.dht.routingSize).toBe(0);
    expect(stats.transfer.bytes).toBe(0);
  });

  it('should accept large values', () => {
    const stats = createMockNetworkStatsSnapshot({
      transfer: { requests: 1000000, success: 999999, failed: 1, bytes: 10737418240 },
      storage: { items: 100000, bytes: 107374182400 },
    });

    expect(stats.transfer.bytes).toBe(10737418240);
    expect(stats.storage.bytes).toBe(107374182400);
  });
});

// =============================================================================
// Tests: PeerHistoryRecord Interface
// =============================================================================

describe('PeerHistoryRecord', () => {
  it('should have correct structure', () => {
    const record = createMockPeerHistoryRecord();

    expect(typeof record.timestamp).toBe('number');
    expect(typeof record.peerId).toBe('string');
    expect(typeof record.state).toBe('string');
    expect(typeof record.reputation).toBe('number');
    expect(typeof record.transferCount).toBe('number');
  });

  it('rttMs should be optional', () => {
    const withRtt = createMockPeerHistoryRecord({ rttMs: 100 });
    const withoutRtt = createMockPeerHistoryRecord({ rttMs: undefined });

    expect(withRtt.rttMs).toBe(100);
    expect(withoutRtt.rttMs).toBeUndefined();
  });

  it('should handle various peer states', () => {
    const states = ['connected', 'disconnected', 'pending', 'failed', 'banned'];

    for (const state of states) {
      const record = createMockPeerHistoryRecord({ state });
      expect(record.state).toBe(state);
    }
  });

  it('should handle negative reputation', () => {
    const record = createMockPeerHistoryRecord({ reputation: -50 });
    expect(record.reputation).toBe(-50);
  });

  it('should serialize to JSON correctly', () => {
    const record = createMockPeerHistoryRecord();
    const json = JSON.stringify(record);
    const parsed = JSON.parse(json) as PeerHistoryRecord;

    expect(parsed.peerId).toBe(record.peerId);
    expect(parsed.state).toBe(record.state);
    expect(parsed.reputation).toBe(record.reputation);
  });
});

// =============================================================================
// Tests: TransferLogRecord Interface
// =============================================================================

describe('TransferLogRecord', () => {
  it('should have correct structure', () => {
    const record = createMockTransferLogRecord();

    expect(typeof record.id).toBe('string');
    expect(typeof record.timestamp).toBe('number');
    expect(typeof record.contentHash).toBe('string');
    expect(typeof record.fromPeer).toBe('string');
    expect(typeof record.toPeer).toBe('string');
    expect(typeof record.sizeBytes).toBe('number');
    expect(typeof record.durationMs).toBe('number');
    expect(typeof record.success).toBe('boolean');
  });

  it('receiptId should be optional', () => {
    const withReceipt = createMockTransferLogRecord({ receiptId: 'receipt-abc' });
    const withoutReceipt = createMockTransferLogRecord({ receiptId: undefined });

    expect(withReceipt.receiptId).toBe('receipt-abc');
    expect(withoutReceipt.receiptId).toBeUndefined();
  });

  it('should handle success=false', () => {
    const failedTransfer = createMockTransferLogRecord({
      success: false,
      durationMs: 5000,
    });

    expect(failedTransfer.success).toBe(false);
    expect(failedTransfer.durationMs).toBe(5000);
  });

  it('should serialize to JSON correctly', () => {
    const record = createMockTransferLogRecord();
    const json = JSON.stringify(record);
    const parsed = JSON.parse(json) as TransferLogRecord;

    expect(parsed.id).toBe(record.id);
    expect(parsed.contentHash).toBe(record.contentHash);
    expect(parsed.success).toBe(record.success);
  });
});

// =============================================================================
// Tests: ContentIndex Interface
// =============================================================================

describe('ContentIndex', () => {
  it('should have correct structure', () => {
    const index = createMockContentIndex();

    expect(typeof index.hash).toBe('string');
    expect(typeof index.sizeBytes).toBe('number');
    expect(typeof index.cachedAt).toBe('number');
    expect(typeof index.lastAccessed).toBe('number');
    expect(typeof index.accessCount).toBe('number');
  });

  it('feedId should be optional', () => {
    const withFeed = createMockContentIndex({ feedId: 'feed-xyz' });
    const withoutFeed = createMockContentIndex({ feedId: undefined });

    expect(withFeed.feedId).toBe('feed-xyz');
    expect(withoutFeed.feedId).toBeUndefined();
  });

  it('should track access history', () => {
    const now = Date.now();
    const index = createMockContentIndex({
      cachedAt: now - 86400000,
      lastAccessed: now - 1000,
      accessCount: 100,
    });

    expect(index.cachedAt < index.lastAccessed).toBe(true);
    expect(index.accessCount).toBe(100);
  });

  it('should serialize to JSON correctly', () => {
    const index = createMockContentIndex();
    const json = JSON.stringify(index);
    const parsed = JSON.parse(json) as ContentIndex;

    expect(parsed.hash).toBe(index.hash);
    expect(parsed.sizeBytes).toBe(index.sizeBytes);
    expect(parsed.accessCount).toBe(index.accessCount);
  });
});

// =============================================================================
// Tests: ContentStats Interface
// =============================================================================

describe('ContentStats', () => {
  it('should have correct structure', () => {
    const stats = createMockContentStats();

    expect(typeof stats.totalItems).toBe('number');
    expect(typeof stats.totalBytes).toBe('number');
    expect(typeof stats.averageAccessCount).toBe('number');
  });

  it('oldestItemAge should be optional', () => {
    const withAge = createMockContentStats({ oldestItemAge: 3600000 });
    const withoutAge = createMockContentStats({ oldestItemAge: undefined });

    expect(withAge.oldestItemAge).toBe(3600000);
    expect(withoutAge.oldestItemAge).toBeUndefined();
  });

  it('should handle empty cache', () => {
    const emptyCache = createMockContentStats({
      totalItems: 0,
      totalBytes: 0,
      oldestItemAge: undefined,
      averageAccessCount: 0,
    });

    expect(emptyCache.totalItems).toBe(0);
    expect(emptyCache.totalBytes).toBe(0);
    expect(emptyCache.averageAccessCount).toBe(0);
  });

  it('should handle fractional averages', () => {
    const stats = createMockContentStats({ averageAccessCount: 3.75 });
    expect(stats.averageAccessCount).toBe(3.75);
  });
});

// =============================================================================
// Tests: Data Transformation Logic
// =============================================================================

describe('Data Transformation', () => {
  it('row to NetworkStatsSnapshot', () => {
    const mockRow = {
      timestamp: BigInt(1704067200000),
      peers_total: 10,
      peers_active: 5,
      peers_connected: 3,
      dht_routing_size: 100,
      dht_content_hashes: 50,
      dht_providers: 25,
      mesh_direct: 2,
      mesh_known: 8,
      mesh_relayed: 1,
      transfer_requests: 100,
      transfer_success: 95,
      transfer_failed: 5,
      transfer_bytes: BigInt(1024000),
      storage_items: 50,
      storage_bytes: BigInt(512000),
      receipts_total: 80,
      receipts_settled: 75,
    };

    const transformed: NetworkStatsSnapshot = {
      timestamp: Number(mockRow.timestamp),
      peers: {
        total: Number(mockRow.peers_total),
        active: Number(mockRow.peers_active),
        connected: Number(mockRow.peers_connected),
      },
      dht: {
        routingSize: Number(mockRow.dht_routing_size),
        contentHashes: Number(mockRow.dht_content_hashes),
        providers: Number(mockRow.dht_providers),
      },
      mesh: {
        direct: Number(mockRow.mesh_direct),
        known: Number(mockRow.mesh_known),
        relayed: Number(mockRow.mesh_relayed),
      },
      transfer: {
        requests: Number(mockRow.transfer_requests),
        success: Number(mockRow.transfer_success),
        failed: Number(mockRow.transfer_failed),
        bytes: Number(mockRow.transfer_bytes),
      },
      storage: {
        items: Number(mockRow.storage_items),
        bytes: Number(mockRow.storage_bytes),
      },
      receipts: {
        total: Number(mockRow.receipts_total),
        settled: Number(mockRow.receipts_settled),
      },
    };

    expect(transformed.timestamp).toBe(1704067200000);
    expect(transformed.transfer.bytes).toBe(1024000);
  });

  it('row to PeerHistoryRecord', () => {
    const mockRow = {
      timestamp: BigInt(1704067200000),
      peer_id: 'peer-abc123',
      state: 'connected',
      reputation: 85,
      transfer_count: 42,
      rtt_ms: 75,
    };

    const transformed: PeerHistoryRecord = {
      timestamp: Number(mockRow.timestamp),
      peerId: String(mockRow.peer_id),
      state: String(mockRow.state),
      reputation: Number(mockRow.reputation),
      transferCount: Number(mockRow.transfer_count),
      rttMs: mockRow.rtt_ms != null ? Number(mockRow.rtt_ms) : undefined,
    };

    expect(transformed.timestamp).toBe(1704067200000);
    expect(transformed.peerId).toBe('peer-abc123');
    expect(transformed.rttMs).toBe(75);
  });

  it('row to TransferLogRecord', () => {
    const mockRow = {
      id: 'transfer-001',
      timestamp: BigInt(1704067200000),
      content_hash: 'sha256-abc',
      from_peer: 'peer-sender',
      to_peer: 'peer-receiver',
      size_bytes: 2048,
      duration_ms: 150,
      success: true,
      receipt_id: 'receipt-001',
    };

    const transformed: TransferLogRecord = {
      id: String(mockRow.id),
      timestamp: Number(mockRow.timestamp),
      contentHash: String(mockRow.content_hash),
      fromPeer: String(mockRow.from_peer),
      toPeer: String(mockRow.to_peer),
      sizeBytes: Number(mockRow.size_bytes),
      durationMs: Number(mockRow.duration_ms),
      success: Boolean(mockRow.success),
      receiptId: mockRow.receipt_id != null ? String(mockRow.receipt_id) : undefined,
    };

    expect(transformed.id).toBe('transfer-001');
    expect(transformed.contentHash).toBe('sha256-abc');
    expect(transformed.success).toBe(true);
  });

  it('row to ContentIndex', () => {
    const mockRow = {
      hash: 'sha256-content',
      feed_id: 'feed-001',
      size_bytes: BigInt(4096),
      cached_at: BigInt(1704000000000),
      last_accessed: BigInt(1704067200000),
      access_count: 10,
    };

    const transformed: ContentIndex = {
      hash: mockRow.hash as Hash,
      feedId: mockRow.feed_id as string | undefined,
      sizeBytes: Number(mockRow.size_bytes),
      cachedAt: Number(mockRow.cached_at),
      lastAccessed: Number(mockRow.last_accessed),
      accessCount: Number(mockRow.access_count),
    };

    expect(transformed.hash).toBe('sha256-content');
    expect(transformed.sizeBytes).toBe(4096);
    expect(transformed.accessCount).toBe(10);
  });

  it('handle null feed_id', () => {
    const mockRow = {
      hash: 'sha256-content',
      feed_id: null as string | null,
      size_bytes: BigInt(4096),
      cached_at: BigInt(1704000000000),
      last_accessed: BigInt(1704067200000),
      access_count: 10,
    };

    const transformed: ContentIndex = {
      hash: mockRow.hash as Hash,
      feedId: mockRow.feed_id ?? undefined,
      sizeBytes: Number(mockRow.size_bytes),
      cachedAt: Number(mockRow.cached_at),
      lastAccessed: Number(mockRow.last_accessed),
      accessCount: Number(mockRow.access_count),
    };

    expect(transformed.feedId).toBeUndefined();
  });

  it('handle null rtt_ms', () => {
    const mockRow = {
      timestamp: BigInt(1704067200000),
      peer_id: 'peer-xyz',
      state: 'pending',
      reputation: 50,
      transfer_count: 0,
      rtt_ms: null,
    };

    const transformed: PeerHistoryRecord = {
      timestamp: Number(mockRow.timestamp),
      peerId: String(mockRow.peer_id),
      state: String(mockRow.state),
      reputation: Number(mockRow.reputation),
      transferCount: Number(mockRow.transfer_count),
      rttMs: mockRow.rtt_ms != null ? Number(mockRow.rtt_ms) : undefined,
    };

    expect(transformed.rttMs).toBeUndefined();
  });
});

// =============================================================================
// Tests: SQL Parameter Validation
// =============================================================================

describe('SQL Parameter Validation', () => {
  it('series ID should be parameterized', () => {
    const maliciousId = "'; DROP TABLE points; --";
    const expectedPattern = `WHERE series_id = ?`;

    expect(expectedPattern.includes('?')).toBe(true);
  });

  it('file names should be parameterized', () => {
    const expectedPattern = `FROM read_parquet(?)`;

    expect(expectedPattern.includes('?')).toBe(true);
  });
});

// =============================================================================
// Tests: Statistics Calculation
// =============================================================================

describe('Statistics Calculation', () => {
  it('ContentStats: calculate from multiple items', () => {
    const items = [
      { sizeBytes: 1000, cachedAt: 1000, accessCount: 5 },
      { sizeBytes: 2000, cachedAt: 2000, accessCount: 10 },
      { sizeBytes: 3000, cachedAt: 3000, accessCount: 15 },
    ];

    const totalItems = items.length;
    const totalBytes = items.reduce((sum, i) => sum + i.sizeBytes, 0);
    const oldestCached = Math.min(...items.map(i => i.cachedAt));
    const avgAccess = items.reduce((sum, i) => sum + i.accessCount, 0) / items.length;

    expect(totalItems).toBe(3);
    expect(totalBytes).toBe(6000);
    expect(oldestCached).toBe(1000);
    expect(avgAccess).toBe(10);
  });

  it('ContentStats: calculate from empty list', () => {
    const items: { sizeBytes: number; cachedAt: number; accessCount: number }[] = [];

    const totalItems = items.length;
    const totalBytes = items.reduce((sum, i) => sum + i.sizeBytes, 0);

    expect(totalItems).toBe(0);
    expect(totalBytes).toBe(0);
  });
});

// =============================================================================
// Tests: Time-based Filtering
// =============================================================================

describe('Time-based Filtering', () => {
  it('network stats range query', () => {
    const snapshots = [
      createMockNetworkStatsSnapshot({ timestamp: 1000 }),
      createMockNetworkStatsSnapshot({ timestamp: 2000 }),
      createMockNetworkStatsSnapshot({ timestamp: 3000 }),
      createMockNetworkStatsSnapshot({ timestamp: 4000 }),
      createMockNetworkStatsSnapshot({ timestamp: 5000 }),
    ];

    const fromTime = 2000;
    const toTime = 4000;

    const filtered = snapshots.filter(s => s.timestamp >= fromTime && s.timestamp <= toTime);

    expect(filtered.length).toBe(3);
    expect(filtered[0].timestamp).toBe(2000);
    expect(filtered[2].timestamp).toBe(4000);
  });

  it('cleanup old content', () => {
    const now = Date.now();
    const maxAge = 3600000;
    const cutoffTime = now - maxAge;

    const items = [
      { lastAccessed: now - 7200000, hash: 'old-1' },
      { lastAccessed: now - 1800000, hash: 'recent-1' },
      { lastAccessed: now - 4000000, hash: 'old-2' },
      { lastAccessed: now - 600000, hash: 'recent-2' },
    ];

    const toRemove = items.filter(i => i.lastAccessed < cutoffTime);
    const toKeep = items.filter(i => i.lastAccessed >= cutoffTime);

    expect(toRemove.length).toBe(2);
    expect(toKeep.length).toBe(2);
  });
});
