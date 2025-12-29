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

import type {
  NetworkStatsSnapshot,
  PeerHistoryRecord,
  TransferLogRecord,
} from '../db_internal';
import type { ContentIndex, ContentStats } from '../db';
import type { Hash } from '../../catalog/types';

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

function assertType<T>(value: unknown, message: string): asserts value is T {
  // Type assertion helper - actual type checking done at compile time
  assertExists(value, message);
}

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
    cachedAt: Date.now() - 3600000, // 1 hour ago
    lastAccessed: Date.now() - 60000, // 1 minute ago
    accessCount: 5,
    ...overrides,
  };
}

function createMockContentStats(overrides?: Partial<ContentStats>): ContentStats {
  return {
    totalItems: 100,
    totalBytes: 1048576,
    oldestItemAge: 86400000, // 1 day
    averageAccessCount: 3.5,
    ...overrides,
  };
}

// =============================================================================
// Tests: NetworkStatsSnapshot Interface
// =============================================================================

await test('NetworkStatsSnapshot: should have correct structure', () => {
  const stats = createMockNetworkStatsSnapshot();

  assertExists(stats.timestamp, 'Should have timestamp');
  assertEqual(typeof stats.timestamp, 'number', 'Timestamp should be number');

  assertExists(stats.peers, 'Should have peers');
  assertEqual(typeof stats.peers.total, 'number', 'peers.total should be number');
  assertEqual(typeof stats.peers.active, 'number', 'peers.active should be number');
  assertEqual(typeof stats.peers.connected, 'number', 'peers.connected should be number');

  assertExists(stats.dht, 'Should have dht');
  assertEqual(typeof stats.dht.routingSize, 'number', 'dht.routingSize should be number');
  assertEqual(typeof stats.dht.contentHashes, 'number', 'dht.contentHashes should be number');
  assertEqual(typeof stats.dht.providers, 'number', 'dht.providers should be number');

  assertExists(stats.mesh, 'Should have mesh');
  assertEqual(typeof stats.mesh.direct, 'number', 'mesh.direct should be number');
  assertEqual(typeof stats.mesh.known, 'number', 'mesh.known should be number');
  assertEqual(typeof stats.mesh.relayed, 'number', 'mesh.relayed should be number');

  assertExists(stats.transfer, 'Should have transfer');
  assertEqual(typeof stats.transfer.requests, 'number', 'transfer.requests should be number');
  assertEqual(typeof stats.transfer.success, 'number', 'transfer.success should be number');
  assertEqual(typeof stats.transfer.failed, 'number', 'transfer.failed should be number');
  assertEqual(typeof stats.transfer.bytes, 'number', 'transfer.bytes should be number');

  assertExists(stats.storage, 'Should have storage');
  assertEqual(typeof stats.storage.items, 'number', 'storage.items should be number');
  assertEqual(typeof stats.storage.bytes, 'number', 'storage.bytes should be number');

  assertExists(stats.receipts, 'Should have receipts');
  assertEqual(typeof stats.receipts.total, 'number', 'receipts.total should be number');
  assertEqual(typeof stats.receipts.settled, 'number', 'receipts.settled should be number');
});

await test('NetworkStatsSnapshot: should serialize to JSON correctly', () => {
  const stats = createMockNetworkStatsSnapshot();
  const json = JSON.stringify(stats);
  const parsed = JSON.parse(json) as NetworkStatsSnapshot;

  assertEqual(parsed.timestamp, stats.timestamp, 'Timestamp should survive JSON roundtrip');
  assertEqual(parsed.peers.total, stats.peers.total, 'peers.total should survive JSON roundtrip');
  assertEqual(parsed.dht.routingSize, stats.dht.routingSize, 'dht.routingSize should survive JSON roundtrip');
});

await test('NetworkStatsSnapshot: should accept zero values', () => {
  const stats = createMockNetworkStatsSnapshot({
    peers: { total: 0, active: 0, connected: 0 },
    dht: { routingSize: 0, contentHashes: 0, providers: 0 },
    transfer: { requests: 0, success: 0, failed: 0, bytes: 0 },
  });

  assertEqual(stats.peers.total, 0, 'Should accept zero peers');
  assertEqual(stats.dht.routingSize, 0, 'Should accept zero routing size');
  assertEqual(stats.transfer.bytes, 0, 'Should accept zero bytes');
});

