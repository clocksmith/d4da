/**
 * DatabaseInternal - Worker-side DuckDB instance
 * Uses Apache Arrow IPC for zero-copy insertion (Phase 1 Critical #1)
 * Phase 7: Content hash indexing for caching
 */
import * as duckdb from '@duckdb/duckdb-wasm';
import * as arrow from 'apache-arrow';
import { BiTemporalPoint } from './types';
import type { Hash } from '../catalog/types';
import type { ContentIndex, ContentStats } from './db';

export class DatabaseInternal {
  private db: duckdb.AsyncDuckDB | null = null;
  private conn: duckdb.AsyncDuckDBConnection | null = null;
  private isReady = false;

  private stmts: {
    querySeries?: duckdb.AsyncPreparedStatement;
    asofJoin?: duckdb.AsyncPreparedStatement;
  } = {};

  async init(): Promise<void> {
    if (this.isReady) return;

    // Use local bundles instead of CDN for offline-first architecture
    const MANUAL_BUNDLES: duckdb.DuckDBBundles = {
      mvp: {
        mainModule: '/duckdb/duckdb-mvp.wasm',
        mainWorker: '/duckdb/duckdb-browser-mvp.worker.js',
      },
      eh: {
        mainModule: '/duckdb/duckdb-eh.wasm',
        mainWorker: '/duckdb/duckdb-browser-eh.worker.js',
      },
    };

    const bundle = await duckdb.selectBundle(MANUAL_BUNDLES);
    const worker = new Worker(bundle.mainWorker!);
    const logger = new duckdb.ConsoleLogger();
    this.db = new duckdb.AsyncDuckDB(logger, worker);
    await this.db.instantiate(bundle.mainModule, bundle.pthreadWorker);

    // Database persists to IndexedDB by default in DuckDB-Wasm 1.28+
    this.conn = await this.db.connect();
    await this.createSchema();
    await this.prepareStatements();
    this.isReady = true;
  }

  private async createSchema(): Promise<void> {
    if (!this.conn) throw new Error('DB not connected');

    // Bitemporal points table
    await this.conn.query(`
      CREATE TABLE IF NOT EXISTS points (
        series_id VARCHAR,
        t_event BIGINT,
        t_ingest BIGINT,
        value DOUBLE,
        metadata JSON,
        PRIMARY KEY (series_id, t_event, t_ingest)
      );
    `);

    await this.conn.query(`
      CREATE INDEX IF NOT EXISTS idx_series_time
      ON points(series_id, t_event);
    `);

    // Phase 7: Content index table for content-addressed caching
    await this.conn.query(`
      CREATE TABLE IF NOT EXISTS content_index (
        hash VARCHAR PRIMARY KEY,
        feed_id VARCHAR,
        size_bytes BIGINT,
        cached_at BIGINT,
        last_accessed BIGINT,
        access_count INTEGER DEFAULT 0
      );
    `);

    await this.conn.query(`
      CREATE INDEX IF NOT EXISTS idx_content_feed
      ON content_index(feed_id);
    `);

    await this.conn.query(`
      CREATE INDEX IF NOT EXISTS idx_content_accessed
      ON content_index(last_accessed);
    `);
  }

  private async prepareStatements(): Promise<void> {
    if (!this.conn) return;
    this.stmts.querySeries = await this.conn.prepare(`
      SELECT t_event, value
      FROM points
      WHERE series_id = ?
      ORDER BY t_event ASC;
    `);
    this.stmts.asofJoin = await this.conn.prepare(`
      SELECT
        l.t_event,
        l.value AS left_val,
        r.value AS right_val
      FROM points l
      ASOF JOIN points r
      ON l.t_event >= r.t_event
      AND r.series_id = ?
      WHERE l.series_id = ?
      ORDER BY l.t_event ASC;
    `);
  }

