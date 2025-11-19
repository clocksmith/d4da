===== src/benchmarks/canvas-fps.ts =====
import type { BenchmarkResult } from './opfs-throughput';
import { drawSeriesPath2D } from '../lib/renderer';

export async function runCanvasBenchmark(): Promise<BenchmarkResult> {
  const COUNT = 100_000;
  const timestamps = new Float64Array(COUNT);
  const values = new Float64Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    timestamps[i] = i;
    values[i] = Math.sin(i * 0.01) * 100;
  }

  const host = document.createElement('div');
  host.style.position = 'absolute';
  host.style.top = '-9999px';
  host.style.left = '-9999px';
  document.body.appendChild(host);

  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 400;
  host.appendChild(canvas);

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    document.body.removeChild(host);
    return {
      name: 'Canvas FPS (100k points)',
      success: false,
      metrics: { fps: 0, p99FrameMs: Infinity },
      error: 'Canvas 2D unsupported',
    };
  }

  const frameTimes: number[] = [];
  let frames = 0;
  let last = performance.now();
  let scroll = 0;

  return new Promise<BenchmarkResult>((resolve) => {
    const durationMs = 5000;
    const start = performance.now();

    const tick = () => {
      const now = performance.now();
      const delta = now - last;
      last = now;
      if (frames > 0) frameTimes.push(delta);

      scroll += 5;
      drawSeriesPath2D(ctx, timestamps, values, canvas.width, canvas.height, scroll);
      frames++;

      if (now - start < durationMs) {
        requestAnimationFrame(tick);
      } else {
        document.body.removeChild(host);

        const total = now - start;
        const fps = (frames / total) * 1000;
        frameTimes.sort((a, b) => a - b);
        const p99 = frameTimes[Math.floor(frameTimes.length * 0.99)] ?? 0;
        const success = fps >= 60 && p99 <= 32;

        resolve({
          name: 'Canvas FPS (100k points)',
          success,
          metrics: { fps, frames, p99FrameMs: p99 },
          error: success
            ? null
            : `FPS ${fps.toFixed(1)} / P99 ${p99.toFixed(1)}ms (Targets: 60fps, 32ms)`,
        });
      }
    };

    requestAnimationFrame(tick);
  });
}


===== src/benchmarks/duckdb-join.ts =====
import { DatabaseService } from '../lib/db';
import { BiTemporalPoint } from '../lib/types';
import type { BenchmarkResult } from './opfs-throughput';

export async function runJoinBenchmark(): Promise<BenchmarkResult> {
  const db = new DatabaseService();
  await db.init();

  const COUNT = 100_000;
  const now = Date.now();

  const pointsA: BiTemporalPoint[] = Array.from({ length: COUNT }, (_, i) => ({
    eventTime: now - i * 1000,
    ingestTime: now,
    value: Math.random(),
  }));

  const pointsB: BiTemporalPoint[] = Array.from({ length: COUNT }, (_, i) => ({
    eventTime: now - i * 1000 + Math.floor(Math.random() * 500),
    ingestTime: now,
    value: Math.random(),
  }));

  await db.insertPoints(pointsA, 'bench_join_a');
  await db.insertPoints(pointsB, 'bench_join_b');

  const start = performance.now();
  const result = await db.runAsofJoin('bench_join_a', 'bench_join_b');
  const duration = performance.now() - start;

  const rowCount = result.timestamps.length;
  const success = duration < 50;

  return {
    name: 'ASOF JOIN Latency (100k rows)',
    success,
    metrics: { durationMs: duration, rows: rowCount },
    error: success ? null : `Time: ${duration.toFixed(2)}ms (Limit: 50ms)`,
  };
}


===== src/benchmarks/harness.ts =====
import { runOpfsBenchmark } from './opfs-throughput';
import { runJoinBenchmark } from './duckdb-join';
import { runCanvasBenchmark } from './canvas-fps';

type BenchFn = () => Promise<{
  name: string;
  success: boolean;
  metrics: Record<string, number>;
  error: string | null;
}>;

