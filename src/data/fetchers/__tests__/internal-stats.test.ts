/**
 * Internal Stats Fetcher Unit Tests
 *
 * Tests for the InternalStatsFetcher class and related utilities:
 * - StatsMetric type (17 metrics)
 * - fetchSeries method
 * - fetchAllMetrics method
 * - getCurrentStats method
 * - exportAsJSON method
 * - exportAsCSV method
 * - Edge cases and error handling
 *
 * Note: These tests use a mock DatabaseService to avoid actual DuckDB operations.
 */

import {
  InternalStatsFetcher,
  STATS_METRICS,
  getInternalStatsFetcher,
  type StatsMetric,
  type StatsTimeSeriesPoint,
  type StatsFetchResult,
} from '../internal-stats';
import { ApiErrorCode } from '../../../lib/result';
import type { NetworkStatsSnapshot } from '../../../lib/db';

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

function assertGreaterThan(actual: number, expected: number, message: string): void {
  if (actual <= expected) {
    throw new Error(`${message}: expected ${actual} > ${expected}`);
  }
}

function assertGreaterOrEqual(actual: number, expected: number, message: string): void {
  if (actual < expected) {
    throw new Error(`${message}: expected ${actual} >= ${expected}`);
  }
}

function assertLessOrEqual(actual: number, expected: number, message: string): void {
  if (actual > expected) {
    throw new Error(`${message}: expected ${actual} <= ${expected}`);
  }
}

function assertIncludes(str: string, substring: string, message: string): void {
  if (!str.includes(substring)) {
    throw new Error(`${message}: "${str}" does not include "${substring}"`);
  }
}

// =============================================================================
// Mock Database Service
// =============================================================================

interface MockDatabaseConfig {
  snapshots?: NetworkStatsSnapshot[];
  latestSnapshot?: NetworkStatsSnapshot | null;
  throwOnQuery?: boolean;
  throwOnLatest?: boolean;
}

function createMockSnapshot(timestamp: number, overrides?: Partial<NetworkStatsSnapshot>): NetworkStatsSnapshot {
  return {
    timestamp,
    peers: { total: 10, active: 5, connected: 3, ...overrides?.peers },
    dht: { routingSize: 100, contentHashes: 50, providers: 25, ...overrides?.dht },
    mesh: { direct: 3, known: 8, relayed: 15, ...overrides?.mesh },
    transfer: { requests: 100, success: 90, failed: 10, bytes: 1000000, ...overrides?.transfer },
    storage: { items: 500, bytes: 50000000, ...overrides?.storage },
    receipts: { total: 200, settled: 150, ...overrides?.receipts },
    ...overrides,
  };
}

function createMockDatabaseService(config: MockDatabaseConfig = {}) {
  const { snapshots = [], latestSnapshot = null, throwOnQuery = false, throwOnLatest = false } = config;

  return {
    queryNetworkStats: async (fromTime: number, toTime: number): Promise<NetworkStatsSnapshot[]> => {
      if (throwOnQuery) {
        throw new Error('Database query failed');
      }
      return snapshots.filter(s => s.timestamp >= fromTime && s.timestamp <= toTime);
    },
    getLatestNetworkStats: async (): Promise<NetworkStatsSnapshot | null> => {
      if (throwOnLatest) {
        throw new Error('Failed to get latest stats');
      }
      return latestSnapshot ?? (snapshots.length > 0 ? snapshots[snapshots.length - 1] : null);
    },
  } as any;
}

// =============================================================================
// Tests: STATS_METRICS Constants
// =============================================================================

await test('STATS_METRICS: should have exactly 17 metrics', () => {
  assertEqual(STATS_METRICS.length, 17, 'Should have 17 metrics');
});

await test('STATS_METRICS: should have peers.total metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'peers.total');
  assertExists(metric, 'peers.total metric should exist');
  assertEqual(metric.label, 'Total Peers', 'Label should match');
  assertEqual(metric.unit, 'peers', 'Unit should be peers');
});

