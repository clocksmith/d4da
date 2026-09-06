import { DatabaseService } from '../lib/db';
import { BiTemporalPoint } from '../lib/types';
import { BENCHMARK_INPUTS, benchmarkRandom } from './inputs';

export interface BenchmarkResult {
  name: string;
  success: boolean;
  metrics: Record<string, number>;
  error: string | null;
}

export async function runOpfsBenchmark(): Promise<BenchmarkResult> {
  const db = new DatabaseService();
  try {
  await db.init();

  const COUNT = BENCHMARK_INPUTS.writeRows;
  const now = BENCHMARK_INPUTS.epochMs;
  const random = benchmarkRandom(BENCHMARK_INPUTS.writeSeed);
  const points: BiTemporalPoint[] = Array.from({ length: COUNT }, (_, i) => ({
    eventTime: now - i * 1000,
    ingestTime: now,
    value: random() * 100,
    metadata: { source: 'bench' },
  }));

  await db.clearSeries('bench_opfs');
  const start = performance.now();
  await db.insertPoints(points, 'bench_opfs');
  await db.flush();
  const duration = performance.now() - start;

  const result = await db.querySeries('bench_opfs');
  const rowCount = result.timestamps.length;
  const mismatches = result.timestamps.reduce((sum, time, i) => sum + Number(time !== points[COUNT - i - 1]?.eventTime ||
    result.values[i] !== points[COUNT - i - 1]?.value), 0);
  const success = duration < 500 && rowCount === COUNT && mismatches === 0;

  return {
    name: 'OPFS Throughput (100k writes)',
    success,
    metrics: { durationMs: duration, rows: rowCount, mismatches },
    error: success ? null : `Time: ${duration.toFixed(2)}ms, Rows: ${rowCount}, mismatches: ${mismatches} (Expected: ${COUNT}, Limit: 500ms)`,
  };
  } finally { await db.close(); }
}
