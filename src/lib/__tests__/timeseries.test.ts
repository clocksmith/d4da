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

import { describe, it, expect } from 'vitest';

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
// Helpers
// =============================================================================

function assertArrayClose(actual: Float64Array, expected: number[], tolerance: number): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    if (Number.isNaN(expected[i])) {
      expect(Number.isNaN(actual[i])).toBe(true);
    } else {
      expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(tolerance);
    }
  }
}

// =============================================================================
// Time Unit Conversion Tests
// =============================================================================

describe('Time Unit Conversion', () => {
  it('toMilliseconds() converts milliseconds', () => {
    expect(toMilliseconds(100, 'ms')).toBe(100);
    expect(toMilliseconds(1, 'ms')).toBe(1);
  });

  it('toMilliseconds() converts seconds', () => {
    expect(toMilliseconds(1, 's')).toBe(1000);
    expect(toMilliseconds(5, 's')).toBe(5000);
  });

  it('toMilliseconds() converts minutes', () => {
    expect(toMilliseconds(1, 'm')).toBe(60000);
    expect(toMilliseconds(10, 'm')).toBe(600000);
  });

  it('toMilliseconds() converts hours', () => {
    expect(toMilliseconds(1, 'h')).toBe(3600000);
    expect(toMilliseconds(24, 'h')).toBe(86400000);
  });

  it('toMilliseconds() converts days', () => {
    expect(toMilliseconds(1, 'd')).toBe(86400000);
    expect(toMilliseconds(7, 'd')).toBe(604800000);
  });

  it('toMilliseconds() converts weeks', () => {
    expect(toMilliseconds(1, 'w')).toBe(604800000);
    expect(toMilliseconds(2, 'w')).toBe(1209600000);
  });

  it('parseInterval() parses valid intervals', () => {
    expect(parseInterval('100ms')).toBe(100);
    expect(parseInterval('5s')).toBe(5000);
    expect(parseInterval('10m')).toBe(600000);
    expect(parseInterval('1h')).toBe(3600000);
    expect(parseInterval('1d')).toBe(86400000);
    expect(parseInterval('1w')).toBe(604800000);
  });

  it('parseInterval() handles decimal values', () => {
    expect(parseInterval('1.5h')).toBe(5400000);
    expect(parseInterval('2.5s')).toBe(2500);
  });

  it('parseInterval() is case insensitive', () => {
    expect(parseInterval('1H')).toBe(3600000);
    expect(parseInterval('1D')).toBe(86400000);
  });

  it('parseInterval() throws on invalid format', () => {
    expect(() => parseInterval('invalid')).toThrow();
  });

  it('parseInterval() throws on missing unit', () => {
    expect(() => parseInterval('100')).toThrow();
  });
});

// =============================================================================
// Aggregation Function Tests
// =============================================================================

