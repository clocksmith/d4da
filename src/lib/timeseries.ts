/**
 * Time Series Utilities
 *
 * High-level API for time series operations:
 * - Downsampling/bucketing (reduce resolution)
 * - Aggregation (min, max, mean, percentile, sum)
 * - Resampling (align to regular intervals)
 * - Slicing (time range extraction)
 * - Chunking (split for P2P distribution)
 *
 * All operations work on typed arrays for performance.
 */

// =============================================================================
// Types
// =============================================================================

/** Aggregation function types */
export type AggregationFunc = 'min' | 'max' | 'mean' | 'sum' | 'count' | 'first' | 'last' | 'median';

/** Time interval units */
export type TimeUnit = 'ms' | 's' | 'm' | 'h' | 'd' | 'w';

/** Options for downsampling */
export interface DownsampleOptions {
  /** Bucket size in milliseconds */
  bucketMs: number;
  /** Aggregation function to apply per bucket */
  aggregation: AggregationFunc;
  /** How to handle empty buckets: 'skip' | 'null' | 'interpolate' */
  emptyBuckets?: 'skip' | 'null' | 'interpolate';
}

/** Options for resampling */
export interface ResampleOptions {
  /** Target interval in milliseconds */
  intervalMs: number;
  /** Interpolation method */
  interpolation: 'linear' | 'nearest' | 'previous' | 'next';
  /** Fill value for gaps beyond tolerance */
  fillValue?: number;
  /** Maximum gap to interpolate (ms), beyond this use fillValue */
  maxGapMs?: number;
}

/** Options for slicing */
export interface SliceOptions {
  /** Start time (inclusive, Unix ms) */
  start?: number;
  /** End time (inclusive, Unix ms) */
  end?: number;
  /** Maximum number of points */
  limit?: number;
  /** Offset for pagination */
  offset?: number;
}

/** Options for chunking */
export interface ChunkOptions {
  /** Maximum chunk size in bytes */
  maxBytes: number;
  /** Overlap between chunks (number of points) */
  overlap?: number;
  /** Include metadata in each chunk */
  includeMetadata?: boolean;
}

/** A chunk of time series data for P2P distribution */
export interface TimeSeriesChunk {
  /** Unique chunk ID (hash of content) */
  id: string;
  /** Series ID this chunk belongs to */
  seriesId: string;
  /** Chunk index (0-based) */
  index: number;
  /** Total number of chunks */
  totalChunks: number;
  /** Start timestamp of this chunk */
  startTime: number;
  /** End timestamp of this chunk */
  endTime: number;
  /** Number of points in this chunk */
  pointCount: number;
  /** Timestamps (Float64Array serialized) */
  timestamps: ArrayBuffer;
  /** Values (Float64Array serialized) */
  values: ArrayBuffer;
  /** Size in bytes */
  sizeBytes: number;
}

/** Result of time series operations */
export interface TimeSeriesResult {
  timestamps: Float64Array;
  values: Float64Array;
}

// =============================================================================
// Time Unit Conversion
// =============================================================================

const TIME_UNITS: Record<TimeUnit, number> = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
};

/**
 * Convert a time interval to milliseconds.
 * @param value - Numeric value
 * @param unit - Time unit
 */
export function toMilliseconds(value: number, unit: TimeUnit): number {
  return value * TIME_UNITS[unit];
}

/**
 * Parse interval string like "1h", "5m", "1d" to milliseconds.
 */
export function parseInterval(interval: string): number {
  const match = interval.match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)$/i);
  if (!match) {
    throw new Error(`Invalid interval format: ${interval}. Use format like "1h", "5m", "1d"`);
  }
  const value = parseFloat(match[1]);
  const unit = match[2].toLowerCase() as TimeUnit;
  return toMilliseconds(value, unit);
}

// =============================================================================
// Aggregation Functions
// =============================================================================

/**
 * Calculate min of values.
 */
export function min(values: Float64Array | number[]): number {
  if (values.length === 0) return NaN;
  let result = values[0];
  for (let i = 1; i < values.length; i++) {
    if (values[i] < result) result = values[i];
  }
  return result;
}

/**
 * Calculate max of values.
 */
export function max(values: Float64Array | number[]): number {
  if (values.length === 0) return NaN;
  let result = values[0];
  for (let i = 1; i < values.length; i++) {
    if (values[i] > result) result = values[i];
  }
  return result;
}

/**
 * Calculate mean of values.
 */
export function mean(values: Float64Array | number[]): number {
  if (values.length === 0) return NaN;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
  }
  return sum / values.length;
}

/**
 * Calculate sum of values.
 */
export function sum(values: Float64Array | number[]): number {
  let result = 0;
  for (let i = 0; i < values.length; i++) {
    result += values[i];
  }
  return result;
}

/**
 * Calculate median of values.
 */
export function median(values: Float64Array | number[]): number {
  if (values.length === 0) return NaN;
  const sorted = Array.from(values).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

/**
 * Calculate percentile of values.
 * @param values - Array of values
 * @param p - Percentile (0-100)
 */
export function percentile(values: Float64Array | number[], p: number): number {
  if (values.length === 0) return NaN;
  if (p < 0 || p > 100) throw new Error('Percentile must be between 0 and 100');

  const sorted = Array.from(values).sort((a, b) => a - b);
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);

  if (lower === upper) return sorted[lower];

  // Linear interpolation
  const fraction = index - lower;
  return sorted[lower] + fraction * (sorted[upper] - sorted[lower]);
}