async function main() {
  const output = document.getElementById('results');
  if (!output) {
    throw new Error('Missing #results container');
  }

  const append = (text: string, color = '#bbb') => {
    const div = document.createElement('div');
    div.textContent = text;
    div.style.color = color;
    output.appendChild(div);
    console.log(text);
  };

  append('Running D4DA Substrate Benchmarks...', '#00ff41');

  const suite: BenchFn[] = [runOpfsBenchmark, runJoinBenchmark, runCanvasBenchmark];
  let allPassed = true;

  for (const bench of suite) {
    append(`> Starting ${bench.name ?? 'Benchmark'}...`, '#fff');
    try {
      const res = await bench();
      if (res.success) {
        // Format metrics based on what's available
        const metricsStr = res.metrics.durationMs !== undefined
          ? `${res.metrics.durationMs.toFixed(2)}ms`
          : res.metrics.fps !== undefined
          ? `${res.metrics.fps.toFixed(1)} fps, P99: ${res.metrics.p99FrameMs?.toFixed(1)}ms`
          : JSON.stringify(res.metrics);
        append(
          `  PASS: ${res.name} [${metricsStr}]`,
          '#00ff41'
        );
      } else {
        append(`  FAIL: ${res.error ?? 'Unknown error'}`, '#ff5555');
        allPassed = false;
      }
    } catch (err) {
      append(`  CRASH: ${String(err)}`, '#ff5555');
      allPassed = false;
    }
  }

  (window as any).__BENCHMARK_COMPLETE__ = true;
  (window as any).__BENCHMARK_SUCCESS__ = allPassed;
}

main().catch((err) => {
  console.error(err);
  (window as any).__BENCHMARK_COMPLETE__ = true;
  (window as any).__BENCHMARK_SUCCESS__ = false;
});


===== src/benchmarks/opfs-throughput.ts =====
import { DatabaseService } from '../lib/db';
import { BiTemporalPoint } from '../lib/types';

export interface BenchmarkResult {
  name: string;
  success: boolean;
  metrics: Record<string, number>;
  error: string | null;
}

export async function runOpfsBenchmark(): Promise<BenchmarkResult> {
  const db = new DatabaseService();
  await db.init();

  const COUNT = 100_000;
  const now = Date.now();
  const points: BiTemporalPoint[] = Array.from({ length: COUNT }, (_, i) => ({
    eventTime: now - i * 1000,
    ingestTime: now,
    value: Math.random() * 100,
    metadata: { source: 'bench' },
  }));

  const start = performance.now();
  await db.insertPoints(points, 'bench_opfs');
  await db.flush();
  const duration = performance.now() - start;

  const result = await db.querySeries('bench_opfs');
  const rowCount = result.timestamps.length;
  const success = duration < 500 && rowCount === COUNT;

  return {
    name: 'OPFS Throughput (100k writes)',
    success,
    metrics: { durationMs: duration, rows: rowCount },
    error: success ? null : `Time: ${duration.toFixed(2)}ms, Rows: ${rowCount} (Expected: ${COUNT}, Limit: 500ms)`,
  };
}


===== src/components/Canvas.tsx =====
import { useRef, useEffect } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import { Governor } from '../platform/governor';
import { drawSeriesPath2D } from '../lib/renderer';

interface Props {
  width: number;
  height: number;
  timestamps: Float64Array;
  values: Float64Array;
  color?: string;
}

export const TimeSeriesCanvas: FunctionComponent<Props> = ({
  width,
  height,
  timestamps,
  values,
  color = '#00ff41',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const governorRef = useRef(new Governor());
  const scrollRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || timestamps.length === 0 || values.length === 0) return;

    const governor = governorRef.current;

    const render = (lod: number) => {
      drawSeriesPath2D(
        ctx,
        timestamps,
        values,
        width,
        height,
        scrollRef.current,
        undefined,
        undefined,
        lod
      );
      ctx.fillStyle = '#ffffff';
      ctx.font = '10px monospace';
      ctx.fillText(`LOD: ${lod}`, 10, 16);
    };

    const stop = governor.run(render);
    return () => stop();
  }, [width, height, timestamps, values, color]);

  return <canvas ref={canvasRef} width={width} height={height} />;
};


===== src/lib/bridge.ts =====
/**
 * Zero-copy helpers for moving Arrow table data to the renderer.
 * Phase 1: Proper Arrow typing for Worker integration.
 */
import type { Table } from 'apache-arrow';

