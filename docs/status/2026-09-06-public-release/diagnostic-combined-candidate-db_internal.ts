/**
 * DatabaseInternal - Worker-side DuckDB instance
 * Uses Apache Arrow IPC for zero-copy insertion (Phase 1 Critical #1)
 * Phase 7: Content hash indexing for caching
 */
import * as duckdb from '@duckdb/duckdb-wasm';
import * as arrow from 'apache-arrow';
import { extractFloat64Column } from './bridge';
import { BiTemporalPoint, type SeriesQueryOptions } from './types';
import type { Hash } from '../catalog/types';
import type { ContentIndex, ContentStats } from './db';

const EMPTY_BYTES = new Uint8Array(0);

/**
 * Build an Arrow `Utf8` vector directly from string data, without a Builder.
 *
 * apache-arrow's `tableFromArrays`/`vectorFromArray` route plain-array columns
 * through a Builder that compiles its null check with `new Function`
 * (apache-arrow `builder/valid.ts`). That violates the app's Content-Security
 * -Policy (`script-src` has `wasm-unsafe-eval` but not `unsafe-eval`) and throws
 * inside the DB worker. Typed-array columns already bypass the Builder via
 * `makeVector`; this constructs the Arrow buffers directly so string columns do
 * the same — no eval, CSP-safe, and null-preserving.
 */
function utf8Vector(values: readonly (string | null)[]): arrow.Vector<arrow.Utf8> {
  const length = values.length;
  const valueOffsets = new Int32Array(length + 1);
  const encoder = new TextEncoder();
  const encoded: Uint8Array[] = new Array(length);
  const nullBitmap = new Uint8Array(((length + 63) >> 6) << 3); // 64-bit aligned, zero-filled
  let nullCount = 0;
  let byteLength = 0;

  for (let i = 0; i < length; i++) {
    const value = values[i];
    if (value == null) {
      nullCount++;
      encoded[i] = EMPTY_BYTES;
    } else {
      nullBitmap[i >> 3] |= 1 << (i & 7); // mark valid (Arrow validity bitmap is LSB-first)
      const bytes = encoder.encode(value);
      encoded[i] = bytes;
      byteLength += bytes.length;
    }
    valueOffsets[i + 1] = byteLength;
  }

  const data = new Uint8Array(byteLength);
  for (let i = 0, p = 0; i < length; i++) {
    const bytes = encoded[i];
    if (bytes.length > 0) {
      data.set(bytes, p);
      p += bytes.length;
    }
  }

  return arrow.makeVector(
    arrow.makeData({
      type: new arrow.Utf8(),
      length,
      nullCount,
      nullBitmap: nullCount > 0 ? nullBitmap : undefined,
      valueOffsets,
      data,
    })
  );
}

export class DatabaseInternal {
  private db: duckdb.AsyncDuckDB | null = null;
  private conn: duckdb.AsyncDuckDBConnection | null = null;
  private isReady = false;
  private schemaReady = false;

  lastRequestTiming = { acquireMs: 0, openMs: 0, actionMs: 0, checkpointMs: 0, releaseMs: 0 };