/**
 * Apply an aggregation function to values.
 */
export function aggregate(values: Float64Array | number[], func: AggregationFunc): number {
  switch (func) {
    case 'min':
      return min(values);
    case 'max':
      return max(values);
    case 'mean':
      return mean(values);
    case 'sum':
      return sum(values);
    case 'count':
      return values.length;
    case 'first':
      return values.length > 0 ? values[0] : NaN;
    case 'last':
      return values.length > 0 ? values[values.length - 1] : NaN;
    case 'median':
      return median(values);
    default:
      throw new Error(`Unknown aggregation function: ${func}`);
  }
}

// =============================================================================
// Downsampling
// =============================================================================

/**
 * Downsample a time series by grouping into buckets and aggregating.
 *
 * @param timestamps - Original timestamps (must be sorted ascending)
 * @param values - Original values
 * @param options - Downsampling options
 * @returns Downsampled time series
 *
 * @example
 * ```ts
 * const result = downsample(timestamps, values, {
 *   bucketMs: parseInterval('1h'),
 *   aggregation: 'mean',
 * });
 * ```
 */
export function downsample(
  timestamps: Float64Array,
  values: Float64Array,
  options: DownsampleOptions
): TimeSeriesResult {
  if (timestamps.length === 0) {
    return { timestamps: new Float64Array(0), values: new Float64Array(0) };
  }

  const { bucketMs, aggregation, emptyBuckets = 'skip' } = options;

  // Determine bucket boundaries
  const startTime = Math.floor(timestamps[0] / bucketMs) * bucketMs;
  const endTime = Math.ceil(timestamps[timestamps.length - 1] / bucketMs) * bucketMs;

  // Group values into buckets
  const buckets = new Map<number, number[]>();
  for (let i = 0; i < timestamps.length; i++) {
    const bucketStart = Math.floor(timestamps[i] / bucketMs) * bucketMs;
    if (!buckets.has(bucketStart)) {
      buckets.set(bucketStart, []);
    }
    buckets.get(bucketStart)!.push(values[i]);
  }

  // Generate output
  const resultTimestamps: number[] = [];
  const resultValues: number[] = [];

  if (emptyBuckets === 'skip') {
    // Only include buckets with data
    for (const [bucketTime, bucketValues] of buckets) {
      resultTimestamps.push(bucketTime + bucketMs / 2); // Center of bucket
      resultValues.push(aggregate(bucketValues, aggregation));
    }
  } else {
    // Include all buckets in range
    let prevValue = NaN;
    for (let t = startTime; t <= endTime; t += bucketMs) {
      const bucketValues = buckets.get(t);
      resultTimestamps.push(t + bucketMs / 2);

      if (bucketValues && bucketValues.length > 0) {
        const aggValue = aggregate(bucketValues, aggregation);
        resultValues.push(aggValue);
        prevValue = aggValue;
      } else if (emptyBuckets === 'null') {
        resultValues.push(NaN);
      } else if (emptyBuckets === 'interpolate') {
        resultValues.push(prevValue); // Forward fill
      }
    }
  }

  // Sort by time (buckets from Map may be unordered)
  const indices = resultTimestamps.map((_, i) => i).sort((a, b) => resultTimestamps[a] - resultTimestamps[b]);

  return {
    timestamps: new Float64Array(indices.map((i) => resultTimestamps[i])),
    values: new Float64Array(indices.map((i) => resultValues[i])),
  };
}

// =============================================================================
// Resampling
// =============================================================================

/**
 * Resample a time series to regular intervals with interpolation.
 *
 * @param timestamps - Original timestamps (must be sorted ascending)
 * @param values - Original values
 * @param options - Resampling options
 * @returns Resampled time series at regular intervals
 *
 * @example
 * ```ts
 * const result = resample(timestamps, values, {
 *   intervalMs: parseInterval('1h'),
 *   interpolation: 'linear',
 * });
 * ```
 */
