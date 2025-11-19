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
