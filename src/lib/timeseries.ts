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