export function resample(
  timestamps: Float64Array,
  values: Float64Array,
  options: ResampleOptions
): TimeSeriesResult {
  if (timestamps.length === 0) {
    return { timestamps: new Float64Array(0), values: new Float64Array(0) };
  }

  const { intervalMs, interpolation, fillValue = NaN, maxGapMs = Infinity } = options;

  // Determine output range
  const startTime = Math.floor(timestamps[0] / intervalMs) * intervalMs;
  const endTime = Math.ceil(timestamps[timestamps.length - 1] / intervalMs) * intervalMs;

  const resultTimestamps: number[] = [];
  const resultValues: number[] = [];

  let srcIndex = 0;

  for (let t = startTime; t <= endTime; t += intervalMs) {
    resultTimestamps.push(t);

    // Advance source index to find surrounding points
    while (srcIndex < timestamps.length - 1 && timestamps[srcIndex + 1] <= t) {
      srcIndex++;
    }

    // Check if we have an exact match
    if (Math.abs(timestamps[srcIndex] - t) < 1) {
      resultValues.push(values[srcIndex]);
      continue;
    }

    // Check if t is before first point
    if (t < timestamps[0]) {
      if (interpolation === 'next') {
        resultValues.push(values[0]);
      } else {
        resultValues.push(fillValue);
      }
      continue;
    }

    // Check if t is after last point
    if (t > timestamps[timestamps.length - 1]) {
      if (interpolation === 'previous') {
        resultValues.push(values[values.length - 1]);
      } else {
        resultValues.push(fillValue);
      }
      continue;
    }

    // Find surrounding points for interpolation
    const t0 = timestamps[srcIndex];
    const t1 = srcIndex + 1 < timestamps.length ? timestamps[srcIndex + 1] : t0;
    const v0 = values[srcIndex];
    const v1 = srcIndex + 1 < values.length ? values[srcIndex + 1] : v0;

    // Check gap size
    if (t1 - t0 > maxGapMs) {
      resultValues.push(fillValue);
      continue;
    }

    // Interpolate
    switch (interpolation) {
      case 'linear': {
        if (t1 === t0) {
          resultValues.push(v0);
        } else {
          const fraction = (t - t0) / (t1 - t0);
          resultValues.push(v0 + fraction * (v1 - v0));
        }
        break;
      }
      case 'nearest': {
        const distTo0 = Math.abs(t - t0);
        const distTo1 = Math.abs(t - t1);
        resultValues.push(distTo0 <= distTo1 ? v0 : v1);
        break;
      }
      case 'previous':
        resultValues.push(v0);
        break;
      case 'next':
        resultValues.push(v1);
        break;
    }
  }

  return {
    timestamps: new Float64Array(resultTimestamps),
    values: new Float64Array(resultValues),
  };
}

// =============================================================================
// Slicing
// =============================================================================

/**
 * Extract a slice of a time series by time range.
 *
 * @param timestamps - Original timestamps (must be sorted ascending)
 * @param values - Original values
 * @param options - Slicing options
 * @returns Sliced time series
 */
export function slice(
  timestamps: Float64Array,
  values: Float64Array,
  options: SliceOptions
): TimeSeriesResult {
  const { start = -Infinity, end = Infinity, limit = Infinity, offset = 0 } = options;

  // Binary search for start index
  let startIdx = 0;
  if (start > -Infinity) {
    startIdx = binarySearchLeft(timestamps, start);
  }

  // Binary search for end index
  let endIdx = timestamps.length;
  if (end < Infinity) {
    endIdx = binarySearchRight(timestamps, end);
  }

  // Apply offset and limit
  startIdx = Math.min(startIdx + offset, endIdx);
  endIdx = Math.min(startIdx + limit, endIdx);

  return {
    timestamps: timestamps.slice(startIdx, endIdx),
    values: values.slice(startIdx, endIdx),
  };
}

/**
 * Binary search for leftmost insertion point.
 */
function binarySearchLeft(arr: Float64Array, target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Binary search for rightmost insertion point.
 */
function binarySearchRight(arr: Float64Array, target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

// =============================================================================
// Chunking
// =============================================================================

/**
 * Split a time series into chunks for P2P distribution.
 *
 * Each chunk is content-addressed (SHA-256 hash) for deduplication.
 *
 * @param seriesId - Series identifier
 * @param timestamps - Original timestamps
 * @param values - Original values
 * @param options - Chunking options
 * @returns Array of chunks
 */
export async function chunk(
  seriesId: string,
  timestamps: Float64Array,
  values: Float64Array,
  options: ChunkOptions
): Promise<TimeSeriesChunk[]> {
  const { maxBytes, overlap = 0 } = options;

  if (timestamps.length === 0) {
    return [];
  }

  // Each point is 16 bytes (8 bytes timestamp + 8 bytes value)
  const bytesPerPoint = 16;
  const maxPointsPerChunk = Math.floor(maxBytes / bytesPerPoint);

  if (maxPointsPerChunk < 1) {
    throw new Error(`maxBytes (${maxBytes}) is too small for even one point`);
  }

  const chunks: TimeSeriesChunk[] = [];
  let startIdx = 0;

  while (startIdx < timestamps.length) {
    const endIdx = Math.min(startIdx + maxPointsPerChunk, timestamps.length);
    const chunkTimestamps = timestamps.slice(startIdx, endIdx);
    const chunkValues = values.slice(startIdx, endIdx);

    // Serialize to ArrayBuffer
    const timestampsBuffer = chunkTimestamps.buffer.slice(
      chunkTimestamps.byteOffset,
      chunkTimestamps.byteOffset + chunkTimestamps.byteLength
    );
    const valuesBuffer = chunkValues.buffer.slice(
      chunkValues.byteOffset,
      chunkValues.byteOffset + chunkValues.byteLength
    );

    // Calculate hash of chunk content
    const combined = new Uint8Array(timestampsBuffer.byteLength + valuesBuffer.byteLength);
    combined.set(new Uint8Array(timestampsBuffer), 0);
    combined.set(new Uint8Array(valuesBuffer), timestampsBuffer.byteLength);
    const hashBuffer = await crypto.subtle.digest('SHA-256', combined);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const chunkId = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

    chunks.push({
      id: chunkId,
      seriesId,
      index: chunks.length,
      totalChunks: -1, // Will be updated after all chunks are created
      startTime: chunkTimestamps[0],
      endTime: chunkTimestamps[chunkTimestamps.length - 1],
      pointCount: chunkTimestamps.length,
      timestamps: timestampsBuffer,
      values: valuesBuffer,
      sizeBytes: timestampsBuffer.byteLength + valuesBuffer.byteLength,
    });

    // Move to next chunk, accounting for overlap
    startIdx = endIdx - overlap;
    if (startIdx <= chunks[chunks.length - 1].index * maxPointsPerChunk) {
      // Prevent infinite loop from overlap
      startIdx = endIdx;
    }
  }

  // Update totalChunks
  for (const c of chunks) {
    c.totalChunks = chunks.length;
  }

  return chunks;
}

/**
 * Reassemble chunks into a complete time series.
 *
 * @param chunks - Array of chunks (can be out of order)
 * @returns Reassembled time series
 */
export function reassemble(chunks: TimeSeriesChunk[]): TimeSeriesResult {
  if (chunks.length === 0) {
    return { timestamps: new Float64Array(0), values: new Float64Array(0) };
  }

  // Sort by index
  const sorted = [...chunks].sort((a, b) => a.index - b.index);

  // Calculate total size
  let totalPoints = 0;
  for (const chunk of sorted) {
    totalPoints += chunk.pointCount;
  }

  // Allocate output arrays
  const timestamps = new Float64Array(totalPoints);
  const values = new Float64Array(totalPoints);

  // Copy chunk data
  let offset = 0;
  for (const chunk of sorted) {
    const chunkTimestamps = new Float64Array(chunk.timestamps);
    const chunkValues = new Float64Array(chunk.values);

    timestamps.set(chunkTimestamps, offset);
    values.set(chunkValues, offset);
    offset += chunk.pointCount;
  }

  return { timestamps, values };
}

// =============================================================================
// Rolling Window Operations
// =============================================================================

/**
 * Apply a rolling window aggregation.
 *
 * @param values - Input values
 * @param windowSize - Number of points in window
 * @param aggregation - Aggregation function
 * @param minPeriods - Minimum number of points required (default: windowSize)
 * @returns Rolling aggregation result
 */
export function rolling(
  values: Float64Array,
  windowSize: number,
  aggregation: AggregationFunc,
  minPeriods?: number
): Float64Array {
  const minP = minPeriods ?? windowSize;
  const result = new Float64Array(values.length);

  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - windowSize + 1);
    const window = values.slice(start, i + 1);

    if (window.length >= minP) {
      result[i] = aggregate(window, aggregation);
    } else {
      result[i] = NaN;
    }
  }

  return result;
}

