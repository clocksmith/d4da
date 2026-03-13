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

import { describe, it, expect } from 'vitest';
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

describe('STATS_METRICS', () => {
  it('should have exactly 17 metrics', () => {
    expect(STATS_METRICS.length).toBe(17);
  });

  it('should have peers.total metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'peers.total');
    expect(metric).toBeDefined();
    expect(metric!.label).toBe('Total Peers');
    expect(metric!.unit).toBe('peers');
  });

  it('should have peers.active metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'peers.active');
    expect(metric).toBeDefined();
    expect(metric!.label).toBe('Active Peers');
  });

  it('should have peers.connected metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'peers.connected');
    expect(metric).toBeDefined();
    expect(metric!.label).toBe('Connected Peers');
  });

  it('should have dht.routingSize metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'dht.routingSize');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('entries');
  });

  it('should have dht.contentHashes metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'dht.contentHashes');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('hashes');
  });

  it('should have dht.providers metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'dht.providers');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('providers');
  });

  it('should have mesh.direct metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'mesh.direct');
    expect(metric).toBeDefined();
  });

  it('should have mesh.known metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'mesh.known');
    expect(metric).toBeDefined();
  });

  it('should have mesh.relayed metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'mesh.relayed');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('messages');
  });

  it('should have transfer.requests metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'transfer.requests');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('requests');
  });

  it('should have transfer.success metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'transfer.success');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('transfers');
  });

  it('should have transfer.failed metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'transfer.failed');
    expect(metric).toBeDefined();
  });

  it('should have transfer.bytes metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'transfer.bytes');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('bytes');
  });

  it('should have storage.items metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'storage.items');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('items');
  });

  it('should have storage.bytes metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'storage.bytes');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('bytes');
  });

  it('should have receipts.total metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'receipts.total');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('receipts');
  });

  it('should have receipts.settled metric', () => {
    const metric = STATS_METRICS.find(m => m.id === 'receipts.settled');
    expect(metric).toBeDefined();
    expect(metric!.unit).toBe('receipts');
  });

  it('all metrics should have required fields', () => {
    for (const metric of STATS_METRICS) {
      expect(metric.id).toBeDefined();
      expect(metric.label).toBeDefined();
      expect(metric.description).toBeDefined();
      expect(metric.unit).toBeDefined();
    }
  });

  it('all metric IDs should be unique', () => {
    const ids = STATS_METRICS.map(m => m.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(ids.length);
  });
});

// =============================================================================
// Tests: StatsMetric Type Coverage
// =============================================================================

describe('StatsMetric Type Coverage', () => {
  it('should include all peer metrics', () => {
    const peerMetrics: StatsMetric[] = ['peers.total', 'peers.active', 'peers.connected'];
    for (const metric of peerMetrics) {
      const found = STATS_METRICS.find(m => m.id === metric);
      expect(found).toBeDefined();
    }
  });

  it('should include all DHT metrics', () => {
    const dhtMetrics: StatsMetric[] = ['dht.routingSize', 'dht.contentHashes', 'dht.providers'];
    for (const metric of dhtMetrics) {
      const found = STATS_METRICS.find(m => m.id === metric);
      expect(found).toBeDefined();
    }
  });

  it('should include all mesh metrics', () => {
    const meshMetrics: StatsMetric[] = ['mesh.direct', 'mesh.known', 'mesh.relayed'];
    for (const metric of meshMetrics) {
      const found = STATS_METRICS.find(m => m.id === metric);
      expect(found).toBeDefined();
    }
  });

  it('should include all transfer metrics', () => {
    const transferMetrics: StatsMetric[] = ['transfer.requests', 'transfer.success', 'transfer.failed', 'transfer.bytes'];
    for (const metric of transferMetrics) {
      const found = STATS_METRICS.find(m => m.id === metric);
      expect(found).toBeDefined();
    }
  });

  it('should include all storage metrics', () => {
    const storageMetrics: StatsMetric[] = ['storage.items', 'storage.bytes'];
    for (const metric of storageMetrics) {
      const found = STATS_METRICS.find(m => m.id === metric);
      expect(found).toBeDefined();
    }
  });

  it('should include all receipt metrics', () => {
    const receiptMetrics: StatsMetric[] = ['receipts.total', 'receipts.settled'];
    for (const metric of receiptMetrics) {
      const found = STATS_METRICS.find(m => m.id === metric);
      expect(found).toBeDefined();
    }
  });
});