  async init(): Promise<void> {
    if (this.isReady) return;
    if (!navigator.storage?.getDirectory || !navigator.locks) throw new Error('Persistent DuckDB requires OPFS and Web Locks on this host');
    try {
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
    const logger = new duckdb.VoidLogger(); // Suppress DuckDB internal logging
    this.db = new duckdb.AsyncDuckDB(logger, worker);
    await this.db.instantiate(bundle.mainModule, bundle.pthreadWorker);

    this.isReady = true;
    } catch (error) {
      await this.close();
      throw error;
    }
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
        source_release BIGINT,
        retracted BOOLEAN DEFAULT FALSE,
        PRIMARY KEY (series_id, t_event, t_ingest)
      );
    `);

    // Existing databases retain their original points; unknown release dates
    // remain NULL and cannot qualify for source-vintage replay.
    await this.conn.query('ALTER TABLE points ADD COLUMN IF NOT EXISTS source_release BIGINT');
    await this.conn.query('ALTER TABLE points ADD COLUMN IF NOT EXISTS retracted BOOLEAN DEFAULT FALSE');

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

    // Network stats tables for dashboard persistence
    const columns = (await this.conn.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'network_stats' AND table_schema = 'main'"))
      .toArray().map(row => row.column_name);
    const migrateStats = columns.length > 0 && !columns.includes('producer_id');
    await this.conn.query('BEGIN TRANSACTION');
    try {
    if (migrateStats) {
      await this.conn.query('DROP INDEX IF EXISTS idx_network_stats_time');
      await this.conn.query('ALTER TABLE network_stats RENAME TO network_stats_previous');
    }
    await this.conn.query(`
      CREATE TABLE IF NOT EXISTS network_stats (
        timestamp BIGINT,
        producer_id VARCHAR,
        peers_total INTEGER,
        peers_active INTEGER,
        peers_connected INTEGER,
        dht_routing_size INTEGER,
        dht_content_hashes INTEGER,
        dht_providers INTEGER,
        mesh_direct INTEGER,
        mesh_known INTEGER,
        mesh_relayed INTEGER,
        transfer_requests INTEGER,
        transfer_success INTEGER,
        transfer_failed INTEGER,
        transfer_bytes BIGINT,
        storage_items INTEGER,
        storage_bytes BIGINT,
        receipts_total INTEGER,
        receipts_settled INTEGER,
        PRIMARY KEY (timestamp, producer_id)
      );
    `);

    if (migrateStats) {
      await this.conn.query("INSERT INTO network_stats SELECT timestamp, 'legacy', * EXCLUDE(timestamp) FROM network_stats_previous");
      await this.conn.query('DROP TABLE network_stats_previous');
    }
    await this.conn.query('COMMIT');
    } catch (error) { await this.conn.query('ROLLBACK'); throw error; }

    await this.conn.query(`
      CREATE INDEX IF NOT EXISTS idx_network_stats_time
      ON network_stats(timestamp);
    `);

    await this.conn.query(`
      CREATE TABLE IF NOT EXISTS peer_history (
        timestamp BIGINT,
        peer_id VARCHAR,
        state VARCHAR,
        reputation INTEGER,
        transfer_count INTEGER,
        rtt_ms INTEGER,
        PRIMARY KEY (timestamp, peer_id)
      );
    `);

    await this.conn.query(`
      CREATE INDEX IF NOT EXISTS idx_peer_history_time
      ON peer_history(timestamp);
    `);

    await this.conn.query(`
      CREATE INDEX IF NOT EXISTS idx_peer_history_peer
      ON peer_history(peer_id);
    `);

    await this.conn.query(`
      CREATE TABLE IF NOT EXISTS transfer_log (
        id VARCHAR PRIMARY KEY,
        timestamp BIGINT,
        content_hash VARCHAR,
        from_peer VARCHAR,
        to_peer VARCHAR,
        size_bytes INTEGER,
        duration_ms INTEGER,
        success BOOLEAN,
        receipt_id VARCHAR
      );
    `);

    await this.conn.query(`
      CREATE INDEX IF NOT EXISTS idx_transfer_log_time
      ON transfer_log(timestamp);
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
    const releases = new BigInt64Array(points.length);
    const releaseValidity = new Uint8Array(Math.ceil(points.length / 8));
    const retracted = new Uint8Array(Math.ceil(points.length / 8));
    let unknownReleases = 0;

    for (let i = 0; i < points.length; i++) {
      tEvents[i] = BigInt(points[i].eventTime);
      tIngests[i] = BigInt(points[i].ingestTime);
      values[i] = points[i].value;
      seriesIds[i] = seriesId;
      metadataArr[i] = points[i].metadata ? JSON.stringify(points[i].metadata) : null;
      const release = points[i].sourceReleaseTime;
      if (release == null) {
        unknownReleases++;
      } else {
        if (!Number.isSafeInteger(release)) throw new Error('Invalid source release time');
        releases[i] = BigInt(release);
        releaseValidity[i >> 3] |= 1 << (i & 7);
      }
      if (points[i].retracted) retracted[i >> 3] |= 1 << (i & 7);
    }

