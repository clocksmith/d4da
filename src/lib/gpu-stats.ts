/**
 * GPU-Accelerated Statistical Computations
 *
 * WebGPU compute shaders for the hot paths in timeseries.ts and CorrelationPanel.
 * Every function has a CPU fallback — GPU is an acceleration, not a requirement.
 *
 * Kernels:
 * 1. Parallel reduction (min, max, sum, mean, std)
 * 2. Batch Pearson correlation (all pairs in one dispatch)
 * 3. Batch lag search (all lags x all pairs in one dispatch)
 * 4. Rolling window aggregation (shared-memory tiles)
 * 5. Z-score normalization (after mean+std reduction)
 */

import { computeOnce, hasWebGPUCompute } from './gpu-compute';

// =============================================================================
// WGSL Shaders
// =============================================================================

/**
 * Parallel reduction for min, max, sum, sumSq.
 * Input: storage buffer of f32 values + uniform count.
 * Output: [min, max, sum, sumSq] as 4 floats.
 *
 * Uses workgroup shared memory for fast reduction.
 */
const REDUCTION_SHADER = /* wgsl */ `
struct Params {
  count: u32,
  _pad1: u32,
  _pad2: u32,
  _pad3: u32,
}

@group(0) @binding(0) var<storage, read> values: array<f32>;
@group(0) @binding(1) var<uniform> params: Params;
@group(0) @binding(2) var<storage, read_write> result: array<f32>;

var<workgroup> s_min: array<f32, 256>;
var<workgroup> s_max: array<f32, 256>;
var<workgroup> s_sum: array<f32, 256>;
var<workgroup> s_sumSq: array<f32, 256>;

@compute @workgroup_size(256)
fn main(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(global_invocation_id) gid: vec3<u32>,
) {
  let idx = gid.x;
  let local = lid.x;

  // Load
  if (idx < params.count) {
    let v = values[idx];
    s_min[local] = v;
    s_max[local] = v;
    s_sum[local] = v;
    s_sumSq[local] = v * v;
  } else {
    s_min[local] = 3.402823e+38;
    s_max[local] = -3.402823e+38;
    s_sum[local] = 0.0;
    s_sumSq[local] = 0.0;
  }

  workgroupBarrier();

  // Tree reduction
  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    if (local < stride) {
      s_min[local] = min(s_min[local], s_min[local + stride]);
      s_max[local] = max(s_max[local], s_max[local + stride]);
      s_sum[local] += s_sum[local + stride];
      s_sumSq[local] += s_sumSq[local + stride];
    }
    workgroupBarrier();
  }

  if (local == 0u) {
    // For multi-workgroup: use atomic or secondary reduction.
    // Single-workgroup path (n <= 256): write directly.
    result[0] = s_min[0];
    result[1] = s_max[0];
    result[2] = s_sum[0];
    result[3] = s_sumSq[0];
  }
}
`;

/**
 * Batch Pearson correlation.
 * Each workgroup computes one pair's correlation.
 *
 * Input layout:
 *   values: flat array of K series, each of length N (K * N floats)
 *   pairs:  flat array of [i, j] indices (P * 2 u32s)
 *   params: [N, K, P, maxLag]
 *
 * Output: P floats (one r per pair)
 */