await test('STATS_METRICS: should have peers.active metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'peers.active');
  assertExists(metric, 'peers.active metric should exist');
  assertEqual(metric.label, 'Active Peers', 'Label should match');
});

await test('STATS_METRICS: should have peers.connected metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'peers.connected');
  assertExists(metric, 'peers.connected metric should exist');
  assertEqual(metric.label, 'Connected Peers', 'Label should match');
});

await test('STATS_METRICS: should have dht.routingSize metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'dht.routingSize');
  assertExists(metric, 'dht.routingSize metric should exist');
  assertEqual(metric.unit, 'entries', 'Unit should be entries');
});

await test('STATS_METRICS: should have dht.contentHashes metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'dht.contentHashes');
  assertExists(metric, 'dht.contentHashes metric should exist');
  assertEqual(metric.unit, 'hashes', 'Unit should be hashes');
});

await test('STATS_METRICS: should have dht.providers metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'dht.providers');
  assertExists(metric, 'dht.providers metric should exist');
  assertEqual(metric.unit, 'providers', 'Unit should be providers');
});

await test('STATS_METRICS: should have mesh.direct metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'mesh.direct');
  assertExists(metric, 'mesh.direct metric should exist');
});

await test('STATS_METRICS: should have mesh.known metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'mesh.known');
  assertExists(metric, 'mesh.known metric should exist');
});

await test('STATS_METRICS: should have mesh.relayed metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'mesh.relayed');
  assertExists(metric, 'mesh.relayed metric should exist');
  assertEqual(metric.unit, 'messages', 'Unit should be messages');
});

await test('STATS_METRICS: should have transfer.requests metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'transfer.requests');
  assertExists(metric, 'transfer.requests metric should exist');
  assertEqual(metric.unit, 'requests', 'Unit should be requests');
});

await test('STATS_METRICS: should have transfer.success metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'transfer.success');
  assertExists(metric, 'transfer.success metric should exist');
  assertEqual(metric.unit, 'transfers', 'Unit should be transfers');
});

await test('STATS_METRICS: should have transfer.failed metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'transfer.failed');
  assertExists(metric, 'transfer.failed metric should exist');
});

await test('STATS_METRICS: should have transfer.bytes metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'transfer.bytes');
  assertExists(metric, 'transfer.bytes metric should exist');
  assertEqual(metric.unit, 'bytes', 'Unit should be bytes');
});

await test('STATS_METRICS: should have storage.items metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'storage.items');
  assertExists(metric, 'storage.items metric should exist');
  assertEqual(metric.unit, 'items', 'Unit should be items');
});

await test('STATS_METRICS: should have storage.bytes metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'storage.bytes');
  assertExists(metric, 'storage.bytes metric should exist');
  assertEqual(metric.unit, 'bytes', 'Unit should be bytes');
});

await test('STATS_METRICS: should have receipts.total metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'receipts.total');
  assertExists(metric, 'receipts.total metric should exist');
  assertEqual(metric.unit, 'receipts', 'Unit should be receipts');
});

await test('STATS_METRICS: should have receipts.settled metric', () => {
  const metric = STATS_METRICS.find(m => m.id === 'receipts.settled');
  assertExists(metric, 'receipts.settled metric should exist');
  assertEqual(metric.unit, 'receipts', 'Unit should be receipts');
});

await test('STATS_METRICS: all metrics should have required fields', () => {
  for (const metric of STATS_METRICS) {
    assertExists(metric.id, `Metric should have id`);
    assertExists(metric.label, `Metric ${metric.id} should have label`);
    assertExists(metric.description, `Metric ${metric.id} should have description`);
    assertExists(metric.unit, `Metric ${metric.id} should have unit`);
  }
});

await test('STATS_METRICS: all metric IDs should be unique', () => {
  const ids = STATS_METRICS.map(m => m.id);
  const uniqueIds = new Set(ids);
  assertEqual(uniqueIds.size, ids.length, 'All metric IDs should be unique');
});

// =============================================================================
// Tests: StatsMetric Type Coverage
// =============================================================================