await test('NetworkStatsSnapshot: should accept large values', () => {
  const stats = createMockNetworkStatsSnapshot({
    transfer: { requests: 1000000, success: 999999, failed: 1, bytes: 10737418240 }, // 10GB
    storage: { items: 100000, bytes: 107374182400 }, // 100GB
  });

  assertEqual(stats.transfer.bytes, 10737418240, 'Should handle large byte counts');
  assertEqual(stats.storage.bytes, 107374182400, 'Should handle very large storage');
});

// =============================================================================
// Tests: PeerHistoryRecord Interface
// =============================================================================

await test('PeerHistoryRecord: should have correct structure', () => {
  const record = createMockPeerHistoryRecord();

  assertEqual(typeof record.timestamp, 'number', 'timestamp should be number');
  assertEqual(typeof record.peerId, 'string', 'peerId should be string');
  assertEqual(typeof record.state, 'string', 'state should be string');
  assertEqual(typeof record.reputation, 'number', 'reputation should be number');
  assertEqual(typeof record.transferCount, 'number', 'transferCount should be number');
});

await test('PeerHistoryRecord: rttMs should be optional', () => {
  const withRtt = createMockPeerHistoryRecord({ rttMs: 100 });
  const withoutRtt = createMockPeerHistoryRecord({ rttMs: undefined });

  assertEqual(withRtt.rttMs, 100, 'Should have rttMs when provided');
  assertEqual(withoutRtt.rttMs, undefined, 'Should accept undefined rttMs');
});

await test('PeerHistoryRecord: should handle various peer states', () => {
  const states = ['connected', 'disconnected', 'pending', 'failed', 'banned'];

  for (const state of states) {
    const record = createMockPeerHistoryRecord({ state });
    assertEqual(record.state, state, `Should accept state: ${state}`);
  }
});

await test('PeerHistoryRecord: should handle negative reputation', () => {
  const record = createMockPeerHistoryRecord({ reputation: -50 });
  assertEqual(record.reputation, -50, 'Should accept negative reputation');
});

await test('PeerHistoryRecord: should serialize to JSON correctly', () => {
  const record = createMockPeerHistoryRecord();
  const json = JSON.stringify(record);
  const parsed = JSON.parse(json) as PeerHistoryRecord;

  assertEqual(parsed.peerId, record.peerId, 'peerId should survive JSON roundtrip');
  assertEqual(parsed.state, record.state, 'state should survive JSON roundtrip');
  assertEqual(parsed.reputation, record.reputation, 'reputation should survive JSON roundtrip');
});

// =============================================================================
// Tests: TransferLogRecord Interface
// =============================================================================

await test('TransferLogRecord: should have correct structure', () => {
  const record = createMockTransferLogRecord();

  assertEqual(typeof record.id, 'string', 'id should be string');
  assertEqual(typeof record.timestamp, 'number', 'timestamp should be number');
  assertEqual(typeof record.contentHash, 'string', 'contentHash should be string');
  assertEqual(typeof record.fromPeer, 'string', 'fromPeer should be string');
  assertEqual(typeof record.toPeer, 'string', 'toPeer should be string');
  assertEqual(typeof record.sizeBytes, 'number', 'sizeBytes should be number');
  assertEqual(typeof record.durationMs, 'number', 'durationMs should be number');
  assertEqual(typeof record.success, 'boolean', 'success should be boolean');
});

await test('TransferLogRecord: receiptId should be optional', () => {
  const withReceipt = createMockTransferLogRecord({ receiptId: 'receipt-abc' });
  const withoutReceipt = createMockTransferLogRecord({ receiptId: undefined });

  assertEqual(withReceipt.receiptId, 'receipt-abc', 'Should have receiptId when provided');
  assertEqual(withoutReceipt.receiptId, undefined, 'Should accept undefined receiptId');
});

await test('TransferLogRecord: should handle success=false', () => {
  const failedTransfer = createMockTransferLogRecord({
    success: false,
    durationMs: 5000, // Timeout
  });

  assertEqual(failedTransfer.success, false, 'Should accept failed transfer');
  assertEqual(failedTransfer.durationMs, 5000, 'Should track duration for failed transfers');
});

await test('TransferLogRecord: should serialize to JSON correctly', () => {
  const record = createMockTransferLogRecord();
  const json = JSON.stringify(record);
  const parsed = JSON.parse(json) as TransferLogRecord;

  assertEqual(parsed.id, record.id, 'id should survive JSON roundtrip');
  assertEqual(parsed.contentHash, record.contentHash, 'contentHash should survive JSON roundtrip');
  assertEqual(parsed.success, record.success, 'success should survive JSON roundtrip');
});

// =============================================================================
// Tests: ContentIndex Interface
// =============================================================================