const CORRELATION_SHADER = /* wgsl */ `
struct Params {
  n: u32,       // points per series
  k: u32,       // number of series
  p: u32,       // number of pairs
  max_lag: u32, // unused in this kernel
}

@group(0) @binding(0) var<storage, read> values: array<f32>;
@group(0) @binding(1) var<storage, read> pairs: array<u32>;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var<storage, read_write> result: array<f32>;

// Shared memory for partial sums (per workgroup)
var<workgroup> s_sumX: array<f32, 256>;
var<workgroup> s_sumY: array<f32, 256>;
var<workgroup> s_sumXY: array<f32, 256>;
var<workgroup> s_sumX2: array<f32, 256>;
var<workgroup> s_sumY2: array<f32, 256>;

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wg: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let pair_idx = wg.x;
  if (pair_idx >= params.p) { return; }

  let local = lid.x;
  let si = pairs[pair_idx * 2u];
  let sj = pairs[pair_idx * 2u + 1u];
  let n = params.n;
  let base_i = si * n;
  let base_j = sj * n;

  // Each thread accumulates a strided portion
  var lx: f32 = 0.0;
  var ly: f32 = 0.0;
  var lxy: f32 = 0.0;
  var lx2: f32 = 0.0;
  var ly2: f32 = 0.0;

  for (var t = local; t < n; t += 256u) {
    let x = values[base_i + t];
    let y = values[base_j + t];
    lx += x;
    ly += y;
    lxy += x * y;
    lx2 += x * x;
    ly2 += y * y;
  }

  s_sumX[local] = lx;
  s_sumY[local] = ly;
  s_sumXY[local] = lxy;
  s_sumX2[local] = lx2;
  s_sumY2[local] = ly2;

  workgroupBarrier();

  // Tree reduction
  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    if (local < stride) {
      s_sumX[local] += s_sumX[local + stride];
      s_sumY[local] += s_sumY[local + stride];
      s_sumXY[local] += s_sumXY[local + stride];
      s_sumX2[local] += s_sumX2[local + stride];
      s_sumY2[local] += s_sumY2[local + stride];
    }
    workgroupBarrier();
  }

  if (local == 0u) {
    let fn_val = f32(n);
    let num = fn_val * s_sumXY[0] - s_sumX[0] * s_sumY[0];
    let denom_sq = (fn_val * s_sumX2[0] - s_sumX[0] * s_sumX[0]) *
                   (fn_val * s_sumY2[0] - s_sumY[0] * s_sumY[0]);
    if (denom_sq <= 0.0) {
      result[pair_idx] = 0.0;
    } else {
      result[pair_idx] = num / sqrt(denom_sq);
    }
  }
}
`;

/**
 * Batch lag correlation search.
 * One workgroup per (pair, lag, direction) triple.
 * Total dispatches: P * maxLag * 2 workgroups.
 *
 * For each triple, computes Pearson r on the lagged slice.
 * Output: P * (2*maxLag + 1) floats — correlations for lags [-maxLag..+maxLag]
 * (index 0 = lag -maxLag, index maxLag = lag 0, index 2*maxLag = lag +maxLag)
 */
