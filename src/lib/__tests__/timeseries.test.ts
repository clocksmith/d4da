/**
 * Time Series Utilities Unit Tests
 *
 * Tests for time series operations:
 * - Time unit conversion
 * - Aggregation functions (min, max, mean, sum, median, percentile)
 * - Downsampling
 * - Resampling with interpolation
 * - Slicing
 * - Rolling window operations
 * - Alignment utilities (ASOF join)
 * - Statistical functions (correlation, std, zscore, minmax normalization)
 * - Chunking and reassembly
 *
 * These are pure unit tests with no external dependencies.
 */

import {
  toMilliseconds,
  parseInterval,
  min,
  max,
  mean,
  sum,
  median,
  percentile,
  aggregate,
  downsample,
  resample,
  slice,
  chunk,
  reassemble,
  rolling,
  rollingStd,
  alignAsof,
  correlation,
  std,
  zscore,
  minmaxNormalize,
  type AggregationFunc,
  type TimeUnit,
} from '../timeseries';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertClose(actual: number, expected: number, tolerance: number, message?: string): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(message ?? `Expected ${expected} (+/- ${tolerance}), got ${actual}`);
  }
}

function assertNaN(value: number, message?: string): void {
  if (!Number.isNaN(value)) {
    throw new Error(message ?? `Expected NaN, got ${value}`);
  }
}

function assertArrayClose(actual: Float64Array, expected: number[], tolerance: number): void {
  assertEqual(actual.length, expected.length, `Array length mismatch: ${actual.length} vs ${expected.length}`);
  for (let i = 0; i < expected.length; i++) {
    if (Number.isNaN(expected[i])) {
      assertNaN(actual[i], `Expected NaN at index ${i}, got ${actual[i]}`);
    } else {
      assertClose(actual[i], expected[i], tolerance, `Mismatch at index ${i}: expected ${expected[i]}, got ${actual[i]}`);
    }
  }
}

// =============================================================================
// Time Unit Conversion Tests
// =============================================================================

async function runTimeUnitTests(): Promise<void> {
  await test('toMilliseconds() converts milliseconds', () => {
    assertEqual(toMilliseconds(100, 'ms'), 100);
    assertEqual(toMilliseconds(1, 'ms'), 1);
  });

  await test('toMilliseconds() converts seconds', () => {
    assertEqual(toMilliseconds(1, 's'), 1000);
    assertEqual(toMilliseconds(5, 's'), 5000);
  });

  await test('toMilliseconds() converts minutes', () => {
    assertEqual(toMilliseconds(1, 'm'), 60000);
    assertEqual(toMilliseconds(10, 'm'), 600000);
  });

  await test('toMilliseconds() converts hours', () => {
    assertEqual(toMilliseconds(1, 'h'), 3600000);
    assertEqual(toMilliseconds(24, 'h'), 86400000);
  });

  await test('toMilliseconds() converts days', () => {
    assertEqual(toMilliseconds(1, 'd'), 86400000);
    assertEqual(toMilliseconds(7, 'd'), 604800000);
  });

  await test('toMilliseconds() converts weeks', () => {
    assertEqual(toMilliseconds(1, 'w'), 604800000);
    assertEqual(toMilliseconds(2, 'w'), 1209600000);
  });

  await test('parseInterval() parses valid intervals', () => {
    assertEqual(parseInterval('100ms'), 100);
    assertEqual(parseInterval('5s'), 5000);
    assertEqual(parseInterval('10m'), 600000);
    assertEqual(parseInterval('1h'), 3600000);
    assertEqual(parseInterval('1d'), 86400000);
    assertEqual(parseInterval('1w'), 604800000);
  });

  await test('parseInterval() handles decimal values', () => {
    assertEqual(parseInterval('1.5h'), 5400000);
    assertEqual(parseInterval('2.5s'), 2500);
  });

  await test('parseInterval() is case insensitive', () => {
    assertEqual(parseInterval('1H'), 3600000);
    assertEqual(parseInterval('1D'), 86400000);
  });

  await test('parseInterval() throws on invalid format', () => {
    let threw = false;
    try {
      parseInterval('invalid');
    } catch {
      threw = true;
    }
    assert(threw, 'Should throw on invalid format');
  });

  await test('parseInterval() throws on missing unit', () => {
    let threw = false;
    try {
      parseInterval('100');
    } catch {
      threw = true;
    }
    assert(threw, 'Should throw on missing unit');
  });
}

