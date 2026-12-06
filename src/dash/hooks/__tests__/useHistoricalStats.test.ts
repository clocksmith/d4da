/**
 * useHistoricalStats Hook Unit Tests
 *
 * Tests for the historical stats utilities:
 * - extractMetricSeries(): Extracts time-series data from snapshots
 * - getTimeRangeMs(): Converts TimeRange to milliseconds
 * - AVAILABLE_METRICS: Metric definitions
 */

import { describe, it, expect } from 'vitest';

import { extractMetricSeries, AVAILABLE_METRICS, type TimeRange, type MetricId } from '../useHistoricalStats';
import type { NetworkStatsSnapshot } from '../../../lib/db';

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
// Local helper: getTimeRangeMs (simulated internal function)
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

// =============================================================================
// TimeRange Type
// =============================================================================

describe('TimeRange', () => {
  it('should support all valid values', () => {
    const validRanges: TimeRange[] = ['1h', '6h', '24h', '7d', '30d', 'all'];

    for (const range of validRanges) {
      expect(typeof range).toBe('string');
    }
  });
});

// =============================================================================
// getTimeRangeMs
// =============================================================================

describe('getTimeRangeMs', () => {
  it('1h should be 3600000ms', () => {
    expect(getTimeRangeMs('1h')).toBe(3600000);
  });

  it('6h should be 21600000ms', () => {
    expect(getTimeRangeMs('6h')).toBe(21600000);
  });

  it('24h should be 86400000ms', () => {
    expect(getTimeRangeMs('24h')).toBe(86400000);
  });

  it('7d should be 604800000ms', () => {
    expect(getTimeRangeMs('7d')).toBe(604800000);
  });

  it('30d should be 2592000000ms', () => {
    expect(getTimeRangeMs('30d')).toBe(2592000000);
  });

  it('all should be MAX_SAFE_INTEGER', () => {
    expect(getTimeRangeMs('all')).toBe(Number.MAX_SAFE_INTEGER);
  });
});

// =============================================================================
// extractMetricSeries
// =============================================================================