const LAG_CORRELATION_SHADER = /* wgsl */ `
struct Params {
  n: u32,
  k: u32,
  p: u32,
  max_lag: u32,
}

@group(0) @binding(0) var<storage, read> values: array<f32>;
@group(0) @binding(1) var<storage, read> pairs: array<u32>;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var<storage, read_write> result: array<f32>;

var<workgroup> s_sumX: array<f32, 256>;
var<workgroup> s_sumY: array<f32, 256>;
var<workgroup> s_sumXY: array<f32, 256>;
var<workgroup> s_sumX2: array<f32, 256>;
var<workgroup> s_sumY2: array<f32, 256>;

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wg: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let pair_idx = wg.x;
  let lag_idx = wg.y;  // 0 .. 2*max_lag (inclusive)
  if (pair_idx >= params.p) { return; }

  let local = lid.x;
  let max_lag = params.max_lag;
  let total_lags = 2u * max_lag + 1u;
  if (lag_idx >= total_lags) { return; }

  let si = pairs[pair_idx * 2u];
  let sj = pairs[pair_idx * 2u + 1u];
  let n = params.n;
  let base_i = si * n;
  let base_j = sj * n;

  // Compute actual lag: lag_idx=0 means lag=-max_lag, lag_idx=max_lag means lag=0
  let lag = i32(lag_idx) - i32(max_lag);
  let abs_lag = u32(abs(lag));
  let effective_n = n - abs_lag;
  if (effective_n < 10u) {
    if (local == 0u) {
      result[pair_idx * total_lags + lag_idx] = 0.0;
    }
    return;
  }

  // When lag > 0: x[0..n-lag] vs y[lag..n]  (x leads y)
  // When lag < 0: x[-lag..n] vs y[0..n+lag]  (y leads x)
  let x_off = select(abs_lag, 0u, lag >= 0);
  let y_off = select(0u, abs_lag, lag >= 0);

  var lx: f32 = 0.0;
  var ly: f32 = 0.0;
  var lxy: f32 = 0.0;
  var lx2: f32 = 0.0;
  var ly2: f32 = 0.0;

  for (var t = local; t < effective_n; t += 256u) {
    let x = values[base_i + x_off + t];
    let y = values[base_j + y_off + t];
    lx += x;
    ly += y;
    lxy += x * y;
    lx2 += x * x;
    ly2 += y * y;
  }

  s_sumX[local] = lx;
  s_sumY[local] = ly;
  s_sumXY[local] = lxy;
  s_sumX2[local] = lx2;
  s_sumY2[local] = ly2;

  workgroupBarrier();

  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    if (local < stride) {
      s_sumX[local] += s_sumX[local + stride];
      s_sumY[local] += s_sumY[local + stride];
      s_sumXY[local] += s_sumXY[local + stride];
      s_sumX2[local] += s_sumX2[local + stride];
      s_sumY2[local] += s_sumY2[local + stride];
    }
    workgroupBarrier();
  }

  if (local == 0u) {
    let fn_val = f32(effective_n);
    let num = fn_val * s_sumXY[0] - s_sumX[0] * s_sumY[0];
    let denom_sq = (fn_val * s_sumX2[0] - s_sumX[0] * s_sumX[0]) *
                   (fn_val * s_sumY2[0] - s_sumY[0] * s_sumY[0]);
    if (denom_sq <= 0.0) {
      result[pair_idx * total_lags + lag_idx] = 0.0;
    } else {
      result[pair_idx * total_lags + lag_idx] = num / sqrt(denom_sq);
    }
  }
}
`;

/**
 * Rolling window mean + std.
 * Each thread computes the rolling stats for one output position.
 * Output: 2*N floats — [mean_0, std_0, mean_1, std_1, ...]
 */
const ROLLING_SHADER = /* wgsl */ `
struct Params {
  count: u32,
  window_size: u32,
  min_periods: u32,
  _pad: u32,
}

@group(0) @binding(0) var<storage, read> values: array<f32>;
@group(0) @binding(1) var<uniform> params: Params;
@group(0) @binding(2) var<storage, read_write> result: array<f32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.count) { return; }

  let win = params.window_size;
  let start = select(0u, i - win + 1u, i >= win - 1u);
  let n = i - start + 1u;

  if (n < params.min_periods) {
    // NaN encoding: use a sentinel (0x7FC00000 = NaN in IEEE 754)
    result[i * 2u] = bitcast<f32>(0x7FC00000u);
    result[i * 2u + 1u] = bitcast<f32>(0x7FC00000u);
    return;
  }

  var sum_val: f32 = 0.0;
  var sum_sq: f32 = 0.0;
  for (var j = start; j <= i; j++) {
    let v = values[j];
    sum_val += v;
    sum_sq += v * v;
  }

  let fn_n = f32(n);
  let mean_val = sum_val / fn_n;
  let variance = (sum_sq - sum_val * sum_val / fn_n) / (fn_n - 1.0);
  let std_val = select(sqrt(variance), 0.0, variance <= 0.0 || n < 2u);

  result[i * 2u] = mean_val;
  result[i * 2u + 1u] = std_val;
}
`;

/**
 * Z-score normalization.
 * Input: values[N], params: [N, mean, std, 0]
 * Output: zscore[N]
 */
const ZSCORE_SHADER = /* wgsl */ `
struct Params {
  count: u32,
  _pad: u32,
  mean_val: f32,
  std_val: f32,
}

@group(0) @binding(0) var<storage, read> values: array<f32>;
@group(0) @binding(1) var<uniform> params: Params;
@group(0) @binding(2) var<storage, read_write> result: array<f32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.count) { return; }
  result[i] = (values[i] - params.mean_val) / params.std_val;
}
`;

