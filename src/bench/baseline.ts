/**
 * Benchmark Baseline Definitions
 *
 * Defines expected performance thresholds for CI regression detection.
 * These thresholds represent the minimum acceptable performance for each benchmark.
 *
 * Threshold Philosophy:
 * - Thresholds are set conservatively (looser than ideal) to avoid flaky CI
 * - Production targets (shown in apps/bench/index.html) are more aggressive
 * - CI thresholds allow for some variance in shared CI runners
 */

/**
 * Baseline threshold configuration for a single benchmark
 */
export interface BaselineThreshold {
  /** Human-readable description of the threshold */
  description: string;
  /** Metric key in the benchmark result */
  metricKey: string;
  /** Threshold value */
  threshold: number;
  /** Direction of comparison: 'lt' = value must be < threshold, 'gt' = value must be > threshold */
  direction: 'lt' | 'gt' | 'gte';
  /** Unit for display purposes */
  unit: string;
}

/**
 * Complete baseline configuration for a benchmark
 */
export interface BenchmarkBaseline {
  /** Benchmark name (must match result.name) */
  name: string;
  /** Thresholds to check (all must pass) */
  thresholds: BaselineThreshold[];
}

/**
 * Result of comparing a benchmark against its baseline
 */
export interface BaselineComparisonResult {
  /** Benchmark name */
  name: string;
  /** Overall pass/fail for this benchmark */
  passed: boolean;
  /** Individual threshold results */
  thresholdResults: {
    description: string;
    passed: boolean;
    actual: number;
    threshold: number;
    direction: 'lt' | 'gt' | 'gte';
    unit: string;
  }[];
  /** Error message if benchmark itself failed */
  benchmarkError: string | null;
}

/**
 * Baseline definitions for all benchmarks
 *
 * These are CI-safe thresholds (more lenient than production targets):
 * - OPFS: 500ms limit (production: <500ms)
 * - ASOF: 100ms limit (production: <50ms)
 * - Canvas: 30fps minimum (production: 60fps)
 * - Persistence: Just needs to succeed (row count verification)
 */
export const BENCHMARK_BASELINES: BenchmarkBaseline[] = [
  {
    name: 'OPFS Throughput (100k writes)',
    thresholds: [
      {
        description: 'Write duration',
        metricKey: 'durationMs',
        threshold: 500,
        direction: 'lt',
        unit: 'ms',
      },
      {
        description: 'Row count',
        metricKey: 'rows',
        threshold: 100000,
        direction: 'gte',
        unit: 'rows',
      },
    ],
  },
  {
    name: 'OPFS Persistence Verification',
    thresholds: [
      {
        description: 'Retrieved rows',
        metricKey: 'retrievedRows',
        threshold: 999, // Must be >= 1000 (we write 1000 rows)
        direction: 'gt',
        unit: 'rows',
      },
      {
        description: 'Total duration',
        metricKey: 'totalDurationMs',
        threshold: 5000, // 5s timeout for persistence test
        direction: 'lt',
        unit: 'ms',
      },
    ],
  },
  {
    name: 'ASOF JOIN Latency (100k rows)',
    thresholds: [
      {
        description: 'Join duration',
        metricKey: 'durationMs',
        threshold: 100, // CI threshold: 100ms (production: 50ms)
        direction: 'lt',
        unit: 'ms',
      },
    ],
  },
  {
    name: 'Canvas FPS (100k points)',
    thresholds: [
      {
        description: 'Frames per second',
        metricKey: 'fps',
        threshold: 30, // CI threshold: 30fps (production: 60fps)
        direction: 'gt',
        unit: 'fps',
      },
      {
        description: 'P99 frame time',
        metricKey: 'p99FrameMs',
        threshold: 64, // CI threshold: 64ms (production: 32ms)
        direction: 'lt',
        unit: 'ms',
      },
    ],
  },
];

/**
 * Find baseline configuration for a benchmark by name
 */
