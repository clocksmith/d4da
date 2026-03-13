/**
 * GPU Animation Unit Tests
 *
 * Tests for the CPU fallback animation functions:
 * - precomputeCPUVectors(): Pre-computes speed/offset vectors
 * - computeAnimationFrameCPU(): Basic CPU animation
 * - computeAnimationFrameCPUOptimized(): Optimized CPU animation with pre-computed vectors
 *
 * Note: GPU functions (initGPUAnimation, computeAnimationFrame) require WebGPU
 * and are not testable in Node.js environment.
 */

import { describe, it, expect } from 'vitest';

import {
  precomputeCPUVectors,
  computeAnimationFrameCPU,
  computeAnimationFrameCPUOptimized,
  type CPUAnimationVectors,
} from '../gpu-animation';

// =============================================================================
// Helper
// =============================================================================

function assertApproxEqual(actual: number, expected: number, tolerance: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

// =============================================================================
// Tests: precomputeCPUVectors
// =============================================================================

describe('precomputeCPUVectors', () => {
  it('should return CPUAnimationVectors structure', () => {
    const delays = new Float32Array([0, 0.2, 0.4]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);

    expect(vectors).toBeDefined();
    expect(vectors.speeds).toBeDefined();
    expect(vectors.offsets).toBeDefined();
    expect(vectors.delays).toBeDefined();
    expect(vectors.fromValues).toBeDefined();
    expect(vectors.toValues).toBeDefined();
  });

  it('should compute correct speeds', () => {
    // speed = 1 / (1 - delay * 0.5)
    // delay=0: speed = 1 / 1 = 1
    // delay=0.2: speed = 1 / 0.9 approx 1.111
    // delay=0.4: speed = 1 / 0.8 = 1.25
    const delays = new Float32Array([0, 0.2, 0.4]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);

    assertApproxEqual(vectors.speeds[0], 1.0, 0.001);
    assertApproxEqual(vectors.speeds[1], 1.111, 0.01);
    assertApproxEqual(vectors.speeds[2], 1.25, 0.001);
  });

  it('should compute correct offsets', () => {
    // offset = -delay * 0.5 * speed
    // delay=0: offset = 0
    // delay=0.2: offset = -0.1 * 1.111 approx -0.111
    // delay=0.4: offset = -0.2 * 1.25 = -0.25
    const delays = new Float32Array([0, 0.2, 0.4]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);

    assertApproxEqual(vectors.offsets[0], 0, 0.001);
    assertApproxEqual(vectors.offsets[1], -0.111, 0.01);
    assertApproxEqual(vectors.offsets[2], -0.25, 0.001);
  });

  it('should preserve original arrays', () => {
    const delays = new Float32Array([0.1, 0.2, 0.3]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);

    expect(vectors.delays).toBe(delays);
    expect(vectors.fromValues).toBe(fromValues);
    expect(vectors.toValues).toBe(toValues);
  });

  it('should handle empty arrays', () => {
    const delays = new Float32Array(0);
    const fromValues = new Float32Array(0);
    const toValues = new Float32Array(0);

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);

    expect(vectors.speeds.length).toBe(0);
    expect(vectors.offsets.length).toBe(0);
  });

  it('should handle single point', () => {
    const delays = new Float32Array([0.5]);
    const fromValues = new Float32Array([100]);
    const toValues = new Float32Array([200]);

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);

    expect(vectors.speeds.length).toBe(1);
    expect(vectors.offsets.length).toBe(1);
  });

  it('should handle large arrays', () => {
    const count = 10000;
    const delays = new Float32Array(count);
    const fromValues = new Float32Array(count);
    const toValues = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      delays[i] = Math.random() * 0.5;
      fromValues[i] = Math.random() * 1000;
      toValues[i] = Math.random() * 1000;
    }

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);

    expect(vectors.speeds.length).toBe(count);
    expect(vectors.offsets.length).toBe(count);
  });
});

// =============================================================================
// Tests: computeAnimationFrameCPU
// =============================================================================