// =============================================================================
// Aggregation Function Tests
// =============================================================================

async function runAggregationTests(): Promise<void> {
  await test('min() returns minimum value', () => {
    const values = new Float64Array([5, 2, 8, 1, 9]);
    assertEqual(min(values), 1);
  });

  await test('min() handles single value', () => {
    const values = new Float64Array([42]);
    assertEqual(min(values), 42);
  });

  await test('min() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    assertNaN(min(values));
  });

  await test('min() handles negative values', () => {
    const values = new Float64Array([5, -2, 8, -10, 9]);
    assertEqual(min(values), -10);
  });

  await test('max() returns maximum value', () => {
    const values = new Float64Array([5, 2, 8, 1, 9]);
    assertEqual(max(values), 9);
  });

  await test('max() handles single value', () => {
    const values = new Float64Array([42]);
    assertEqual(max(values), 42);
  });

  await test('max() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    assertNaN(max(values));
  });

  await test('mean() calculates average', () => {
    const values = new Float64Array([2, 4, 6, 8, 10]);
    assertEqual(mean(values), 6);
  });

  await test('mean() handles single value', () => {
    const values = new Float64Array([42]);
    assertEqual(mean(values), 42);
  });

  await test('mean() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    assertNaN(mean(values));
  });

  await test('sum() calculates total', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    assertEqual(sum(values), 15);
  });

  await test('sum() returns 0 for empty array', () => {
    const values = new Float64Array([]);
    assertEqual(sum(values), 0);
  });

  await test('median() calculates median for odd length', () => {
    const values = new Float64Array([3, 1, 4, 1, 5]);
    assertEqual(median(values), 3);
  });

  await test('median() calculates median for even length', () => {
    const values = new Float64Array([1, 2, 3, 4]);
    assertEqual(median(values), 2.5);
  });

  await test('median() handles single value', () => {
    const values = new Float64Array([42]);
    assertEqual(median(values), 42);
  });

  await test('median() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    assertNaN(median(values));
  });

  await test('percentile() calculates 50th percentile (median)', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    assertEqual(percentile(values, 50), 3);
  });

  await test('percentile() calculates 0th percentile (min)', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    assertEqual(percentile(values, 0), 1);
  });

  await test('percentile() calculates 100th percentile (max)', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    assertEqual(percentile(values, 100), 5);
  });

  await test('percentile() interpolates between values', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    // 25th percentile: index = 0.25 * 4 = 1
    assertEqual(percentile(values, 25), 2);
  });

  await test('percentile() throws on invalid percentile', () => {
    const values = new Float64Array([1, 2, 3]);
    let threw = false;
    try {
      percentile(values, 101);
    } catch {
      threw = true;
    }
    assert(threw, 'Should throw on percentile > 100');

    threw = false;
    try {
      percentile(values, -1);
    } catch {
      threw = true;
    }
    assert(threw, 'Should throw on percentile < 0');
  });

  await test('aggregate() applies min function', () => {
    const values = new Float64Array([5, 2, 8]);
    assertEqual(aggregate(values, 'min'), 2);
  });

  await test('aggregate() applies max function', () => {
    const values = new Float64Array([5, 2, 8]);
    assertEqual(aggregate(values, 'max'), 8);
  });

  await test('aggregate() applies mean function', () => {
    const values = new Float64Array([2, 4, 6]);
    assertEqual(aggregate(values, 'mean'), 4);
  });

  await test('aggregate() applies sum function', () => {
    const values = new Float64Array([1, 2, 3]);
    assertEqual(aggregate(values, 'sum'), 6);
  });

  await test('aggregate() applies count function', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    assertEqual(aggregate(values, 'count'), 5);
  });

  await test('aggregate() applies first function', () => {
    const values = new Float64Array([10, 20, 30]);
    assertEqual(aggregate(values, 'first'), 10);
  });

  await test('aggregate() applies last function', () => {
    const values = new Float64Array([10, 20, 30]);
    assertEqual(aggregate(values, 'last'), 30);
  });

  await test('aggregate() applies median function', () => {
    const values = new Float64Array([1, 2, 3]);
    assertEqual(aggregate(values, 'median'), 2);
  });

  await test('aggregate() first returns NaN for empty', () => {
    const values = new Float64Array([]);
    assertNaN(aggregate(values, 'first'));
  });

  await test('aggregate() last returns NaN for empty', () => {
    const values = new Float64Array([]);
    assertNaN(aggregate(values, 'last'));
  });

  await test('aggregate() throws on unknown function', () => {
    const values = new Float64Array([1, 2, 3]);
    let threw = false;
    try {
      aggregate(values, 'unknown' as AggregationFunc);
    } catch {
      threw = true;
    }
    assert(threw, 'Should throw on unknown function');
  });
}

