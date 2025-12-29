import { runOpfsBenchmark } from './opfs-throughput';
import { runPersistenceBenchmark } from './opfs-persistence';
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

  const suite: BenchFn[] = [runOpfsBenchmark, runPersistenceBenchmark, runJoinBenchmark, runCanvasBenchmark];
  let allPassed = true;

  for (const bench of suite) {
    append(`> Starting ${bench.name ?? 'Benchmark'}...`, '#fff');
    try {
      const res = await bench();
      if (res.success) {
        // Format metrics based on what's available
        let metricsStr: string;
        if (res.metrics.totalDurationMs !== undefined && res.metrics.retrievedRows !== undefined) {
          // Persistence benchmark
          metricsStr = `${res.metrics.totalDurationMs.toFixed(2)}ms, ${res.metrics.retrievedRows} rows verified`;
        } else if (res.metrics.durationMs !== undefined) {
          metricsStr = `${res.metrics.durationMs.toFixed(2)}ms`;
        } else if (res.metrics.fps !== undefined) {
          metricsStr = `${res.metrics.fps.toFixed(1)} fps, P99: ${res.metrics.p99FrameMs?.toFixed(1)}ms`;
        } else {
          metricsStr = JSON.stringify(res.metrics);
        }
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
