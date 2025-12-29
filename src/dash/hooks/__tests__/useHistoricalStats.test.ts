/**
 * useHistoricalStats Hook Unit Tests
 *
 * Tests for the historical stats utilities:
 * - extractMetricSeries(): Extracts time-series data from snapshots
 * - getTimeRangeMs(): Converts TimeRange to milliseconds
 * - AVAILABLE_METRICS: Metric definitions
 */

import { extractMetricSeries, AVAILABLE_METRICS, type TimeRange, type MetricId } from '../useHistoricalStats';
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

function assertArrayEqual<T>(actual: T[], expected: T[], message: string): void {
  if (actual.length !== expected.length) {
    throw new Error(`${message}: length mismatch - expected ${expected.length}, got ${actual.length}`);
  }
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) {
      throw new Error(`${message}: mismatch at index ${i} - expected ${expected[i]}, got ${actual[i]}`);
    }
  }
}

// =============================================================================
// Mock Data Factories
// =============================================================================

function createMockSnapshot(overrides?: Partial<NetworkStatsSnapshot>): NetworkStatsSnapshot {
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

function createSnapshotSeries(count: number, baseTime: number = Date.now()): NetworkStatsSnapshot[] {
  const snapshots: NetworkStatsSnapshot[] = [];
  for (let i = 0; i < count; i++) {
    snapshots.push(
      createMockSnapshot({
        timestamp: baseTime + i * 30000, // 30s apart
        peers: { total: 10 + i, active: 5 + i, connected: 3 + i },
        transfer: { requests: 100 + i * 10, success: 95 + i * 10, failed: 5, bytes: 1024000 + i * 100000 },
      })
    );
  }
  return snapshots;
}

// =============================================================================
// Tests: TimeRange Type
// =============================================================================

await test('TimeRange: should support all valid values', () => {
  const validRanges: TimeRange[] = ['1h', '6h', '24h', '7d', '30d', 'all'];

  for (const range of validRanges) {
    assertEqual(typeof range, 'string', `${range} should be a string`);
  }
});

// =============================================================================
// Tests: getTimeRangeMs (simulated - internal function)
// =============================================================================

function getTimeRangeMs(range: TimeRange): number {
  switch (range) {
    case '1h':
      return 60 * 60 * 1000;
    case '6h':
      return 6 * 60 * 60 * 1000;
    case '24h':
      return 24 * 60 * 60 * 1000;
    case '7d':
      return 7 * 24 * 60 * 60 * 1000;
    case '30d':
      return 30 * 24 * 60 * 60 * 1000;
    case 'all':
      return Number.MAX_SAFE_INTEGER;
  }
}

await test('getTimeRangeMs: 1h should be 3600000ms', () => {
  assertEqual(getTimeRangeMs('1h'), 3600000, '1h = 3600000ms');
});

await test('getTimeRangeMs: 6h should be 21600000ms', () => {
  assertEqual(getTimeRangeMs('6h'), 21600000, '6h = 21600000ms');
});

await test('getTimeRangeMs: 24h should be 86400000ms', () => {
  assertEqual(getTimeRangeMs('24h'), 86400000, '24h = 86400000ms');
});

await test('getTimeRangeMs: 7d should be 604800000ms', () => {
  assertEqual(getTimeRangeMs('7d'), 604800000, '7d = 604800000ms');
});

await test('getTimeRangeMs: 30d should be 2592000000ms', () => {
  assertEqual(getTimeRangeMs('30d'), 2592000000, '30d = 2592000000ms');
});

await test('getTimeRangeMs: all should be MAX_SAFE_INTEGER', () => {
  assertEqual(getTimeRangeMs('all'), Number.MAX_SAFE_INTEGER, 'all = MAX_SAFE_INTEGER');
});

// =============================================================================
// Tests: extractMetricSeries
// =============================================================================

await test('extractMetricSeries: should extract timestamps correctly', () => {
  const baseTime = 1704067200000;
  const snapshots = createSnapshotSeries(5, baseTime);

  const { timestamps } = extractMetricSeries(snapshots, 'peers.total');

  assertEqual(timestamps.length, 5, 'Should have 5 timestamps');
  assertEqual(timestamps[0], baseTime, 'First timestamp');
  assertEqual(timestamps[4], baseTime + 4 * 30000, 'Last timestamp');
});

await test('extractMetricSeries: should extract peers.total correctly', () => {
  const snapshots = createSnapshotSeries(5);

  const { values } = extractMetricSeries(snapshots, 'peers.total');

  assertEqual(values.length, 5, 'Should have 5 values');
  assertEqual(values[0], 10, 'First value (10)');
  assertEqual(values[4], 14, 'Last value (14)');
});

await test('extractMetricSeries: should extract peers.connected correctly', () => {
  const snapshots = createSnapshotSeries(5);

  const { values } = extractMetricSeries(snapshots, 'peers.connected');

  assertEqual(values.length, 5, 'Should have 5 values');
  assertEqual(values[0], 3, 'First value (3)');
  assertEqual(values[4], 7, 'Last value (7)');
});

await test('extractMetricSeries: should extract dht.contentHashes correctly', () => {
  const snapshots = [
    createMockSnapshot({ dht: { routingSize: 100, contentHashes: 50, providers: 25 } }),
    createMockSnapshot({ dht: { routingSize: 110, contentHashes: 55, providers: 30 } }),
    createMockSnapshot({ dht: { routingSize: 120, contentHashes: 60, providers: 35 } }),
  ];

  const { values } = extractMetricSeries(snapshots, 'dht.contentHashes');

  assertArrayEqual(values, [50, 55, 60], 'Should extract dht.contentHashes');
});

await test('extractMetricSeries: should extract transfer.bytes correctly', () => {
  const snapshots = createSnapshotSeries(3);

  const { values } = extractMetricSeries(snapshots, 'transfer.bytes');

  assertEqual(values.length, 3, 'Should have 3 values');
  assertEqual(values[0], 1024000, 'First value');
  assertEqual(values[2], 1224000, 'Last value');
});

await test('extractMetricSeries: should extract storage.items correctly', () => {
  const snapshots = [
    createMockSnapshot({ storage: { items: 100, bytes: 500000 } }),
    createMockSnapshot({ storage: { items: 150, bytes: 750000 } }),
    createMockSnapshot({ storage: { items: 200, bytes: 1000000 } }),
  ];

  const { values } = extractMetricSeries(snapshots, 'storage.items');

  assertArrayEqual(values, [100, 150, 200], 'Should extract storage.items');
});

await test('extractMetricSeries: should extract receipts.settled correctly', () => {
  const snapshots = [
    createMockSnapshot({ receipts: { total: 100, settled: 90 } }),
    createMockSnapshot({ receipts: { total: 110, settled: 100 } }),
    createMockSnapshot({ receipts: { total: 120, settled: 115 } }),
  ];

  const { values } = extractMetricSeries(snapshots, 'receipts.settled');

  assertArrayEqual(values, [90, 100, 115], 'Should extract receipts.settled');
});

await test('extractMetricSeries: should handle empty array', () => {
  const { timestamps, values } = extractMetricSeries([], 'peers.total');

  assertEqual(timestamps.length, 0, 'Should have no timestamps');
  assertEqual(values.length, 0, 'Should have no values');
});

await test('extractMetricSeries: should handle single snapshot', () => {
  const snapshots = [createMockSnapshot({ peers: { total: 42, active: 20, connected: 10 } })];

  const { values } = extractMetricSeries(snapshots, 'peers.total');

  assertEqual(values.length, 1, 'Should have 1 value');
  assertEqual(values[0], 42, 'Should be 42');
});

await test('extractMetricSeries: should return 0 for invalid metric path', () => {
  const snapshots = [createMockSnapshot()];

  const { values } = extractMetricSeries(snapshots, 'invalid.metric');

  assertEqual(values.length, 1, 'Should have 1 value');
  assertEqual(values[0], 0, 'Should default to 0 for invalid metric');
});

await test('extractMetricSeries: should return 0 for partial invalid path', () => {
  const snapshots = [createMockSnapshot()];

  const { values } = extractMetricSeries(snapshots, 'peers.invalid');

  assertEqual(values.length, 1, 'Should have 1 value');
  assertEqual(values[0], 0, 'Should default to 0');
});

await test('extractMetricSeries: timestamps and values should have same length', () => {
  const snapshots = createSnapshotSeries(10);

  const { timestamps, values } = extractMetricSeries(snapshots, 'peers.total');

  assertEqual(timestamps.length, values.length, 'Lengths should match');
});

// =============================================================================
// Tests: AVAILABLE_METRICS
// =============================================================================

await test('AVAILABLE_METRICS: should have expected count', () => {
  assertEqual(AVAILABLE_METRICS.length, 12, 'Should have 12 available metrics');
});

await test('AVAILABLE_METRICS: each metric should have id, label, and color', () => {
  for (const metric of AVAILABLE_METRICS) {
    assert(typeof metric.id === 'string', `Metric ${metric.id} should have string id`);
    assert(typeof metric.label === 'string', `Metric ${metric.id} should have string label`);
    assert(typeof metric.color === 'string', `Metric ${metric.id} should have string color`);
  }
});

await test('AVAILABLE_METRICS: should have peers.total', () => {
  const found = AVAILABLE_METRICS.find((m) => m.id === 'peers.total');
  assert(found !== undefined, 'Should have peers.total metric');
  assertEqual(found!.label, 'Total Peers', 'Should have correct label');
});

await test('AVAILABLE_METRICS: should have transfer.bytes', () => {
  const found = AVAILABLE_METRICS.find((m) => m.id === 'transfer.bytes');
  assert(found !== undefined, 'Should have transfer.bytes metric');
  assertEqual(found!.label, 'Transfer Volume (bytes)', 'Should have correct label');
});

await test('AVAILABLE_METRICS: colors should be valid hex colors', () => {
  const hexColorPattern = /^#[0-9a-fA-F]{6}$/;

  for (const metric of AVAILABLE_METRICS) {
    assert(hexColorPattern.test(metric.color), `${metric.id} color should be valid hex: ${metric.color}`);
  }
});

await test('AVAILABLE_METRICS: ids should be extractable via extractMetricSeries', () => {
  const snapshots = [createMockSnapshot()];

  for (const metric of AVAILABLE_METRICS) {
    const { values } = extractMetricSeries(snapshots, metric.id);
    assertEqual(values.length, 1, `Should extract ${metric.id}`);
    assertEqual(typeof values[0], 'number', `${metric.id} should be a number`);
  }
});

// =============================================================================
// Tests: MetricId Type
// =============================================================================

await test('MetricId: should include all expected metric IDs', () => {
  const expectedIds: MetricId[] = [
    'peers.total',
    'peers.connected',
    'dht.contentHashes',
    'dht.providers',
    'mesh.direct',
    'transfer.success',
    'transfer.failed',
    'transfer.bytes',
    'storage.items',
    'storage.bytes',
    'receipts.total',
    'receipts.settled',
  ];

  const actualIds = AVAILABLE_METRICS.map((m) => m.id);

  for (const id of expectedIds) {
    assert(actualIds.includes(id), `Should include ${id}`);
  }
});

// =============================================================================
// Tests: Time Range Filtering (simulated)
// =============================================================================

await test('Time range filtering: should filter by 1h range', () => {
  const now = Date.now();
  const rangeMs = getTimeRangeMs('1h');
  const fromTime = now - rangeMs;

  const snapshots = [
    createMockSnapshot({ timestamp: now - 2 * 60 * 60 * 1000 }), // 2h ago - excluded
    createMockSnapshot({ timestamp: now - 30 * 60 * 1000 }), // 30m ago - included
    createMockSnapshot({ timestamp: now - 10 * 60 * 1000 }), // 10m ago - included
  ];

  const filtered = snapshots.filter((s) => s.timestamp >= fromTime && s.timestamp <= now);

  assertEqual(filtered.length, 2, 'Should include 2 snapshots within 1h');
});

await test('Time range filtering: should filter by 24h range', () => {
  const now = Date.now();
  const rangeMs = getTimeRangeMs('24h');
  const fromTime = now - rangeMs;

  const snapshots = [
    createMockSnapshot({ timestamp: now - 48 * 60 * 60 * 1000 }), // 2d ago - excluded
    createMockSnapshot({ timestamp: now - 12 * 60 * 60 * 1000 }), // 12h ago - included
    createMockSnapshot({ timestamp: now - 1 * 60 * 60 * 1000 }), // 1h ago - included
  ];

  const filtered = snapshots.filter((s) => s.timestamp >= fromTime && s.timestamp <= now);

  assertEqual(filtered.length, 2, 'Should include 2 snapshots within 24h');
});

await test('Time range filtering: all should include everything', () => {
  const now = Date.now();
  const rangeMs = getTimeRangeMs('all');
  const fromTime = 0; // For 'all', we use 0

  const snapshots = [
    createMockSnapshot({ timestamp: 0 }), // Beginning of time
    createMockSnapshot({ timestamp: now - 365 * 24 * 60 * 60 * 1000 }), // 1 year ago
    createMockSnapshot({ timestamp: now }), // Now
  ];

  const filtered = snapshots.filter((s) => s.timestamp >= fromTime && s.timestamp <= now);

  assertEqual(filtered.length, 3, 'Should include all snapshots');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('Edge case: snapshot with all zero values', () => {
  const snapshot = createMockSnapshot({
    peers: { total: 0, active: 0, connected: 0 },
    dht: { routingSize: 0, contentHashes: 0, providers: 0 },
    transfer: { requests: 0, success: 0, failed: 0, bytes: 0 },
    storage: { items: 0, bytes: 0 },
    receipts: { total: 0, settled: 0 },
  });

  const { values: peersValues } = extractMetricSeries([snapshot], 'peers.total');
  const { values: bytesValues } = extractMetricSeries([snapshot], 'transfer.bytes');

  assertEqual(peersValues[0], 0, 'Should handle zero peers');
  assertEqual(bytesValues[0], 0, 'Should handle zero bytes');
});

await test('Edge case: snapshot with large values', () => {
  const snapshot = createMockSnapshot({
    transfer: { requests: 1000000, success: 999000, failed: 1000, bytes: 10737418240 }, // 10GB
    storage: { items: 100000, bytes: 107374182400 }, // 100GB
  });

  const { values: bytesValues } = extractMetricSeries([snapshot], 'transfer.bytes');
  const { values: storageValues } = extractMetricSeries([snapshot], 'storage.bytes');

  assertEqual(bytesValues[0], 10737418240, 'Should handle 10GB');
  assertEqual(storageValues[0], 107374182400, 'Should handle 100GB');
});

await test('Edge case: many snapshots', () => {
  const snapshots = createSnapshotSeries(1000);

  const { timestamps, values } = extractMetricSeries(snapshots, 'peers.total');

  assertEqual(timestamps.length, 1000, 'Should handle 1000 snapshots');
  assertEqual(values.length, 1000, 'Should have 1000 values');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('useHistoricalStats Tests Summary');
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