// =============================================================================
// Tests: InternalStatsFetcher.fetchSeries
// =============================================================================

describe('InternalStatsFetcher.fetchSeries', () => {
  it('should return empty points for empty database', async () => {
    const mockDb = createMockDatabaseService({ snapshots: [] });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('peers.total', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points.length).toBe(0);
    expect(result.value.metadata.sampleCount).toBe(0);
    expect(result.value.metadata.metric).toBe('peers.total');
  });

  it('should return points for peers.total', async () => {
    const now = Date.now();
    const snapshots = [
      createMockSnapshot(now - 86400000, { peers: { total: 10, active: 5, connected: 3 } }),
      createMockSnapshot(now, { peers: { total: 15, active: 8, connected: 5 } }),
    ];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('peers.total', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points.length).toBe(2);
    expect(result.value.points[0].value).toBe(10);
    expect(result.value.points[1].value).toBe(15);
  });

  it('should return points for peers.active', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, { peers: { total: 10, active: 7, connected: 3 } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('peers.active', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points[0].value).toBe(7);
  });

  it('should return points for dht.routingSize', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, { dht: { routingSize: 256, contentHashes: 100, providers: 50 } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('dht.routingSize', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points[0].value).toBe(256);
  });

  it('should return points for transfer.bytes', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, { transfer: { requests: 100, success: 90, failed: 10, bytes: 5000000 } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('transfer.bytes', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points[0].value).toBe(5000000);
  });

  it('should return points for storage.items', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, { storage: { items: 1000, bytes: 100000000 } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('storage.items', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points[0].value).toBe(1000);
  });

  it('should return points for receipts.settled', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, { receipts: { total: 500, settled: 400 } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('receipts.settled', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points[0].value).toBe(400);
  });

  it('should include correct metadata', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now)];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('mesh.direct', 14);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.metadata.metric).toBe('mesh.direct');
    expect(result.value.metadata.sampleCount).toBe(1);
    expect(result.value.metadata.fromTime).toBeDefined();
    expect(result.value.metadata.toTime).toBeDefined();
  });

  it('should handle database errors', async () => {
    const mockDb = createMockDatabaseService({ throwOnQuery: true });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('peers.total', 7);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe(ApiErrorCode.UNKNOWN);
    expect(result.error.retryable === true).toBe(true);
    expect(result.error.message).toContain('Database query failed');
  });

  it('should use default days parameter', async () => {
    const now = Date.now();
    const oldSnapshot = createMockSnapshot(now - 10 * 24 * 60 * 60 * 1000);
    const recentSnapshot = createMockSnapshot(now - 3 * 24 * 60 * 60 * 1000);
    const mockDb = createMockDatabaseService({ snapshots: [oldSnapshot, recentSnapshot] });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('peers.total');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points.length).toBe(1);
  });
});

// =============================================================================
// Tests: InternalStatsFetcher.fetchAllMetrics
// =============================================================================

describe('InternalStatsFetcher.fetchAllMetrics', () => {
  it('should return all snapshots', async () => {
    const now = Date.now();
    const snapshots = [
      createMockSnapshot(now - 86400000),
      createMockSnapshot(now - 43200000),
      createMockSnapshot(now),
    ];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchAllMetrics(7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.length).toBe(3);
  });

  it('should return empty array for empty database', async () => {
    const mockDb = createMockDatabaseService({ snapshots: [] });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchAllMetrics(7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.length).toBe(0);
  });

  it('should handle database errors', async () => {
    const mockDb = createMockDatabaseService({ throwOnQuery: true });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchAllMetrics(7);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe(ApiErrorCode.UNKNOWN);
  });

  it('should respect days parameter', async () => {
    const now = Date.now();
    const oldSnapshot = createMockSnapshot(now - 5 * 24 * 60 * 60 * 1000);
    const veryOldSnapshot = createMockSnapshot(now - 10 * 24 * 60 * 60 * 1000);
    const mockDb = createMockDatabaseService({ snapshots: [veryOldSnapshot, oldSnapshot] });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchAllMetrics(7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.length).toBe(1);
  });
});

