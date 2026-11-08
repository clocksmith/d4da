import { describe, expect, it } from 'vitest';
import { chartTimeDomain, nearestObservation, timeFraction } from '../chart-time';

describe('calendar alignment, including sparse observations', () => {
  const dense = { timestamps: new Float64Array([10, 20, 30, 40]) };
  const sparse = { timestamps: new Float64Array([20, 40]) };
  it('places the same date at the same x regardless of sample count', () => {
    const domain = chartTimeDomain([dense, sparse]);
    expect(domain).toEqual([10, 40]);
    expect(timeFraction(sparse.timestamps[0]!, domain)).toBeCloseTo(1 / 3);
    expect(timeFraction(dense.timestamps[1]!, domain)).toBe(timeFraction(sparse.timestamps[0]!, domain));
  });
  it('uses the hovered date rather than reusing another series index', () => {
    expect(nearestObservation(dense.timestamps, 29)).toBe(2);
    expect(nearestObservation(sparse.timestamps, 29)).toBe(0);
    expect(nearestObservation(sparse.timestamps, 31)).toBe(1);
    expect(nearestObservation(sparse.timestamps, 19)).toBeNull();
    expect(nearestObservation(sparse.timestamps, 41)).toBeNull();
  });
  it('handles empty and single-point series without NaN or invented coverage', () => {
    expect(chartTimeDomain([])).toEqual([0, 1]);
    expect(timeFraction(20, [20, 20])).toBe(0.5);
    expect(nearestObservation(new Float64Array([20]), 20)).toBe(0);
    expect(nearestObservation(new Float64Array(), 20)).toBeNull();
  });
});
