/**
 * useHistoricalStats Hook
 *
 * Provides access to historical network stats from DuckDB
 * for time-series visualization in the dashboard.
 */

import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import { DatabaseService, type NetworkStatsSnapshot, type PeerHistoryRecord, type TransferLogRecord } from '../../lib/db';

export type TimeRange = '1h' | '6h' | '24h' | '7d' | '30d' | 'all';

export interface HistoricalStatsState {
  /** Network stats time series */
  networkStats: NetworkStatsSnapshot[];
  /** Loading state */
  loading: boolean;
  /** Error message if any */
  error: string | null;
  /** Currently selected time range */
  timeRange: TimeRange;
  /** Stats counts for storage management */
  counts: { networkStats: number; peerHistory: number; transferLog: number } | null;
}

export interface UseHistoricalStatsOptions {
  /** Database service instance */
  db: DatabaseService;
  /** Auto-refresh interval in ms (0 to disable) */
  refreshInterval?: number;
  /** Initial time range */
  initialTimeRange?: TimeRange;
}

function getTimeRangeMs(range: TimeRange): number {
  switch (range) {
    case '1h': return 60 * 60 * 1000;
    case '6h': return 6 * 60 * 60 * 1000;
    case '24h': return 24 * 60 * 60 * 1000;
    case '7d': return 7 * 24 * 60 * 60 * 1000;
    case '30d': return 30 * 24 * 60 * 60 * 1000;
    case 'all': return Number.MAX_SAFE_INTEGER;
  }
}

/**
 * Lets only the most recently started request report back.
 * `begin()` returns a check that is true until a newer request begins or `cancel()` runs.
 */
export function latestOnly(): { begin(): () => boolean; cancel(): void } {
  let current = 0;
  return {
    begin() {
      const mine = ++current;
      return () => mine === current;
    },
    cancel() {
      current += 1;
    },
  };
}

export function useHistoricalStats(options: UseHistoricalStatsOptions) {
  const { db, refreshInterval = 30000, initialTimeRange = '24h' } = options;

  const [state, setState] = useState<HistoricalStatsState>({
    networkStats: [],
    loading: true,
    error: null,
    timeRange: initialTimeRange,
    counts: null,
  });

  const refreshRef = useRef<ReturnType<typeof setInterval>>();

  const requests = useRef(latestOnly()).current;

  const fetchStats = useCallback(async (range: TimeRange) => {
    const isLatest = requests.begin();
    // The range is recorded when it is asked for, so the selector, the auto-refresh and a
    // failed read all agree on it. Only the first read shows the loading block.
    setState(s => ({ ...s, timeRange: range, loading: s.counts === null, error: null }));

    try {
      const now = Date.now();
      const rangeMs = getTimeRangeMs(range);
      const fromTime = range === 'all' ? 0 : now - rangeMs;

      const [networkStats, counts] = await Promise.all([
        db.queryNetworkStats(fromTime, now),
        db.getStatsCount(),
      ]);

      // A slower read for a range the user has since left must not replace the newer one.
      if (!isLatest()) return;
      setState(s => ({
        ...s,
        networkStats,
        counts,
        loading: false,
      }));
    } catch (error) {
      if (!isLatest()) return;
      setState(s => ({
        ...s,
        loading: false,
        error: error instanceof Error ? error.message : 'Failed to fetch stats',
      }));
    }
  }, [db, requests]);

  // Results that arrive after the chart is gone are dropped.
  useEffect(() => () => requests.cancel(), [requests]);

  // Initial fetch
  useEffect(() => {
    fetchStats(state.timeRange);
  }, []);

  // Auto-refresh
  useEffect(() => {
    if (refreshInterval > 0) {
      refreshRef.current = setInterval(() => {
        fetchStats(state.timeRange);
      }, refreshInterval);

      return () => {
        if (refreshRef.current) {
          clearInterval(refreshRef.current);
        }
      };
    }
  }, [refreshInterval, state.timeRange, fetchStats]);

  const setTimeRange = useCallback((range: TimeRange) => {
    fetchStats(range);
  }, [fetchStats]);

  const refresh = useCallback(() => {
    fetchStats(state.timeRange);
  }, [fetchStats, state.timeRange]);

  return {
    ...state,
    setTimeRange,
    refresh,
  };
}

/**
 * Hook for querying peer history.
 */
export function usePeerHistory(db: DatabaseService, peerId: string | null, timeRange: TimeRange = '24h') {
  const [history, setHistory] = useState<PeerHistoryRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!peerId) {
      setHistory([]);
      return;
    }

    const fetchHistory = async () => {
      setLoading(true);
      setError(null);

      try {
        const now = Date.now();
        const rangeMs = getTimeRangeMs(timeRange);
        const fromTime = timeRange === 'all' ? 0 : now - rangeMs;

        const data = await db.queryPeerHistory(peerId, fromTime, now);
        setHistory(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch peer history');
      } finally {
        setLoading(false);
      }
    };

    fetchHistory();
  }, [db, peerId, timeRange]);

  return { history, loading, error };
}

/**
 * Hook for querying transfer log.
 */
export function useTransferLog(db: DatabaseService, timeRange: TimeRange = '24h', limit = 100) {
  const [transfers, setTransfers] = useState<TransferLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const now = Date.now();
      const rangeMs = getTimeRangeMs(timeRange);
      const fromTime = timeRange === 'all' ? 0 : now - rangeMs;

      const data = await db.queryTransferLog(fromTime, now, limit);
      setTransfers(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch transfer log');
    } finally {
      setLoading(false);
    }
  }, [db, timeRange, limit]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { transfers, loading, error, refresh };
}

/**
 * Extract time-series data for a specific metric.
 */
export function extractMetricSeries(
  stats: NetworkStatsSnapshot[],
  metric: string
): { timestamps: number[]; values: number[] } {
  const timestamps: number[] = [];
  const values: number[] = [];

  for (const snapshot of stats) {
    timestamps.push(snapshot.timestamp);

    // Navigate nested metrics like "peers.connected" or "transfer.bytes"
    const parts = metric.split('.');
    let value: any = snapshot;
    for (const part of parts) {
      value = value?.[part];
    }

    values.push(typeof value === 'number' ? value : 0);
  }

  return { timestamps, values };
}

/**
 * Available metrics for charting.
 */
export const AVAILABLE_METRICS = [
  { id: 'peers.total', label: 'Total Peers', color: '#daf902' },
  { id: 'peers.connected', label: 'Connected Peers', color: '#7fff7f' },
  { id: 'dht.contentHashes', label: 'DHT Content Hashes', color: '#00eeee' },
  { id: 'dht.providers', label: 'DHT Providers', color: '#00cccc' },
  { id: 'mesh.direct', label: 'Direct Mesh Peers', color: '#ffcc00' },
  { id: 'transfer.success', label: 'Successful Transfers', color: '#7fff7f' },
  { id: 'transfer.failed', label: 'Failed Transfers', color: '#ff4444' },
  { id: 'transfer.bytes', label: 'Transfer Volume (bytes)', color: '#daf902' },
  { id: 'storage.items', label: 'Stored Items', color: '#00eeee' },
  { id: 'storage.bytes', label: 'Storage Used (bytes)', color: '#ffcc00' },
  { id: 'receipts.total', label: 'Total Receipts', color: '#daf902' },
  { id: 'receipts.settled', label: 'Settled Receipts', color: '#7fff7f' },
] as const;

export type MetricId = typeof AVAILABLE_METRICS[number]['id'];
