import { runOpfsBenchmark } from './opfs-throughput';
import { runPersistenceBenchmark } from './opfs-persistence';
import { runJoinBenchmark } from './duckdb-join';
import { runCanvasBenchmark } from './canvas-fps';
import { BENCHMARK_INPUTS } from './inputs';
import {
  compareAllToBaselines,
  formatComparisonResults,
  type BaselineComparisonResult,
} from './baseline';

type BenchFn = () => Promise<{
  name: string;
  success: boolean;
  metrics: Record<string, number>;
  error: string | null;
}>;

/**
 * Benchmark result structure for JSON export
 */
interface BenchmarkResultJSON {
  name: string;
  success: boolean;
  metrics: Record<string, number>;
  error: string | null;
  baselineComparison: {
    passed: boolean;
    thresholds: Array<{
      description: string;
      passed: boolean;
      actual: number;
      threshold: number;
      direction: 'lt' | 'gt' | 'gte';
      unit: string;
    }>;
  } | null;
}

/**
 * Complete benchmark run output for CI
 */
interface BenchmarkRunOutput {
  inputs: typeof BENCHMARK_INPUTS;
  environment: { userAgent: string; hardwareConcurrency: number; crossOriginIsolated: boolean };
  timestamp: string;
  allPassed: boolean;
  baselineAllPassed: boolean;
  results: BenchmarkResultJSON[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    baselinePassed: number;
    baselineFailed: number;
  };
}

async function main() {
  const output = document.getElementById('results');
  if (!output) {
    throw new Error('Missing #results container');
  }

  const append = (text: string, color = '#bbb', className = '') => {
    const div = document.createElement('div');
    div.textContent = text;
    div.style.color = color;
    if (className) {
      div.className = className;
    }
    output.appendChild(div);
    console.log(text);
  };

  append('Running D4DA Substrate Benchmarks...', '#00ff41', 'pass');

  const suite: BenchFn[] = [runOpfsBenchmark, runPersistenceBenchmark, runJoinBenchmark, runCanvasBenchmark];
  const results: Array<{
    name: string;
    success: boolean;
    metrics: Record<string, number>;
    error: string | null;
  }> = [];

  for (const bench of suite) {
    append(`> Starting ${bench.name ?? 'Benchmark'}...`, '#fff', 'info');
    try {
      const res = await bench();
      results.push(res);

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
          '#00ff41',
          'pass'
        );
      } else {
        append(`  FAIL: ${res.error ?? 'Unknown error'}`, '#ff5555', 'fail');
      }
    } catch (err) {
      const errorResult = {
        name: bench.name ?? 'Unknown Benchmark',
        success: false,
        metrics: {},
        error: String(err),
      };
      results.push(errorResult);
      append(`  CRASH: ${String(err)}`, '#ff5555', 'fail');
    }
  }

  // Compare against baselines
  const baselineResults = compareAllToBaselines(results);

  // Display baseline comparison summary
  append('', '#bbb');
  append('='.repeat(50), '#00ff41');
  append('BASELINE COMPARISON', '#00ff41', 'pass');
  append('='.repeat(50), '#00ff41');

  for (const comp of baselineResults.comparisons) {
    const status = comp.passed ? 'BASELINE PASS' : 'BASELINE FAIL';
    const color = comp.passed ? '#00ff41' : '#ff5555';
    const className = comp.passed ? 'pass' : 'fail';

    append(`  ${comp.name}: ${status}`, color, className);

    if (comp.benchmarkError) {
      append(`    Error: ${comp.benchmarkError}`, '#ff5555', 'fail');
    }

    for (const tr of comp.thresholdResults) {
      const trColor = tr.passed ? '#88ff88' : '#ffaaaa';
      const comparison = tr.direction === 'lt' ? '<' : tr.direction === 'gte' ? '>=' : '>';
      const actualStr = Number.isNaN(tr.actual) ? 'N/A' : tr.actual.toFixed(2);
      append(
        `    ${tr.passed ? 'OK' : 'X'}: ${tr.description}: ${actualStr}${tr.unit} (${comparison} ${tr.threshold}${tr.unit})`,
        trColor,
        tr.passed ? 'pass' : 'fail'
      );
    }
  }

  append('', '#bbb');
  append('='.repeat(50), '#00ff41');
  const summaryColor = baselineResults.allPassed ? '#00ff41' : '#ff5555';
  const summaryText = baselineResults.allPassed
    ? 'ALL BASELINES PASSED'
    : `${baselineResults.passCount}/${baselineResults.passCount + baselineResults.failCount} BASELINES PASSED`;
  append(summaryText, summaryColor, baselineResults.allPassed ? 'pass' : 'fail');
  append('='.repeat(50), '#00ff41');

  // Log formatted results to console
  console.log(formatComparisonResults(baselineResults.comparisons));

  // Build JSON output for CI
  const jsonOutput: BenchmarkRunOutput = {
    inputs: BENCHMARK_INPUTS,
    environment: { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency,
      crossOriginIsolated: globalThis.crossOriginIsolated },
    timestamp: new Date().toISOString(),
    allPassed: results.every(r => r.success),
    baselineAllPassed: baselineResults.allPassed,
    results: results.map((r, i) => ({
      ...r,
      baselineComparison: baselineResults.comparisons[i] ? {
        passed: baselineResults.comparisons[i].passed,
        thresholds: baselineResults.comparisons[i].thresholdResults,
      } : null,
    })),
    summary: {
      total: results.length,
      passed: results.filter(r => r.success).length,
      failed: results.filter(r => !r.success).length,
      baselinePassed: baselineResults.passCount,
      baselineFailed: baselineResults.failCount,
    },
  };

  // Expose results for CI automation
  const allPassed = results.every(r => r.success);
  (window as any).__BENCHMARK_COMPLETE__ = true;
  (window as any).__BENCHMARK_SUCCESS__ = allPassed;
  (window as any).__BENCHMARK_BASELINE_PASSED__ = baselineResults.allPassed;
  (window as any).__BENCHMARK_RESULTS__ = jsonOutput;

  // Also log JSON to console for easy extraction
  console.log('\n__BENCHMARK_JSON_START__');
  console.log(JSON.stringify(jsonOutput, null, 2));
  console.log('__BENCHMARK_JSON_END__\n');
}

main().catch((err) => {
  console.error(err);
  (window as any).__BENCHMARK_COMPLETE__ = true;
  (window as any).__BENCHMARK_SUCCESS__ = false;
  (window as any).__BENCHMARK_BASELINE_PASSED__ = false;
  (window as any).__BENCHMARK_RESULTS__ = {
    timestamp: new Date().toISOString(),
    allPassed: false,
    baselineAllPassed: false,
    results: [],
    summary: { total: 0, passed: 0, failed: 0, baselinePassed: 0, baselineFailed: 0 },
    error: String(err),
  };
});