// =============================================================================
// Public API — GPU with CPU fallback
// =============================================================================

export interface ReductionResult {
  min: number;
  max: number;
  sum: number;
  mean: number;
  std: number;
}

/**
 * Compute min, max, sum, mean, std in a single GPU dispatch.
 * Falls back to CPU for small arrays or when WebGPU unavailable.
 */
export async function reduceStats(values: Float64Array): Promise<ReductionResult> {
  const n = values.length;
  if (n === 0) return { min: NaN, max: NaN, sum: NaN, mean: NaN, std: NaN };

  // CPU fallback for small arrays or no WebGPU
  if (n <= 256 || !hasWebGPUCompute()) {
    return reduceStatsCPU(values);
  }

  // For n > 256 we need multi-pass reduction. Use CPU for now as the
  // single-workgroup shader handles up to 256 elements. A multi-pass
  // approach could be added later, but the CPU path is already fast
  // for typical d4da dataset sizes (< 10k points).
  // TODO: multi-workgroup reduction for n > 65536
  if (n > 256) {
    return reduceStatsCPU(values);
  }

  const values32 = new Float32Array(n);
  for (let i = 0; i < n; i++) values32[i] = values[i]!;

  const params = new Uint32Array([n, 0, 0, 0]);

  const result = await computeOnce({
    code: REDUCTION_SHADER,
    inputs: [values32, { data: params, usage: 'uniform' }],
    output: { type: Float32Array, size: 4 * 4 },
    workgroups: [1],
  });

  if (!result) return reduceStatsCPU(values);

  const [minV, maxV, sumV, sumSqV] = result;
  const mean = sumV! / n;
  const variance = (sumSqV! - sumV! * sumV! / n) / (n - 1);
  const std = n < 2 ? NaN : Math.sqrt(Math.max(0, variance));

  return { min: minV!, max: maxV!, sum: sumV!, mean, std };
}

function reduceStatsCPU(values: Float64Array): ReductionResult {
  const n = values.length;
  if (n === 0) return { min: NaN, max: NaN, sum: NaN, mean: NaN, std: NaN };
  let minV = values[0]!;
  let maxV = values[0]!;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i]!;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    sum += v;
  }
  const mean = sum / n;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const d = values[i]! - mean;
    sumSq += d * d;
  }
  const std = n < 2 ? NaN : Math.sqrt(sumSq / (n - 1));
  return { min: minV, max: maxV, sum, mean, std };
}

// =============================================================================
// Batch Correlation
// =============================================================================

export interface BatchCorrelationInput {
  /** All series values, aligned to the same length N. */
  alignedSeries: Float64Array[];
  /** Series length (all must be equal). */
  n: number;
}

export interface PairCorrelation {
  i: number;
  j: number;
  r: number;
}

/**
 * Compute Pearson correlation for all pairs in a single GPU dispatch.
 * Falls back to CPU when WebGPU unavailable or for small inputs.
 */
export async function batchCorrelation(input: BatchCorrelationInput): Promise<PairCorrelation[]> {
  const { alignedSeries, n } = input;
  const k = alignedSeries.length;
  if (k < 2 || n < 10) return [];

  // Generate pair indices
  const pairs: PairCorrelation[] = [];
  const pairIndices: number[] = [];
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      pairIndices.push(i, j);
      pairs.push({ i, j, r: 0 });
    }
  }
  const P = pairs.length;

  // Try GPU
  if (hasWebGPUCompute() && n >= 50) {
    const flat = new Float32Array(k * n);
    for (let s = 0; s < k; s++) {
      const series = alignedSeries[s]!;
      for (let t = 0; t < n; t++) {
        flat[s * n + t] = series[t]!;
      }
    }

    const pairsU32 = new Uint32Array(pairIndices);
    const params = new Uint32Array([n, k, P, 0]);

    const result = await computeOnce({
      code: CORRELATION_SHADER,
      inputs: [flat, pairsU32, { data: params, usage: 'uniform' }],
      output: { type: Float32Array, size: P * 4 },
      workgroups: [P],
    });

    if (result) {
      for (let p = 0; p < P; p++) {
        pairs[p]!.r = result[p]!;
      }
      return pairs;
    }
  }

  // CPU fallback
  return batchCorrelationCPU(alignedSeries, n, pairs);
}