await test('StatsMetric: should include all peer metrics', () => {
  const peerMetrics: StatsMetric[] = ['peers.total', 'peers.active', 'peers.connected'];
  for (const metric of peerMetrics) {
    const found = STATS_METRICS.find(m => m.id === metric);
    assertExists(found, `Peer metric ${metric} should exist`);
  }
});

await test('StatsMetric: should include all DHT metrics', () => {
  const dhtMetrics: StatsMetric[] = ['dht.routingSize', 'dht.contentHashes', 'dht.providers'];
  for (const metric of dhtMetrics) {
    const found = STATS_METRICS.find(m => m.id === metric);
    assertExists(found, `DHT metric ${metric} should exist`);
  }
});

await test('StatsMetric: should include all mesh metrics', () => {
  const meshMetrics: StatsMetric[] = ['mesh.direct', 'mesh.known', 'mesh.relayed'];
  for (const metric of meshMetrics) {
    const found = STATS_METRICS.find(m => m.id === metric);
    assertExists(found, `Mesh metric ${metric} should exist`);
  }
});

await test('StatsMetric: should include all transfer metrics', () => {
  const transferMetrics: StatsMetric[] = ['transfer.requests', 'transfer.success', 'transfer.failed', 'transfer.bytes'];
  for (const metric of transferMetrics) {
    const found = STATS_METRICS.find(m => m.id === metric);
    assertExists(found, `Transfer metric ${metric} should exist`);
  }
});

await test('StatsMetric: should include all storage metrics', () => {
  const storageMetrics: StatsMetric[] = ['storage.items', 'storage.bytes'];
  for (const metric of storageMetrics) {
    const found = STATS_METRICS.find(m => m.id === metric);
    assertExists(found, `Storage metric ${metric} should exist`);
  }
});

await test('StatsMetric: should include all receipt metrics', () => {
  const receiptMetrics: StatsMetric[] = ['receipts.total', 'receipts.settled'];
  for (const metric of receiptMetrics) {
    const found = STATS_METRICS.find(m => m.id === metric);
    assertExists(found, `Receipt metric ${metric} should exist`);
  }
});

// =============================================================================
// Tests: InternalStatsFetcher.fetchSeries
// =============================================================================

await test('fetchSeries: should return empty points for empty database', async () => {
  const mockDb = createMockDatabaseService({ snapshots: [] });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points.length, 0, 'Should have no points');
  assertEqual(result.value.metadata.sampleCount, 0, 'Sample count should be 0');
  assertEqual(result.value.metadata.metric, 'peers.total', 'Metric should match');
});

await test('fetchSeries: should return points for peers.total', async () => {
  const now = Date.now();
  const snapshots = [
    createMockSnapshot(now - 86400000, { peers: { total: 10, active: 5, connected: 3 } }),
    createMockSnapshot(now, { peers: { total: 15, active: 8, connected: 5 } }),
  ];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points.length, 2, 'Should have 2 points');
  assertEqual(result.value.points[0].value, 10, 'First value should be 10');
  assertEqual(result.value.points[1].value, 15, 'Second value should be 15');
});

await test('fetchSeries: should return points for peers.active', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, { peers: { total: 10, active: 7, connected: 3 } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('peers.active', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points[0].value, 7, 'Value should be 7');
});

await test('fetchSeries: should return points for dht.routingSize', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, { dht: { routingSize: 256, contentHashes: 100, providers: 50 } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('dht.routingSize', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points[0].value, 256, 'Value should be 256');
});

await test('fetchSeries: should return points for transfer.bytes', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, { transfer: { requests: 100, success: 90, failed: 10, bytes: 5000000 } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('transfer.bytes', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points[0].value, 5000000, 'Value should be 5000000');
});

await test('fetchSeries: should return points for storage.items', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, { storage: { items: 1000, bytes: 100000000 } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('storage.items', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points[0].value, 1000, 'Value should be 1000');
});

await test('fetchSeries: should return points for receipts.settled', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, { receipts: { total: 500, settled: 400 } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('receipts.settled', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points[0].value, 400, 'Value should be 400');
});