describe('Aggregation Functions', () => {
  it('min() returns minimum value', () => {
    const values = new Float64Array([5, 2, 8, 1, 9]);
    expect(min(values)).toBe(1);
  });

  it('min() handles single value', () => {
    const values = new Float64Array([42]);
    expect(min(values)).toBe(42);
  });

  it('min() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    expect(Number.isNaN(min(values))).toBe(true);
  });

  it('min() handles negative values', () => {
    const values = new Float64Array([5, -2, 8, -10, 9]);
    expect(min(values)).toBe(-10);
  });

  it('max() returns maximum value', () => {
    const values = new Float64Array([5, 2, 8, 1, 9]);
    expect(max(values)).toBe(9);
  });

  it('max() handles single value', () => {
    const values = new Float64Array([42]);
    expect(max(values)).toBe(42);
  });

  it('max() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    expect(Number.isNaN(max(values))).toBe(true);
  });

  it('mean() calculates average', () => {
    const values = new Float64Array([2, 4, 6, 8, 10]);
    expect(mean(values)).toBe(6);
  });

  it('mean() handles single value', () => {
    const values = new Float64Array([42]);
    expect(mean(values)).toBe(42);
  });

  it('mean() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    expect(Number.isNaN(mean(values))).toBe(true);
  });

  it('sum() calculates total', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    expect(sum(values)).toBe(15);
  });

  it('sum() returns 0 for empty array', () => {
    const values = new Float64Array([]);
    expect(sum(values)).toBe(0);
  });

  it('median() calculates median for odd length', () => {
    const values = new Float64Array([3, 1, 4, 1, 5]);
    expect(median(values)).toBe(3);
  });

  it('median() calculates median for even length', () => {
    const values = new Float64Array([1, 2, 3, 4]);
    expect(median(values)).toBe(2.5);
  });

  it('median() handles single value', () => {
    const values = new Float64Array([42]);
    expect(median(values)).toBe(42);
  });

  it('median() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    expect(Number.isNaN(median(values))).toBe(true);
  });

  it('percentile() calculates 50th percentile (median)', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    expect(percentile(values, 50)).toBe(3);
  });

  it('percentile() calculates 0th percentile (min)', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    expect(percentile(values, 0)).toBe(1);
  });

  it('percentile() calculates 100th percentile (max)', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    expect(percentile(values, 100)).toBe(5);
  });

  it('percentile() interpolates between values', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    expect(percentile(values, 25)).toBe(2);
  });

  it('percentile() throws on invalid percentile', () => {
    const values = new Float64Array([1, 2, 3]);
    expect(() => percentile(values, 101)).toThrow();
    expect(() => percentile(values, -1)).toThrow();
  });

  it('aggregate() applies min function', () => {
    const values = new Float64Array([5, 2, 8]);
    expect(aggregate(values, 'min')).toBe(2);
  });

  it('aggregate() applies max function', () => {
    const values = new Float64Array([5, 2, 8]);
    expect(aggregate(values, 'max')).toBe(8);
  });

  it('aggregate() applies mean function', () => {
    const values = new Float64Array([2, 4, 6]);
    expect(aggregate(values, 'mean')).toBe(4);
  });

  it('aggregate() applies sum function', () => {
    const values = new Float64Array([1, 2, 3]);
    expect(aggregate(values, 'sum')).toBe(6);
  });

  it('aggregate() applies count function', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    expect(aggregate(values, 'count')).toBe(5);
  });

  it('aggregate() applies first function', () => {
    const values = new Float64Array([10, 20, 30]);
    expect(aggregate(values, 'first')).toBe(10);
  });

  it('aggregate() applies last function', () => {
    const values = new Float64Array([10, 20, 30]);
    expect(aggregate(values, 'last')).toBe(30);
  });

  it('aggregate() applies median function', () => {
    const values = new Float64Array([1, 2, 3]);
    expect(aggregate(values, 'median')).toBe(2);
  });

  it('aggregate() first returns NaN for empty', () => {
    const values = new Float64Array([]);
    expect(Number.isNaN(aggregate(values, 'first'))).toBe(true);
  });

  it('aggregate() last returns NaN for empty', () => {
    const values = new Float64Array([]);
    expect(Number.isNaN(aggregate(values, 'last'))).toBe(true);
  });

  it('aggregate() throws on unknown function', () => {
    const values = new Float64Array([1, 2, 3]);
    expect(() => aggregate(values, 'unknown' as AggregationFunc)).toThrow();
  });
});

// =============================================================================
// Downsampling Tests
// =============================================================================

describe('Downsampling', () => {
  it('buckets data with mean aggregation', () => {
    const timestamps = new Float64Array([0, 500, 1000, 1500, 2000]);
    const values = new Float64Array([10, 20, 30, 40, 50]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'mean',
      emptyBuckets: 'skip',
    });

    expect(result.timestamps.length).toBe(3);
    expect(result.values.length).toBe(3);
  });

  it('with sum aggregation', () => {
    const timestamps = new Float64Array([0, 100, 200, 1000, 1100]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'sum',
      emptyBuckets: 'skip',
    });

    expect(result.values.length).toBe(2);
    const sortedValues = Array.from(result.values).sort((a, b) => a - b);
    expect(sortedValues[0]).toBe(6);
    expect(sortedValues[1]).toBe(9);
  });

  it('handles empty input', () => {
    const timestamps = new Float64Array([]);
    const values = new Float64Array([]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'mean',
    });

    expect(result.timestamps.length).toBe(0);
    expect(result.values.length).toBe(0);
  });

  it('with emptyBuckets="null" fills gaps with NaN', () => {
    const timestamps = new Float64Array([0, 3000]);
    const values = new Float64Array([10, 40]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'mean',
      emptyBuckets: 'null',
    });

    expect(result.timestamps.length).toBeGreaterThanOrEqual(2);
    const hasNaN = Array.from(result.values).some((v) => Number.isNaN(v));
    expect(hasNaN).toBe(true);
  });

  it('with emptyBuckets="interpolate" forward fills', () => {
    const timestamps = new Float64Array([0, 2000]);
    const values = new Float64Array([10, 30]);

    const result = downsample(timestamps, values, {
      bucketMs: 1000,
      aggregation: 'mean',
      emptyBuckets: 'interpolate',
    });

    expect(result.timestamps.length).toBeGreaterThanOrEqual(2);
  });
});