describe('computeAnimationFrameCPU', () => {
  it('should animate to baseline at progress=1 (drop phase)', () => {
    const delays = new Float32Array([0, 0, 0]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);
    const minValue = 0;
    const output = new Float32Array(3);

    computeAnimationFrameCPU(1.0, true, delays, fromValues, toValues, minValue, output);

    assertApproxEqual(output[0], minValue, 1);
    assertApproxEqual(output[1], minValue, 1);
    assertApproxEqual(output[2], minValue, 1);
  });

  it('should stay at from values at progress=0 (drop phase)', () => {
    const delays = new Float32Array([0, 0, 0]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);
    const minValue = 0;
    const output = new Float32Array(3);

    computeAnimationFrameCPU(0, true, delays, fromValues, toValues, minValue, output);

    expect(output[0]).toBe(100);
    expect(output[1]).toBe(200);
    expect(output[2]).toBe(300);
  });

  it('should animate to target at progress=1 (rise phase)', () => {
    const delays = new Float32Array([0, 0, 0]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);
    const minValue = 0;
    const output = new Float32Array(3);

    computeAnimationFrameCPU(1.0, false, delays, fromValues, toValues, minValue, output);

    assertApproxEqual(output[0], 50, 1);
    assertApproxEqual(output[1], 150, 1);
    assertApproxEqual(output[2], 250, 1);
  });

  it('should start at baseline at progress=0 (rise phase)', () => {
    const delays = new Float32Array([0, 0, 0]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);
    const minValue = 0;
    const output = new Float32Array(3);

    computeAnimationFrameCPU(0, false, delays, fromValues, toValues, minValue, output);

    expect(output[0]).toBe(minValue);
    expect(output[1]).toBe(minValue);
    expect(output[2]).toBe(minValue);
  });

  it('should apply staggered delays', () => {
    const delays = new Float32Array([0, 0.5, 1.0]);
    const fromValues = new Float32Array([100, 100, 100]);
    const toValues = new Float32Array([0, 0, 0]);
    const minValue = 0;
    const output = new Float32Array(3);

    computeAnimationFrameCPU(0.5, true, delays, fromValues, toValues, minValue, output);

    expect(output[0]).toBeLessThan(output[1]);
    expect(output[1]).toBeLessThan(output[2]);
  });

  it('should handle negative minValue', () => {
    const delays = new Float32Array([0]);
    const fromValues = new Float32Array([100]);
    const toValues = new Float32Array([50]);
    const minValue = -50;
    const output = new Float32Array(1);

    computeAnimationFrameCPU(1.0, true, delays, fromValues, toValues, minValue, output);

    assertApproxEqual(output[0], -50, 1);
  });

  it('should handle mid-progress values', () => {
    const delays = new Float32Array([0]);
    const fromValues = new Float32Array([100]);
    const toValues = new Float32Array([0]);
    const minValue = 0;
    const output = new Float32Array(1);

    computeAnimationFrameCPU(0.5, true, delays, fromValues, toValues, minValue, output);

    expect(output[0]).toBeGreaterThan(0);
    expect(output[0]).toBeLessThan(100);
  });
});

// =============================================================================
// Tests: computeAnimationFrameCPUOptimized
// =============================================================================