await test('fetchSeries: should include correct metadata', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now)];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('mesh.direct', 14);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.metadata.metric, 'mesh.direct', 'Metric should match');
  assertEqual(result.value.metadata.sampleCount, 1, 'Sample count should be 1');
  assertExists(result.value.metadata.fromTime, 'Should have fromTime');
  assertExists(result.value.metadata.toTime, 'Should have toTime');
});

await test('fetchSeries: should handle database errors', async () => {
  const mockDb = createMockDatabaseService({ throwOnQuery: true });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('peers.total', 7);

  assert(!result.ok, 'Should fail');
  if (result.ok) return;
  assertEqual(result.error.code, ApiErrorCode.UNKNOWN, 'Should be UNKNOWN error');
  assert(result.error.retryable === true, 'Should be retryable');
  assertIncludes(result.error.message, 'Database query failed', 'Message should indicate failure');
});

await test('fetchSeries: should use default days parameter', async () => {
  const now = Date.now();
  const oldSnapshot = createMockSnapshot(now - 10 * 24 * 60 * 60 * 1000); // 10 days ago
  const recentSnapshot = createMockSnapshot(now - 3 * 24 * 60 * 60 * 1000); // 3 days ago
  const mockDb = createMockDatabaseService({ snapshots: [oldSnapshot, recentSnapshot] });
  const fetcher = new InternalStatsFetcher(mockDb);

  // Default is 7 days, so only recentSnapshot should be included
  const result = await fetcher.fetchSeries('peers.total');

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points.length, 1, 'Should have 1 point (within 7 days)');
});

// =============================================================================
// Tests: InternalStatsFetcher.fetchAllMetrics
// =============================================================================

await test('fetchAllMetrics: should return all snapshots', async () => {
  const now = Date.now();
  const snapshots = [
    createMockSnapshot(now - 86400000),
    createMockSnapshot(now - 43200000),
    createMockSnapshot(now),
  ];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchAllMetrics(7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.length, 3, 'Should have 3 snapshots');
});

await test('fetchAllMetrics: should return empty array for empty database', async () => {
  const mockDb = createMockDatabaseService({ snapshots: [] });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchAllMetrics(7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.length, 0, 'Should have 0 snapshots');
});

await test('fetchAllMetrics: should handle database errors', async () => {
  const mockDb = createMockDatabaseService({ throwOnQuery: true });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchAllMetrics(7);

  assert(!result.ok, 'Should fail');
  if (result.ok) return;
  assertEqual(result.error.code, ApiErrorCode.UNKNOWN, 'Should be UNKNOWN error');
});

await test('fetchAllMetrics: should respect days parameter', async () => {
  const now = Date.now();
  const oldSnapshot = createMockSnapshot(now - 5 * 24 * 60 * 60 * 1000); // 5 days ago
  const veryOldSnapshot = createMockSnapshot(now - 10 * 24 * 60 * 60 * 1000); // 10 days ago
  const mockDb = createMockDatabaseService({ snapshots: [veryOldSnapshot, oldSnapshot] });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchAllMetrics(7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.length, 1, 'Should have 1 snapshot (within 7 days)');
});

// =============================================================================
// Tests: InternalStatsFetcher.getCurrentStats
// =============================================================================

await test('getCurrentStats: should return latest snapshot', async () => {
  const now = Date.now();
  const snapshot = createMockSnapshot(now, { peers: { total: 25, active: 15, connected: 10 } });
  const mockDb = createMockDatabaseService({ latestSnapshot: snapshot });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.getCurrentStats();

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertExists(result.value, 'Should have a snapshot');
  assertEqual(result.value!.peers.total, 25, 'Total peers should be 25');
  assertEqual(result.value!.peers.active, 15, 'Active peers should be 15');
});

await test('getCurrentStats: should return null for empty database', async () => {
  const mockDb = createMockDatabaseService({ latestSnapshot: null });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.getCurrentStats();

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value, null, 'Should be null');
});