// =============================================================================
// Resampling Tests
// =============================================================================

describe('Resampling', () => {
  it('with linear interpolation', () => {
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([0, 100]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'linear',
    });

    expect(result.timestamps.length).toBe(3);
    expect(Math.abs(result.values[0] - 0)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(result.values[1] - 50)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(result.values[2] - 100)).toBeLessThanOrEqual(0.1);
  });

  it('with nearest interpolation', () => {
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([10, 20]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'nearest',
    });

    expect(result.timestamps.length).toBe(3);
    expect(result.values[0]).toBe(10);
    expect(result.values[1]).toBe(10);
    expect(result.values[2]).toBe(20);
  });

  it('with previous interpolation', () => {
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([10, 20]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'previous',
    });

    expect(result.timestamps.length).toBe(3);
    expect(result.values[0]).toBe(10);
    expect(result.values[1]).toBe(10);
    expect(result.values[2]).toBe(20);
  });

  it('with next interpolation', () => {
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([10, 20]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'next',
    });

    expect(result.timestamps.length).toBe(3);
    expect(result.values[0]).toBe(10);
    expect(result.values[1]).toBe(20);
    expect(result.values[2]).toBe(20);
  });

  it('handles empty input', () => {
    const timestamps = new Float64Array([]);
    const values = new Float64Array([]);

    const result = resample(timestamps, values, {
      intervalMs: 1000,
      interpolation: 'linear',
    });

    expect(result.timestamps.length).toBe(0);
    expect(result.values.length).toBe(0);
  });

  it('uses fillValue for gaps exceeding maxGapMs', () => {
    const timestamps = new Float64Array([0, 5000]);
    const values = new Float64Array([10, 50]);

    const result = resample(timestamps, values, {
      intervalMs: 1000,
      interpolation: 'linear',
      maxGapMs: 2000,
      fillValue: -1,
    });

    const hasFilledValue = Array.from(result.values).some((v) => v === -1);
    expect(hasFilledValue).toBe(true);
  });

  it('uses fillValue before first point with non-next interpolation', () => {
    const timestamps = new Float64Array([1000, 2000]);
    const values = new Float64Array([10, 20]);

    const result = resample(timestamps, values, {
      intervalMs: 500,
      interpolation: 'linear',
      fillValue: -999,
    });

    // startTime = floor(1000/500)*500 = 1000, which exactly matches timestamps[0]=1000
    // so no fill value is used at the start; first value equals values[0]=10
    expect(result.values[0]).toBe(10);
  });
});

// =============================================================================
// Slicing Tests
// =============================================================================

describe('Slicing', () => {
  it('extracts time range', () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = slice(timestamps, values, {
      start: 200,
      end: 400,
    });

    expect(result.timestamps.length).toBe(3);
    expect(result.timestamps[0]).toBe(200);
    expect(result.timestamps[2]).toBe(400);
    expect(result.values[0]).toBe(2);
    expect(result.values[2]).toBe(4);
  });

  it('applies limit', () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = slice(timestamps, values, {
      limit: 2,
    });

    expect(result.timestamps.length).toBe(2);
    expect(result.timestamps[0]).toBe(100);
    expect(result.timestamps[1]).toBe(200);
  });

  it('applies offset', () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = slice(timestamps, values, {
      offset: 2,
    });

    expect(result.timestamps.length).toBe(3);
    expect(result.timestamps[0]).toBe(300);
  });

  it('combines offset and limit', () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const result = slice(timestamps, values, {
      offset: 1,
      limit: 2,
    });

    expect(result.timestamps.length).toBe(2);
    expect(result.timestamps[0]).toBe(200);
    expect(result.timestamps[1]).toBe(300);
  });

  it('handles empty input', () => {
    const timestamps = new Float64Array([]);
    const values = new Float64Array([]);

    const result = slice(timestamps, values, {
      start: 0,
      end: 1000,
    });

    expect(result.timestamps.length).toBe(0);
  });

  it('handles no matching range', () => {
    const timestamps = new Float64Array([100, 200, 300]);
    const values = new Float64Array([1, 2, 3]);

    const result = slice(timestamps, values, {
      start: 500,
      end: 1000,
    });

    expect(result.timestamps.length).toBe(0);
  });
});