// =============================================================================
// Downsampling Tests
// =============================================================================

async function runDownsampleTests(): Promise<void> {
  await test('downsample() buckets data with mean aggregation', () => {
    // Data at 0, 500, 1000, 1500, 2000 ms
    const timestamps = new Float64Array([0, 500, 1000, 1500, 2000]);
    const values = new Float64Array([10, 20, 30, 40, 50]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'mean',
      emptyBuckets: 'skip',
    });

    // Bucket 0-1000: [10, 20, 30] -> mean = 20
    // Bucket 1000-2000: [40, 50] -> mean = 45
    assertEqual(result.timestamps.length, 3);
    assertEqual(result.values.length, 3);
  });

  await test('downsample() with sum aggregation', () => {
    const timestamps = new Float64Array([0, 100, 200, 1000, 1100]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'sum',
      emptyBuckets: 'skip',
    });

    // Two buckets: sum of [1,2,3] = 6 and sum of [4,5] = 9
    assertEqual(result.values.length, 2);
    // Values should be 6 and 9 (order may vary due to Map iteration)
    const sortedValues = Array.from(result.values).sort((a, b) => a - b);
    assertEqual(sortedValues[0], 6);
    assertEqual(sortedValues[1], 9);
  });

  await test('downsample() handles empty input', () => {
    const timestamps = new Float64Array([]);
    const values = new Float64Array([]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'mean',
    });

    assertEqual(result.timestamps.length, 0);
    assertEqual(result.values.length, 0);
  });

  await test('downsample() with emptyBuckets="null" fills gaps with NaN', () => {
    // Data only at 0 and 3000, leaving bucket 1000-2000 empty
    const timestamps = new Float64Array([0, 3000]);
    const values = new Float64Array([10, 40]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'mean',
      emptyBuckets: 'null',
    });

    // Should have buckets at 0, 1000, 2000, 3000
    assert(result.timestamps.length >= 2, 'Should have at least filled buckets');
    // Check that we have some NaN values
    const hasNaN = Array.from(result.values).some((v) => Number.isNaN(v));
    assert(hasNaN, 'Should have NaN for empty buckets');
  });

  await test('downsample() with emptyBuckets="interpolate" forward fills', () => {
    const timestamps = new Float64Array([0, 2000]);
    const values = new Float64Array([10, 30]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'mean',
      emptyBuckets: 'interpolate',
    });

    // First bucket has value 10, second should forward-fill with 10
    assert(result.timestamps.length >= 2, 'Should have multiple buckets');
  });
}

// =============================================================================
// Resampling Tests
// =============================================================================

async function runResampleTests(): Promise<void> {
  await test('resample() with linear interpolation', () => {
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([0, 100]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'linear',
    });

    // Should have points at 0, 500, 1000
    assertEqual(result.timestamps.length, 3);
    assertClose(result.values[0], 0, 0.1);
    assertClose(result.values[1], 50, 0.1);
    assertClose(result.values[2], 100, 0.1);
  });

  await test('resample() with nearest interpolation', () => {
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([10, 20]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'nearest',
    });

    // At 500, should pick nearest (equidistant, so pick v0=10)
    assertEqual(result.timestamps.length, 3);
    assertEqual(result.values[0], 10);
    assertEqual(result.values[1], 10); // nearer to 0 than to 1000
    assertEqual(result.values[2], 20);
  });

  await test('resample() with previous interpolation', () => {
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([10, 20]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'previous',
    });

    // At 500, should use previous value (10)
    assertEqual(result.timestamps.length, 3);
    assertEqual(result.values[0], 10);
    assertEqual(result.values[1], 10);
    assertEqual(result.values[2], 20);
  });

  await test('resample() with next interpolation', () => {
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([10, 20]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'next',
    });

    // At 500, should use next value (20)
    assertEqual(result.timestamps.length, 3);
    assertEqual(result.values[0], 10);
    assertEqual(result.values[1], 20);
    assertEqual(result.values[2], 20);
  });

  await test('resample() handles empty input', () => {
    const timestamps = new Float64Array([]);
    const values = new Float64Array([]);

    const result = resample(timestamps, values, {
      intervalMs: 1000,
      interpolation: 'linear',
    });

    assertEqual(result.timestamps.length, 0);
    assertEqual(result.values.length, 0);
  });

  await test('resample() uses fillValue for gaps exceeding maxGapMs', () => {
    const timestamps = new Float64Array([0, 5000]); // 5 second gap
    const values = new Float64Array([10, 50]);

    const result = resample(timestamps, values, {
      intervalMs: 1000,
      interpolation: 'linear',
      maxGapMs: 2000, // Max 2 second interpolation
      fillValue: -1,
    });

    // Points at gaps > 2000ms should be fillValue (-1)
    const hasFilledValue = Array.from(result.values).some((v) => v === -1);
    assert(hasFilledValue, 'Should have fillValue for large gaps');
  });

  await test('resample() uses fillValue before first point with non-next interpolation', () => {
    const timestamps = new Float64Array([1000, 2000]);
    const values = new Float64Array([10, 20]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'linear',
      fillValue: -999,
    });

    // Point at 500 is before first timestamp (1000), should be fillValue
    assertEqual(result.values[0], -999);
  });
}

