/**
 * DatabaseService - Main thread proxy for Worker-based DuckDB
 * Phase 1 Critical #3: Non-blocking queries via Worker
 * Phase 7: Content hash indexing for caching
 */
import { BiTemporalPoint, type SeriesQueryOptions } from './types';
import type { Hash } from '../catalog/types';
import { contentStore } from './content-store';
import type { NetworkStatsSnapshot, PeerHistoryRecord, TransferLogRecord } from './db_internal';

interface QueryResultMessage {
  timestamps: Float64Array;
  values: Float64Array;
}

interface AsofResultMessage {
  timestamps: Float64Array;
  leftVals: Float64Array;
  rightVals: Float64Array;
  timing?: { acquireMs: number; openMs: number; actionMs: number; checkpointMs: number; releaseMs: number };
  queryMs?: number;
  conversionMs?: number;
}

interface StorageInfoMessage {
  info: { used: number; quota: number; percentUsed: number } | null;
}

interface ExecuteQueryMessage<T> {
  rows: T[];
}

/**
 * Content index record (Phase 7).
 * Tracks cached content hashes for DHT announcements and cleanup.
 */
export interface ContentIndex {
  hash: Hash;
  feedId?: string;
  sizeBytes: number;
  cachedAt: number; // Unix timestamp ms
  lastAccessed: number; // Unix timestamp ms
  accessCount: number;
}

/**
 * Content statistics for monitoring.
 */
export interface ContentStats {
  totalItems: number;
  totalBytes: number;
  oldestItemAge?: number; // milliseconds
  averageAccessCount: number;
}

export class DatabaseService {
  private worker: Worker;
  private closePromise: Promise<void> | null = null;
  private pending = new Map<string, {
    resolve: (value: unknown) => void;
    reject: (reason?: unknown) => void;
    type: string;
    sentAt: number;
  }>();
  private initPromise: Promise<void> | null = null;

  constructor() {
    this.worker = new Worker(new URL('../workers/db.worker.ts', import.meta.url), { type: 'module' });

    this.worker.onmessage = (e) => {
      const { id, type, error, ...data } = e.data;
      const p = this.pending.get(id);
      if (!p) return;

      this.pending.delete(id);
      if (type === 'error') {
        p.reject(new Error(error));
      } else {
        p.resolve(data);
      }
    };

    this.worker.onerror = (err) => {
      console.error('Worker error:', err);
      // Reject all pending promises so callers don't hang forever
      for (const [id, p] of this.pending) {
        p.reject(new Error('Worker error'));
      }
      this.pending.clear();
    };
  }

  private send<T>(type: string, payload: any = {}, transfer: Transferable[] = []): Promise<T> {
    if (this.closePromise) return Promise.reject(new Error('Database client is closed'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value: unknown) => resolve(value as T),
        reject,
        type,
        sentAt: performance.now(),
      });
      try {
        this.worker.postMessage({ id, type, payload }, transfer as any);
      } catch (e) {
        this.pending.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  async init(): Promise<void> {
    if (this.closePromise) throw new Error('Database client is closed');
    if (!this.initPromise) {
      this.initPromise = this.send<void>('init').catch(error => { this.initPromise = null; throw error; });
    }
    return this.initPromise;
  }

  /**
   * Requests the worker has not answered yet, oldest first, with how long each has waited. For
   * diagnosing a stalled database: an old `init` points at engine start-up or the OPFS lock.
   */
  pendingRequests(): { type: string; waitedMs: number }[] {
    const now = performance.now();
    return [...this.pending.values()]
      .map(({ type, sentAt }) => ({ type, waitedMs: Math.round(now - sentAt) }))
      .sort((a, b) => b.waitedMs - a.waitedMs);
  }

  /** Wait for DB to be ready */
  async ready(): Promise<void> {
    await this.init();
  }

  async insertPoints(points: BiTemporalPoint[], seriesId: string): Promise<void> {
    await this.ready(); // Ensure DB is initialized
    return this.send<void>('insert_points', { points, seriesId });
  }

  async ingestFile(file: File, seriesId: string): Promise<void> {
    const buffer = await file.arrayBuffer();
    return this.send<void>(
      'ingest_file',
      { fileName: file.name, seriesId, buffer },
      [buffer] // Transfer ownership of buffer to worker
    );
  }

  async querySeries(
    seriesId: string,
    options?: SeriesQueryOptions
  ): Promise<{ timestamps: Float64Array; values: Float64Array }> {
    await this.ready(); // Ensure DB is initialized
    const res = await this.send<QueryResultMessage>('query_series', { seriesId, options });
    return { timestamps: res.timestamps, values: res.values };
  }

  /**
   * Delete all points for a series.
   * Used for deterministic demo resets and to avoid duplicate series ingestion.
   */
  async clearSeries(seriesId: string): Promise<void> {
    await this.ready();
    return this.send<void>('clear_series', { seriesId });
  }

  async runAsofJoin(
    leftId: string,
    rightId: string,
    options?: SeriesQueryOptions
  ): Promise<AsofResultMessage> {
    const res = await this.send<AsofResultMessage>('asof_join', { leftId, rightId, options });
    return { timestamps: res.timestamps, leftVals: res.leftVals, rightVals: res.rightVals, timing: res.timing,
      queryMs: res.queryMs, conversionMs: res.conversionMs };
  }

  async executeQuery<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    await this.ready();
    const res = await this.send<ExecuteQueryMessage<T>>('execute_query', { sql, params });
    return res.rows;
  }

  async flush(): Promise<void> {
    return this.send<void>('flush');
  }