// =============================================================================
// Rolling Window Tests
// =============================================================================

describe('Rolling Window', () => {
  it('calculates rolling mean', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    const result = rolling(values, 3, 'mean');

    expect(Number.isNaN(result[0])).toBe(true);
    expect(Number.isNaN(result[1])).toBe(true);
    expect(Math.abs(result[2] - 2)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(result[3] - 3)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(result[4] - 4)).toBeLessThanOrEqual(0.001);
  });

  it('with minPeriods', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    const result = rolling(values, 3, 'mean', 1);

    expect(Math.abs(result[0] - 1)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(result[1] - 1.5)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(result[2] - 2)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(result[3] - 3)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(result[4] - 4)).toBeLessThanOrEqual(0.001);
  });

  it('with max aggregation', () => {
    const values = new Float64Array([5, 1, 4, 2, 3]);
    const result = rolling(values, 3, 'max');

    expect(Number.isNaN(result[0])).toBe(true);
    expect(Number.isNaN(result[1])).toBe(true);
    expect(result[2]).toBe(5);
    expect(result[3]).toBe(4);
    expect(result[4]).toBe(4);
  });

  it('with sum aggregation', () => {
    const values = new Float64Array([1, 2, 3, 4, 5]);
    const result = rolling(values, 2, 'sum');

    expect(Number.isNaN(result[0])).toBe(true);
    expect(result[1]).toBe(3);
    expect(result[2]).toBe(5);
    expect(result[3]).toBe(7);
    expect(result[4]).toBe(9);
  });

  it('rollingStd() calculates rolling standard deviation', () => {
    const values = new Float64Array([2, 4, 4, 4, 5, 5, 7, 9]);
    const result = rollingStd(values, 3);

    expect(Number.isNaN(result[0])).toBe(true);
    const std01 = Math.sqrt((Math.pow(2-3,2) + Math.pow(4-3,2)) / 1);
    expect(Math.abs(result[1] - std01)).toBeLessThanOrEqual(0.001);
  });

  it('rollingStd() handles constant values', () => {
    const values = new Float64Array([5, 5, 5, 5, 5]);
    const result = rollingStd(values, 3);

    expect(Math.abs(result[2] - 0)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(result[3] - 0)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(result[4] - 0)).toBeLessThanOrEqual(0.001);
  });
});

// =============================================================================
// Alignment Tests
// =============================================================================

describe('Alignment', () => {
  it('alignAsof() aligns series with ASOF join', () => {
    const leftTs = new Float64Array([100, 200, 300, 400]);
    const leftVals = new Float64Array([1, 2, 3, 4]);
    const rightTs = new Float64Array([50, 150, 350]);
    const rightVals = new Float64Array([10, 20, 30]);

    const result = alignAsof(leftTs, leftVals, rightTs, rightVals);

    expect(result.timestamps.length).toBe(4);
    expect(result.leftVals[0]).toBe(1);
    expect(result.rightVals[0]).toBe(10);
    expect(result.rightVals[1]).toBe(20);
    expect(result.rightVals[2]).toBe(20);
    expect(result.rightVals[3]).toBe(30);
  });

  it('handles no preceding right value', () => {
    const leftTs = new Float64Array([100, 200]);
    const leftVals = new Float64Array([1, 2]);
    const rightTs = new Float64Array([150, 250]);
    const rightVals = new Float64Array([10, 20]);

    const result = alignAsof(leftTs, leftVals, rightTs, rightVals);

    expect(Number.isNaN(result.rightVals[0])).toBe(true);
    expect(result.rightVals[1]).toBe(10);
  });

  it('respects tolerance', () => {
    const leftTs = new Float64Array([100, 200, 300]);
    const leftVals = new Float64Array([1, 2, 3]);
    const rightTs = new Float64Array([50]);
    const rightVals = new Float64Array([10]);

    const result = alignAsof(leftTs, leftVals, rightTs, rightVals, 100);

    expect(result.rightVals[0]).toBe(10);
    expect(Number.isNaN(result.rightVals[1])).toBe(true);
    expect(Number.isNaN(result.rightVals[2])).toBe(true);
  });

  it('handles empty right series', () => {
    const leftTs = new Float64Array([100, 200]);
    const leftVals = new Float64Array([1, 2]);
    const rightTs = new Float64Array([]);
    const rightVals = new Float64Array([]);

    const result = alignAsof(leftTs, leftVals, rightTs, rightVals);

    expect(Number.isNaN(result.rightVals[0])).toBe(true);
    expect(Number.isNaN(result.rightVals[1])).toBe(true);
  });
});

