import { DatabaseService } from '../lib/db';
import { BiTemporalPoint } from '../lib/types';
import type { BenchmarkResult } from './opfs-throughput';
import { BENCHMARK_INPUTS, benchmarkRandom } from './inputs';

export async function runJoinBenchmark(): Promise<BenchmarkResult> {
  const db = new DatabaseService();
  try {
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

  await db.clearSeries('bench_join_a'); await db.clearSeries('bench_join_b');
  await db.insertPoints(pointsA, 'bench_join_a');
  await db.insertPoints(pointsB, 'bench_join_b');

  const start = performance.now();
  const result = await db.runAsofJoin('bench_join_a', 'bench_join_b');
  const duration = performance.now() - start;

  const rowCount = result.timestamps.length;
  const left = [...pointsA].reverse(), right = [...pointsB].reverse();
  let cursor = -1, mismatches = 0;
  for (let i = 0; i < left.length; i++) {
    while (cursor + 1 < right.length && right[cursor + 1].eventTime <= left[i].eventTime) cursor++;
    const expected = cursor < 0 ? NaN : right[cursor].value;
    if (result.timestamps[i] !== left[i].eventTime || result.leftVals[i] !== left[i].value ||
      !(result.rightVals[i] === expected || (Number.isNaN(result.rightVals[i]) && Number.isNaN(expected)))) mismatches++;
  }
  const success = duration < 50 && rowCount === COUNT && mismatches === 0;

  return {
    name: 'ASOF JOIN Latency (100k rows)',
    success,
    metrics: { durationMs: duration, rows: rowCount, mismatches, ...result.timing,
      ...(result.queryMs !== undefined ? { queryMs: result.queryMs, conversionMs: result.conversionMs ?? 0 } : {}) },
    error: success ? null : `Time: ${duration.toFixed(2)}ms, rows: ${rowCount}, mismatches: ${mismatches} (Limit: 50ms)`,
  };
  } finally { await db.close(); }
}