/**
 * Calculate rolling standard deviation.
 */
export function rollingStd(values: Float64Array, windowSize: number): Float64Array {
  const result = new Float64Array(values.length);

  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - windowSize + 1);
    const window = values.slice(start, i + 1);

    if (window.length >= 2) {
      const avg = mean(window);
      let sumSq = 0;
      for (let j = 0; j < window.length; j++) {
        sumSq += (window[j] - avg) ** 2;
      }
      result[i] = Math.sqrt(sumSq / (window.length - 1));
    } else {
      result[i] = NaN;
    }
  }

  return result;
}

// =============================================================================
// Alignment Utilities
// =============================================================================

/**
 * Align two time series to common timestamps using ASOF join logic.
 * For each timestamp in the left series, finds the most recent value from the right.
 *
 * @param leftTimestamps - Timestamps of left series
 * @param leftValues - Values of left series
 * @param rightTimestamps - Timestamps of right series
 * @param rightValues - Values of right series
 * @param toleranceMs - Maximum time difference for matching (optional)
 * @returns Aligned series with matching timestamps
 */
export function alignAsof(
  leftTimestamps: Float64Array,
  leftValues: Float64Array,
  rightTimestamps: Float64Array,
  rightValues: Float64Array,
  toleranceMs?: number
): { timestamps: Float64Array; leftVals: Float64Array; rightVals: Float64Array } {
  const resultTimestamps = new Float64Array(leftTimestamps.length);
  const resultLeftVals = new Float64Array(leftTimestamps.length);
  const resultRightVals = new Float64Array(leftTimestamps.length);

  let rightIdx = 0;

  for (let i = 0; i < leftTimestamps.length; i++) {
    const leftT = leftTimestamps[i];
    resultTimestamps[i] = leftT;
    resultLeftVals[i] = leftValues[i];

    // Advance right index to find closest preceding value
    while (rightIdx < rightTimestamps.length - 1 && rightTimestamps[rightIdx + 1] <= leftT) {
      rightIdx++;
    }

    if (rightIdx < rightTimestamps.length && rightTimestamps[rightIdx] <= leftT) {
      const gap = leftT - rightTimestamps[rightIdx];
      if (toleranceMs === undefined || gap <= toleranceMs) {
        resultRightVals[i] = rightValues[rightIdx];
      } else {
        resultRightVals[i] = NaN;
      }
    } else {
      resultRightVals[i] = NaN;
    }
  }

  return {
    timestamps: resultTimestamps,
    leftVals: resultLeftVals,
    rightVals: resultRightVals,
  };
}

// =============================================================================
// Statistics
// =============================================================================

/**
 * Calculate Pearson correlation coefficient between two aligned series.
 */
