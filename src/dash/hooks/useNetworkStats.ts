/**
 * useNetworkStats - Hook for polling P2P network statistics
 *
 * Provides real-time network stats from the NetworkManager with configurable
 * polling interval. Stats include peer info, DHT state, transfer metrics, etc.
 */

import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import type { NetworkState } from '../../network/manager';

// =============================================================================
// Types
// =============================================================================

export interface DHTStats {
  nodeId: string;
  bootstrapped: boolean;
  routingTableSize: number;
  bucketCount: number;
  contentHashes: number;
  totalProviders: number;
  kvStoreSize: number;
}

export interface DiscoveryStats {
  totalPeers: number;
  activePeers: number;
  connectedPeers: number;
  avgReputation: number;
}

export interface TransferStats {
  totalRequests: number;
  successfulTransfers: number;
  failedTransfers: number;
  totalBytesReceived: number;
  successRate: number;
}

export interface MeshStats {
  directPeers: number;
  knownPeers: number;
  messagesRelayed: number;
  isBootstrapped: boolean;
}

export interface ReceiptStats {
  total: number;
  settled: number;
  unsettled: number;
  totalSizeBytes: number;
}

export interface StorageStats {
  totalItems: number;
  totalBytes: number;
  cacheHitRate?: number;
}

export interface NetworkStats {
  state: NetworkState;
  peerId: string | null;
  dht?: DHTStats;
  discovery?: DiscoveryStats;
  transfer?: TransferStats;
  mesh?: MeshStats;
  receipts?: ReceiptStats;
  storage?: StorageStats;
  servedContent: number;
  timestamp: number;
}

export interface UseNetworkStatsResult {
  stats: NetworkStats | null;
  isLoading: boolean;
  error: Error | null;
  refresh: () => void;
}

// =============================================================================
// Global network instance access
// =============================================================================

// These will be populated by the main app when network is initialized
declare global {
  interface Window {
    __D4DA_NETWORK__?: {
      getStats: () => {
        state: NetworkState;
        peerId: string | null;
        dht?: DHTStats;
        discovery?: DiscoveryStats;
        transfer?: TransferStats;
        servedContent: number;
      };
      getMeshStats?: () => MeshStats;
      getReceiptStats?: () => ReceiptStats | Promise<ReceiptStats>;
      getStorageStats?: () => Promise<StorageStats>;
      getPeers?: () => Array<{
        id: string;
        address: string;
        state: string;
        reputation: number;
        transferCount: number;
        lastSeen: number;
        rtt?: number;
      }>;
    };
  }
}

// =============================================================================
// Hook Implementation
// =============================================================================

type NetworkSource = NonNullable<Window['__D4DA_NETWORK__']>;

/**
 * Reads one complete stats sample. The base counters are read after the slow
 * storage and receipt reads so they are as recent as the timestamp claims.
 */
export async function readNetworkStats(network: NetworkSource): Promise<NetworkStats> {
  const [receipts, storage] = await Promise.all([
    network.getReceiptStats?.(),
    network.getStorageStats?.(),
  ]);
  return {
    ...network.getStats(),
    mesh: network.getMeshStats?.(),
    receipts,
    storage,
    timestamp: Date.now(),
  };
}

export function useNetworkStats(pollInterval: number = 2000): UseNetworkStatsResult {
  const [stats, setStats] = useState<NetworkStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);

  const fetchStats = useCallback(async () => {
    try {
      const network = window.__D4DA_NETWORK__;

      if (!network) {
        // Network not initialized yet - return disconnected state
        setStats({
          state: 'disconnected',
          peerId: null,
          servedContent: 0,
          timestamp: Date.now(),
        });
        setIsLoading(false);
        return;
      }

      // A storage scan can outlast the poll interval. Starting another on top of it let an older
      // reading land after a newer one, so a tick is skipped while one is still running.
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      let next: NetworkStats;
      try {
        next = await readNetworkStats(network);
      } finally {
        inFlightRef.current = false;
      }

      if (mountedRef.current) {
        setStats(next);
        setError(null);
        setIsLoading(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err : new Error(String(err)));
        setIsLoading(false);
      }
    }
  }, []);

  const refresh = useCallback(() => {
    setIsLoading(true);
    fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    mountedRef.current = true;

    // Initial fetch
    fetchStats();

    // Set up polling
    const intervalId = setInterval(fetchStats, pollInterval);

    return () => {
      mountedRef.current = false;
      clearInterval(intervalId);
    };
  }, [fetchStats, pollInterval]);

  return { stats, isLoading, error, refresh };
}