export function findBaseline(benchmarkName: string): BenchmarkBaseline | undefined {
  return BENCHMARK_BASELINES.find((b) => b.name === benchmarkName);
}

/**
 * Compare a single benchmark result against its baseline
 */
export function compareToBaseline(result: {
  name: string;
  success: boolean;
  metrics: Record<string, number>;
  error: string | null;
}): BaselineComparisonResult {
  const baseline = findBaseline(result.name);

  // If benchmark crashed or failed internally, report that
  if (!result.success) {
    return {
      name: result.name,
      passed: false,
      thresholdResults: [],
      benchmarkError: result.error,
    };
  }

  // If no baseline defined, pass by default (with warning in logs)
  if (!baseline) {
    return {
      name: result.name,
      passed: true,
      thresholdResults: [],
      benchmarkError: null,
    };
  }

  const thresholdResults = baseline.thresholds.map((threshold) => {
    const actual = result.metrics[threshold.metricKey];
    const actualDefined = actual !== undefined && !Number.isNaN(actual);

    let passed = false;
    if (actualDefined) {
      if (threshold.direction === 'lt') {
        passed = actual < threshold.threshold;
      } else if (threshold.direction === 'gte') {
        passed = actual >= threshold.threshold;
      } else {
        passed = actual > threshold.threshold;
      }
    }

    return {
      description: threshold.description,
      passed,
      actual: actualDefined ? actual : NaN,
      threshold: threshold.threshold,
      direction: threshold.direction,
      unit: threshold.unit,
    };
  });

  return {
    name: result.name,
    passed: thresholdResults.every((r) => r.passed),
    thresholdResults,
    benchmarkError: null,
  };
}

/**
 * Compare all benchmark results against baselines
 */
export function compareAllToBaselines(
  results: Array<{
    name: string;
    success: boolean;
    metrics: Record<string, number>;
    error: string | null;
  }>
): {
  comparisons: BaselineComparisonResult[];
  allPassed: boolean;
  passCount: number;
  failCount: number;
} {
  const comparisons = results.map(compareToBaseline);
  const passCount = comparisons.filter((c) => c.passed).length;
  const failCount = comparisons.filter((c) => !c.passed).length;

  return {
    comparisons,
    allPassed: failCount === 0,
    passCount,
    failCount,
  };
}

/**
 * Format comparison results for console output
 */
export function formatComparisonResults(comparisons: BaselineComparisonResult[]): string {
  const lines: string[] = [];
  lines.push('');
  lines.push('='.repeat(60));
  lines.push('BASELINE COMPARISON RESULTS');
  lines.push('='.repeat(60));

  for (const comp of comparisons) {
    const status = comp.passed ? 'PASS' : 'FAIL';
    const icon = comp.passed ? '[OK]' : '[X]';
    lines.push('');
    lines.push(`${icon} ${comp.name}: ${status}`);

    if (comp.benchmarkError) {
      lines.push(`    Error: ${comp.benchmarkError}`);
    }

    for (const tr of comp.thresholdResults) {
      const trStatus = tr.passed ? 'OK' : 'FAIL';
      const comparison = tr.direction === 'lt' ? '<' : tr.direction === 'gte' ? '>=' : '>';
      const actualStr = Number.isNaN(tr.actual) ? 'N/A' : tr.actual.toFixed(2);
      lines.push(
        `    ${trStatus}: ${tr.description}: ${actualStr}${tr.unit} (threshold: ${comparison} ${tr.threshold}${tr.unit})`
      );
    }
  }

  lines.push('');
  lines.push('='.repeat(60));

  const passCount = comparisons.filter((c) => c.passed).length;
  const totalCount = comparisons.length;
  const summary = passCount === totalCount ? 'ALL BENCHMARKS PASSED' : `${passCount}/${totalCount} BENCHMARKS PASSED`;
  lines.push(summary);
  lines.push('='.repeat(60));

  return lines.join('\n');
}
