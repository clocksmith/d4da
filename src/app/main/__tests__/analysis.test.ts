import { describe, expect, it, vi } from 'vitest';
import {
  computeExactLagResults,
  correlationPValue,
  findOptimalLag,
  pearsonCorrelation,
} from '../analysis';

describe('historical-series analysis', () => {
  it('finds a known positive lead without synthetic observations', () => {
    const a = Float64Array.from({ length: 80 }, (_, i) => Math.sin(i / 5) + i / 40);
    const b = new Float64Array(80);
    for (let i = 3; i < b.length; i++) b[i] = a[i - 3]!;

    const result = findOptimalLag(a, b, 10);

    expect(result.lag).toBe(3);
    expect(result.correlation).toBeGreaterThan(0.99);
  });

  it('passes each pair exact observation length to the batch runner', async () => {
    const lengths: number[] = [];
    const runner = vi.fn(async (
      input: { alignedSeries: Float64Array[]; n: number },
    ) => {
      lengths.push(input.n);
      expect(input.alignedSeries).toHaveLength(2);
      expect(input.alignedSeries[0]).toHaveLength(input.n);
      expect(input.alignedSeries[1]).toHaveLength(input.n);
      return [{ i: 0, j: 1, bestLag: 0, bestCorrelation: 0.5 }];
    });

    const results = await computeExactLagResults([
      { valuesA: new Float64Array(64), valuesB: new Float64Array(64) },
      { valuesA: new Float64Array(117), valuesB: new Float64Array(117) },
    ], 30, runner);

    expect(lengths).toEqual([64, 117]);
    expect(results).toHaveLength(2);
  });

  it('falls back to exact CPU analysis when the accelerator fails', async () => {
    const a = Float64Array.from({ length: 60 }, (_, i) => i);
    const b = Float64Array.from({ length: 60 }, (_, i) => i * 2);
    const runner = vi.fn(async () => {
      throw new Error('accelerator unavailable');
    });

    const [result] = await computeExactLagResults(
      [{ valuesA: a, valuesB: b }],
      12,
      runner,
    );

    expect(result?.lag).toBe(0);
    expect(result?.correlation).toBeCloseTo(1);
    expect(pearsonCorrelation(a, b)).toBeCloseTo(1);
  });

  it('uses the exact Student t distribution for Pearson significance', () => {
    expect(correlationPValue(0, 10)).toBe(1);
    expect(correlationPValue(0.5, 30)).toBeCloseTo(0.0048999, 6);
    expect(correlationPValue(1, 30)).toBe(0);
  });
});