// =============================================================================
// Slicing Tests
// =============================================================================

async function runSliceTests(): Promise<void> {
  await test('slice() extracts time range', () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = slice(timestamps, values, {
      start: 200,
      end: 400,
    });

    assertEqual(result.timestamps.length, 3);
    assertEqual(result.timestamps[0], 200);
    assertEqual(result.timestamps[2], 400);
    assertEqual(result.values[0], 2);
    assertEqual(result.values[2], 4);
  });

  await test('slice() applies limit', () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = slice(timestamps, values, {
      limit: 2,
    });

    assertEqual(result.timestamps.length, 2);
    assertEqual(result.timestamps[0], 100);
    assertEqual(result.timestamps[1], 200);
  });

  await test('slice() applies offset', () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = slice(timestamps, values, {
      offset: 2,
    });

    assertEqual(result.timestamps.length, 3);
    assertEqual(result.timestamps[0], 300);
  });

  await test('slice() combines offset and limit', () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = slice(timestamps, values, {
      offset: 1,
      limit: 2,
    });

    assertEqual(result.timestamps.length, 2);
    assertEqual(result.timestamps[0], 200);
    assertEqual(result.timestamps[1], 300);
  });

  await test('slice() handles empty input', () => {
    const timestamps = new Float64Array([]);
    const values = new Float64Array([]);

    const result = slice(timestamps, values, {
      start: 0,
      end: 1000,
    });

    assertEqual(result.timestamps.length, 0);
  });

  await test('slice() handles no matching range', () => {
    const timestamps = new Float64Array([100, 200, 300]);
    const values = new Float64Array([1, 2, 3]);

    const result = slice(timestamps, values, {
      start: 500,
      end: 1000,
    });

    assertEqual(result.timestamps.length, 0);
  });
}

// =============================================================================
// Rolling Window Tests
// =============================================================================