export function correlation(x: Float64Array, y: Float64Array): number {
  if (x.length !== y.length || x.length < 2) return NaN;

  let n = 0;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  let sumY2 = 0;

  for (let i = 0; i < x.length; i++) {
    if (isNaN(x[i]) || isNaN(y[i])) continue;
    n++;
    sumX += x[i];
    sumY += y[i];
    sumXY += x[i] * y[i];
    sumX2 += x[i] * x[i];
    sumY2 += y[i] * y[i];
  }

  if (n < 2) return NaN;

  const numerator = n * sumXY - sumX * sumY;
  const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));

  if (denominator === 0) return NaN;
  return numerator / denominator;
}

/**
 * Calculate standard deviation.
 */
export function std(values: Float64Array): number {
  if (values.length < 2) return NaN;
  const avg = mean(values);
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    sumSq += (values[i] - avg) ** 2;
  }
  return Math.sqrt(sumSq / (values.length - 1));
}

/**
 * Z-score normalization.
 */
export function zscore(values: Float64Array): Float64Array {
  const avg = mean(values);
  const s = std(values);
  const result = new Float64Array(values.length);
  for (let i = 0; i < values.length; i++) {
    result[i] = (values[i] - avg) / s;
  }
  return result;
}

/**
 * Min-max normalization to [0, 1] range.
 */
export function minmaxNormalize(values: Float64Array): Float64Array {
  const minVal = min(values);
  const maxVal = max(values);
  const range = maxVal - minVal;
  const result = new Float64Array(values.length);
  for (let i = 0; i < values.length; i++) {
    result[i] = range === 0 ? 0 : (values[i] - minVal) / range;
  }
  return result;
}

// =============================================================================
// Multi-Resolution Aggregation (RESOLUTION.md implementation)
// =============================================================================

import type {
  ResolutionLevel,
  AggregatedPoint,
} from '../catalog/types';
import {
  Resolution,
  RESOLUTION_SHARD_PERIODS,
  RESOLUTION_NAMES,
} from '../catalog/types';

/** Period duration in milliseconds for each resolution level. */
const AGGREGATION_PERIODS: Record<ResolutionLevel, number> = {
  0: 0, // Raw - no aggregation
  1: 60 * 60 * 1000, // Hourly
  2: 24 * 60 * 60 * 1000, // Daily
  3: 7 * 24 * 60 * 60 * 1000, // Weekly
  4: 30 * 24 * 60 * 60 * 1000, // Monthly (~30 days)
  5: 365 * 24 * 60 * 60 * 1000, // Yearly
};

/**
 * Compute the period boundary for a timestamp at a given resolution.
 * Uses UTC alignment for deterministic results.
 *
 * @param timestamp - Unix timestamp in ms
 * @param resolution - Resolution level
 * @returns Period start timestamp (UTC-aligned)
 */