await test('getCurrentStats: should handle database errors', async () => {
  const mockDb = createMockDatabaseService({ throwOnLatest: true });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.getCurrentStats();

  assert(!result.ok, 'Should fail');
  if (result.ok) return;
  assertEqual(result.error.code, ApiErrorCode.UNKNOWN, 'Should be UNKNOWN error');
  assertIncludes(result.error.message, 'Failed to fetch current stats', 'Message should indicate failure');
});

// =============================================================================
// Tests: InternalStatsFetcher.exportAsJSON
// =============================================================================

await test('exportAsJSON: should return valid JSON string', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now)];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsJSON(7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  // Parse the JSON to verify it's valid
  const parsed = JSON.parse(result.value);
  assertExists(parsed.exportedAt, 'Should have exportedAt');
  assertExists(parsed.nodeId, 'Should have nodeId');
  assertEqual(parsed.periodDays, 7, 'Period should be 7 days');
  assertEqual(parsed.sampleCount, 1, 'Sample count should be 1');
  assertExists(parsed.snapshots, 'Should have snapshots array');
  assertEqual(parsed.snapshots.length, 1, 'Should have 1 snapshot');
});

await test('exportAsJSON: should include all snapshot fields', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, {
    peers: { total: 10, active: 5, connected: 3 },
    dht: { routingSize: 100, contentHashes: 50, providers: 25 },
    transfer: { requests: 200, success: 180, failed: 20, bytes: 1000000 },
  })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsJSON(7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  const parsed = JSON.parse(result.value);
  const snapshot = parsed.snapshots[0];
  assertEqual(snapshot.peers.total, 10, 'Peers total should match');
  assertEqual(snapshot.dht.routingSize, 100, 'DHT routing size should match');
  assertEqual(snapshot.transfer.requests, 200, 'Transfer requests should match');
});

await test('exportAsJSON: should handle empty database', async () => {
  const mockDb = createMockDatabaseService({ snapshots: [] });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsJSON(7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  const parsed = JSON.parse(result.value);
  assertEqual(parsed.sampleCount, 0, 'Sample count should be 0');
  assertEqual(parsed.snapshots.length, 0, 'Should have 0 snapshots');
});

await test('exportAsJSON: should propagate database errors', async () => {
  const mockDb = createMockDatabaseService({ throwOnQuery: true });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsJSON(7);

  assert(!result.ok, 'Should fail');
});

await test('exportAsJSON: should use pretty formatting', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now)];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsJSON(7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  // Pretty-printed JSON should have newlines
  assert(result.value.includes('\n'), 'Should have newlines for pretty formatting');
});

// =============================================================================
// Tests: InternalStatsFetcher.exportAsCSV
// =============================================================================