// =============================================================================
// Tests: InternalStatsFetcher.getCurrentStats
// =============================================================================

describe('InternalStatsFetcher.getCurrentStats', () => {
  it('should return latest snapshot', async () => {
    const now = Date.now();
    const snapshot = createMockSnapshot(now, { peers: { total: 25, active: 15, connected: 10 } });
    const mockDb = createMockDatabaseService({ latestSnapshot: snapshot });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.getCurrentStats();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toBeDefined();
    expect(result.value!.peers.total).toBe(25);
    expect(result.value!.peers.active).toBe(15);
  });

  it('should return null for empty database', async () => {
    const mockDb = createMockDatabaseService({ latestSnapshot: null });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.getCurrentStats();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toBe(null);
  });

  it('should handle database errors', async () => {
    const mockDb = createMockDatabaseService({ throwOnLatest: true });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.getCurrentStats();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe(ApiErrorCode.UNKNOWN);
    expect(result.error.message).toContain('Failed to get latest stats');
  });
});

// =============================================================================
// Tests: InternalStatsFetcher.exportAsJSON
// =============================================================================

describe('InternalStatsFetcher.exportAsJSON', () => {
  it('should return valid JSON string', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now)];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsJSON(7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.value);
    expect(parsed.exportedAt).toBeDefined();
    expect(parsed.nodeId).toBeDefined();
    expect(parsed.periodDays).toBe(7);
    expect(parsed.sampleCount).toBe(1);
    expect(parsed.snapshots).toBeDefined();
    expect(parsed.snapshots.length).toBe(1);
  });

  it('should include all snapshot fields', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, {
      peers: { total: 10, active: 5, connected: 3 },
      dht: { routingSize: 100, contentHashes: 50, providers: 25 },
      transfer: { requests: 200, success: 180, failed: 20, bytes: 1000000 },
    })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsJSON(7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.value);
    const snapshot = parsed.snapshots[0];
    expect(snapshot.peers.total).toBe(10);
    expect(snapshot.dht.routingSize).toBe(100);
    expect(snapshot.transfer.requests).toBe(200);
  });

  it('should handle empty database', async () => {
    const mockDb = createMockDatabaseService({ snapshots: [] });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsJSON(7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.value);
    expect(parsed.sampleCount).toBe(0);
    expect(parsed.snapshots.length).toBe(0);
  });

  it('should propagate database errors', async () => {
    const mockDb = createMockDatabaseService({ throwOnQuery: true });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsJSON(7);

    expect(result.ok).toBe(false);
  });

  it('should use pretty formatting', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now)];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsJSON(7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.includes('\n')).toBe(true);
  });
});

// =============================================================================
// Tests: InternalStatsFetcher.exportAsCSV
// =============================================================================

