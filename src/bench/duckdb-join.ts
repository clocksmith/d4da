import { DatabaseService } from '../lib/db';
import { BiTemporalPoint } from '../lib/types';
import type { BenchmarkResult } from './opfs-throughput';
import { BENCHMARK_INPUTS, benchmarkRandom } from './inputs';

export async function runJoinBenchmark(): Promise<BenchmarkResult> {
  const db = new DatabaseService();
  await db.init();

  const COUNT = BENCHMARK_INPUTS.joinRowsPerSide;
  const now = BENCHMARK_INPUTS.epochMs;
  const random = benchmarkRandom(BENCHMARK_INPUTS.joinSeed);

  const pointsA: BiTemporalPoint[] = Array.from({ length: COUNT }, (_, i) => ({
    eventTime: now - i * 1000,
    ingestTime: now,
    value: random(),
  }));

  const pointsB: BiTemporalPoint[] = Array.from({ length: COUNT }, (_, i) => ({
    eventTime: now - i * 1000 + Math.floor(random() * 500),
    ingestTime: now,
    value: random(),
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