describe('computeAnimationFrameCPUOptimized', () => {
  it('should match non-optimized results (drop phase)', () => {
    const delays = new Float32Array([0, 0.2, 0.4, 0.6]);
    const fromValues = new Float32Array([100, 200, 300, 400]);
    const toValues = new Float32Array([50, 150, 250, 350]);
    const minValue = 0;

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const outputOptimized = new Float32Array(4);
    const outputBasic = new Float32Array(4);

    for (const progress of [0, 0.25, 0.5, 0.75, 1.0]) {
      computeAnimationFrameCPUOptimized(progress, true, vectors, minValue, outputOptimized);
      computeAnimationFrameCPU(progress, true, delays, fromValues, toValues, minValue, outputBasic);

      for (let i = 0; i < 4; i++) {
        assertApproxEqual(outputOptimized[i], outputBasic[i], 0.01);
      }
    }
  });

  it('should match non-optimized results (rise phase)', () => {
    const delays = new Float32Array([0, 0.2, 0.4, 0.6]);
    const fromValues = new Float32Array([100, 200, 300, 400]);
    const toValues = new Float32Array([50, 150, 250, 350]);
    const minValue = 0;

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const outputOptimized = new Float32Array(4);
    const outputBasic = new Float32Array(4);

    for (const progress of [0, 0.25, 0.5, 0.75, 1.0]) {
      computeAnimationFrameCPUOptimized(progress, false, vectors, minValue, outputOptimized);
      computeAnimationFrameCPU(progress, false, delays, fromValues, toValues, minValue, outputBasic);

      for (let i = 0; i < 4; i++) {
        assertApproxEqual(outputOptimized[i], outputBasic[i], 0.01);
      }
    }
  });

  it('should animate to baseline at progress=1 (drop)', () => {
    const delays = new Float32Array([0, 0, 0]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);
    const minValue = 0;

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const output = new Float32Array(3);

    computeAnimationFrameCPUOptimized(1.0, true, vectors, minValue, output);

    assertApproxEqual(output[0], minValue, 1);
    assertApproxEqual(output[1], minValue, 1);
    assertApproxEqual(output[2], minValue, 1);
  });

  it('should animate to targets at progress=1 (rise)', () => {
    const delays = new Float32Array([0, 0, 0]);
    const fromValues = new Float32Array([100, 200, 300]);
    const toValues = new Float32Array([50, 150, 250]);
    const minValue = 0;

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const output = new Float32Array(3);

    computeAnimationFrameCPUOptimized(1.0, false, vectors, minValue, output);

    assertApproxEqual(output[0], 50, 1);
    assertApproxEqual(output[1], 150, 1);
    assertApproxEqual(output[2], 250, 1);
  });

  it('should handle empty vectors', () => {
    const delays = new Float32Array(0);
    const fromValues = new Float32Array(0);
    const toValues = new Float32Array(0);

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const output = new Float32Array(0);

    computeAnimationFrameCPUOptimized(0.5, true, vectors, 0, output);

    expect(output.length).toBe(0);
  });

  it('should clamp progress below 0', () => {
    const delays = new Float32Array([0.8]);
    const fromValues = new Float32Array([100]);
    const toValues = new Float32Array([200]);

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const output = new Float32Array(1);

    computeAnimationFrameCPUOptimized(0.2, true, vectors, 0, output);

    expect(output[0]).toBe(100);
  });

  it('should clamp progress above 1', () => {
    const delays = new Float32Array([0]);
    const fromValues = new Float32Array([100]);
    const toValues = new Float32Array([50]);
    const minValue = 0;

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const output = new Float32Array(1);

    computeAnimationFrameCPUOptimized(1.5, true, vectors, minValue, output);

    assertApproxEqual(output[0], minValue, 1);
  });
});

// =============================================================================
// Tests: Easing behavior
// =============================================================================

describe('Easing behavior', () => {
  it('drop phase should use ease-in (starts slow)', () => {
    const delays = new Float32Array([0]);
    const fromValues = new Float32Array([100]);
    const toValues = new Float32Array([0]);
    const minValue = 0;
    const output = new Float32Array(1);

    computeAnimationFrameCPU(0.25, true, delays, fromValues, toValues, minValue, output);

    expect(output[0]).toBeGreaterThan(75);
  });

  it('rise phase should use ease-out (starts fast)', () => {
    const delays = new Float32Array([0]);
    const fromValues = new Float32Array([100]);
    const toValues = new Float32Array([100]);
    const minValue = 0;
    const output = new Float32Array(1);

    computeAnimationFrameCPU(0.25, false, delays, fromValues, toValues, minValue, output);

    expect(output[0]).toBeGreaterThan(25);
  });
});

// =============================================================================
// Tests: Performance (basic smoke tests)
// =============================================================================

describe('Performance', () => {
  it('should handle 100k points', () => {
    const count = 100000;
    const delays = new Float32Array(count);
    const fromValues = new Float32Array(count);
    const toValues = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      delays[i] = (i / count) * 0.5;
      fromValues[i] = Math.random() * 1000;
      toValues[i] = Math.random() * 1000;
    }

    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const output = new Float32Array(count);

    const start = performance.now();
    computeAnimationFrameCPUOptimized(0.5, true, vectors, 0, output);
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(50);

    let nonZero = 0;
    for (let i = 0; i < count; i++) {
      if (output[i] !== 0) nonZero++;
    }
    expect(nonZero).toBeGreaterThan(0);
  });

  it('precompute should be fast', () => {
    const count = 100000;
    const delays = new Float32Array(count);
    const fromValues = new Float32Array(count);
    const toValues = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      delays[i] = Math.random() * 0.5;
      fromValues[i] = Math.random() * 1000;
      toValues[i] = Math.random() * 1000;
    }

    const start = performance.now();
    const vectors = precomputeCPUVectors(delays, fromValues, toValues);
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(20);
    expect(vectors.speeds.length).toBe(count);
  });
});