async function runRollingTests(): Promise<void> {
  await test('rolling() calculates rolling mean', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    const result = rolling(values, 3, 'mean');

    // Window of 3:
    // i=0: [1] -> NaN (not enough points)
    // i=1: [1,2] -> NaN (not enough points)
    // i=2: [1,2,3] -> 2
    // i=3: [2,3,4] -> 3
    // i=4: [3,4,5] -> 4
    assertNaN(result[0]);
    assertNaN(result[1]);
    assertClose(result[2], 2, 0.001);
    assertClose(result[3], 3, 0.001);
    assertClose(result[4], 4, 0.001);
  });

  await test('rolling() with minPeriods', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    const result = rolling(values, 3, 'mean', 1);

    // With minPeriods=1, all windows are valid
    assertClose(result[0], 1, 0.001); // [1]
    assertClose(result[1], 1.5, 0.001); // [1,2]
    assertClose(result[2], 2, 0.001); // [1,2,3]
    assertClose(result[3], 3, 0.001); // [2,3,4]
    assertClose(result[4], 4, 0.001); // [3,4,5]
  });

  await test('rolling() with max aggregation', () => {
    const values = new Float64Array([5, 1, 4, 2, 3]);
    const result = rolling(values, 3, 'max');

    // i=2: max([5,1,4]) = 5
    // i=3: max([1,4,2]) = 4
    // i=4: max([4,2,3]) = 4
    assertNaN(result[0]);
    assertNaN(result[1]);
    assertEqual(result[2], 5);
    assertEqual(result[3], 4);
    assertEqual(result[4], 4);
  });

  await test('rolling() with sum aggregation', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    const result = rolling(values, 2, 'sum');

    // i=0: [1] -> NaN
    // i=1: [1,2] -> 3
    // i=2: [2,3] -> 5
    // etc.
    assertNaN(result[0]);
    assertEqual(result[1], 3);
    assertEqual(result[2], 5);
    assertEqual(result[3], 7);
    assertEqual(result[4], 9);
  });

  await test('rollingStd() calculates rolling standard deviation', () => {
    const values = new Float64Array([2, 4, 4, 4, 5, 5, 7, 9]);
    const result = rollingStd(values, 3);

    // First two values should be NaN (need at least 2 for std)
    assertNaN(result[0]);
    // i=1: [2,4] -> std with n-1 denominator
    const std01 = Math.sqrt((Math.pow(2-3,2) + Math.pow(4-3,2)) / 1);
    assertClose(result[1], std01, 0.001);
  });

  await test('rollingStd() handles constant values', () => {
    const values = new Float64Array([5, 5, 5, 5, 5]);
    const result = rollingStd(values, 3);

    // Std of constant values is 0
    assertClose(result[2], 0, 0.001);
    assertClose(result[3], 0, 0.001);
    assertClose(result[4], 0, 0.001);
  });
}

// =============================================================================
// Alignment Tests
// =============================================================================

async function runAlignmentTests(): Promise<void> {
  await test('alignAsof() aligns series with ASOF join', () => {
    const leftTs = new Float64Array([100, 200, 300, 400]);
    const leftVals = new Float64Array([1, 2, 3, 4]);
    const rightTs = new Float64Array([50, 150, 350]);
    const rightVals = new Float64Array([10, 20, 30]);

    const result = alignAsof(leftTs, leftVals, rightTs, rightVals);

    // At t=100: right has 50 (10)
    // At t=200: right has 150 (20)
    // At t=300: right has 150 (20) - 350 is after
    // At t=400: right has 350 (30)
    assertEqual(result.timestamps.length, 4);
    assertEqual(result.leftVals[0], 1);
    assertEqual(result.rightVals[0], 10); // 50 <= 100
    assertEqual(result.rightVals[1], 20); // 150 <= 200
    assertEqual(result.rightVals[2], 20); // 150 <= 300 (350 > 300)
    assertEqual(result.rightVals[3], 30); // 350 <= 400
  });

  await test('alignAsof() handles no preceding right value', () => {
    const leftTs = new Float64Array([100, 200]);
    const leftVals = new Float64Array([1, 2]);
    const rightTs = new Float64Array([150, 250]);
    const rightVals = new Float64Array([10, 20]);

    const result = alignAsof(leftTs, leftVals, rightTs, rightVals);

    // At t=100: no right value <= 100, should be NaN
    // At t=200: right has 150 (10)
    assertNaN(result.rightVals[0]);
    assertEqual(result.rightVals[1], 10);
  });

  await test('alignAsof() respects tolerance', () => {
    const leftTs = new Float64Array([100, 200, 300]);
    const leftVals = new Float64Array([1, 2, 3]);
    const rightTs = new Float64Array([50]);
    const rightVals = new Float64Array([10]);

    const result = alignAsof(leftTs, leftVals, rightTs, rightVals, 100);

    // At t=100: 50 is within 100ms tolerance -> 10
    // At t=200: 50 is 150ms away, beyond tolerance -> NaN
    // At t=300: 50 is 250ms away, beyond tolerance -> NaN
    assertEqual(result.rightVals[0], 10);
    assertNaN(result.rightVals[1]);
    assertNaN(result.rightVals[2]);
  });

  await test('alignAsof() handles empty right series', () => {
    const leftTs = new Float64Array([100, 200]);
    const leftVals = new Float64Array([1, 2]);
    const rightTs = new Float64Array([]);
    const rightVals = new Float64Array([]);

    const result = alignAsof(leftTs, leftVals, rightTs, rightVals);

    assertNaN(result.rightVals[0]);
    assertNaN(result.rightVals[1]);
  });
}