describe('extractMetricSeries', () => {
  it('should extract timestamps correctly', () => {
    const baseTime = 1704067200000;
    const snapshots = createSnapshotSeries(5, baseTime);

    const { timestamps } = extractMetricSeries(snapshots, 'peers.total');

    expect(timestamps.length).toBe(5);
    expect(timestamps[0]).toBe(baseTime);
    expect(timestamps[4]).toBe(baseTime + 4 * 30000);
  });

  it('should extract peers.total correctly', () => {
    const snapshots = createSnapshotSeries(5);

    const { values } = extractMetricSeries(snapshots, 'peers.total');

    expect(values.length).toBe(5);
    expect(values[0]).toBe(10);
    expect(values[4]).toBe(14);
  });

  it('should extract peers.connected correctly', () => {
    const snapshots = createSnapshotSeries(5);

    const { values } = extractMetricSeries(snapshots, 'peers.connected');

    expect(values.length).toBe(5);
    expect(values[0]).toBe(3);
    expect(values[4]).toBe(7);
  });

  it('should extract dht.contentHashes correctly', () => {
    const snapshots = [
      createMockSnapshot({ dht: { routingSize: 100, contentHashes: 50, providers: 25 } }),
      createMockSnapshot({ dht: { routingSize: 110, contentHashes: 55, providers: 30 } }),
      createMockSnapshot({ dht: { routingSize: 120, contentHashes: 60, providers: 35 } }),
    ];

    const { values } = extractMetricSeries(snapshots, 'dht.contentHashes');

    expect(values).toEqual([50, 55, 60]);
  });

  it('should extract transfer.bytes correctly', () => {
    const snapshots = createSnapshotSeries(3);

    const { values } = extractMetricSeries(snapshots, 'transfer.bytes');

    expect(values.length).toBe(3);
    expect(values[0]).toBe(1024000);
    expect(values[2]).toBe(1224000);
  });

  it('should extract storage.items correctly', () => {
    const snapshots = [
      createMockSnapshot({ storage: { items: 100, bytes: 500000 } }),
      createMockSnapshot({ storage: { items: 150, bytes: 750000 } }),
      createMockSnapshot({ storage: { items: 200, bytes: 1000000 } }),
    ];

    const { values } = extractMetricSeries(snapshots, 'storage.items');

    expect(values).toEqual([100, 150, 200]);
  });

  it('should extract receipts.settled correctly', () => {
    const snapshots = [
      createMockSnapshot({ receipts: { total: 100, settled: 90 } }),
      createMockSnapshot({ receipts: { total: 110, settled: 100 } }),
      createMockSnapshot({ receipts: { total: 120, settled: 115 } }),
    ];

    const { values } = extractMetricSeries(snapshots, 'receipts.settled');

    expect(values).toEqual([90, 100, 115]);
  });

  it('should handle empty array', () => {
    const { timestamps, values } = extractMetricSeries([], 'peers.total');

    expect(timestamps.length).toBe(0);
    expect(values.length).toBe(0);
  });

  it('should handle single snapshot', () => {
    const snapshots = [createMockSnapshot({ peers: { total: 42, active: 20, connected: 10 } })];

    const { values } = extractMetricSeries(snapshots, 'peers.total');

    expect(values.length).toBe(1);
    expect(values[0]).toBe(42);
  });

  it('should return 0 for invalid metric path', () => {
    const snapshots = [createMockSnapshot()];

    const { values } = extractMetricSeries(snapshots, 'invalid.metric');

    expect(values.length).toBe(1);
    expect(values[0]).toBe(0);
  });

  it('should return 0 for partial invalid path', () => {
    const snapshots = [createMockSnapshot()];

    const { values } = extractMetricSeries(snapshots, 'peers.invalid');

    expect(values.length).toBe(1);
    expect(values[0]).toBe(0);
  });

  it('timestamps and values should have same length', () => {
    const snapshots = createSnapshotSeries(10);

    const { timestamps, values } = extractMetricSeries(snapshots, 'peers.total');

    expect(timestamps.length).toBe(values.length);
  });
});

// =============================================================================
// AVAILABLE_METRICS
// =============================================================================

describe('AVAILABLE_METRICS', () => {
  it('should have expected count', () => {
    expect(AVAILABLE_METRICS.length).toBe(12);
  });

  it('each metric should have id, label, and color', () => {
    for (const metric of AVAILABLE_METRICS) {
      expect(typeof metric.id).toBe('string');
      expect(typeof metric.label).toBe('string');
      expect(typeof metric.color).toBe('string');
    }
  });

  it('should have peers.total', () => {
    const found = AVAILABLE_METRICS.find((m) => m.id === 'peers.total');
    expect(found).toBeDefined();
    expect(found!.label).toBe('Total Peers');
  });

  it('should have transfer.bytes', () => {
    const found = AVAILABLE_METRICS.find((m) => m.id === 'transfer.bytes');
    expect(found).toBeDefined();
    expect(found!.label).toBe('Transfer Volume (bytes)');
  });

  it('colors should be valid hex colors', () => {
    const hexColorPattern = /^#[0-9a-fA-F]{6}$/;

    for (const metric of AVAILABLE_METRICS) {
      expect(hexColorPattern.test(metric.color)).toBe(true);
    }
  });

  it('ids should be extractable via extractMetricSeries', () => {
    const snapshots = [createMockSnapshot()];

    for (const metric of AVAILABLE_METRICS) {
      const { values } = extractMetricSeries(snapshots, metric.id);
      expect(values.length).toBe(1);
      expect(typeof values[0]).toBe('number');
    }
  });
});

// =============================================================================
// MetricId Type
// =============================================================================

describe('MetricId', () => {
  it('should include all expected metric IDs', () => {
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
      expect(actualIds).toContain(id);
    }
  });
});

// =============================================================================
// Time Range Filtering
// =============================================================================