await test('exportAsCSV: should return valid CSV string', async () => {
  const now = Date.now();
  const snapshots = [
    createMockSnapshot(now - 86400000, { peers: { total: 10, active: 5, connected: 3 } }),
    createMockSnapshot(now, { peers: { total: 15, active: 8, connected: 5 } }),
  ];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsCSV('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  // Check header
  assert(result.value.startsWith('timestamp,value\n'), 'Should start with header');

  // Check rows
  const lines = result.value.trim().split('\n');
  assertEqual(lines.length, 3, 'Should have header + 2 data rows');
  assertIncludes(lines[1], ',10', 'First row should have value 10');
  assertIncludes(lines[2], ',15', 'Second row should have value 15');
});

await test('exportAsCSV: should export different metrics', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, { transfer: { requests: 100, success: 90, failed: 10, bytes: 5000000 } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsCSV('transfer.bytes', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  assertIncludes(result.value, ',5000000', 'Should have transfer bytes value');
});

await test('exportAsCSV: should handle empty data', async () => {
  const mockDb = createMockDatabaseService({ snapshots: [] });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsCSV('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value, 'timestamp,value\n', 'Should have only header');
});

await test('exportAsCSV: should propagate database errors', async () => {
  const mockDb = createMockDatabaseService({ throwOnQuery: true });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsCSV('peers.total', 7);

  assert(!result.ok, 'Should fail');
});

await test('exportAsCSV: should include timestamps', async () => {
  const now = Date.now();
  const timestamp = now - 3600000; // 1 hour ago
  const snapshots = [createMockSnapshot(timestamp)];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsCSV('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  assertIncludes(result.value, String(timestamp), 'Should include the timestamp');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('fetchSeries: should handle zero value metrics', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, { transfer: { requests: 0, success: 0, failed: 0, bytes: 0 } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('transfer.failed', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points[0].value, 0, 'Value should be 0');
});

await test('fetchSeries: should handle large values', async () => {
  const now = Date.now();
  const largeBytes = 1099511627776; // 1 TB
  const snapshots = [createMockSnapshot(now, { storage: { items: 1000000, bytes: largeBytes } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('storage.bytes', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points[0].value, largeBytes, 'Value should handle large numbers');
});

await test('fetchSeries: should handle many data points', async () => {
  const now = Date.now();
  const snapshots: NetworkStatsSnapshot[] = [];
  for (let i = 0; i < 100; i++) {
    snapshots.push(createMockSnapshot(now - i * 3600000, { peers: { total: 10 + i, active: 5, connected: 3 } }));
  }
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertGreaterThan(result.value.points.length, 0, 'Should have points');
  assertLessOrEqual(result.value.points.length, 100, 'Should have at most 100 points');
});

await test('fetchSeries: should preserve timestamp order', async () => {
  const now = Date.now();
  const snapshots = [
    createMockSnapshot(now - 3 * 3600000),
    createMockSnapshot(now - 2 * 3600000),
    createMockSnapshot(now - 1 * 3600000),
    createMockSnapshot(now),
  ];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  // Verify timestamps are in order
  for (let i = 1; i < result.value.points.length; i++) {
    assertGreaterOrEqual(
      result.value.points[i].timestamp,
      result.value.points[i - 1].timestamp,
      'Timestamps should be ordered'
    );
  }
});

await test('InternalStatsFetcher: should extract nested metrics correctly', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, {
    peers: { total: 10, active: 5, connected: 3 },
    dht: { routingSize: 100, contentHashes: 50, providers: 25 },
    mesh: { direct: 3, known: 8, relayed: 15 },
    transfer: { requests: 200, success: 180, failed: 20, bytes: 1000000 },
    storage: { items: 500, bytes: 50000000 },
    receipts: { total: 300, settled: 250 },
  })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  // Test various nested metrics
  const tests: Array<{ metric: StatsMetric; expected: number }> = [
    { metric: 'peers.total', expected: 10 },
    { metric: 'peers.active', expected: 5 },
    { metric: 'peers.connected', expected: 3 },
    { metric: 'dht.routingSize', expected: 100 },
    { metric: 'dht.contentHashes', expected: 50 },
    { metric: 'dht.providers', expected: 25 },
    { metric: 'mesh.direct', expected: 3 },
    { metric: 'mesh.known', expected: 8 },
    { metric: 'mesh.relayed', expected: 15 },
    { metric: 'transfer.requests', expected: 200 },
    { metric: 'transfer.success', expected: 180 },
    { metric: 'transfer.failed', expected: 20 },
    { metric: 'transfer.bytes', expected: 1000000 },
    { metric: 'storage.items', expected: 500 },
    { metric: 'storage.bytes', expected: 50000000 },
    { metric: 'receipts.total', expected: 300 },
    { metric: 'receipts.settled', expected: 250 },
  ];

  for (const { metric, expected } of tests) {
    const result = await fetcher.fetchSeries(metric, 7);
    assert(result.ok, `${metric} should succeed`);
    if (result.ok) {
      assertEqual(result.value.points[0].value, expected, `${metric} value should be ${expected}`);
    }
  }
});

await test('exportAsJSON: should handle different day ranges', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now)];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result1 = await fetcher.exportAsJSON(1);
  const result30 = await fetcher.exportAsJSON(30);

  assert(result1.ok && result30.ok, 'Both should succeed');
  if (!result1.ok || !result30.ok) return;

  const parsed1 = JSON.parse(result1.value);
  const parsed30 = JSON.parse(result30.value);

  assertEqual(parsed1.periodDays, 1, 'Period should be 1 day');
  assertEqual(parsed30.periodDays, 30, 'Period should be 30 days');
});

await test('exportAsCSV: should handle special numeric values', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now, { transfer: { requests: 0, success: 0, failed: 0, bytes: 0 } })];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.exportAsCSV('transfer.bytes', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  // Should handle zero values properly
  assertIncludes(result.value, ',0', 'Should include zero value');
});