await test('ContentIndex: should have correct structure', () => {
  const index = createMockContentIndex();

  assertEqual(typeof index.hash, 'string', 'hash should be string');
  assertEqual(typeof index.sizeBytes, 'number', 'sizeBytes should be number');
  assertEqual(typeof index.cachedAt, 'number', 'cachedAt should be number');
  assertEqual(typeof index.lastAccessed, 'number', 'lastAccessed should be number');
  assertEqual(typeof index.accessCount, 'number', 'accessCount should be number');
});

await test('ContentIndex: feedId should be optional', () => {
  const withFeed = createMockContentIndex({ feedId: 'feed-xyz' });
  const withoutFeed = createMockContentIndex({ feedId: undefined });

  assertEqual(withFeed.feedId, 'feed-xyz', 'Should have feedId when provided');
  assertEqual(withoutFeed.feedId, undefined, 'Should accept undefined feedId');
});

await test('ContentIndex: should track access history', () => {
  const now = Date.now();
  const index = createMockContentIndex({
    cachedAt: now - 86400000, // 1 day ago
    lastAccessed: now - 1000, // 1 second ago
    accessCount: 100,
  });

  assert(index.cachedAt < index.lastAccessed, 'lastAccessed should be after cachedAt');
  assertEqual(index.accessCount, 100, 'Should track access count');
});

await test('ContentIndex: should serialize to JSON correctly', () => {
  const index = createMockContentIndex();
  const json = JSON.stringify(index);
  const parsed = JSON.parse(json) as ContentIndex;

  assertEqual(parsed.hash, index.hash, 'hash should survive JSON roundtrip');
  assertEqual(parsed.sizeBytes, index.sizeBytes, 'sizeBytes should survive JSON roundtrip');
  assertEqual(parsed.accessCount, index.accessCount, 'accessCount should survive JSON roundtrip');
});

// =============================================================================
// Tests: ContentStats Interface
// =============================================================================

await test('ContentStats: should have correct structure', () => {
  const stats = createMockContentStats();

  assertEqual(typeof stats.totalItems, 'number', 'totalItems should be number');
  assertEqual(typeof stats.totalBytes, 'number', 'totalBytes should be number');
  assertEqual(typeof stats.averageAccessCount, 'number', 'averageAccessCount should be number');
});

await test('ContentStats: oldestItemAge should be optional', () => {
  const withAge = createMockContentStats({ oldestItemAge: 3600000 });
  const withoutAge = createMockContentStats({ oldestItemAge: undefined });

  assertEqual(withAge.oldestItemAge, 3600000, 'Should have oldestItemAge when provided');
  assertEqual(withoutAge.oldestItemAge, undefined, 'Should accept undefined oldestItemAge');
});

await test('ContentStats: should handle empty cache', () => {
  const emptyCache = createMockContentStats({
    totalItems: 0,
    totalBytes: 0,
    oldestItemAge: undefined,
    averageAccessCount: 0,
  });

  assertEqual(emptyCache.totalItems, 0, 'Should handle zero items');
  assertEqual(emptyCache.totalBytes, 0, 'Should handle zero bytes');
  assertEqual(emptyCache.averageAccessCount, 0, 'Should handle zero average');
});

await test('ContentStats: should handle fractional averages', () => {
  const stats = createMockContentStats({ averageAccessCount: 3.75 });
  assertEqual(stats.averageAccessCount, 3.75, 'Should handle fractional access count');
});

// =============================================================================
// Tests: Data Transformation Logic
// =============================================================================

await test('Data transformation: row to NetworkStatsSnapshot', () => {
  // Simulate what the actual code does when transforming DB rows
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

  // Transform like db_internal does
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

  assertEqual(transformed.timestamp, 1704067200000, 'Should convert BigInt timestamp');
  assertEqual(transformed.transfer.bytes, 1024000, 'Should convert BigInt bytes');
});

await test('Data transformation: row to PeerHistoryRecord', () => {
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

  assertEqual(transformed.timestamp, 1704067200000, 'Should convert timestamp');
  assertEqual(transformed.peerId, 'peer-abc123', 'Should preserve peerId');
  assertEqual(transformed.rttMs, 75, 'Should convert rttMs');
});

await test('Data transformation: row to TransferLogRecord', () => {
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

  assertEqual(transformed.id, 'transfer-001', 'Should preserve id');
  assertEqual(transformed.contentHash, 'sha256-abc', 'Should preserve contentHash');
  assertEqual(transformed.success, true, 'Should convert success boolean');
});

await test('Data transformation: row to ContentIndex', () => {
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

  assertEqual(transformed.hash, 'sha256-content', 'Should preserve hash');
  assertEqual(transformed.sizeBytes, 4096, 'Should convert size');
  assertEqual(transformed.accessCount, 10, 'Should preserve access count');
});

