/**
 * Internal Stats Fetcher
 *
 * Provides network stats as a queryable data source.
 * Stats can be exported, shared via P2P, and monetized.
 */

import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';
import { DatabaseService, type NetworkStatsSnapshot } from '../../lib/db';
import { getNetworkManagerInstance } from '../../network';

// =============================================================================
// Types
// =============================================================================

export interface StatsTimeSeriesPoint {
  timestamp: number;
  value: number;
}

export interface StatsFetchResult {
  points: StatsTimeSeriesPoint[];
  metadata: {
    metric: string;
    fromTime: number;
    toTime: number;
    sampleCount: number;
  };
}

export type StatsMetric =
  | 'peers.total'
  | 'peers.active'
  | 'peers.connected'
  | 'dht.routingSize'
  | 'dht.contentHashes'
  | 'dht.providers'
  | 'mesh.direct'
  | 'mesh.known'
  | 'mesh.relayed'
  | 'transfer.requests'
  | 'transfer.success'
  | 'transfer.failed'
  | 'transfer.bytes'
  | 'storage.items'
  | 'storage.bytes'
  | 'receipts.total'
  | 'receipts.settled';

// =============================================================================
// Internal Stats Fetcher
// =============================================================================

export class InternalStatsFetcher {
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    this.db = db;
  }

  /**
   * Fetch a specific metric time series.
   */
  async fetchSeries(
    metric: StatsMetric,
    days: number = 7
  ): Promise<Result<StatsFetchResult, ApiError>> {
    try {
      const toTime = Date.now();
      const fromTime = toTime - days * 24 * 60 * 60 * 1000;

      const snapshots = await this.db.queryNetworkStats(fromTime, toTime);

      if (snapshots.length === 0) {
        return ok({
          points: [],
          metadata: {
            metric,
            fromTime,
            toTime,
            sampleCount: 0,
          },
        });
      }

      const points = snapshots.map(snapshot => ({
        timestamp: snapshot.timestamp,
        value: this.extractMetric(snapshot, metric),
      }));

      return ok({
        points,
        metadata: {
          metric,
          fromTime,
          toTime,
          sampleCount: points.length,
        },
      });
    } catch (error) {
      return err(
        apiError(
          ApiErrorCode.UNKNOWN,
          error instanceof Error ? error.message : 'Failed to fetch stats',
          { retryable: true }
        )
      );
    }
  }

  /**
   * Fetch all metrics as a bundle (for export/sharing).
   */
  async fetchAllMetrics(days: number = 7): Promise<Result<NetworkStatsSnapshot[], ApiError>> {
    try {
      const toTime = Date.now();
      const fromTime = toTime - days * 24 * 60 * 60 * 1000;

      const snapshots = await this.db.queryNetworkStats(fromTime, toTime);

      return ok(snapshots);
    } catch (error) {
      return err(
        apiError(
          ApiErrorCode.UNKNOWN,
          error instanceof Error ? error.message : 'Failed to fetch stats',
          { retryable: true }
        )
      );
    }
  }

  /**
   * Get current (latest) stats snapshot.
   */
  async getCurrentStats(): Promise<Result<NetworkStatsSnapshot | null, ApiError>> {
    try {
      const latest = await this.db.getLatestNetworkStats();
      return ok(latest);
    } catch (error) {
      return err(
        apiError(
          ApiErrorCode.UNKNOWN,
          error instanceof Error ? error.message : 'Failed to fetch current stats',
          { retryable: true }
        )
      );
    }
  }

  /**
   * Export stats as JSON.
   */
  async exportAsJSON(days: number = 7): Promise<Result<string, ApiError>> {
    const result = await this.fetchAllMetrics(days);
    if (!result.ok) return result;

    const exportData = {
      exportedAt: new Date().toISOString(),
      nodeId: getNetworkManagerInstance()?.getLocalPeerId() ?? 'unknown',
      periodDays: days,
      sampleCount: result.value.length,
      snapshots: result.value,
    };

    return ok(JSON.stringify(exportData, null, 2));
  }

  /**
   * Export stats as CSV.
   */
  async exportAsCSV(metric: StatsMetric, days: number = 7): Promise<Result<string, ApiError>> {
    const result = await this.fetchSeries(metric, days);
    if (!result.ok) return result;

    const header = 'timestamp,value\n';
    const rows = result.value.points
      .map(p => `${p.timestamp},${p.value}`)
      .join('\n');

    return ok(header + rows);
  }

  /**
   * Extract a specific metric value from a snapshot.
   */
  private extractMetric(snapshot: NetworkStatsSnapshot, metric: StatsMetric): number {
    const parts = metric.split('.');
    let value: any = snapshot;

    for (const part of parts) {
      value = value?.[part];
    }

    return typeof value === 'number' ? value : 0;
  }
}

// =============================================================================
// Available Stats Metrics
// =============================================================================

export const STATS_METRICS: Array<{
  id: StatsMetric;
  label: string;
  description: string;
  unit: string;
}> = [
  { id: 'peers.total', label: 'Total Peers', description: 'Total known peers', unit: 'peers' },
  { id: 'peers.active', label: 'Active Peers', description: 'Recently active peers', unit: 'peers' },
  { id: 'peers.connected', label: 'Connected Peers', description: 'Currently connected peers', unit: 'peers' },
  { id: 'dht.routingSize', label: 'DHT Routing Table', description: 'Peers in routing table', unit: 'entries' },
  { id: 'dht.contentHashes', label: 'DHT Content', description: 'Content hashes in DHT', unit: 'hashes' },
  { id: 'dht.providers', label: 'DHT Providers', description: 'Total provider records', unit: 'providers' },
  { id: 'mesh.direct', label: 'Direct Mesh Peers', description: 'Directly connected mesh peers', unit: 'peers' },
  { id: 'mesh.known', label: 'Known Mesh Peers', description: 'Known peers in mesh', unit: 'peers' },
  { id: 'mesh.relayed', label: 'Relayed Messages', description: 'Messages relayed through mesh', unit: 'messages' },
  { id: 'transfer.requests', label: 'Transfer Requests', description: 'Total transfer requests', unit: 'requests' },
  { id: 'transfer.success', label: 'Successful Transfers', description: 'Completed transfers', unit: 'transfers' },
  { id: 'transfer.failed', label: 'Failed Transfers', description: 'Failed transfer attempts', unit: 'transfers' },
  { id: 'transfer.bytes', label: 'Transfer Volume', description: 'Total bytes transferred', unit: 'bytes' },
  { id: 'storage.items', label: 'Stored Items', description: 'Items in local storage', unit: 'items' },
  { id: 'storage.bytes', label: 'Storage Used', description: 'Local storage usage', unit: 'bytes' },
  { id: 'receipts.total', label: 'Total Receipts', description: 'Total payment receipts', unit: 'receipts' },
  { id: 'receipts.settled', label: 'Settled Receipts', description: 'On-chain settled receipts', unit: 'receipts' },
];

// =============================================================================
// Singleton Factory
// =============================================================================

let fetcherInstance: InternalStatsFetcher | null = null;

export function getInternalStatsFetcher(db: DatabaseService): InternalStatsFetcher {
  if (!fetcherInstance) {
    fetcherInstance = new InternalStatsFetcher(db);
  }
  return fetcherInstance;
}
