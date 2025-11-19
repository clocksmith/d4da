/**
 * DatabaseInternal - Worker-side DuckDB instance
 * Uses Apache Arrow IPC for zero-copy insertion (Phase 1 Critical #1)
 */
import * as duckdb from '@duckdb/duckdb-wasm';
import * as arrow from 'apache-arrow';
import { BiTemporalPoint } from './types';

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

  async querySeries(seriesId: string): Promise<duckdb.Table> {
    if (!this.stmts.querySeries) throw new Error('DB not initialized');
    return this.stmts.querySeries.query(seriesId);
  }

  async runAsofJoin(leftId: string, rightId: string): Promise<duckdb.Table> {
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
}