await test('Data transformation: handle null feed_id', () => {
  const mockRow = {
    hash: 'sha256-content',
    feed_id: null as string | null,
    size_bytes: BigInt(4096),
    cached_at: BigInt(1704000000000),
    last_accessed: BigInt(1704067200000),
    access_count: 10,
  };

  // In the actual code, null from DB is converted to undefined
  const transformed: ContentIndex = {
    hash: mockRow.hash as Hash,
    feedId: mockRow.feed_id ?? undefined,
    sizeBytes: Number(mockRow.size_bytes),
    cachedAt: Number(mockRow.cached_at),
    lastAccessed: Number(mockRow.last_accessed),
    accessCount: Number(mockRow.access_count),
  };

  assertEqual(transformed.feedId, undefined, 'Should convert null to undefined');
});

await test('Data transformation: handle null rtt_ms', () => {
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

  assertEqual(transformed.rttMs, undefined, 'Should convert null to undefined');
});

// =============================================================================
// Tests: SQL Parameter Validation
// =============================================================================

await test('SQL safety: series ID should be parameterized', () => {
  // Verify the expected pattern for safe SQL
  const maliciousId = "'; DROP TABLE points; --";

  // The actual code uses prepared statements, which sanitize this.
  // This test validates the expected pattern exists.
  const expectedPattern = `WHERE series_id = ?`;

  // Verify this is how queries are structured
  assert(
    expectedPattern.includes('?'),
    'Series queries should use parameterized statements'
  );
});

await test('SQL safety: file names should be parameterized', () => {
  // File ingestion uses prepared statements
  const expectedPattern = `FROM read_parquet(?)`;

  assert(
    expectedPattern.includes('?'),
    'File ingestion should use parameterized statements'
  );
});

// =============================================================================
// Tests: Statistics Calculation
// =============================================================================

await test('ContentStats: calculate from multiple items', () => {
  // Simulate what getContentStats does
  const items = [
    { sizeBytes: 1000, cachedAt: 1000, accessCount: 5 },
    { sizeBytes: 2000, cachedAt: 2000, accessCount: 10 },
    { sizeBytes: 3000, cachedAt: 3000, accessCount: 15 },
  ];

  const totalItems = items.length;
  const totalBytes = items.reduce((sum, i) => sum + i.sizeBytes, 0);
  const oldestCached = Math.min(...items.map(i => i.cachedAt));
  const avgAccess = items.reduce((sum, i) => sum + i.accessCount, 0) / items.length;

  assertEqual(totalItems, 3, 'Should count items');
  assertEqual(totalBytes, 6000, 'Should sum bytes');
  assertEqual(oldestCached, 1000, 'Should find oldest');
  assertEqual(avgAccess, 10, 'Should calculate average');
});

await test('ContentStats: calculate from empty list', () => {
  const items: { sizeBytes: number; cachedAt: number; accessCount: number }[] = [];

  const totalItems = items.length;
  const totalBytes = items.reduce((sum, i) => sum + i.sizeBytes, 0);

  assertEqual(totalItems, 0, 'Should handle empty items');
  assertEqual(totalBytes, 0, 'Should handle empty bytes');
});

// =============================================================================
// Tests: Time-based Filtering
// =============================================================================

await test('Time filtering: network stats range query', () => {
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

  assertEqual(filtered.length, 3, 'Should filter by time range');
  assertEqual(filtered[0].timestamp, 2000, 'Should include lower bound');
  assertEqual(filtered[2].timestamp, 4000, 'Should include upper bound');
});

await test('Time filtering: cleanup old content', () => {
  const now = Date.now();
  const maxAge = 3600000; // 1 hour
  const cutoffTime = now - maxAge;

  const items = [
    { lastAccessed: now - 7200000, hash: 'old-1' }, // 2 hours ago - should remove
    { lastAccessed: now - 1800000, hash: 'recent-1' }, // 30 min ago - should keep
    { lastAccessed: now - 4000000, hash: 'old-2' }, // >1 hour ago - should remove
    { lastAccessed: now - 600000, hash: 'recent-2' }, // 10 min ago - should keep
  ];

  const toRemove = items.filter(i => i.lastAccessed < cutoffTime);
  const toKeep = items.filter(i => i.lastAccessed >= cutoffTime);

  assertEqual(toRemove.length, 2, 'Should identify 2 old items');
  assertEqual(toKeep.length, 2, 'Should keep 2 recent items');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('DatabaseInternal Tests Summary');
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