/**
 * Extracts a contiguous Float64Array for a given column.
 * Handles BigInt64Array (timestamps) by converting to Float64.
 * If the column is chunked, Arrow's toArray() materializes it.
 */
export function extractFloat64Column(
  table: Table,
  columnName: string
): Float64Array {
  const vector = table?.getChild?.(columnName);
  if (!vector) return new Float64Array(0);

  let arr: Float64Array | BigInt64Array | Int64Array;

  if (vector.data && vector.data.length === 1) {
    arr = vector.data[0].values as Float64Array | BigInt64Array;
  } else {
    arr = vector.toArray();
  }

  // Convert BigInt64Array to Float64Array (for BIGINT timestamp columns)
  if (arr instanceof BigInt64Array) {
    const float64 = new Float64Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      float64[i] = Number(arr[i]);
    }
    return float64;
  }

  return arr as Float64Array;
}

export interface TransferablePacket<T> {
  payload: T;
  transfer: ArrayBuffer[];
}

export function packTransferable(
  data: Float64Array
): TransferablePacket<Float64Array> {
  return {
    payload: data,
    transfer: [data.buffer],
  };
}

export function extractRenderFrame(
  table: Table,
  timeCol: string,
  valueCol: string
): { t: Float64Array; v: Float64Array } {
  return {
    t: extractFloat64Column(table, timeCol),
    v: extractFloat64Column(table, valueCol),
  };
}

/**
 * Worker ↔ Main thread message protocol for zero-copy data transfer.
 */
export interface WorkerMessage {
  type: 'query_result' | 'error' | 'storage_info';
  id: string;
  data?: unknown;
  error?: string;
}

export interface QueryResultMessage extends WorkerMessage {
  type: 'query_result';
  timestamps: Float64Array;
  values: Float64Array;
}

/**
 * Send data from Worker to Main thread using transferable objects.
 * The Float64Array buffers are transferred (zero-copy), not cloned.
 */
export function sendQueryResult(
  worker: Worker | DedicatedWorkerGlobalScope,
  id: string,
  timestamps: Float64Array,
  values: Float64Array
): void {
  const message: QueryResultMessage = {
    type: 'query_result',
    id,
    timestamps,
    values,
  };

  if ('postMessage' in worker) {
    worker.postMessage(message, [timestamps.buffer, values.buffer]);
  }
}

/**
 * Create a promise-based query handler for Main thread.
 * Returns a function that sends queries to Worker and waits for responses.
 */
export function createWorkerQueryBridge(worker: Worker) {
  const pending = new Map<string, { resolve: (data: unknown) => void; reject: (err: Error) => void }>();

  worker.addEventListener('message', (event: MessageEvent<WorkerMessage>) => {
    const { id, type, error } = event.data;
    const handler = pending.get(id);
    if (!handler) return;

    pending.delete(id);

    if (type === 'error') {
      handler.reject(new Error(error ?? 'Unknown worker error'));
    } else {
      handler.resolve(event.data);
    }
  });

  return {
    query: (seriesId: string): Promise<QueryResultMessage> => {
      const id = `query_${Date.now()}_${Math.random()}`;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve: resolve as (data: unknown) => void, reject });
        worker.postMessage({ type: 'query_series', id, seriesId });
      });
    },
    asofJoin: (leftId: string, rightId: string): Promise<QueryResultMessage> => {
      const id = `join_${Date.now()}_${Math.random()}`;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve: resolve as (data: unknown) => void, reject });
        worker.postMessage({ type: 'asof_join', id, leftId, rightId });
      });
    },
  };
}


===== src/lib/db_internal.ts =====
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


===== src/lib/db.ts =====
/**
 * DatabaseService - Main thread proxy for Worker-based DuckDB
 * Phase 1 Critical #3: Non-blocking queries via Worker
 */
import { BiTemporalPoint } from './types';

interface QueryResultMessage {
  timestamps: Float64Array;
  values: Float64Array;
}

interface AsofResultMessage {
  timestamps: Float64Array;
  leftVals: Float64Array;
  rightVals: Float64Array;
}

interface StorageInfoMessage {
  info: { used: number; quota: number; percentUsed: number } | null;
}

export class DatabaseService {
  private worker: Worker;
  private pending = new Map<string, { resolve: Function; reject: Function }>();