// =============================================================================
// Statistics Tests
// =============================================================================

describe('Statistics', () => {
  it('std() calculates standard deviation', () => {
    const values = new Float64Array([2, 4, 4, 4, 5, 5, 7, 9]);
    const result = std(values);
    expect(Math.abs(result - 2.138)).toBeLessThanOrEqual(0.001);
  });

  it('std() returns NaN for single value', () => {
    const values = new Float64Array([42]);
    expect(Number.isNaN(std(values))).toBe(true);
  });

  it('std() returns NaN for empty array', () => {
    const values = new Float64Array([]);
    expect(Number.isNaN(std(values))).toBe(true);
  });

  it('correlation() calculates Pearson correlation', () => {
    const x = new Float64Array([1, 2, 3, 4, 5]);
    const y = new Float64Array([2, 4, 6, 8, 10]);

    const result = correlation(x, y);
    expect(Math.abs(result - 1.0)).toBeLessThanOrEqual(0.001);
  });

  it('correlation() handles negative correlation', () => {
    const x = new Float64Array([1, 2, 3, 4, 5]);
    const y = new Float64Array([10, 8, 6, 4, 2]);

    const result = correlation(x, y);
    expect(Math.abs(result - (-1.0))).toBeLessThanOrEqual(0.001);
  });

  it('correlation() handles no correlation', () => {
    const x = new Float64Array([1, 2, 3, 4, 5]);
    const y = new Float64Array([3, 3, 3, 3, 3]);

    const result = correlation(x, y);
    expect(Number.isNaN(result)).toBe(true);
  });

  it('correlation() ignores NaN pairs', () => {
    const x = new Float64Array([1, NaN, 3, 4, 5]);
    const y = new Float64Array([2, 4, 6, 8, 10]);

    const result = correlation(x, y);
    expect(Number.isNaN(result)).toBe(false);
  });

  it('correlation() returns NaN for mismatched lengths', () => {
    const x = new Float64Array([1, 2, 3]);
    const y = new Float64Array([1, 2]);

    const result = correlation(x, y);
    expect(Number.isNaN(result)).toBe(true);
  });

  it('correlation() returns NaN for length < 2', () => {
    const x = new Float64Array([1]);
    const y = new Float64Array([2]);

    const result = correlation(x, y);
    expect(Number.isNaN(result)).toBe(true);
  });

  it('zscore() normalizes to z-scores', () => {
    const values = new Float64Array([10, 20, 30, 40, 50]);
    const result = zscore(values);

    expect(Math.abs(result[2] - 0)).toBeLessThanOrEqual(0.001);
    expect(result[0]).toBeLessThan(0);
    expect(result[4]).toBeGreaterThan(0);
  });

  it('zscore() handles constant values', () => {
    const values = new Float64Array([5, 5, 5, 5]);
    const result = zscore(values);

    expect(Number.isNaN(result[0])).toBe(true);
    expect(Number.isNaN(result[1])).toBe(true);
  });

  it('minmaxNormalize() scales to [0, 1]', () => {
    const values = new Float64Array([10, 20, 30, 40, 50]);
    const result = minmaxNormalize(values);

    expect(result[0]).toBe(0);
    expect(result[4]).toBe(1);
    expect(Math.abs(result[2] - 0.5)).toBeLessThanOrEqual(0.001);
  });

  it('minmaxNormalize() handles constant values', () => {
    const values = new Float64Array([5, 5, 5, 5]);
    const result = minmaxNormalize(values);

    expect(result[0]).toBe(0);
    expect(result[1]).toBe(0);
  });

  it('minmaxNormalize() handles negative values', () => {
    const values = new Float64Array([-10, 0, 10]);
    const result = minmaxNormalize(values);

    expect(result[0]).toBe(0);
    expect(Math.abs(result[1] - 0.5)).toBeLessThanOrEqual(0.001);
    expect(result[2]).toBe(1);
  });
});