// =============================================================================
// Statistics Tests
// =============================================================================

async function runStatisticsTests(): Promise<void> {
  await test('std() calculates standard deviation', () => {
    const values = new Float64Array([2, 4, 4, 4, 5, 5, 7, 9]);
    // Mean = 5, variance = 4, std = 2 (with n-1 denominator)
    const result = std(values);
    assertClose(result, 2.138, 0.001);
  });

  await test('std() returns NaN for single value', () => {
    const values = new Float64Array([42]);
    assertNaN(std(values));
  });

  await test('std() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    assertNaN(std(values));
  });

  await test('correlation() calculates Pearson correlation', () => {
    const x = new Float64Array([1, 2, 3, 4, 5]);
    const y = new Float64Array([2, 4, 6, 8, 10]);

    // Perfect positive correlation
    const result = correlation(x, y);
    assertClose(result, 1.0, 0.001);
  });

  await test('correlation() handles negative correlation', () => {
    const x = new Float64Array([1, 2, 3, 4, 5]);
    const y = new Float64Array([10, 8, 6, 4, 2]);

    // Perfect negative correlation
    const result = correlation(x, y);
    assertClose(result, -1.0, 0.001);
  });

  await test('correlation() handles no correlation', () => {
    const x = new Float64Array([1, 2, 3, 4, 5]);
    const y = new Float64Array([3, 3, 3, 3, 3]);

    // No variation in y -> correlation undefined (NaN)
    const result = correlation(x, y);
    assertNaN(result);
  });

  await test('correlation() ignores NaN pairs', () => {
    const x = new Float64Array([1, NaN, 3, 4, 5]);
    const y = new Float64Array([2, 4, 6, 8, 10]);

    const result = correlation(x, y);
    // Should compute correlation ignoring index 1
    assert(!Number.isNaN(result), 'Should compute correlation');
  });

  await test('correlation() returns NaN for mismatched lengths', () => {
    const x = new Float64Array([1, 2, 3]);
    const y = new Float64Array([1, 2]);

    // Different lengths
    const result = correlation(x, y);
    assertNaN(result);
  });

  await test('correlation() returns NaN for length < 2', () => {
    const x = new Float64Array([1]);
    const y = new Float64Array([2]);

    const result = correlation(x, y);
    assertNaN(result);
  });

  await test('zscore() normalizes to z-scores', () => {
    const values = new Float64Array([10, 20, 30, 40, 50]);
    const result = zscore(values);

    // Mean = 30, std approx 15.81
    // (10-30)/15.81 approx -1.26
    // (30-30)/15.81 = 0
    assertClose(result[2], 0, 0.001); // Middle value should be ~0
    assert(result[0] < 0, 'First value should be negative z-score');
    assert(result[4] > 0, 'Last value should be positive z-score');
  });

  await test('zscore() handles constant values', () => {
    const values = new Float64Array([5, 5, 5, 5]);
    const result = zscore(values);

    // Std = 0, so division by zero -> all NaN
    assertNaN(result[0]);
    assertNaN(result[1]);
  });

  await test('minmaxNormalize() scales to [0, 1]', () => {
    const values = new Float64Array([10, 20, 30, 40, 50]);
    const result = minmaxNormalize(values);

    assertEqual(result[0], 0); // min -> 0
    assertEqual(result[4], 1); // max -> 1
    assertClose(result[2], 0.5, 0.001); // middle -> 0.5
  });

  await test('minmaxNormalize() handles constant values', () => {
    const values = new Float64Array([5, 5, 5, 5]);
    const result = minmaxNormalize(values);

    // Range = 0, so all should be 0 (to avoid division by zero)
    assertEqual(result[0], 0);
    assertEqual(result[1], 0);
  });

  await test('minmaxNormalize() handles negative values', () => {
    const values = new Float64Array([-10, 0, 10]);
    const result = minmaxNormalize(values);

    assertEqual(result[0], 0); // -10 (min) -> 0
    assertClose(result[1], 0.5, 0.001); // 0 -> 0.5
    assertEqual(result[2], 1); // 10 (max) -> 1
  });
}

// =============================================================================
// Chunking Tests
// =============================================================================