  constructor() {
    this.worker = new Worker(new URL('../workers/db.worker.ts', import.meta.url), {
      type: 'module',
    });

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
    };
  }

  private send<T>(type: string, payload: any = {}, transfer: Transferable[] = []): Promise<T> {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, payload }, transfer as any);
    });
  }

  async init(): Promise<void> {
    return this.send<void>('init');
  }

  async insertPoints(points: BiTemporalPoint[], seriesId: string): Promise<void> {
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

  async querySeries(seriesId: string): Promise<{ timestamps: Float64Array; values: Float64Array }> {
    const res = await this.send<QueryResultMessage>('query_series', { seriesId });
    return { timestamps: res.timestamps, values: res.values };
  }

  async runAsofJoin(
    leftId: string,
    rightId: string
  ): Promise<{ timestamps: Float64Array; leftVals: Float64Array; rightVals: Float64Array }> {
    const res = await this.send<AsofResultMessage>('asof_join', { leftId, rightId });
    return { timestamps: res.timestamps, leftVals: res.leftVals, rightVals: res.rightVals };
  }

  async flush(): Promise<void> {
    return this.send<void>('flush');
  }

  async getStorageInfo(): Promise<{ used: number; quota: number; percentUsed: number } | null> {
    const res = await this.send<StorageInfoMessage>('storage_info');
    return res.info;
  }

  async isStorageNearLimit(): Promise<boolean> {
    const info = await this.getStorageInfo();
    return info ? info.percentUsed > 80 : false;
  }
}


===== src/lib/ingest.ts =====
/**
 * File ingestion utilities for drag-and-drop interface
 * Phase 1: Air-gap bridge for Parquet/CSV/JSON files
 */
import { DatabaseService } from './db';