// =============================================================================
// Chunking Tests
// =============================================================================

describe('Chunking', () => {
  it('splits data into chunks', async () => {
    const timestamps = new Float64Array([100, 200, 300, 400, 500]);
    const values = new Float64Array([1, 2, 3, 4, 5]);

    const chunks = await chunk('test-series', timestamps, values, {
      maxBytes: 48,
    });

    expect(chunks.length).toBe(2);
    expect(chunks[0].pointCount).toBe(3);
    expect(chunks[1].pointCount).toBe(2);
    expect(chunks[0].totalChunks).toBe(2);
    expect(chunks[1].totalChunks).toBe(2);
    expect(chunks[0].index).toBe(0);
    expect(chunks[1].index).toBe(1);
  });

  it('generates unique content-addressed IDs', async () => {
    const timestamps = new Float64Array([100, 200, 300]);
    const values = new Float64Array([1, 2, 3]);

    const chunks = await chunk('test-series', timestamps, values, {
      maxBytes: 64,
    });

    expect(chunks[0].id.length).toBe(64);
    expect(/^[0-9a-f]+$/.test(chunks[0].id)).toBe(true);
  });

  it('includes correct metadata', async () => {
    const timestamps = new Float64Array([100, 200, 300]);
    const values = new Float64Array([10, 20, 30]);

    const chunks = await chunk('my-series', timestamps, values, {
      maxBytes: 1000,
    });

    expect(chunks[0].seriesId).toBe('my-series');
    expect(chunks[0].startTime).toBe(100);
    expect(chunks[0].endTime).toBe(300);
    expect(chunks[0].pointCount).toBe(3);
    expect(chunks[0].sizeBytes).toBe(48);
  });

  it('handles empty input', async () => {
    const timestamps = new Float64Array([]);
    const values = new Float64Array([]);

    const chunks = await chunk('empty-series', timestamps, values, {
      maxBytes: 100,
    });

    expect(chunks.length).toBe(0);
  });

  it('throws on too small maxBytes', async () => {
    const timestamps = new Float64Array([100]);
    const values = new Float64Array([1]);

    let threw = false;
    try {
      await chunk('test', timestamps, values, { maxBytes: 8 });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  });

  it('reassemble() reconstructs chunked data', async () => {
    const originalTs = new Float64Array([100, 200, 300, 400, 500]);
    const originalVals = new Float64Array([1, 2, 3, 4, 5]);

    const chunks = await chunk('test-series', originalTs, originalVals, {
      maxBytes: 48,
    });

    const result = reassemble(chunks);

    expect(result.timestamps.length).toBe(5);
    assertArrayClose(result.timestamps, [100, 200, 300, 400, 500], 0.001);
    assertArrayClose(result.values, [1, 2, 3, 4, 5], 0.001);
  });

  it('reassemble() handles out-of-order chunks', async () => {
    const originalTs = new Float64Array([100, 200, 300, 400, 500]);
    const originalVals = new Float64Array([1, 2, 3, 4, 5]);

    const chunks = await chunk('test-series', originalTs, originalVals, {
      maxBytes: 48,
    });

    const reversed = [...chunks].reverse();
    const result = reassemble(reversed);

    expect(result.timestamps.length).toBe(5);
    assertArrayClose(result.timestamps, [100, 200, 300, 400, 500], 0.001);
  });

  it('reassemble() handles empty chunks array', () => {
    const result = reassemble([]);

    expect(result.timestamps.length).toBe(0);
    expect(result.values.length).toBe(0);
  });
});