describe('InternalStatsFetcher.exportAsCSV', () => {
  it('should return valid CSV string', async () => {
    const now = Date.now();
    const snapshots = [
      createMockSnapshot(now - 86400000, { peers: { total: 10, active: 5, connected: 3 } }),
      createMockSnapshot(now, { peers: { total: 15, active: 8, connected: 5 } }),
    ];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsCSV('peers.total', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.startsWith('timestamp,value\n')).toBe(true);

    const lines = result.value.trim().split('\n');
    expect(lines.length).toBe(3);
    expect(lines[1]).toContain(',10');
    expect(lines[2]).toContain(',15');
  });

  it('should export different metrics', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, { transfer: { requests: 100, success: 90, failed: 10, bytes: 5000000 } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsCSV('transfer.bytes', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value).toContain(',5000000');
  });

  it('should handle empty data', async () => {
    const mockDb = createMockDatabaseService({ snapshots: [] });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsCSV('peers.total', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toBe('timestamp,value\n');
  });

  it('should propagate database errors', async () => {
    const mockDb = createMockDatabaseService({ throwOnQuery: true });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsCSV('peers.total', 7);

    expect(result.ok).toBe(false);
  });

  it('should include timestamps', async () => {
    const now = Date.now();
    const timestamp = now - 3600000;
    const snapshots = [createMockSnapshot(timestamp)];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsCSV('peers.total', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value).toContain(String(timestamp));
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('fetchSeries: should handle zero value metrics', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, { transfer: { requests: 0, success: 0, failed: 0, bytes: 0 } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('transfer.failed', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points[0].value).toBe(0);
  });

  it('fetchSeries: should handle large values', async () => {
    const now = Date.now();
    const largeBytes = 1099511627776;
    const snapshots = [createMockSnapshot(now, { storage: { items: 1000000, bytes: largeBytes } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('storage.bytes', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points[0].value).toBe(largeBytes);
  });

  it('fetchSeries: should handle many data points', async () => {
    const now = Date.now();
    const snapshots: NetworkStatsSnapshot[] = [];
    for (let i = 0; i < 100; i++) {
      snapshots.push(createMockSnapshot(now - i * 3600000, { peers: { total: 10 + i, active: 5, connected: 3 } }));
    }
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('peers.total', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points.length).toBeGreaterThan(0);
    expect(result.value.points.length).toBeLessThanOrEqual(100);
  });

  it('fetchSeries: should preserve timestamp order', async () => {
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

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    for (let i = 1; i < result.value.points.length; i++) {
      expect(result.value.points[i].timestamp).toBeGreaterThanOrEqual(result.value.points[i - 1].timestamp);
    }
  });

  it('should extract nested metrics correctly', async () => {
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
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.points[0].value).toBe(expected);
      }
    }
  });

  it('exportAsJSON: should handle different day ranges', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now)];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result1 = await fetcher.exportAsJSON(1);
    const result30 = await fetcher.exportAsJSON(30);

    expect(result1.ok && result30.ok).toBe(true);
    if (!result1.ok || !result30.ok) return;

    const parsed1 = JSON.parse(result1.value);
    const parsed30 = JSON.parse(result30.value);

    expect(parsed1.periodDays).toBe(1);
    expect(parsed30.periodDays).toBe(30);
  });

  it('exportAsCSV: should handle special numeric values', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now, { transfer: { requests: 0, success: 0, failed: 0, bytes: 0 } })];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.exportAsCSV('transfer.bytes', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value).toContain(',0');
  });

  it('StatsTimeSeriesPoint: should have correct structure', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now)];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('peers.total', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const point: StatsTimeSeriesPoint = result.value.points[0];
    expect(point.timestamp).toBeDefined();
    expect(point.value).toBeDefined();
    expect(typeof point.timestamp).toBe('number');
    expect(typeof point.value).toBe('number');
  });

  it('StatsFetchResult: should have correct structure', async () => {
    const now = Date.now();
    const snapshots = [createMockSnapshot(now)];
    const mockDb = createMockDatabaseService({ snapshots });
    const fetcher = new InternalStatsFetcher(mockDb);

    const result = await fetcher.fetchSeries('peers.total', 7);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const fetchResult: StatsFetchResult = result.value;
    expect(Array.isArray(fetchResult.points)).toBe(true);
    expect(typeof fetchResult.metadata.metric).toBe('string');
    expect(typeof fetchResult.metadata.fromTime).toBe('number');
    expect(typeof fetchResult.metadata.toTime).toBe('number');
    expect(typeof fetchResult.metadata.sampleCount).toBe('number');
  });
});

// =============================================================================
// Tests: Singleton Factory
// =============================================================================

describe('Singleton Factory', () => {
  it('getInternalStatsFetcher: should create instance', () => {
    const mockDb = createMockDatabaseService();
    const fetcher = getInternalStatsFetcher(mockDb);
    expect(fetcher).toBeDefined();
    expect(fetcher instanceof InternalStatsFetcher).toBe(true);
  });

  it('getInternalStatsFetcher: should return same instance', () => {
    const mockDb = createMockDatabaseService();
    const fetcher1 = getInternalStatsFetcher(mockDb);
    const fetcher2 = getInternalStatsFetcher(mockDb);
    expect(fetcher1).toBe(fetcher2);
  });
});