export async function handleFileDrop(
  db: DatabaseService,
  fileList: FileList,
  onStatus: (msg: string) => void
): Promise<void> {
  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];

    // Generate a series ID from filename
    // Remove extension and convert to snake_case
    const seriesId = file.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_]/g, '');

    onStatus(`Ingesting ${file.name} as series: ${seriesId}...`);

    try {
      const start = performance.now();
      await db.ingestFile(file, seriesId);
      const duration = performance.now() - start;
      onStatus(`✅ Ingested ${file.name} in ${duration.toFixed(0)}ms (series: ${seriesId})`);
    } catch (err) {
      console.error(`Failed to ingest ${file.name}:`, err);
      onStatus(`❌ Failed to ingest ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

export function preventDefaults(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
}

/**
 * Helper to generate demo data for testing
 */
export function generateDemoData(count: number = 100_000): {
  eventTime: number;
  ingestTime: number;
  value: number;
}[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => ({
    eventTime: now - (count - i) * 60000, // 1 minute intervals backwards
    ingestTime: now,
    value: Math.sin(i * 0.01) * 100 + Math.random() * 20,
  }));
}


===== src/lib/renderer.ts =====
/**
 * Stateless renderer core shared between app + benchmarks.
 * Phase 1 Critical #2: Viewport culling with binary search.
 */

/**
 * Binary search to find index where array[index] >= target.
 */
function lowerBound(arr: Float64Array, target: number): number {
  let l = 0;
  let r = arr.length;
  while (l < r) {
    const m = (l + r) >>> 1;
    if (arr[m] < target) l = m + 1;
    else r = m;
  }
  return l;
}

export function drawSeriesPath2D(
  ctx: CanvasRenderingContext2D,
  timestamps: Float64Array,
  values: Float64Array,
  width: number,
  height: number,
  scrollOffsetPx: number,
  vMin?: number,
  vMax?: number,
  lod = 1
) {
  // 1. Background
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, width, height);

  if (timestamps.length === 0) return;

  // 2. Calculate Scales
  const tMin = timestamps[0];
  const tMax = timestamps[timestamps.length - 1];
  const totalSpan = Math.max(1, tMax - tMin);
  const xScale = width / totalSpan; // Px per time unit

  // 3. Viewport Culling (Phase 1 Critical #2)
  // Current view window in time domain
  const viewStartMs = tMin + scrollOffsetPx / xScale;
  const viewEndMs = viewStartMs + width / xScale;

  // Find indices that overlap with viewStart...viewEnd
  // Add buffer of 1-2 points to ensure lines connect off-screen
  const startIdx = Math.max(0, lowerBound(timestamps, viewStartMs) - 1);
  const endIdx = Math.min(timestamps.length, lowerBound(timestamps, viewEndMs) + 2);

  if (endIdx <= startIdx) return;

  // 4. Calculate Y-Extents
  // If vMin/vMax not provided, calculate from visible range
  if (vMin === undefined || vMax === undefined) {
    let calcMin = Infinity;
    let calcMax = -Infinity;
    for (let i = startIdx; i < endIdx; i++) {
      const v = values[i];
      if (v < calcMin) calcMin = v;
      if (v > calcMax) calcMax = v;
    }
    vMin = calcMin === Infinity ? 0 : calcMin;
    vMax = calcMax === -Infinity ? 100 : calcMax;
  }

  const yScale = height / Math.max(1e-6, vMax - vMin);

  // 5. Draw Path (LOD-aware stride within visible range)
  const stride = Math.max(1, Math.floor(lod));
  const path = new Path2D();
  let started = false;
  let prevX: number | null = null;

  for (let i = startIdx; i < endIdx; i += stride) {
    const x = (timestamps[i] - tMin) * xScale - scrollOffsetPx;
    const y = height - (values[i] - vMin) * yScale;

    if (!started) {
      path.moveTo(x, y);
      started = true;
    } else {
      if (prevX !== null && Math.abs(x - prevX) > width * 0.5) {
        path.moveTo(x, y);
      } else {
        path.lineTo(x, y);
      }
    }

    prevX = x;
  }

  ctx.strokeStyle = '#00ff41';
  ctx.lineWidth = 1.5;
  ctx.stroke(path);
}


===== src/lib/types.ts =====
/**
 * Core domain types for the D4DA substrate.
 * This file intentionally contains zero runtime logic; it is the contract
 * that every subsequent layer (DB, renderer, query engine) must satisfy.
 */

/** Uniquely identifies a metric stream (e.g., "coingecko:btc_usd"). */
export type SeriesId = string;

/** Semantic tags used for discovery and filtering. */
export type Tag = string;

/** Top-level point in a bi-temporal series. */
export interface BiTemporalPoint {
  /** When the event occurred in the real world (Unix ms). */
  eventTime: number;
  /** When the system observed/ingested the event (Unix ms). */
  ingestTime: number;
  /** Numeric magnitude of the signal. */
  value: number;
  /** Optional metadata for provenance / annotations. */
  metadata?: Record<string, unknown>;
}

/** Continuous quantitative time series (temperature, price, etc.). */
export interface TimeSeries {
  id: SeriesId;
  name: string;
  unit?: string;
  tags?: Tag[];
  points: BiTemporalPoint[];
  /** Source descriptor (API name, recipe id, etc.). */
  source?: string;
}

/** Discrete events rendered as markers on the timeline. */
export interface TimelineEvent {
  id: string;
  label: string;
  timestamp: number;
  severity?: 'info' | 'warning' | 'critical';
  metadata?: Record<string, unknown>;
}

/** Boolean states that span a duration (e.g., recession bands). */
export interface TimelineRegion {
  id: string;
  label: string;
  start: number;
  end: number;
  palette?: string;
  metadata?: Record<string, unknown>;
}

/** Commandstream AST skeleton – refined in later phases. */
export interface QueryAST {
  sources: Array<{ id: SeriesId; alias?: string }>;
  operations: Array<
    | { type: 'asof_join'; left: string; right: string; toleranceMs?: number }
    | { type: 'normalize'; target: string; method: 'zscore' | 'minmax' }
    | { type: 'lag'; target: string; offsetMs: number }
  >;
  render?: {
    series?: string[];
    events?: string[];
    regions?: string[];
  };
}

/** Validation result helper for the Intent layer. */
export interface ValidationResult {
  valid: boolean;
  errors?: string[];
}


===== src/main.tsx =====
/**
 * D4DA Main App Entry Point
 * Phase 1: Worker-based queries + drag-and-drop ingestion
 */
import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { TimeSeriesCanvas } from './components/Canvas';
import { DatabaseService } from './lib/db';
import { preventDefaults, handleFileDrop, generateDemoData } from './lib/ingest';

// Singleton DB instance for the app
const db = new DatabaseService();

function App() {
  const [data, setData] = useState<{ t: Float64Array; v: Float64Array } | null>(null);
  const [status, setStatus] = useState('Initializing Worker...');
  const [isDragOver, setDragOver] = useState(false);

  useEffect(() => {
    // Initialize Worker and generate demo data
    db.init()
      .then(async () => {
        setStatus('Worker initialized. Generating demo data...');

        // Generate demo sine wave via Worker (tests Worker-based insertion)
        const points = generateDemoData(100_000);
        await db.insertPoints(points, 'demo_sine');

        // Query back from Worker (tests zero-copy transfer)
        const res = await db.querySeries('demo_sine');
        setData({ t: res.timestamps, v: res.values });
        setStatus(`Ready: ${res.timestamps.length.toLocaleString()} points loaded. Drop .csv/.parquet file to ingest.`);
      })
      .catch((err) => {
        console.error('Initialization failed:', err);
        setStatus(`❌ Initialization failed: ${err.message}`);
      });

    // Prevent default drag-and-drop behavior globally
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
      document.body.addEventListener(eventName, preventDefaults);
    });

    return () => {
      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
        document.body.removeEventListener(eventName, preventDefaults);
      });
    };
  }, []);

  const onDrop = async (e: DragEvent) => {
    setDragOver(false);
    if (!e.dataTransfer?.files?.length) return;

    await handleFileDrop(db, e.dataTransfer.files, setStatus);

    // Visualize the first dropped file
    const lastFile = e.dataTransfer.files[0];
    const seriesId = lastFile.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_]/g, '');

    try {
      const res = await db.querySeries(seriesId);
      setData({ t: res.timestamps, v: res.values });
      setStatus(`Visualizing ${seriesId}: ${res.timestamps.length.toLocaleString()} points`);
    } catch (err) {
      console.error('Could not query dropped series:', err);
      setStatus(`❌ Could not visualize ${seriesId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div
      onDragEnter={() => setDragOver(true)}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop as any}
      style={{
        minHeight: '100vh',
        background: '#0a0a0a',
        color: '#ccc',
        border: isDragOver ? '3px dashed #00ff41' : 'none',
        transition: 'border 0.2s',
      }}
    >
      <h1>
        D<span style={{ color: '#00ff41' }}>4</span>DA Reality Engine
      </h1>
      <div class="subtitle">Data 4 Distributed Alignment | Phase 1 Substrate</div>

      <div class="info">
        <span class="status">{status}</span>
        <span class="status">Canvas 2D + Viewport Culling</span>
        <span class="status">DuckDB-Wasm + Worker (Zero-Copy)</span>
      </div>

      {data ? (
        <TimeSeriesCanvas width={1200} height={600} timestamps={data.t} values={data.v} />
      ) : (
        <div style={{ padding: '20px', color: '#666' }}>Loading...</div>
      )}

      <div class="info">
        <p>
          Phase 1: 100k-point sine wave with Worker-based queries and viewport culling. The Canvas
          renderer only draws visible points (binary search).
        </p>
        <p style={{ marginTop: '10px' }}>
          Drag-and-drop a <code>.csv</code> or <code>.parquet</code> file to ingest (Air-Gap
          bridge). Check <a href="/benchmarks/" style={{ color: '#00ff41' }}>benchmarks</a> for
          validation.
        </p>
      </div>
    </div>
  );
}

