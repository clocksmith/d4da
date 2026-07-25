import { batchLagSearch } from '../../lib/gpu-stats';

export interface AlignedPair {
  valuesA: Float64Array;
  valuesB: Float64Array;
}

export interface ExactLagResult {
  lag: number;
  correlation: number;
}

type LagRunner = typeof batchLagSearch;

export function pearsonCorrelation(x: Float64Array, y: Float64Array): number {
  const n = Math.min(x.length, y.length);
  if (n < 3) return 0;

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  let sumY2 = 0;

  for (let i = 0; i < n; i++) {
    const xv = x[i]!;
    const yv = y[i]!;
    sumX += xv;
    sumY += yv;
    sumXY += xv * yv;
    sumX2 += xv * xv;
    sumY2 += yv * yv;
  }

  const numerator = n * sumXY - sumX * sumY;
  const denominator = Math.sqrt(
    (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY),
  );

  return denominator === 0 ? 0 : numerator / denominator;
}

function logGamma(value: number): number {
  const coefficients = [
    676.5203681218851,
    -1259.1392167224028,
    771.3234287776531,
    -176.6150291621406,
    12.507343278686905,
    -0.13857109526572012,
    9.984369578019572e-6,
    1.5056327351493116e-7,
  ];
  if (value < 0.5) {
    return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  }
  let x = 0.9999999999998099;
  const shifted = value - 1;
  for (let index = 0; index < coefficients.length; index++) {
    x += coefficients[index]! / (shifted + index + 1);
  }
  const t = shifted + coefficients.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}

function betaContinuedFraction(a: number, b: number, x: number): number {
  const maxIterations = 200;
  const epsilon = 3e-14;
  const floor = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - qab * x / qap;
  if (Math.abs(d) < floor) d = floor;
  d = 1 / d;
  let result = d;

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const twice = 2 * iteration;
    let aa = iteration * (b - iteration) * x
      / ((qam + twice) * (a + twice));
    d = 1 + aa * d;
    if (Math.abs(d) < floor) d = floor;
    c = 1 + aa / c;
    if (Math.abs(c) < floor) c = floor;
    d = 1 / d;
    result *= d * c;

    aa = -(a + iteration) * (qab + iteration) * x
      / ((a + twice) * (qap + twice));
    d = 1 + aa * d;
    if (Math.abs(d) < floor) d = floor;
    c = 1 + aa / c;
    if (Math.abs(c) < floor) c = floor;
    d = 1 / d;
    const delta = d * c;
    result *= delta;
    if (Math.abs(delta - 1) < epsilon) break;
  }
  return result;
}

function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const factor = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b)
    + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return factor * betaContinuedFraction(a, b, x) / a;
  }
  return 1 - factor * betaContinuedFraction(b, a, 1 - x) / b;
}

/** Exact two-tailed Student t-test p-value for a Pearson correlation. */
export function correlationPValue(r: number, n: number): number {
  if (n < 3 || !Number.isFinite(r)) return 1;
  const absolute = Math.min(1, Math.abs(r));
  if (absolute === 1) return 0;
  const degreesOfFreedom = n - 2;
  const tSquared = absolute * absolute * degreesOfFreedom / (1 - absolute * absolute);
  const x = degreesOfFreedom / (degreesOfFreedom + tSquared);
  return regularizedIncompleteBeta(x, degreesOfFreedom / 2, 0.5);
}

/**
 * Find the strongest lead/lag relationship using only the observations that
 * belong to this pair. Positive lag means A leads B.
 */
export function findOptimalLag(
  x: Float64Array,
  y: Float64Array,
  requestedMaxLag = 30,
): ExactLagResult {
  const n = Math.min(x.length, y.length);
  const maxLag = n < requestedMaxLag + 10
    ? Math.max(1, Math.floor(n / 4))
    : requestedMaxLag;

  let bestLag = 0;
  let bestCorrelation = pearsonCorrelation(x, y);

  for (let lag = 1; lag <= maxLag; lag++) {
    const aLeads = pearsonCorrelation(x.subarray(0, n - lag), y.subarray(lag));
    if (Math.abs(aLeads) > Math.abs(bestCorrelation)) {
      bestCorrelation = aLeads;
      bestLag = lag;
    }

    const bLeads = pearsonCorrelation(x.subarray(lag), y.subarray(0, n - lag));
    if (Math.abs(bLeads) > Math.abs(bestCorrelation)) {
      bestCorrelation = bLeads;
      bestLag = -lag;
    }
  }

  return { lag: bestLag, correlation: bestCorrelation };
}

/**
 * Run GPU/CPU lag search without padding pairs to a shared maximum length.
 *
 * The GPU API requires every series in one dispatch to have the same length.
 * Dispatching each aligned pair independently preserves its observation window
 * and prevents synthetic zero tails from changing the selected lag.
 */
export async function computeExactLagResults(
  pairs: readonly AlignedPair[],
  requestedMaxLag = 30,
  runner: LagRunner = batchLagSearch,
): Promise<ExactLagResult[]> {
  return Promise.all(pairs.map(async ({ valuesA, valuesB }) => {
    const n = Math.min(valuesA.length, valuesB.length);
    if (n < 3) return { lag: 0, correlation: 0 };

    const maxLag = Math.min(requestedMaxLag, Math.max(1, Math.floor(n / 4)));
    try {
      const result = await runner(
        { alignedSeries: [valuesA, valuesB], n },
        maxLag,
      );
      const pair = result.find((entry) => entry.i === 0 && entry.j === 1);
      if (pair) {
        return {
          lag: pair.bestLag,
          correlation: pair.bestCorrelation,
        };
      }
    } catch {
      // Exact CPU calculation below is the deterministic fallback.
    }

    return findOptimalLag(valuesA, valuesB, requestedMaxLag);
  }));
}