  async ownerInfo(): Promise<{ instance: string; storage: string; clients: number }> {
    await this.ready(); return this.send('owner_info');
  }

  close(): Promise<void> {
    this.closePromise ??= this.send<void>('detach').finally(() => {
      this.worker.terminate();
      for (const pending of this.pending.values()) pending.reject(new Error('Database client closed'));
      this.pending.clear();
    });
    return this.closePromise;
  }

  async getStorageInfo(): Promise<{ used: number; quota: number; percentUsed: number } | null> {
    const res = await this.send<StorageInfoMessage>('storage_info');
    return res.info;
  }

  async isStorageNearLimit(): Promise<boolean> {
    const info = await this.getStorageInfo();
    return info ? info.percentUsed > 80 : false;
  }

  // ---------------------------------------------------------------------------
  // Content Hash Indexing (Phase 7)
  // ---------------------------------------------------------------------------

  /**
   * Index content by hash for DHT announcements.
   *
   * @param hash - SHA-256 hash of the content
   * @param feedId - Optional associated feed ID
   * @param sizeBytes - Size of the content in bytes
   */
  async indexContent(hash: Hash, feedId: string | undefined, sizeBytes: number): Promise<void> {
    return this.send<void>('index_content', { hash, feedId, sizeBytes });
  }

  /**
   * Get content index record by hash.
   *
   * @param hash - SHA-256 hash to look up
   * @returns Content index record or null if not found
   */
  async getContentIndex(hash: Hash): Promise<ContentIndex | null> {
    const res = await this.send<{ index: ContentIndex | null }>('get_content_index', { hash });
    return res.index;
  }

  /**
   * Update content access metadata (for LRU tracking).
   *
   * @param hash - SHA-256 hash of accessed content
   */
  async updateContentAccess(hash: Hash): Promise<void> {
    return this.send<void>('update_content_access', { hash });
  }

  /**
   * Get content statistics.
   *
   * @returns Statistics about cached content
   */
  async getContentStats(): Promise<ContentStats> {
    const res = await this.send<{ stats: ContentStats }>('get_content_stats');
    return res.stats;
  }

  /**
   * Cleanup old content from index.
   *
   * @param maxAge - Maximum age in milliseconds
   * @returns Number of items removed
   */
  async cleanupOldContent(maxAge: number): Promise<number> {
    const res = await this.send<{ removed: number }>('cleanup_old_content', { maxAge });
    return res.removed;
  }

  /**
   * List all indexed content hashes.
   * Delegates to ContentStore (single source of truth for hash listing).
   * Useful for DHT announcements.
   *
   * @returns Array of all indexed hashes
   */
  async listContentHashes(): Promise<Hash[]> {
    // Delegate to ContentStore (IndexedDB) as single source of truth
    // This ensures consistency between storage and announcements
    return contentStore.listHashes();
  }

  // ---------------------------------------------------------------------------
  // Network Stats Persistence (Dashboard)
  // ---------------------------------------------------------------------------

  /**
   * Insert a network stats snapshot.
   */
  async insertNetworkStats(stats: NetworkStatsSnapshot): Promise<void> {
    await this.ready();
    return this.send<void>('insert_network_stats', { stats });
  }

  /**
   * Query network stats history.
   */
  async queryNetworkStats(fromTime: number, toTime: number, limit = 1000): Promise<NetworkStatsSnapshot[]> {
    await this.ready();
    const res = await this.send<{ stats: NetworkStatsSnapshot[] }>('query_network_stats', { fromTime, toTime, limit });
    return res.stats;
  }

  /**
   * Get latest network stats snapshot.
   */
  async getLatestNetworkStats(): Promise<NetworkStatsSnapshot | null> {
    await this.ready();
    const res = await this.send<{ stats: NetworkStatsSnapshot | null }>('get_latest_network_stats');
    return res.stats;
  }

  /**
   * Insert peer history records.
   */
  async insertPeerHistory(peers: PeerHistoryRecord[]): Promise<void> {
    await this.ready();
    return this.send<void>('insert_peer_history', { peers });
  }

  /**
   * Query peer history.
   */
  async queryPeerHistory(peerId: string, fromTime: number, toTime: number): Promise<PeerHistoryRecord[]> {
    await this.ready();
    const res = await this.send<{ history: PeerHistoryRecord[] }>('query_peer_history', { peerId, fromTime, toTime });
    return res.history;
  }

  /**
   * Insert transfer log entry.
   */
  async insertTransferLog(transfer: TransferLogRecord): Promise<void> {
    await this.ready();
    return this.send<void>('insert_transfer_log', { transfer });
  }

  /**
   * Query transfer log.
   */
  async queryTransferLog(fromTime: number, toTime: number, limit = 100): Promise<TransferLogRecord[]> {
    await this.ready();
    const res = await this.send<{ transfers: TransferLogRecord[] }>('query_transfer_log', { fromTime, toTime, limit });
    return res.transfers;
  }

  /**
   * Prune old stats data.
   */
  async pruneNetworkStats(olderThan: number): Promise<number> {
    await this.ready();
    const res = await this.send<{ pruned: number }>('prune_network_stats', { olderThan });
    return res.pruned;
  }

  /**
   * Get stats count for storage management.
   */
  async getStatsCount(): Promise<{ networkStats: number; peerHistory: number; transferLog: number }> {
    await this.ready();
    const res = await this.send<{ counts: { networkStats: number; peerHistory: number; transferLog: number } }>('get_stats_count');
    return res.counts;
  }
}

// Re-export types
export type { NetworkStatsSnapshot, PeerHistoryRecord, TransferLogRecord };