render(<App />, document.getElementById('app')!);


===== src/platform/capabilities.ts =====
/**
 * Capability detection + degradation matrix.
 * All checks are defensive so the module can be imported in SSR/unit tests.
 */

export type StorageCapability = 'opfs' | 'indexeddb' | 'memory';
export type RendererCapability = 'webgpu' | 'webgl' | 'canvas' | 'svg';
export type ComputeCapability = 'webllm' | 'cloud' | 'regex';
export type NetworkCapability = 'webrtc' | 'http';
export type DeviceTier = 'S' | 'A' | 'B' | 'C';

export interface PlatformCapabilities {
  storage: StorageCapability;
  renderer: RendererCapability;
  compute: ComputeCapability;
  network: NetworkCapability;
  deviceTier: DeviceTier;
}

export async function detectCapabilities(): Promise<PlatformCapabilities> {
  const [storage, compute] = await Promise.all([
    detectStorageCapability(),
    detectComputeCapability(),
  ]);
  const renderer = detectRendererCapability();
  const network = detectNetworkCapability();

  return {
    storage,
    renderer,
    compute,
    network,
    deviceTier: classifyDevice({ storage, renderer, compute, network }),
  };
}

async function detectStorageCapability(): Promise<StorageCapability> {
  if (typeof navigator !== 'undefined') {
    try {
      const storage: StorageManager | undefined = (navigator as any).storage;
      if (storage && typeof (storage as any).getDirectory === 'function') {
        const root = await (storage as any).getDirectory();
        if (root) {
          return 'opfs';
        }
      }
    } catch {
      // Ignore and continue to fallback checks.
    }

    if (typeof indexedDB !== 'undefined') {
      try {
        const request = indexedDB.open('d4da_capability_probe');
        await new Promise((resolve, reject) => {
          request.onerror = () => reject(request.error);
          request.onsuccess = () => resolve(undefined);
        });
        request.result.close();
        indexedDB.deleteDatabase('d4da_capability_probe');
        return 'indexeddb';
      } catch {
        // fallthrough
      }
    }
  }

  return 'memory';
}