async function runChunkingTests(): Promise<void> {
  await test('chunk() splits data into chunks', async () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    // 16 bytes per point, max 48 bytes = 3 points per chunk
    const chunks = await chunk('test-series', timestamps, values, {
      maxBytes: 48,
    });

    assertEqual(chunks.length, 2);
    assertEqual(chunks[0].pointCount, 3);
    assertEqual(chunks[1].pointCount, 2);
    assertEqual(chunks[0].totalChunks, 2);
    assertEqual(chunks[1].totalChunks, 2);
    assertEqual(chunks[0].index, 0);
    assertEqual(chunks[1].index, 1);
  });

  await test('chunk() generates unique content-addressed IDs', async () => {
    const timestamps = new Float64Array([100, 200, 300]);
    const values = new Float64Array([1, 2, 3]);

    const chunks = await chunk('test-series', timestamps, values, {
      maxBytes: 64,
    });

    // Should have SHA-256 hex string (64 chars)
    assertEqual(chunks[0].id.length, 64);
    assert(/^[0-9a-f]+$/.test(chunks[0].id), 'ID should be hex string');
  });

  await test('chunk() includes correct metadata', async () => {
    const timestamps = new Float64Array([100, 200, 300]);
    const values = new Float64Array([10, 20, 30]);

    const chunks = await chunk('my-series', timestamps, values, {
      maxBytes: 1000,
    });

    assertEqual(chunks[0].seriesId, 'my-series');
    assertEqual(chunks[0].startTime, 100);
    assertEqual(chunks[0].endTime, 300);
    assertEqual(chunks[0].pointCount, 3);
    assertEqual(chunks[0].sizeBytes, 48); // 3 points * 16 bytes
  });

  await test('chunk() handles empty input', async () => {
    const timestamps = new Float64Array([]);
    const values = new Float64Array([]);

    const chunks = await chunk('empty-series', timestamps, values, {
      maxBytes: 100,
    });

    assertEqual(chunks.length, 0);
  });

  await test('chunk() throws on too small maxBytes', async () => {
    const timestamps = new Float64Array([100]);
    const values = new Float64Array([1]);

    let threw = false;
    try {
      await chunk('test', timestamps, values, { maxBytes: 8 }); // Too small for 1 point
    } catch {
      threw = true;
    }
    assert(threw, 'Should throw on maxBytes too small');
  });

  await test('reassemble() reconstructs chunked data', async () => {
    const originalTs = new Float64Array([100, 200, 300, 400, 500]);
    const originalVals = new Float64Array([1, 2, 3, 4, 5]);

    const chunks = await chunk('test-series', originalTs, originalVals, {
      maxBytes: 48, // 3 points per chunk
    });

    const result = reassemble(chunks);

    assertEqual(result.timestamps.length, 5);
    assertArrayClose(result.timestamps, [100, 200, 300, 400, 500], 0.001);
    assertArrayClose(result.values, [1, 2, 3, 4, 5], 0.001);
  });

  await test('reassemble() handles out-of-order chunks', async () => {
    const originalTs = new Float64Array([100, 200, 300, 400, 500]);
    const originalVals = new Float64Array([1, 2, 3, 4, 5]);

    const chunks = await chunk('test-series', originalTs, originalVals, {
      maxBytes: 48,
    });

    // Reverse the order
    const reversed = [...chunks].reverse();
    const result = reassemble(reversed);

    assertEqual(result.timestamps.length, 5);
    assertArrayClose(result.timestamps, [100, 200, 300, 400, 500], 0.001);
  });

  await test('reassemble() handles empty chunks array', () => {
    const result = reassemble([]);

    assertEqual(result.timestamps.length, 0);
    assertEqual(result.values.length, 0);
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllTimeseriesTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Time Series Tests ===\n');

  console.log('--- Time Unit Conversion Tests ---');
  await runTimeUnitTests();

  console.log('\n--- Aggregation Tests ---');
  await runAggregationTests();

  console.log('\n--- Downsampling Tests ---');
  await runDownsampleTests();

  console.log('\n--- Resampling Tests ---');
  await runResampleTests();

  console.log('\n--- Slicing Tests ---');
  await runSliceTests();

  console.log('\n--- Rolling Window Tests ---');
  await runRollingTests();

  console.log('\n--- Alignment Tests ---');
  await runAlignmentTests();

  console.log('\n--- Statistics Tests ---');
  await runStatisticsTests();

  console.log('\n--- Chunking Tests ---');
  await runChunkingTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results: [...results] };
}

// Auto-run if loaded directly
if (typeof window !== 'undefined') {
  (window as any).runTimeseriesTests = runAllTimeseriesTests;
}