function pearsonCPU(x: Float64Array, y: Float64Array, n: number): number {
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0, sumY2 = 0;
  for (let i = 0; i < n; i++) {
    const xv = x[i]!, yv = y[i]!;
    sumX += xv;
    sumY += yv;
    sumXY += xv * yv;
    sumX2 += xv * xv;
    sumY2 += yv * yv;
  }
  const num = n * sumXY - sumX * sumY;
  const denSq = (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY);
  return denSq <= 0 ? 0 : num / Math.sqrt(denSq);
}

function batchCorrelationCPU(
  series: Float64Array[],
  n: number,
  pairs: PairCorrelation[],
): PairCorrelation[] {
  for (const pair of pairs) {
    pair.r = pearsonCPU(series[pair.i]!, series[pair.j]!, n);
  }
  return pairs;
}

// =============================================================================
// Batch Lag Search
// =============================================================================

export interface LagResult {
  i: number;
  j: number;
  bestLag: number;
  bestCorrelation: number;
}

/**
 * Find optimal lag for all pairs using GPU batch dispatch.
 * Tests lags from -maxLag to +maxLag for every pair simultaneously.
 */
export async function batchLagSearch(
  input: BatchCorrelationInput,
  maxLag: number = 30,
): Promise<LagResult[]> {
  const { alignedSeries, n } = input;
  const k = alignedSeries.length;
  if (k < 2 || n < maxLag + 10) return [];

  // Clamp maxLag
  maxLag = Math.min(maxLag, Math.floor(n / 4));
  const totalLags = 2 * maxLag + 1;

  // Generate pair indices
  const results: LagResult[] = [];
  const pairIndices: number[] = [];
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      pairIndices.push(i, j);
      results.push({ i, j, bestLag: 0, bestCorrelation: 0 });
    }
  }
  const P = results.length;

  // Try GPU
  if (hasWebGPUCompute() && n >= 50) {
    const flat = new Float32Array(k * n);
    for (let s = 0; s < k; s++) {
      const series = alignedSeries[s]!;
      for (let t = 0; t < n; t++) {
        flat[s * n + t] = series[t]!;
      }
    }

    const pairsU32 = new Uint32Array(pairIndices);
    const params = new Uint32Array([n, k, P, maxLag]);

    const lagResults = await computeOnce({
      code: LAG_CORRELATION_SHADER,
      inputs: [flat, pairsU32, { data: params, usage: 'uniform' }],
      output: { type: Float32Array, size: P * totalLags * 4 },
      workgroups: [P, totalLags],
    });

    if (lagResults) {
      for (let p = 0; p < P; p++) {
        let bestAbs = 0;
        let bestIdx = maxLag; // lag 0
        for (let l = 0; l < totalLags; l++) {
          const r = lagResults[p * totalLags + l]!;
          if (Math.abs(r) > bestAbs) {
            bestAbs = Math.abs(r);
            bestIdx = l;
            results[p]!.bestCorrelation = r;
          }
        }
        results[p]!.bestLag = bestIdx - maxLag;
      }
      return results;
    }
  }

  // CPU fallback
  return batchLagSearchCPU(alignedSeries, n, maxLag, results);
}