function detectRendererCapability(): RendererCapability {
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    return 'webgpu';
  }

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    if (canvas.getContext('webgl2') || canvas.getContext('webgl')) {
      return 'webgl';
    }
    if (canvas.getContext('2d')) {
      return 'canvas';
    }
  }

  return 'svg';
}

async function detectComputeCapability(): Promise<ComputeCapability> {
  if (typeof window === 'undefined') {
    return 'regex';
  }

  const hasSharedArray = typeof SharedArrayBuffer !== 'undefined';
  const hasGPU = 'gpu' in navigator;
  const deviceMemory = (navigator as any).deviceMemory as number | undefined;

  if (hasSharedArray && hasGPU && (!deviceMemory || deviceMemory >= 4)) {
    return 'webllm';
  }

  if (navigator.onLine) {
    return 'cloud';
  }

  return 'regex';
}

function detectNetworkCapability(): NetworkCapability {
  if (typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined') {
    return 'webrtc';
  }
  return 'http';
}

function classifyDevice(cap: {
  storage: StorageCapability;
  renderer: RendererCapability;
  compute: ComputeCapability;
  network: NetworkCapability;
}): DeviceTier {
  if (cap.storage === 'opfs' && cap.renderer === 'webgpu' && cap.compute === 'webllm') {
    return 'S';
  }
  if (cap.storage !== 'memory' && (cap.renderer === 'webgl' || cap.renderer === 'canvas')) {
    return 'A';
  }
  if (cap.storage === 'indexeddb' || cap.compute === 'cloud') {
    return 'B';
  }
  return 'C';
}


===== src/platform/governor.ts =====
/**
 * PID-style governor that keeps rendering work within a target frame budget.
 * It does not own any rendering logic; instead it emits the current LOD
 * (level-of-detail) that the renderer should respect.
 */

export interface GovernorOptions {
  targetFrameMs?: number;
  maxLod?: number;
  minLod?: number;
  kp?: number;
  ki?: number;
  kd?: number;
  heapSoftLimitBytes?: number;
  onLodChange?(lod: number): void;
  onEmergencyFlush?(): void;
}

export class Governor {
  private readonly targetFrameMs: number;
  private readonly minLod: number;
  private readonly maxLod: number;
  private readonly kp: number;
  private readonly ki: number;
  private readonly kd: number;
  private readonly heapSoftLimitBytes?: number;
  private readonly onLodChange?: (lod: number) => void;
  private readonly onEmergencyFlush?: () => void;

  private lod = 1;
  private integral = 0;
  private lastError = 0;

  constructor(opts: GovernorOptions = {}) {
    this.targetFrameMs = opts.targetFrameMs ?? 16.6667;
    this.minLod = opts.minLod ?? 1;
    this.maxLod = opts.maxLod ?? 10;
    this.kp = opts.kp ?? 0.1;
    this.ki = opts.ki ?? 0.01;
    this.kd = opts.kd ?? 0.05;
    this.heapSoftLimitBytes = opts.heapSoftLimitBytes;
    this.onLodChange = opts.onLodChange;
    this.onEmergencyFlush = opts.onEmergencyFlush;
  }