await test('StatsTimeSeriesPoint: should have correct structure', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now)];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  const point: StatsTimeSeriesPoint = result.value.points[0];
  assertExists(point.timestamp, 'Point should have timestamp');
  assertExists(point.value, 'Point should have value');
  assertEqual(typeof point.timestamp, 'number', 'Timestamp should be number');
  assertEqual(typeof point.value, 'number', 'Value should be number');
});

await test('StatsFetchResult: should have correct structure', async () => {
  const now = Date.now();
  const snapshots = [createMockSnapshot(now)];
  const mockDb = createMockDatabaseService({ snapshots });
  const fetcher = new InternalStatsFetcher(mockDb);

  const result = await fetcher.fetchSeries('peers.total', 7);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;

  const fetchResult: StatsFetchResult = result.value;
  assert(Array.isArray(fetchResult.points), 'Points should be an array');
  assertEqual(typeof fetchResult.metadata.metric, 'string', 'Metric should be string');
  assertEqual(typeof fetchResult.metadata.fromTime, 'number', 'fromTime should be number');
  assertEqual(typeof fetchResult.metadata.toTime, 'number', 'toTime should be number');
  assertEqual(typeof fetchResult.metadata.sampleCount, 'number', 'sampleCount should be number');
});

// =============================================================================
// Tests: Singleton Factory
// =============================================================================

await test('getInternalStatsFetcher: should create instance', () => {
  const mockDb = createMockDatabaseService();
  const fetcher = getInternalStatsFetcher(mockDb);
  assertExists(fetcher, 'Should return a fetcher instance');
  assert(fetcher instanceof InternalStatsFetcher, 'Should be InternalStatsFetcher instance');
});

await test('getInternalStatsFetcher: should return same instance', () => {
  const mockDb = createMockDatabaseService();
  const fetcher1 = getInternalStatsFetcher(mockDb);
  const fetcher2 = getInternalStatsFetcher(mockDb);
  // Note: Due to module singleton, these should be the same
  assertEqual(fetcher1, fetcher2, 'Should return same instance');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Internal Stats Fetcher Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  [x] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

console.log('\nTest Categories:');
console.log(`  - STATS_METRICS constants: ${results.filter(r => r.name.startsWith('STATS_METRICS')).length} tests`);
console.log(`  - StatsMetric type: ${results.filter(r => r.name.startsWith('StatsMetric')).length} tests`);
console.log(`  - fetchSeries: ${results.filter(r => r.name.startsWith('fetchSeries')).length} tests`);
console.log(`  - fetchAllMetrics: ${results.filter(r => r.name.startsWith('fetchAllMetrics')).length} tests`);
console.log(`  - getCurrentStats: ${results.filter(r => r.name.startsWith('getCurrentStats')).length} tests`);
console.log(`  - exportAsJSON: ${results.filter(r => r.name.startsWith('exportAsJSON')).length} tests`);
console.log(`  - exportAsCSV: ${results.filter(r => r.name.startsWith('exportAsCSV')).length} tests`);
console.log(`  - Edge cases and other: ${results.filter(r =>
    !r.name.startsWith('STATS_METRICS') &&
    !r.name.startsWith('StatsMetric') &&
    !r.name.startsWith('fetchSeries') &&
    !r.name.startsWith('fetchAllMetrics') &&
    !r.name.startsWith('getCurrentStats') &&
    !r.name.startsWith('exportAsJSON') &&
    !r.name.startsWith('exportAsCSV')
  ).length} tests`);

// Export for test runner
export { results };
