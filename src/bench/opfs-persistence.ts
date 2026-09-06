import { DatabaseService } from '../lib/db';
import type { BenchmarkResult } from './opfs-throughput';
import { BENCHMARK_INPUTS, benchmarkRandom } from './inputs';

/** Close the final client, require a new database owner, and compare every restored value. */
export async function runPersistenceBenchmark(): Promise<BenchmarkResult> {
  const metrics: Record<string, number> = {};
  const started = performance.now();
  let writer: DatabaseService | undefined, reader: DatabaseService | undefined;
  try {
    const random = benchmarkRandom(BENCHMARK_INPUTS.persistenceSeed);
    const points = Array.from({ length: BENCHMARK_INPUTS.persistenceRows }, (_, i) => ({
      eventTime: BENCHMARK_INPUTS.epochMs + i * 1000, ingestTime: BENCHMARK_INPUTS.epochMs + i * 1000 + 100,
      value: random() * 1000, metadata: { index: i, seed: BENCHMARK_INPUTS.persistenceSeed },
    }));
    writer = new DatabaseService(); await writer.init();
    await writer.clearSeries('bench_persistence_verify');
    const writeStart = performance.now();
    await writer.insertPoints(points, 'bench_persistence_verify'); await writer.flush();
    metrics.writeDurationMs = performance.now() - writeStart;
    const original = await writer.ownerInfo();
    if (original.clients !== 1) throw new Error('Persistence qualification requires exclusive clients; other database tabs are open');
    await writer.close(); writer = undefined;
    const reopenStart = performance.now();
    reader = new DatabaseService(); await reader.init();
    metrics.reloadDurationMs = performance.now() - reopenStart;
    const reopened = await reader.ownerInfo();
    if (original.instance === reopened.instance) throw new Error('The original worker is still alive; this is not a restart');
    metrics.newOwner = 1;
    const verifyStart = performance.now();
    const restored = await reader.querySeries('bench_persistence_verify');
    metrics.verifyDurationMs = performance.now() - verifyStart;
    metrics.retrievedRows = restored.values.length;
    if (restored.values.length !== points.length || points.some((point, index) =>
      restored.timestamps[index] !== point.eventTime || restored.values[index] !== point.value)) throw new Error('Restored values differ after worker termination');
    const metadata = await reader.executeQuery<{ metadata: string }>('SELECT metadata FROM points WHERE series_id = ? ORDER BY t_event', ['bench_persistence_verify']);
    if (metadata.some((row, index) => JSON.parse(row.metadata).index !== index)) throw new Error('Restored metadata differs after worker termination');
    await reader.clearSeries('bench_persistence_verify');
    metrics.totalDurationMs = performance.now() - started;
    return { name: 'OPFS Persistence Verification', success: true, metrics, error: null };
  } catch (error) {
    metrics.totalDurationMs = performance.now() - started;
    return { name: 'OPFS Persistence Verification', success: false, metrics, error: String(error) };
  } finally { await writer?.close(); await reader?.close(); }
}