function batchLagSearchCPU(
  series: Float64Array[],
  n: number,
  maxLag: number,
  results: LagResult[],
): LagResult[] {
  for (const r of results) {
    const x = series[r.i]!;
    const y = series[r.j]!;
    let bestAbs = 0;

    // Lag 0
    const r0 = pearsonCPU(x, y, n);
    r.bestCorrelation = r0;
    bestAbs = Math.abs(r0);

    for (let lag = 1; lag <= maxLag; lag++) {
      // x leads y
      const r1 = pearsonCPU(x.subarray(0, n - lag), y.subarray(lag), n - lag);
      if (Math.abs(r1) > bestAbs) {
        bestAbs = Math.abs(r1);
        r.bestLag = lag;
        r.bestCorrelation = r1;
      }

      // y leads x
      const r2 = pearsonCPU(x.subarray(lag), y.subarray(0, n - lag), n - lag);
      if (Math.abs(r2) > bestAbs) {
        bestAbs = Math.abs(r2);
        r.bestLag = -lag;
        r.bestCorrelation = r2;
      }
    }
  }
  return results;
}

// =============================================================================
// Rolling Window (GPU)
// =============================================================================

export interface RollingResult {
  means: Float64Array;
  stds: Float64Array;
}

/**
 * Compute rolling mean and std on GPU.
 */
export async function rollingMeanStd(
  values: Float64Array,
  windowSize: number,
  minPeriods?: number,
): Promise<RollingResult> {
  const n = values.length;
  const minP = minPeriods ?? windowSize;

  if (n === 0) return { means: new Float64Array(0), stds: new Float64Array(0) };

  // GPU path
  if (hasWebGPUCompute() && n >= 500) {
    const values32 = new Float32Array(n);
    for (let i = 0; i < n; i++) values32[i] = values[i]!;

    const params = new Uint32Array([n, windowSize, minP, 0]);

    const result = await computeOnce({
      code: ROLLING_SHADER,
      inputs: [values32, { data: params, usage: 'uniform' }],
      output: { type: Float32Array, size: n * 2 * 4 },
      workgroups: [Math.ceil(n / 256)],
    });

    if (result) {
      const means = new Float64Array(n);
      const stds = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        means[i] = result[i * 2]!;
        stds[i] = result[i * 2 + 1]!;
      }
      return { means, stds };
    }
  }

  // CPU fallback
  return rollingMeanStdCPU(values, windowSize, minP);
}

function rollingMeanStdCPU(
  values: Float64Array,
  windowSize: number,
  minPeriods: number,
): RollingResult {
  const n = values.length;
  const means = new Float64Array(n);
  const stds = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - windowSize + 1);
    const winN = i - start + 1;

    if (winN < minPeriods) {
      means[i] = NaN;
      stds[i] = NaN;
      continue;
    }

    let sum = 0;
    for (let j = start; j <= i; j++) sum += values[j]!;
    const mean = sum / winN;
    means[i] = mean;

    if (winN < 2) {
      stds[i] = NaN;
      continue;
    }

    let sumSq = 0;
    for (let j = start; j <= i; j++) {
      const d = values[j]! - mean;
      sumSq += d * d;
    }
    stds[i] = Math.sqrt(sumSq / (winN - 1));
  }

  return { means, stds };
}

// =============================================================================
// Z-Score (GPU)
// =============================================================================

/**
 * Z-score normalization on GPU.
 */
export async function zscoreGPU(values: Float64Array): Promise<Float64Array> {
  const n = values.length;
  if (n < 2) return new Float64Array(n);

  const stats = await reduceStats(values);
  if (isNaN(stats.std) || stats.std === 0) return new Float64Array(n);

  if (hasWebGPUCompute() && n >= 500) {
    const values32 = new Float32Array(n);
    for (let i = 0; i < n; i++) values32[i] = values[i]!;

    const params = new Float32Array([0, 0, 0, 0]);
    const paramsU32 = new Uint32Array(params.buffer);
    paramsU32[0] = n;
    paramsU32[1] = 0;
    params[2] = stats.mean;
    params[3] = stats.std;

    const result = await computeOnce({
      code: ZSCORE_SHADER,
      inputs: [values32, { data: params, usage: 'uniform' }],
      output: { type: Float32Array, size: n * 4 },
      workgroups: [Math.ceil(n / 256)],
    });

    if (result) {
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) out[i] = result[i]!;
      return out;
    }
  }

  // CPU fallback
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = (values[i]! - stats.mean) / stats.std;
  }
  return out;
}
