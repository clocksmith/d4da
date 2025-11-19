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