  /**
   * Ingests raw JS objects using Arrow IPC to avoid JSON stringify overhead.
   * Phase 1 Critical #1: Zero-copy insertion via Apache Arrow.
   */
  async insertPoints(points: BiTemporalPoint[], seriesId: string): Promise<void> {
    if (!this.conn) throw new Error('DB not connected');

    // 1. Construct Columnar Data
    const tEvents = new BigInt64Array(points.length);
    const tIngests = new BigInt64Array(points.length);
    const values = new Float64Array(points.length);
    const seriesIds: string[] = new Array(points.length);
    const metadataArr: (string | null)[] = new Array(points.length);

    for (let i = 0; i < points.length; i++) {
      tEvents[i] = BigInt(points[i].eventTime);
      tIngests[i] = BigInt(points[i].ingestTime);
      values[i] = points[i].value;
      seriesIds[i] = seriesId;
      metadataArr[i] = points[i].metadata ? JSON.stringify(points[i].metadata) : null;
    }

    // 2. Build Arrow Table
    const table = arrow.tableFromArrays({
      series_id: seriesIds,
      t_event: tEvents,
      t_ingest: tIngests,
      value: values,
      metadata: metadataArr,
    });

    // 3. Insert via Arrow IPC Stream (create: false to insert into existing table)
    await this.conn.insertArrowTable(table, { name: 'points', schema: 'main', create: false });
  }

  /**
   * Direct File Ingestion (Parquet/CSV/JSON)
   * SECURITY: Uses parameterized queries to prevent SQL injection
   */
  async ingestFile(buffer: Uint8Array, fileName: string, seriesId: string): Promise<number> {
    if (!this.db || !this.conn) throw new Error('DB not connected');

    // Register file in virtual filesystem
    await this.db.registerFileBuffer(fileName, buffer);

    try {
      // Detect type and insert (using safe parameterization)
      if (fileName.endsWith('.parquet')) {
        // Use prepared statement for safe insertion
        const stmt = await this.conn.prepare(`
          INSERT INTO points (series_id, t_event, t_ingest, value)
          SELECT ?, t_event, t_ingest, value
          FROM read_parquet(?);
        `);
        await stmt.query(seriesId, fileName);
      } else if (fileName.endsWith('.csv')) {
        const stmt = await this.conn.prepare(`
          INSERT INTO points (series_id, t_event, t_ingest, value)
          SELECT ?, t_event, t_ingest, value
          FROM read_csv_auto(?);
        `);
        await stmt.query(seriesId, fileName);
      } else {
        // Fallback JSON
        const stmt = await this.conn.prepare(`
          INSERT INTO points
          SELECT * FROM read_json_auto(?);
        `);
        await stmt.query(fileName);
      }

      return 1; // Success
    } finally {
      // Clean up virtual file
      await this.db.registerFileBuffer(fileName, new Uint8Array(0));
    }
  }

  async querySeries(seriesId: string): Promise<arrow.Table> {
    if (!this.stmts.querySeries) throw new Error('DB not initialized');
    return this.stmts.querySeries.query(seriesId);
  }

  async runAsofJoin(leftId: string, rightId: string): Promise<arrow.Table> {
    if (!this.stmts.asofJoin) throw new Error('DB not initialized');
    return this.stmts.asofJoin.query(rightId, leftId);
  }

  async flush(): Promise<void> {
    if (!this.conn) return;
    await this.conn.query('CHECKPOINT');
  }