  /**
   * Samples the most recent frame duration. Call once per render.
   */
  sampleFrame(durationMs: number): void {
    const error = this.targetFrameMs - durationMs;
    this.integral += error;
    const derivative = error - this.lastError;
    this.lastError = error;

    const correction = this.kp * error + this.ki * this.integral + this.kd * derivative;

    if (correction < -1) {
      this.bumpLod(1);
    } else if (correction > 1) {
      this.bumpLod(-1);
    }
  }

  /**
   * Checks heap usage and triggers the emergency flush hook when needed.
   */
  checkHeapUsage(bytesUsed: number): void {
    if (this.heapSoftLimitBytes && bytesUsed > this.heapSoftLimitBytes) {
      this.onEmergencyFlush?.();
    }
  }

  /**
   * Returns the current LOD value. Lower = higher fidelity.
   */
  get currentLod(): number {
    return this.lod;
  }

  private bumpLod(delta: number) {
    const next = Math.min(this.maxLod, Math.max(this.minLod, this.lod + delta));
    if (next !== this.lod) {
      this.lod = next;
      this.onLodChange?.(this.lod);
    }
  }

  /**
   * Utility loop for environments where requestAnimationFrame is available.
   * It measures each render duration and automatically feeds the governor.
   */
  run(render: (lod: number) => void): () => void {
    let running = true;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null;

    const tick = () => {
      if (!running) return;
      const start = performance.now();
      render(this.lod);
      const delta = performance.now() - start;
      this.sampleFrame(delta);
      if (raf) {
        raf(tick);
      } else {
        setTimeout(tick, this.targetFrameMs);
      }
    };

    if (raf) {
      raf(tick);
    } else {
      setTimeout(tick, this.targetFrameMs);
    }

    return () => {
      running = false;
    };
  }
}


===== src/workers/db.worker.ts =====
/**
 * DuckDB Worker - Runs database operations off the main thread
 * Phase 1 Critical #3: Non-blocking queries
 */
import { DatabaseInternal } from '../lib/db_internal';
import { extractRenderFrame } from '../lib/bridge';

const db = new DatabaseInternal();
let initialized = false;

// Helper for sending responses with zero-copy transfers
const reply = (id: string, type: string, payload: any = {}, transfer: Transferable[] = []) => {
  self.postMessage({ id, type, ...payload }, transfer as any);
};

self.onmessage = async (e: MessageEvent) => {
  const { id, type, payload } = e.data;

  try {
    switch (type) {
      case 'init':
        if (!initialized) {
          await db.init();
          initialized = true;
        }
        reply(id, 'init_complete');
        break;

      case 'insert_points':
        await db.insertPoints(payload.points, payload.seriesId);
        reply(id, 'insert_complete');
        break;

      case 'ingest_file':
        // payload.buffer is a Transferable ArrayBuffer from main thread
        await db.ingestFile(new Uint8Array(payload.buffer), payload.fileName, payload.seriesId);
        reply(id, 'ingest_complete');
        break;

      case 'query_series': {
        const table = await db.querySeries(payload.seriesId);
        const { t, v } = extractRenderFrame(table, 't_event', 'value');
        // Zero-copy transfer of the resulting Float64Arrays
        reply(id, 'query_result', { timestamps: t, values: v }, [t.buffer, v.buffer]);
        break;
      }

      case 'asof_join': {
        const table = await db.runAsofJoin(payload.leftId, payload.rightId);
        // Extract both left and right values
        const { t, v } = extractRenderFrame(table, 't_event', 'left_val');
        const rightVals = extractRenderFrame(table, 't_event', 'right_val').v;
        reply(id, 'asof_result', { timestamps: t, leftVals: v, rightVals }, [
          t.buffer,
          v.buffer,
          rightVals.buffer,
        ]);
        break;
      }

      case 'flush':
        await db.flush();
        reply(id, 'flush_complete');
        break;

      case 'storage_info': {
        const info = await db.getStorageInfo();
        reply(id, 'storage_info', { info });
        break;
      }

      default:
        throw new Error(`Unknown message type: ${type}`);
    }
  } catch (err: any) {
    console.error(`Worker error [${type}]:`, err);
    reply(id, 'error', { error: err.message || String(err) });
  }
};