describe('Time Range Filtering', () => {
  it('should filter by 1h range', () => {
    const now = Date.now();
    const rangeMs = getTimeRangeMs('1h');
    const fromTime = now - rangeMs;

    const snapshots = [
      createMockSnapshot({ timestamp: now - 2 * 60 * 60 * 1000 }), // 2h ago - excluded
      createMockSnapshot({ timestamp: now - 30 * 60 * 1000 }), // 30m ago - included
      createMockSnapshot({ timestamp: now - 10 * 60 * 1000 }), // 10m ago - included
    ];

    const filtered = snapshots.filter((s) => s.timestamp >= fromTime && s.timestamp <= now);

    expect(filtered.length).toBe(2);
  });

  it('should filter by 24h range', () => {
    const now = Date.now();
    const rangeMs = getTimeRangeMs('24h');
    const fromTime = now - rangeMs;

    const snapshots = [
      createMockSnapshot({ timestamp: now - 48 * 60 * 60 * 1000 }), // 2d ago - excluded
      createMockSnapshot({ timestamp: now - 12 * 60 * 60 * 1000 }), // 12h ago - included
      createMockSnapshot({ timestamp: now - 1 * 60 * 60 * 1000 }), // 1h ago - included
    ];

    const filtered = snapshots.filter((s) => s.timestamp >= fromTime && s.timestamp <= now);

    expect(filtered.length).toBe(2);
  });

  it('all should include everything', () => {
    const now = Date.now();
    const fromTime = 0; // For 'all', we use 0

    const snapshots = [
      createMockSnapshot({ timestamp: 0 }), // Beginning of time
      createMockSnapshot({ timestamp: now - 365 * 24 * 60 * 60 * 1000 }), // 1 year ago
      createMockSnapshot({ timestamp: now }), // Now
    ];

    const filtered = snapshots.filter((s) => s.timestamp >= fromTime && s.timestamp <= now);

    expect(filtered.length).toBe(3);
  });
});

// =============================================================================
// Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('snapshot with all zero values', () => {
    const snapshot = createMockSnapshot({
      peers: { total: 0, active: 0, connected: 0 },
      dht: { routingSize: 0, contentHashes: 0, providers: 0 },
      transfer: { requests: 0, success: 0, failed: 0, bytes: 0 },
      storage: { items: 0, bytes: 0 },
      receipts: { total: 0, settled: 0 },
    });

    const { values: peersValues } = extractMetricSeries([snapshot], 'peers.total');
    const { values: bytesValues } = extractMetricSeries([snapshot], 'transfer.bytes');

    expect(peersValues[0]).toBe(0);
    expect(bytesValues[0]).toBe(0);
  });

  it('snapshot with large values', () => {
    const snapshot = createMockSnapshot({
      transfer: { requests: 1000000, success: 999000, failed: 1000, bytes: 10737418240 }, // 10GB
      storage: { items: 100000, bytes: 107374182400 }, // 100GB
    });

    const { values: bytesValues } = extractMetricSeries([snapshot], 'transfer.bytes');
    const { values: storageValues } = extractMetricSeries([snapshot], 'storage.bytes');

    expect(bytesValues[0]).toBe(10737418240);
    expect(storageValues[0]).toBe(107374182400);
  });

  it('many snapshots', () => {
    const snapshots = createSnapshotSeries(1000);

    const { timestamps, values } = extractMetricSeries(snapshots, 'peers.total');

    expect(timestamps.length).toBe(1000);
    expect(values.length).toBe(1000);
  });
});

describe('latestOnly', () => {
  it('accepts only the most recently started request, whatever order they finish in', async () => {
    const { latestOnly } = await import('../useHistoricalStats');
    const requests = latestOnly();
    const allTime = requests.begin();
    const lastHour = requests.begin();
    // "All Time" was asked first and answers last: it must be ignored.
    expect(lastHour()).toBe(true);
    expect(allTime()).toBe(false);
  });

  it('rejects everything once cancelled', async () => {
    const { latestOnly } = await import('../useHistoricalStats');
    const requests = latestOnly();
    const pending = requests.begin();
    requests.cancel();
    expect(pending()).toBe(false);
    expect(requests.begin()()).toBe(true);
  });
});
