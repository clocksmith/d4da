/**
 * Stats Collector Service
 *
 * Periodically samples network stats and persists them to DuckDB
 * for historical analysis and visualization.
 */

import { DatabaseService, type NetworkStatsSnapshot, type PeerHistoryRecord, type TransferLogRecord } from '../../lib/db';

export interface StatsCollectorConfig {
  /** Sampling interval in milliseconds (default: 30000 = 30s) */
  samplingInterval: number;
  /** Whether to collect peer history (default: true) */
  collectPeerHistory: boolean;
  /** Maximum age for auto-pruning in milliseconds (default: 7 days) */
  maxAge: number;
  /** Auto-prune interval in milliseconds (default: 1 hour) */
  pruneInterval: number;
}

const DEFAULT_CONFIG: StatsCollectorConfig = {
  samplingInterval: 30000, // 30 seconds
  collectPeerHistory: true,
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  pruneInterval: 60 * 60 * 1000, // 1 hour
};

export type NetworkStatsProvider = () => {
  peers: { total: number; active: number; connected: number };
  dht: { routingSize: number; contentHashes: number; providers: number };
  mesh: { direct: number; known: number; relayed: number };
  transfer: { requests: number; success: number; failed: number; bytes: number };
  storage: { items: number; bytes: number };
  receipts: { total: number; settled: number };
};

export type PeerListProvider = () => Array<{
  peerId: string;
  state: string;
  reputation: number;
  transferCount: number;
  rttMs?: number;
}>;

/**
 * Collects and persists network statistics over time.
 */
export class StatsCollector {
  private config: StatsCollectorConfig;
  private db: DatabaseService;
  private getStats: NetworkStatsProvider;
  private getPeers: PeerListProvider;

  private samplingTimer?: ReturnType<typeof setInterval>;
  private pruneTimer?: ReturnType<typeof setInterval>;
  private isRunning = false;

  constructor(
    db: DatabaseService,
    getStats: NetworkStatsProvider,
    getPeers: PeerListProvider,
    config: Partial<StatsCollectorConfig> = {}
  ) {
    this.db = db;
    this.getStats = getStats;
    this.getPeers = getPeers;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Start collecting stats.
   */
  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    // Initial sample
    this.sample().catch(console.error);

    // Set up periodic sampling
    this.samplingTimer = setInterval(() => {
      this.sample().catch(console.error);
    }, this.config.samplingInterval);

    // Set up periodic pruning
    this.pruneTimer = setInterval(() => {
      this.prune().catch(console.error);
    }, this.config.pruneInterval);

    console.log('[StatsCollector] Started with interval:', this.config.samplingInterval, 'ms');
  }

  /**
   * Stop collecting stats.
   */
  stop(): void {
    if (!this.isRunning) return;
    this.isRunning = false;

    if (this.samplingTimer) {
      clearInterval(this.samplingTimer);
      this.samplingTimer = undefined;
    }

    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = undefined;
    }

    console.log('[StatsCollector] Stopped');
  }

  /**
   * Take a single sample and persist it.
   */
  async sample(): Promise<void> {
    const timestamp = Date.now();

    try {
      // Get current stats
      const stats = this.getStats();

      // Build snapshot
      const snapshot: NetworkStatsSnapshot = {
        timestamp,
        ...stats,
      };

      // Insert network stats
      await this.db.insertNetworkStats(snapshot);

      // Collect peer history if enabled
      if (this.config.collectPeerHistory) {
        const peers = this.getPeers();
        const peerRecords: PeerHistoryRecord[] = peers.map(p => ({
          timestamp,
          peerId: p.peerId,
          state: p.state,
          reputation: p.reputation,
          transferCount: p.transferCount,
          rttMs: p.rttMs,
        }));

        if (peerRecords.length > 0) {
          await this.db.insertPeerHistory(peerRecords);
        }
      }
    } catch (error) {
      console.error('[StatsCollector] Sample error:', error);
    }
  }

  /**
   * Log a transfer for the transfer log.
   */
  async logTransfer(transfer: Omit<TransferLogRecord, 'id'>): Promise<void> {
    const record: TransferLogRecord = {
      ...transfer,
      id: crypto.randomUUID(),
    };

    await this.db.insertTransferLog(record);
  }

  /**
   * Prune old data.
   */
  async prune(): Promise<void> {
    const cutoff = Date.now() - this.config.maxAge;
    await this.db.pruneNetworkStats(cutoff);
    console.log('[StatsCollector] Pruned data older than:', new Date(cutoff).toISOString());
  }

  /**
   * Get current running status.
   */
  isActive(): boolean {
    return this.isRunning;
  }

  /**
   * Update configuration.
   */
  updateConfig(config: Partial<StatsCollectorConfig>): void {
    const wasRunning = this.isRunning;

    if (wasRunning) {
      this.stop();
    }

    this.config = { ...this.config, ...config };

    if (wasRunning) {
      this.start();
    }
  }

  /**
   * Get current configuration.
   */
  getConfig(): StatsCollectorConfig {
    return { ...this.config };
  }
}

// Singleton instance (will be initialized when network manager is ready)
let collectorInstance: StatsCollector | null = null;

export function getStatsCollector(): StatsCollector | null {
  return collectorInstance;
}

export function initStatsCollector(
  db: DatabaseService,
  getStats: NetworkStatsProvider,
  getPeers: PeerListProvider,
  config?: Partial<StatsCollectorConfig>
): StatsCollector {
  if (collectorInstance) {
    collectorInstance.stop();
  }
  collectorInstance = new StatsCollector(db, getStats, getPeers, config);
  return collectorInstance;
}