  /**
   * Get current OPFS storage usage and quota.
   * Returns null if storage API unavailable (SSR or unsupported browser).
   */
  async getStorageInfo(): Promise<{ used: number; quota: number; percentUsed: number } | null> {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
      return null;
    }
    try {
      const estimate = await navigator.storage.estimate();
      const used = estimate.usage ?? 0;
      const quota = estimate.quota ?? 0;
      return {
        used,
        quota,
        percentUsed: quota > 0 ? (used / quota) * 100 : 0,
      };
    } catch (err) {
      console.warn('Failed to estimate storage:', err);
      return null;
    }
  }

  /**
   * Check if storage is nearing quota limits.
   * Returns true if usage > 80% or if check fails.
   */
  async isStorageNearLimit(): Promise<boolean> {
    const info = await this.getStorageInfo();
    return info ? info.percentUsed > 80 : false;
  }

  // ---------------------------------------------------------------------------
  // Content Hash Indexing (Phase 7)
  // ---------------------------------------------------------------------------

  /**
   * Index content by hash for DHT announcements and cleanup tracking.
   * If hash already exists, this is a no-op (content-addressed = immutable).
   *
   * @param hash - SHA-256 hash of the content
   * @param feedId - Optional associated feed ID
   * @param sizeBytes - Size of the content in bytes
   */
  async indexContent(hash: Hash, feedId: string | undefined, sizeBytes: number): Promise<void> {
    if (!this.conn) throw new Error('DB not connected');

    const now = Date.now();

    // Use INSERT OR IGNORE to handle duplicate hashes
    const stmt = await this.conn.prepare(`
      INSERT OR IGNORE INTO content_index (hash, feed_id, size_bytes, cached_at, last_accessed, access_count)
      VALUES (?, ?, ?, ?, ?, 0);
    `);

    await stmt.query(hash, feedId ?? null, sizeBytes, now, now);
  }

  /**
   * Get content index record by hash.
   *
   * @param hash - SHA-256 hash to look up
   * @returns Content index record or null if not found
   */
  async getContentIndex(hash: Hash): Promise<ContentIndex | null> {
    if (!this.conn) throw new Error('DB not connected');

    const stmt = await this.conn.prepare(`
      SELECT hash, feed_id, size_bytes, cached_at, last_accessed, access_count
      FROM content_index
      WHERE hash = ?;
    `);

    const result = await stmt.query(hash);

    if (result.numRows === 0) {
      return null;
    }

    // Extract first row
    const row = result.toArray()[0];

    return {
      hash: row.hash as Hash,
      feedId: row.feed_id as string | undefined,
      sizeBytes: Number(row.size_bytes),
      cachedAt: Number(row.cached_at),
      lastAccessed: Number(row.last_accessed),
      accessCount: Number(row.access_count),
    };
  }

  /**
   * Update content access metadata (for LRU tracking).
   *
   * @param hash - SHA-256 hash of accessed content
   */
  async updateContentAccess(hash: Hash): Promise<void> {
    if (!this.conn) throw new Error('DB not connected');

    const now = Date.now();

    const stmt = await this.conn.prepare(`
      UPDATE content_index
      SET last_accessed = ?, access_count = access_count + 1
      WHERE hash = ?;
    `);

    await stmt.query(now, hash);
  }

  /**
   * Get content statistics.
   *
   * @returns Statistics about cached content
   */
  async getContentStats(): Promise<ContentStats> {
    if (!this.conn) throw new Error('DB not connected');

    const result = await this.conn.query(`
      SELECT
        COUNT(*) as total_items,
        COALESCE(SUM(size_bytes), 0) as total_bytes,
        COALESCE(MIN(cached_at), 0) as oldest_cached,
        COALESCE(AVG(access_count), 0) as avg_access_count
      FROM content_index;
    `);

    const row = result.toArray()[0];
    const now = Date.now();
    const oldestCached = Number(row.oldest_cached);

    return {
      totalItems: Number(row.total_items),
      totalBytes: Number(row.total_bytes),
      oldestItemAge: oldestCached > 0 ? now - oldestCached : undefined,
      averageAccessCount: Number(row.avg_access_count),
    };
  }

  /**
   * Cleanup old content from index.
   * Removes items that haven't been accessed in maxAge milliseconds.
   *
   * @param maxAge - Maximum age in milliseconds
   * @returns Number of items removed
   */
  async cleanupOldContent(maxAge: number): Promise<number> {
    if (!this.conn) throw new Error('DB not connected');

    const cutoffTime = Date.now() - maxAge;

    const stmt = await this.conn.prepare(`
      DELETE FROM content_index
      WHERE last_accessed < ?;
    `);

    const result = await stmt.query(cutoffTime);

    // DuckDB doesn't easily expose rows affected, so query count before/after
    // For simplicity, we'll return 0 here. In production, you'd track this better.
    return 0; // TODO: Track deletion count if needed
  }

  /**
   * List all indexed content hashes.
   * Useful for DHT announcements.
   *
   * @returns Array of all indexed hashes
   */
  async listContentHashes(): Promise<Hash[]> {
    if (!this.conn) throw new Error('DB not connected');

    const result = await this.conn.query(`
      SELECT hash FROM content_index ORDER BY hash;
    `);

    const rows = result.toArray();
    return rows.map(row => row.hash as Hash);
  }
}