    // 2. Build Arrow Table. String columns are pre-built as Utf8 vectors so
    // apache-arrow does not compile a null check with `new Function` (blocked by
    // the app CSP inside the worker); typed-array columns already skip that path.
    const table = new arrow.Table({
      series_id: utf8Vector(seriesIds),
      t_event: arrow.makeVector(tEvents),
      t_ingest: arrow.makeVector(tIngests),
      value: arrow.makeVector(values),
      metadata: utf8Vector(metadataArr),
      source_release: arrow.makeVector(arrow.makeData({
        type: new arrow.Int64(), data: releases, length: points.length,
        nullCount: unknownReleases, nullBitmap: releaseValidity,
      })),
      retracted: arrow.makeVector(arrow.makeData({
        type: new arrow.Bool(), data: retracted, length: points.length, nullCount: 0,
      })),
    });

    // All columns enter in one Arrow insertion, including validity bits. No
    // shared staging table or per-row updates can interleave concurrent writes.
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
        try { await stmt.query(seriesId, fileName); } finally { await stmt.close(); }
      } else if (fileName.endsWith('.csv')) {
        const stmt = await this.conn.prepare(`
          INSERT INTO points (series_id, t_event, t_ingest, value)
          SELECT ?, t_event, t_ingest, value
          FROM read_csv_auto(?);
        `);
        try { await stmt.query(seriesId, fileName); } finally { await stmt.close(); }
      } else {
        // Fallback JSON
        const stmt = await this.conn.prepare(`
          INSERT INTO points (series_id, t_event, t_ingest, value)
          SELECT ?, t_event, t_ingest, value FROM read_json_auto(?);
        `);
        try { await stmt.query(seriesId, fileName); } finally { await stmt.close(); }
      }

      return 1; // Success
    } finally {
      // Clean up virtual file
      await this.db.registerFileBuffer(fileName, new Uint8Array(0));
    }
  }

  async querySeries(
    seriesId: string,
    options?: SeriesQueryOptions
  ): Promise<arrow.Table> {
    if (!this.conn) throw new Error('DB not connected');

    // Build dynamic query with optional filters
    const clock = options?.cutoffMode === 'source-vintage' ? 'source_release' : 't_ingest';
    let sql = `WITH eligible AS (SELECT *, ROW_NUMBER() OVER
      (PARTITION BY t_event ORDER BY ${clock} DESC, t_ingest DESC) AS revision_rank
      FROM points WHERE series_id = ?`;
    const params: (string | number)[] = [seriesId];

    if (options?.cutoffMode === 'source-vintage') sql += ' AND source_release IS NOT NULL';
    if (options?.knowledgeCutoff !== undefined) {
      if (!Number.isSafeInteger(options.knowledgeCutoff)) throw new Error('Invalid knowledge cutoff');
      sql += ` AND ${clock} <= ?`;
      params.push(options.knowledgeCutoff);
    }

    if (options?.start !== undefined) {
      sql += ` AND t_event >= ?`;
      params.push(options.start);
    }

    if (options?.end !== undefined) {
      sql += ` AND t_event <= ?`;
      params.push(options.end);
    }

    sql += `) SELECT t_event, value FROM eligible
      WHERE revision_rank = 1 AND NOT COALESCE(retracted, FALSE) ORDER BY t_event ASC`;

    if (options?.limit !== undefined) {
      sql += ` LIMIT ?`;
      params.push(options.limit);
    }

    const stmt = await this.conn.prepare(sql);
    try {
      return await stmt.query(...params);
    } finally {
      await stmt.close();
    }
  }

  async clearSeries(seriesId: string): Promise<void> {
    await this.executeQuery('DELETE FROM points WHERE series_id = ?', [seriesId]);
  }

  async runAsofJoin(leftId: string, rightId: string, options?: SeriesQueryOptions): Promise<arrow.Table> {
    if (!this.conn) throw new Error('DB not initialized');
    const clock = options?.cutoffMode === 'source-vintage' ? 'source_release' : 't_ingest';
    const cutoff = options?.knowledgeCutoff;
    if (cutoff !== undefined && !Number.isSafeInteger(cutoff)) throw new Error('Invalid knowledge cutoff');
    for (const bound of [options?.start, options?.end]) if (bound !== undefined && !Number.isSafeInteger(bound)) throw new Error('Invalid event-time bound');
    if (options?.limit !== undefined && (!Number.isSafeInteger(options.limit) || options.limit < 0)) throw new Error('Invalid row limit');
    // With one acquisition instant per series, the existing (series,event,ingest)
    // primary key proves that no event has multiple revisions. No extra cache or
    // projection is needed, and arbitrary SQL writes cannot stale this proof.
    const clocks = await this.executeQuery(`SELECT MIN(t_ingest) AS first_ingest, MAX(t_ingest) AS last_ingest
      FROM points WHERE series_id IN (?, ?) GROUP BY series_id`, [leftId, rightId]);
    const singleRevision = clocks.toArray().every(row => row.first_ingest === row.last_ingest);
    const revisionKey = clock === 't_ingest' ? 't_ingest' : 'struct_pack(clock := source_release, ingest := t_ingest)';
    // Fold revisions per side, avoiding a repeated string key and a two-field
    // comparison when the acquisition clock is already the unique revision key.
    const revision = 'struct_pack(value := value, retracted := COALESCE(retracted, FALSE))';
    const selected = `SELECT t_event,
        ${singleRevision ? 'value, COALESCE(retracted, FALSE) AS retracted' : `arg_max(${revision}, ${revisionKey}) AS revision`} FROM points
      WHERE series_id = ?
      ${options?.cutoffMode === 'source-vintage' ? 'AND source_release IS NOT NULL' : ''}
      ${cutoff !== undefined ? `AND ${clock} <= ?` : ''}
      ${singleRevision ? '' : 'GROUP BY t_event'}`;
    const read = async (id: string, left: boolean) => {
      let sql = `SELECT t_event, ${singleRevision ? 'value' : 'revision.value'} AS value FROM (${selected}) WHERE NOT ${singleRevision ? 'retracted' : 'revision.retracted'}`;
      const params: (string | number)[] = [id];
      if (cutoff !== undefined) params.push(cutoff);
      // Bounds constrain output events, not the right-side predecessor needed
      // at the beginning of that window.
      if (left && options?.start !== undefined) { sql += ' AND t_event >= ?'; params.push(options.start); }
      if (left && options?.end !== undefined) { sql += ' AND t_event <= ?'; params.push(options.end); }
      sql += ' ORDER BY t_event';
      if (left && options?.limit !== undefined) { sql += ' LIMIT ?'; params.push(options.limit); }
      return this.executeQuery(sql, params);
    };
    let left: arrow.Table, right: arrow.Table;
    if (singleRevision && leftId !== rightId && options?.limit === undefined) {
      // Resolve both sides with one ordered scan; left-only bounds still retain
      // the right predecessor outside the requested output window.
      let sql = 'SELECT t_event, value, series_id = ? AS is_left FROM points WHERE series_id IN (?, ?) AND NOT COALESCE(retracted, FALSE)';
      const params: (string | number)[] = [leftId, leftId, rightId];
      if (options?.cutoffMode === 'source-vintage') sql += ' AND source_release IS NOT NULL';
      if (cutoff !== undefined) { sql += ' AND ' + clock + ' <= ?'; params.push(cutoff); }
      if (options?.start !== undefined) { sql += ' AND (series_id <> ? OR t_event >= ?)'; params.push(leftId, options.start); }
      if (options?.end !== undefined) { sql += ' AND (series_id <> ? OR t_event <= ?)'; params.push(leftId, options.end); }
      sql += ' ORDER BY is_left DESC, t_event';
      const both = await this.executeQuery(sql, params), sides = both.getChild('is_left')!;
      let lo = 0, hi = both.numRows;
      while (lo < hi) { const mid = (lo + hi) >>> 1; if (sides.get(mid)) lo = mid + 1; else hi = mid; }
      left = both.slice(0, lo); right = both.slice(lo);
    } else { left = await read(leftId, true); right = await read(rightId, false); }
    const leftTime = left.getChild('t_event')!, rightTime = right.getChild('t_event')!;
    const leftTimes = leftTime.toArray(), rightTimes = rightTime.toArray();
    if (!(leftTimes instanceof BigInt64Array) || !(rightTimes instanceof BigInt64Array)) throw new Error('ASOF requires signed 64-bit event times');
    const rightValues = extractFloat64Column(right, 'value');
    const aligned = new Float64Array(left.numRows);
    // Both revision-resolved inputs come from DuckDB under the same database
    // ownership lock. A linear ordered merge avoids the SQL ASOF operator's
    // additional sorting/materialization while preserving exact integer times.
    let cursor = -1;
    for (let i = 0; i < leftTimes.length; i++) {
      while (cursor + 1 < rightTimes.length && rightTimes[cursor + 1] <= leftTimes[i]) cursor++;
      aligned[i] = cursor < 0 ? NaN : rightValues[cursor];
    }
    return new arrow.Table({ t_event: leftTime, left_val: left.getChild('value')!, right_val: arrow.makeVector(aligned) });
  }

  async executeQuery(sql: string, params: unknown[] = []): Promise<arrow.Table> {
    if (!this.conn) throw new Error('DB not connected');

    const stmt = await this.conn.prepare(sql);
    try {
      return await stmt.query(...params);
    } finally {
      await stmt.close();
    }
  }

  async flush(): Promise<void> {
    if (!this.conn) return;
    await this.conn.query('CHECKPOINT');
    await this.db?.flushFiles();
  }

  /** Each RPC sees current durable state. The database and WAL have one owner until both handles close. */
  async withDatabase<T>(action: () => Promise<T>): Promise<T> {
    const start = performance.now();
    await this.init();
    return await navigator.locks.request('d4da-explorer-opfs-v1', async () => {
      if (!this.db) throw new Error('Database engine is closed');
      let phase = performance.now();
      this.lastRequestTiming = { acquireMs: phase - start, openMs: 0, actionMs: 0, checkpointMs: 0, releaseMs: 0 };
      try {
        const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('d4da', { create: true });
        // Explicitly register the empty WAL too. The installed DuckDB implicit
        // OPFS preparation leaves an unused empty-WAL handle outside dropFiles.
        for (const name of ['explorer.duckdb', 'explorer.duckdb.wal']) {
          const file = await directory.getFileHandle(name, { create: true });
          await this.db.registerFileHandle('opfs://d4da/' + name, file, duckdb.DuckDBDataProtocol.BROWSER_FSACCESS, true);
        }
        await this.db.open({ path: 'opfs://d4da/explorer.duckdb', accessMode: duckdb.DuckDBAccessMode.READ_WRITE });
        this.conn = await this.db.connect();
        if (!this.schemaReady) { await this.createSchema(); this.schemaReady = true; }
        this.lastRequestTiming.openMs = performance.now() - phase; phase = performance.now();
        const result = await action();
        this.lastRequestTiming.actionMs = performance.now() - phase; phase = performance.now();
        await this.flush();
        this.lastRequestTiming.checkpointMs = performance.now() - phase;
        return result;
      } finally {
        phase = performance.now();
        try {
          await this.conn?.close();
          await this.db.reset();
          await this.db.dropFiles();
        } finally { this.conn = null; this.lastRequestTiming.releaseMs = performance.now() - phase; }
      }
    });
  }

  async close(): Promise<void> {
    await this.db?.terminate(); this.db = null; this.isReady = false;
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

  // ---------------------------------------------------------------------------
  // Network Stats Persistence (Dashboard)
  // ---------------------------------------------------------------------------

  /**
   * Insert a network stats snapshot.
   */
  async insertNetworkStats(stats: NetworkStatsSnapshot): Promise<void> {
    if (!this.conn) throw new Error('DB not connected');

    const stmt = await this.conn.prepare(`
      INSERT OR REPLACE INTO network_stats (
        timestamp, producer_id, peers_total, peers_active, peers_connected,
        dht_routing_size, dht_content_hashes, dht_providers,
        mesh_direct, mesh_known, mesh_relayed,
        transfer_requests, transfer_success, transfer_failed, transfer_bytes,
        storage_items, storage_bytes, receipts_total, receipts_settled
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    `);

    try { await stmt.query(
      stats.timestamp,
      stats.producerId ?? 'legacy',
      stats.peers.total,
      stats.peers.active,
      stats.peers.connected,
      stats.dht.routingSize,
      stats.dht.contentHashes,
      stats.dht.providers,
      stats.mesh.direct,
      stats.mesh.known,
      stats.mesh.relayed,
      stats.transfer.requests,
      stats.transfer.success,
      stats.transfer.failed,
      stats.transfer.bytes,
      stats.storage.items,
      stats.storage.bytes,
      stats.receipts.total,
      stats.receipts.settled
    ); } finally { await stmt.close(); }
  }

  /**
   * Query network stats history.
   */
  async queryNetworkStats(fromTime: number, toTime: number, limit = 1000): Promise<NetworkStatsSnapshot[]> {
    if (!this.conn) throw new Error('DB not connected');

    const stmt = await this.conn.prepare(`
      SELECT * FROM network_stats
      WHERE timestamp >= ? AND timestamp <= ?
      ORDER BY timestamp ASC
      LIMIT ?;
    `);

    const result = await stmt.query(fromTime, toTime, limit);
    const rows = result.toArray();

    return rows.map(row => ({
      timestamp: Number(row.timestamp),
      producerId: String(row.producer_id),
      peers: {
        total: Number(row.peers_total),
        active: Number(row.peers_active),
        connected: Number(row.peers_connected),
      },
      dht: {
        routingSize: Number(row.dht_routing_size),
        contentHashes: Number(row.dht_content_hashes),
        providers: Number(row.dht_providers),
      },
      mesh: {
        direct: Number(row.mesh_direct),
        known: Number(row.mesh_known),
        relayed: Number(row.mesh_relayed),
      },
      transfer: {
        requests: Number(row.transfer_requests),
        success: Number(row.transfer_success),
        failed: Number(row.transfer_failed),
        bytes: Number(row.transfer_bytes),
      },
      storage: {
        items: Number(row.storage_items),
        bytes: Number(row.storage_bytes),
      },
      receipts: {
        total: Number(row.receipts_total),
        settled: Number(row.receipts_settled),
      },
    }));
  }

  /**
   * Insert peer history snapshot.
   */
  async insertPeerHistory(peers: PeerHistoryRecord[]): Promise<void> {
    if (!this.conn) throw new Error('DB not connected');

    for (const peer of peers) {
      const stmt = await this.conn.prepare(`
        INSERT OR REPLACE INTO peer_history (timestamp, peer_id, state, reputation, transfer_count, rtt_ms)
        VALUES (?, ?, ?, ?, ?, ?);
      `);
      await stmt.query(peer.timestamp, peer.peerId, peer.state, peer.reputation, peer.transferCount, peer.rttMs ?? null);
    }
  }

  /**
   * Query peer history.
   */
  async queryPeerHistory(peerId: string, fromTime: number, toTime: number): Promise<PeerHistoryRecord[]> {
    if (!this.conn) throw new Error('DB not connected');

    const stmt = await this.conn.prepare(`
      SELECT * FROM peer_history
      WHERE peer_id = ? AND timestamp >= ? AND timestamp <= ?
      ORDER BY timestamp ASC;
    `);

    const result = await stmt.query(peerId, fromTime, toTime);
    const rows = result.toArray();

    return rows.map(row => ({
      timestamp: Number(row.timestamp),
      peerId: String(row.peer_id),
      state: String(row.state),
      reputation: Number(row.reputation),
      transferCount: Number(row.transfer_count),
      rttMs: row.rtt_ms != null ? Number(row.rtt_ms) : undefined,
    }));
  }

  /**
   * Insert transfer log entry.
   */
  async insertTransferLog(transfer: TransferLogRecord): Promise<void> {
    if (!this.conn) throw new Error('DB not connected');

    const stmt = await this.conn.prepare(`
      INSERT OR REPLACE INTO transfer_log (id, timestamp, content_hash, from_peer, to_peer, size_bytes, duration_ms, success, receipt_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
    `);

    await stmt.query(
      transfer.id,
      transfer.timestamp,
      transfer.contentHash,
      transfer.fromPeer,
      transfer.toPeer,
      transfer.sizeBytes,
      transfer.durationMs,
      transfer.success,
      transfer.receiptId ?? null
    );
  }

  /**
   * Query transfer log.
   */
  async queryTransferLog(fromTime: number, toTime: number, limit = 100): Promise<TransferLogRecord[]> {
    if (!this.conn) throw new Error('DB not connected');

    const stmt = await this.conn.prepare(`
      SELECT * FROM transfer_log
      WHERE timestamp >= ? AND timestamp <= ?
      ORDER BY timestamp DESC
      LIMIT ?;
    `);

    const result = await stmt.query(fromTime, toTime, limit);
    const rows = result.toArray();

    return rows.map(row => ({
      id: String(row.id),
      timestamp: Number(row.timestamp),
      contentHash: String(row.content_hash),
      fromPeer: String(row.from_peer),
      toPeer: String(row.to_peer),
      sizeBytes: Number(row.size_bytes),
      durationMs: Number(row.duration_ms),
      success: Boolean(row.success),
      receiptId: row.receipt_id != null ? String(row.receipt_id) : undefined,
    }));
  }

  /**
   * Get latest network stats snapshot.
   */
  async getLatestNetworkStats(): Promise<NetworkStatsSnapshot | null> {
    if (!this.conn) throw new Error('DB not connected');

    const result = await this.conn.query(`
      SELECT * FROM network_stats ORDER BY timestamp DESC LIMIT 1;
    `);

    const rows = result.toArray();
    if (rows.length === 0) return null;

    const row = rows[0];
    return {
      timestamp: Number(row.timestamp),
      producerId: String(row.producer_id),
      peers: {
        total: Number(row.peers_total),
        active: Number(row.peers_active),
        connected: Number(row.peers_connected),
      },
      dht: {
        routingSize: Number(row.dht_routing_size),
        contentHashes: Number(row.dht_content_hashes),
        providers: Number(row.dht_providers),
      },
      mesh: {
        direct: Number(row.mesh_direct),
        known: Number(row.mesh_known),
        relayed: Number(row.mesh_relayed),
      },
      transfer: {
        requests: Number(row.transfer_requests),
        success: Number(row.transfer_success),
        failed: Number(row.transfer_failed),
        bytes: Number(row.transfer_bytes),
      },
      storage: {
        items: Number(row.storage_items),
        bytes: Number(row.storage_bytes),
      },
      receipts: {
        total: Number(row.receipts_total),
        settled: Number(row.receipts_settled),
      },
    };
  }

  /**
   * Prune old stats data.
   */
  async pruneNetworkStats(olderThan: number): Promise<number> {
    if (!this.conn) throw new Error('DB not connected');

    const stmt1 = await this.conn.prepare(`DELETE FROM network_stats WHERE timestamp < ?;`);
    await stmt1.query(olderThan);
    const stmt2 = await this.conn.prepare(`DELETE FROM peer_history WHERE timestamp < ?;`);
    await stmt2.query(olderThan);
    const stmt3 = await this.conn.prepare(`DELETE FROM transfer_log WHERE timestamp < ?;`);
    await stmt3.query(olderThan);

    return 0; // DuckDB doesn't easily return affected rows
  }

  /**
   * Get stats count for storage management.
   */
  async getStatsCount(): Promise<{ networkStats: number; peerHistory: number; transferLog: number }> {
    if (!this.conn) throw new Error('DB not connected');

    const ns = await this.conn.query(`SELECT COUNT(*) as cnt FROM network_stats;`);
    const ph = await this.conn.query(`SELECT COUNT(*) as cnt FROM peer_history;`);
    const tl = await this.conn.query(`SELECT COUNT(*) as cnt FROM transfer_log;`);

    return {
      networkStats: Number(ns.toArray()[0].cnt),
      peerHistory: Number(ph.toArray()[0].cnt),
      transferLog: Number(tl.toArray()[0].cnt),
    };
  }
}

// ---------------------------------------------------------------------------
// Types for Network Stats
// ---------------------------------------------------------------------------

export interface NetworkStatsSnapshot {
  timestamp: number;
  producerId?: string;
  peers: { total: number; active: number; connected: number };
  dht: { routingSize: number; contentHashes: number; providers: number };
  mesh: { direct: number; known: number; relayed: number };
  transfer: { requests: number; success: number; failed: number; bytes: number };
  storage: { items: number; bytes: number };
  receipts: { total: number; settled: number };
}

export interface PeerHistoryRecord {
  timestamp: number;
  peerId: string;
  state: string;
  reputation: number;
  transferCount: number;
  rttMs?: number;
}

export interface TransferLogRecord {
  id: string;
  timestamp: number;
  contentHash: string;
  fromPeer: string;
  toPeer: string;
  sizeBytes: number;
  durationMs: number;
  success: boolean;
  receiptId?: string;
}