export function getPeriodStart(timestamp: number, resolution: ResolutionLevel): number {
  if (resolution === 0) return timestamp; // Raw - no alignment

  const period = AGGREGATION_PERIODS[resolution];

  if (resolution === Resolution.HOURLY) {
    // Align to hour boundary
    return Math.floor(timestamp / period) * period;
  }

  if (resolution === Resolution.DAILY) {
    // Align to UTC midnight
    const date = new Date(timestamp);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (resolution === Resolution.WEEKLY) {
    // Align to Monday UTC midnight
    const date = new Date(timestamp);
    const day = date.getUTCDay();
    const diff = day === 0 ? 6 : day - 1; // Monday = 0
    date.setUTCDate(date.getUTCDate() - diff);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (resolution === Resolution.MONTHLY) {
    // Align to 1st of month UTC midnight
    const date = new Date(timestamp);
    date.setUTCDate(1);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (resolution === Resolution.YEARLY) {
    // Align to Jan 1st UTC midnight
    const date = new Date(timestamp);
    date.setUTCMonth(0, 1);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  // Fallback: simple floor alignment
  return Math.floor(timestamp / period) * period;
}

/**
 * Get the end of a period given its start and resolution.
 */
export function getPeriodEnd(periodStart: number, resolution: ResolutionLevel): number {
  if (resolution === 0) return periodStart;

  if (resolution === Resolution.HOURLY) {
    return periodStart + AGGREGATION_PERIODS[resolution];
  }

  if (resolution === Resolution.DAILY) {
    return periodStart + AGGREGATION_PERIODS[resolution];
  }

  if (resolution === Resolution.WEEKLY) {
    return periodStart + AGGREGATION_PERIODS[resolution];
  }

  if (resolution === Resolution.MONTHLY) {
    // Add 1 month (variable length)
    const date = new Date(periodStart);
    date.setUTCMonth(date.getUTCMonth() + 1);
    return date.getTime();
  }

  if (resolution === Resolution.YEARLY) {
    // Add 1 year (variable length)
    const date = new Date(periodStart);
    date.setUTCFullYear(date.getUTCFullYear() + 1);
    return date.getTime();
  }

  return periodStart + AGGREGATION_PERIODS[resolution];
}

/**
 * Aggregate raw time series data into OHLC periods at a given resolution.
 *
 * @param timestamps - Raw timestamps (must be sorted ascending)
 * @param values - Raw values
 * @param resolution - Target resolution level (1-5, not 0)
 * @returns Array of aggregated points
 */
export function aggregateToPeriods(
  timestamps: Float64Array,
  values: Float64Array,
  resolution: ResolutionLevel
): AggregatedPoint[] {
  if (resolution === 0) {
    throw new Error('Cannot aggregate to resolution 0 (raw)');
  }

  if (timestamps.length === 0) {
    return [];
  }

  const periods = new Map<number, {
    values: number[];
    first: number;
    last: number;
  }>();

  // Group values by period
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const v = values[i];

    if (isNaN(v)) continue; // Skip NaN values

    const periodStart = getPeriodStart(t, resolution);

    if (!periods.has(periodStart)) {
      periods.set(periodStart, { values: [], first: v, last: v });
    }

    const period = periods.get(periodStart)!;
    period.values.push(v);
    period.last = v;
  }

  // Convert to AggregatedPoint array
  const result: AggregatedPoint[] = [];

  for (const [periodStart, data] of periods) {
    const periodEnd = getPeriodEnd(periodStart, resolution);
    const vals = data.values;

    // Compute statistics
    let minVal = vals[0];
    let maxVal = vals[0];
    let sumVal = 0;

    for (const v of vals) {
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
      sumVal += v;
    }

    const meanVal = sumVal / vals.length;

    // Compute standard deviation
    let sumSq = 0;
    for (const v of vals) {
      sumSq += (v - meanVal) ** 2;
    }
    const stdVal = vals.length > 1 ? Math.sqrt(sumSq / (vals.length - 1)) : undefined;

    result.push({
      periodStart,
      periodEnd,
      open: data.first,
      high: maxVal,
      low: minVal,
      close: data.last,
      sum: sumVal,
      count: vals.length,
      mean: meanVal,
      std: stdVal,
    });
  }

  // Sort by period start
  result.sort((a, b) => a.periodStart - b.periodStart);

  return result;
}

/**
 * Options for computing a resolution pyramid.
 */
export interface PyramidOptions {
  /** Resolution levels to compute (defaults to [1, 2, 3, 4, 5]). */
  levels?: ResolutionLevel[];
  /** Whether to include standard deviation (slower). */
  includeStd?: boolean;
}

/**
 * Compute a full resolution pyramid from raw time series data.
 * Each level aggregates from the raw data for accuracy.
 *
 * @param timestamps - Raw timestamps (must be sorted ascending)
 * @param values - Raw values
 * @param options - Pyramid computation options
 * @returns Map from resolution level to aggregated points
 */
export function computePyramid(
  timestamps: Float64Array,
  values: Float64Array,
  options: PyramidOptions = {}
): Map<ResolutionLevel, AggregatedPoint[]> {
  const levels = options.levels ?? [1, 2, 3, 4, 5] as ResolutionLevel[];

  const pyramid = new Map<ResolutionLevel, AggregatedPoint[]>();

  for (const level of levels) {
    if (level === 0) continue; // Skip raw level
    pyramid.set(level, aggregateToPeriods(timestamps, values, level));
  }

  return pyramid;
}

/**
 * Compute a deterministic hash of aggregated data for verification.
 * The hash includes feed ID, resolution, period, and all point data.
 *
 * @param feedId - Feed identifier
 * @param resolution - Resolution level
 * @param points - Aggregated points (must be sorted by periodStart)
 * @returns SHA-256 hash as hex string
 */
export async function computeAggregateHash(
  feedId: string,
  resolution: ResolutionLevel,
  points: AggregatedPoint[]
): Promise<string> {
  // Create canonical representation
  const canonical = {
    feedId,
    resolution,
    resolutionName: RESOLUTION_NAMES[resolution],
    pointCount: points.length,
    points: points.map((p) => ({
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
      open: roundToSignificant(p.open),
      high: roundToSignificant(p.high),
      low: roundToSignificant(p.low),
      close: roundToSignificant(p.close),
      sum: roundToSignificant(p.sum),
      count: p.count,
      mean: roundToSignificant(p.mean),
    })),
  };

  // Stable JSON serialization (sorted keys)
  const json = JSON.stringify(canonical, Object.keys(canonical).sort());
  const encoded = new TextEncoder().encode(json);

  // Compute SHA-256
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Round a number to 15 significant digits for deterministic serialization.
 * IEEE 754 double precision has ~15-17 significant decimal digits.
 */
function roundToSignificant(value: number, digits: number = 15): number {
  if (!isFinite(value)) return value;
  if (value === 0) return 0;

  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  const scale = Math.pow(10, digits - 1 - magnitude);
  return Math.round(value * scale) / scale;
}

/**
 * Convert aggregated points back to a simple time series.
 * Uses the mean value at the period midpoint.
 *
 * @param points - Aggregated points
 * @param valueField - Which field to use as value (default: 'mean')
 * @returns Time series result
 */
export function aggregatedToTimeSeries(
  points: AggregatedPoint[],
  valueField: 'open' | 'high' | 'low' | 'close' | 'mean' = 'mean'
): TimeSeriesResult {
  const timestamps = new Float64Array(points.length);
  const values = new Float64Array(points.length);

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    // Use period midpoint as timestamp
    timestamps[i] = (p.periodStart + p.periodEnd) / 2;
    values[i] = p[valueField];
  }

  return { timestamps, values };
}

// =============================================================================
// Time-Based Sharding (Phase 3)
// =============================================================================

import type {
  ShardInfo,
  ShardManifest,
  Hash,
  Timestamp,
  FeedId,
} from '../catalog/types';
import { timestamp as toTimestamp, hash as toHash } from '../catalog/types';

/**
 * A time-based shard containing raw or aggregated data for a specific period.
 */
export interface TimeShard {
  /** Content hash (DHT address). */
  hash: string;
  /** Feed this shard belongs to. */
  feedId: string;
  /** Resolution level. */
  resolution: ResolutionLevel;
  /** Period start timestamp (Unix ms). */
  periodStart: number;
  /** Period end timestamp (Unix ms). */
  periodEnd: number;
  /** Number of points in shard. */
  pointCount: number;
  /** Size in bytes. */
  sizeBytes: number;
  /** Raw timestamps (for resolution 0). */
  timestamps?: ArrayBuffer;
  /** Raw values (for resolution 0). */
  values?: ArrayBuffer;
  /** Aggregated points (for resolution 1-5). */
  aggregatedPoints?: AggregatedPoint[];
}

/**
 * Options for time-based sharding.
 */
export interface ShardByTimeOptions {
  /** Feed identifier. */
  feedId: string;
  /** Resolution level (determines shard period). */
  resolution: ResolutionLevel;
  /** For resolution 0: max bytes per shard (default: 1MB). */
  maxBytesPerShard?: number;
}

/**
 * Get the shard period for a resolution level.
 * Uses RESOLUTION_SHARD_PERIODS from catalog types.
 */
function getShardPeriod(resolution: ResolutionLevel): number {
  return RESOLUTION_SHARD_PERIODS[resolution];
}

/**
 * Compute the shard boundary (period start) for a timestamp.
 * Shards are larger than aggregation periods for efficiency.
 */
export function getShardBoundary(timestamp: number, resolution: ResolutionLevel): number {
  const shardPeriod = getShardPeriod(resolution);

  if (resolution === Resolution.RAW) {
    // Raw: align to day boundary
    const date = new Date(timestamp);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (resolution === Resolution.HOURLY) {
    // Hourly: align to week boundary (Monday)
    const date = new Date(timestamp);
    const day = date.getUTCDay();
    const diff = day === 0 ? 6 : day - 1;
    date.setUTCDate(date.getUTCDate() - diff);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (resolution === Resolution.DAILY) {
    // Daily: align to month boundary
    const date = new Date(timestamp);
    date.setUTCDate(1);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (resolution === Resolution.WEEKLY) {
    // Weekly: align to quarter boundary
    const date = new Date(timestamp);
    const month = date.getUTCMonth();
    const quarterStart = Math.floor(month / 3) * 3;
    date.setUTCMonth(quarterStart, 1);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (resolution === Resolution.MONTHLY) {
    // Monthly: align to year boundary
    const date = new Date(timestamp);
    date.setUTCMonth(0, 1);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (resolution === Resolution.YEARLY) {
    // Yearly: align to decade boundary
    const date = new Date(timestamp);
    const year = date.getUTCFullYear();
    const decadeStart = Math.floor(year / 10) * 10;
    date.setUTCFullYear(decadeStart, 0, 1);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime();
  }

  // Fallback
  return Math.floor(timestamp / shardPeriod) * shardPeriod;
}

/**
 * Get the end of a shard period.
 */
export function getShardBoundaryEnd(shardStart: number, resolution: ResolutionLevel): number {
  if (resolution === Resolution.RAW) {
    return shardStart + RESOLUTION_SHARD_PERIODS[resolution];
  }

  if (resolution === Resolution.HOURLY) {
    // 1 week
    return shardStart + RESOLUTION_SHARD_PERIODS[resolution];
  }

  if (resolution === Resolution.DAILY) {
    // Next month
    const date = new Date(shardStart);
    date.setUTCMonth(date.getUTCMonth() + 1);
    return date.getTime();
  }

  if (resolution === Resolution.WEEKLY) {
    // Next quarter (3 months)
    const date = new Date(shardStart);
    date.setUTCMonth(date.getUTCMonth() + 3);
    return date.getTime();
  }

  if (resolution === Resolution.MONTHLY) {
    // Next year
    const date = new Date(shardStart);
    date.setUTCFullYear(date.getUTCFullYear() + 1);
    return date.getTime();
  }

  if (resolution === Resolution.YEARLY) {
    // Next decade
    const date = new Date(shardStart);
    date.setUTCFullYear(date.getUTCFullYear() + 10);
    return date.getTime();
  }

  return shardStart + RESOLUTION_SHARD_PERIODS[resolution];
}

/**
 * Shard raw time series data by time periods.
 *
 * @param timestamps - Raw timestamps (must be sorted ascending)
 * @param values - Raw values
 * @param options - Sharding options
 * @returns Array of time-based shards
 */
export async function shardByTime(
  timestamps: Float64Array,
  values: Float64Array,
  options: ShardByTimeOptions
): Promise<TimeShard[]> {
  const { feedId, resolution } = options;

  if (timestamps.length === 0) {
    return [];
  }

  // Group points by shard boundary
  const shardGroups = new Map<number, { indices: number[] }>();

  for (let i = 0; i < timestamps.length; i++) {
    const boundary = getShardBoundary(timestamps[i], resolution);

    if (!shardGroups.has(boundary)) {
      shardGroups.set(boundary, { indices: [] });
    }
    shardGroups.get(boundary)!.indices.push(i);
  }

  // Create shards
  const shards: TimeShard[] = [];

  for (const [shardStart, group] of shardGroups) {
    const shardEnd = getShardBoundaryEnd(shardStart, resolution);
    const indices = group.indices;

    if (resolution === Resolution.RAW) {
      // Raw resolution: store timestamps and values directly
      const shardTimestamps = new Float64Array(indices.length);
      const shardValues = new Float64Array(indices.length);

      for (let i = 0; i < indices.length; i++) {
        shardTimestamps[i] = timestamps[indices[i]];
        shardValues[i] = values[indices[i]];
      }

      const tsBuffer = shardTimestamps.buffer.slice(
        shardTimestamps.byteOffset,
        shardTimestamps.byteOffset + shardTimestamps.byteLength
      );
      const valBuffer = shardValues.buffer.slice(
        shardValues.byteOffset,
        shardValues.byteOffset + shardValues.byteLength
      );

      // Compute hash
      const combined = new Uint8Array(tsBuffer.byteLength + valBuffer.byteLength);
      combined.set(new Uint8Array(tsBuffer), 0);
      combined.set(new Uint8Array(valBuffer), tsBuffer.byteLength);
      const hashBuffer = await crypto.subtle.digest('SHA-256', combined);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hash = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

      shards.push({
        hash,
        feedId,
        resolution,
        periodStart: shardStart,
        periodEnd: shardEnd,
        pointCount: indices.length,
        sizeBytes: tsBuffer.byteLength + valBuffer.byteLength,
        timestamps: tsBuffer,
        values: valBuffer,
      });
    } else {
      // Aggregated resolution: compute aggregates for this shard's data
      const shardTimestamps = new Float64Array(indices.length);
      const shardValues = new Float64Array(indices.length);

      for (let i = 0; i < indices.length; i++) {
        shardTimestamps[i] = timestamps[indices[i]];
        shardValues[i] = values[indices[i]];
      }

      const aggregatedPoints = aggregateToPeriods(shardTimestamps, shardValues, resolution);

      // Compute hash from aggregated data
      const hash = await computeAggregateHash(feedId, resolution, aggregatedPoints);

      // Estimate size (rough: ~80 bytes per aggregated point)
      const sizeBytes = aggregatedPoints.length * 80;

      shards.push({
        hash,
        feedId,
        resolution,
        periodStart: shardStart,
        periodEnd: shardEnd,
        pointCount: aggregatedPoints.length,
        sizeBytes,
        aggregatedPoints,
      });
    }
  }

  // Sort by period start
  shards.sort((a, b) => a.periodStart - b.periodStart);

  return shards;
}

/**
 * Create a shard manifest from an array of shards.
 */
export function createShardManifest(
  feedId: string,
  shards: TimeShard[]
): ShardManifest {
  // Collect unique resolutions
  const resolutions = [...new Set(shards.map((s) => s.resolution))].sort((a, b) => a - b);

  // Compute coverage per resolution
  const coverage: ShardManifest['coverage'] = {};
  for (const res of resolutions) {
    const resShards = shards.filter((s) => s.resolution === res);
    if (resShards.length > 0) {
      coverage[res] = {
        start: toTimestamp(Math.min(...resShards.map((s) => s.periodStart))),
        end: toTimestamp(Math.max(...resShards.map((s) => s.periodEnd))),
        shardCount: resShards.length,
      };
    }
  }

  // Convert shards to ShardInfo
  const shardInfos: ShardInfo[] = shards.map((s) => ({
    hash: toHash(s.hash),
    resolution: s.resolution,
    periodStart: toTimestamp(s.periodStart),
    periodEnd: toTimestamp(s.periodEnd),
    sizeBytes: s.sizeBytes,
    pointCount: s.pointCount,
  }));

  return {
    feedId: feedId as FeedId,
    resolutions: resolutions as ResolutionLevel[],
    coverage,
    shards: shardInfos,
    updatedAt: toTimestamp(Date.now()),
    version: 1,
  };
}

/**
 * Generate a structured DHT key for a shard.
 * Format: d4da:shard:{feedId}:{resolution}:{periodStart}
 */
export function getShardDHTKey(
  feedId: string,
  resolution: ResolutionLevel,
  periodStart: number
): string {
  const resName = RESOLUTION_NAMES[resolution];
  // Format period as ISO date for readability
  const periodStr = new Date(periodStart).toISOString().split('T')[0];
  return `d4da:shard:${feedId}:${resName}:${periodStr}`;
}

/**
 * Parse a DHT key back to components.
 */
export function parseShardDHTKey(key: string): {
  feedId: string;
  resolution: ResolutionLevel;
  periodStart: number;
} | null {
  const parts = key.split(':');
  if (parts.length !== 5 || parts[0] !== 'd4da' || parts[1] !== 'shard') {
    return null;
  }

  const feedId = parts[2];
  const resName = parts[3];
  const periodStr = parts[4];

  // Find resolution level from name
  const resolution = (Object.entries(RESOLUTION_NAMES).find(
    ([, name]) => name === resName
  )?.[0] ?? null) as ResolutionLevel | null;

  if (resolution === null) {
    return null;
  }

  const periodStart = new Date(periodStr).getTime();
  if (isNaN(periodStart)) {
    return null;
  }

  return { feedId, resolution: Number(resolution) as ResolutionLevel, periodStart };
}

// Re-export resolution types for convenience
export { Resolution, RESOLUTION_SHARD_PERIODS, RESOLUTION_NAMES };
export type { ResolutionLevel, AggregatedPoint };
