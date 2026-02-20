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

import {
  precomputeCPUVectors,
  computeAnimationFrameCPU,
  computeAnimationFrameCPUOptimized,
  type CPUAnimationVectors,
} from '../gpu-animation';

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

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({ name, passed: true, duration: performance.now() - start });
  } catch (error) {
    results.push({
      name,
      passed: false,
      error: error instanceof Error ? error.message : String(error),
      duration: performance.now() - start,
    });
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertApproxEqual(actual: number, expected: number, tolerance: number, message: string): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${message}: expected ~${expected}, got ${actual} (tolerance: ${tolerance})`);
  }
}

function assertExists<T>(value: T | null | undefined, message: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(`${message}: value is ${value}`);
  }
}

// =============================================================================
// Tests: precomputeCPUVectors
// =============================================================================

await test('precomputeCPUVectors: should return CPUAnimationVectors structure', () => {
  const delays = new Float32Array([0, 0.2, 0.4]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);

  assertExists(vectors, 'Should return vectors');
  assertExists(vectors.speeds, 'Should have speeds');
  assertExists(vectors.offsets, 'Should have offsets');
  assertExists(vectors.delays, 'Should have delays');
  assertExists(vectors.fromValues, 'Should have fromValues');
  assertExists(vectors.toValues, 'Should have toValues');
});

await test('precomputeCPUVectors: should compute correct speeds', () => {
  // speed = 1 / (1 - delay * 0.5)
  // delay=0: speed = 1 / 1 = 1
  // delay=0.2: speed = 1 / 0.9 approx 1.111
  // delay=0.4: speed = 1 / 0.8 = 1.25
  const delays = new Float32Array([0, 0.2, 0.4]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);

  assertApproxEqual(vectors.speeds[0], 1.0, 0.001, 'Speed at delay=0');
  assertApproxEqual(vectors.speeds[1], 1.111, 0.01, 'Speed at delay=0.2');
  assertApproxEqual(vectors.speeds[2], 1.25, 0.001, 'Speed at delay=0.4');
});

await test('precomputeCPUVectors: should compute correct offsets', () => {
  // offset = -delay * 0.5 * speed
  // delay=0: offset = 0
  // delay=0.2: offset = -0.1 * 1.111 approx -0.111
  // delay=0.4: offset = -0.2 * 1.25 = -0.25
  const delays = new Float32Array([0, 0.2, 0.4]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);

  assertApproxEqual(vectors.offsets[0], 0, 0.001, 'Offset at delay=0');
  assertApproxEqual(vectors.offsets[1], -0.111, 0.01, 'Offset at delay=0.2');
  assertApproxEqual(vectors.offsets[2], -0.25, 0.001, 'Offset at delay=0.4');
});

await test('precomputeCPUVectors: should preserve original arrays', () => {
  const delays = new Float32Array([0.1, 0.2, 0.3]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);

  // Should preserve references to original arrays
  assertEqual(vectors.delays, delays, 'Should preserve delays reference');
  assertEqual(vectors.fromValues, fromValues, 'Should preserve fromValues reference');
  assertEqual(vectors.toValues, toValues, 'Should preserve toValues reference');
});

await test('precomputeCPUVectors: should handle empty arrays', () => {
  const delays = new Float32Array(0);
  const fromValues = new Float32Array(0);
  const toValues = new Float32Array(0);

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);

  assertEqual(vectors.speeds.length, 0, 'Should have empty speeds');
  assertEqual(vectors.offsets.length, 0, 'Should have empty offsets');
});

await test('precomputeCPUVectors: should handle single point', () => {
  const delays = new Float32Array([0.5]);
  const fromValues = new Float32Array([100]);
  const toValues = new Float32Array([200]);

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);

  assertEqual(vectors.speeds.length, 1, 'Should have one speed');
  assertEqual(vectors.offsets.length, 1, 'Should have one offset');
});

await test('precomputeCPUVectors: should handle large arrays', () => {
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

  assertEqual(vectors.speeds.length, count, 'Should have correct speed count');
  assertEqual(vectors.offsets.length, count, 'Should have correct offset count');
});

// =============================================================================
// Tests: computeAnimationFrameCPU
// =============================================================================

await test('computeAnimationFrameCPU: should animate to baseline at progress=1 (drop phase)', () => {
  const delays = new Float32Array([0, 0, 0]); // No delay
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);
  const minValue = 0;
  const output = new Float32Array(3);

  // At progress=1 with isDropPhase=true, values should be at minValue (baseline)
  computeAnimationFrameCPU(1.0, true, delays, fromValues, toValues, minValue, output);

  // With eased progress at 1.0, should reach baseline
  assertApproxEqual(output[0], minValue, 1, 'Point 0 should be at baseline');
  assertApproxEqual(output[1], minValue, 1, 'Point 1 should be at baseline');
  assertApproxEqual(output[2], minValue, 1, 'Point 2 should be at baseline');
});

await test('computeAnimationFrameCPU: should stay at from values at progress=0 (drop phase)', () => {
  const delays = new Float32Array([0, 0, 0]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);
  const minValue = 0;
  const output = new Float32Array(3);

  // At progress=0 with isDropPhase=true, values should be at fromValues
  computeAnimationFrameCPU(0, true, delays, fromValues, toValues, minValue, output);

  assertEqual(output[0], 100, 'Point 0 should be at from value');
  assertEqual(output[1], 200, 'Point 1 should be at from value');
  assertEqual(output[2], 300, 'Point 2 should be at from value');
});

await test('computeAnimationFrameCPU: should animate to target at progress=1 (rise phase)', () => {
  const delays = new Float32Array([0, 0, 0]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);
  const minValue = 0;
  const output = new Float32Array(3);

  // At progress=1 with isDropPhase=false, values should be at toValues
  computeAnimationFrameCPU(1.0, false, delays, fromValues, toValues, minValue, output);

  assertApproxEqual(output[0], 50, 1, 'Point 0 should be at target');
  assertApproxEqual(output[1], 150, 1, 'Point 1 should be at target');
  assertApproxEqual(output[2], 250, 1, 'Point 2 should be at target');
});

await test('computeAnimationFrameCPU: should start at baseline at progress=0 (rise phase)', () => {
  const delays = new Float32Array([0, 0, 0]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);
  const minValue = 0;
  const output = new Float32Array(3);

  // At progress=0 with isDropPhase=false, values should be at minValue (baseline)
  computeAnimationFrameCPU(0, false, delays, fromValues, toValues, minValue, output);

  assertEqual(output[0], minValue, 'Point 0 should start at baseline');
  assertEqual(output[1], minValue, 'Point 1 should start at baseline');
  assertEqual(output[2], minValue, 'Point 2 should start at baseline');
});

await test('computeAnimationFrameCPU: should apply staggered delays', () => {
  const delays = new Float32Array([0, 0.5, 1.0]); // Increasing delays
  const fromValues = new Float32Array([100, 100, 100]);
  const toValues = new Float32Array([0, 0, 0]);
  const minValue = 0;
  const output = new Float32Array(3);

  // At progress=0.5, first point should be further along than later points
  computeAnimationFrameCPU(0.5, true, delays, fromValues, toValues, minValue, output);

  // First point (no delay) should be more animated than second
  // Second (0.5 delay) should be more animated than third (1.0 delay)
  assert(output[0] < output[1], 'First point should be lower (more animated) than second');
  assert(output[1] < output[2], 'Second point should be lower (more animated) than third');
});

await test('computeAnimationFrameCPU: should handle negative minValue', () => {
  const delays = new Float32Array([0]);
  const fromValues = new Float32Array([100]);
  const toValues = new Float32Array([50]);
  const minValue = -50;
  const output = new Float32Array(1);

  computeAnimationFrameCPU(1.0, true, delays, fromValues, toValues, minValue, output);

  assertApproxEqual(output[0], -50, 1, 'Should animate to negative baseline');
});

await test('computeAnimationFrameCPU: should handle mid-progress values', () => {
  const delays = new Float32Array([0]);
  const fromValues = new Float32Array([100]);
  const toValues = new Float32Array([0]);
  const minValue = 0;
  const output = new Float32Array(1);

  computeAnimationFrameCPU(0.5, true, delays, fromValues, toValues, minValue, output);

  // At 50% progress with ease-in cubic, result depends on easing
  // Should be somewhere between 0 and 100
  assert(output[0] > 0, 'Should be above baseline at 50%');
  assert(output[0] < 100, 'Should be below start at 50%');
});

// =============================================================================
// Tests: computeAnimationFrameCPUOptimized
// =============================================================================

await test('computeAnimationFrameCPUOptimized: should match non-optimized results (drop phase)', () => {
  const delays = new Float32Array([0, 0.2, 0.4, 0.6]);
  const fromValues = new Float32Array([100, 200, 300, 400]);
  const toValues = new Float32Array([50, 150, 250, 350]);
  const minValue = 0;

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);
  const outputOptimized = new Float32Array(4);
  const outputBasic = new Float32Array(4);

  // Test at various progress values
  for (const progress of [0, 0.25, 0.5, 0.75, 1.0]) {
    computeAnimationFrameCPUOptimized(progress, true, vectors, minValue, outputOptimized);
    computeAnimationFrameCPU(progress, true, delays, fromValues, toValues, minValue, outputBasic);

    for (let i = 0; i < 4; i++) {
      assertApproxEqual(
        outputOptimized[i],
        outputBasic[i],
        0.01,
        `Progress ${progress}, point ${i} should match`,
      );
    }
  }
});

await test('computeAnimationFrameCPUOptimized: should match non-optimized results (rise phase)', () => {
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
      assertApproxEqual(
        outputOptimized[i],
        outputBasic[i],
        0.01,
        `Rise progress ${progress}, point ${i} should match`,
      );
    }
  }
});

await test('computeAnimationFrameCPUOptimized: should animate to baseline at progress=1 (drop)', () => {
  const delays = new Float32Array([0, 0, 0]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);
  const minValue = 0;

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);
  const output = new Float32Array(3);

  computeAnimationFrameCPUOptimized(1.0, true, vectors, minValue, output);

  assertApproxEqual(output[0], minValue, 1, 'Point 0 at baseline');
  assertApproxEqual(output[1], minValue, 1, 'Point 1 at baseline');
  assertApproxEqual(output[2], minValue, 1, 'Point 2 at baseline');
});

await test('computeAnimationFrameCPUOptimized: should animate to targets at progress=1 (rise)', () => {
  const delays = new Float32Array([0, 0, 0]);
  const fromValues = new Float32Array([100, 200, 300]);
  const toValues = new Float32Array([50, 150, 250]);
  const minValue = 0;

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);
  const output = new Float32Array(3);

  computeAnimationFrameCPUOptimized(1.0, false, vectors, minValue, output);

  assertApproxEqual(output[0], 50, 1, 'Point 0 at target');
  assertApproxEqual(output[1], 150, 1, 'Point 1 at target');
  assertApproxEqual(output[2], 250, 1, 'Point 2 at target');
});

await test('computeAnimationFrameCPUOptimized: should handle empty vectors', () => {
  const delays = new Float32Array(0);
  const fromValues = new Float32Array(0);
  const toValues = new Float32Array(0);

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);
  const output = new Float32Array(0);

  // Should not throw
  computeAnimationFrameCPUOptimized(0.5, true, vectors, 0, output);

  assertEqual(output.length, 0, 'Should handle empty output');
});

await test('computeAnimationFrameCPUOptimized: should clamp progress below 0', () => {
  const delays = new Float32Array([0.8]); // High delay
  const fromValues = new Float32Array([100]);
  const toValues = new Float32Array([200]);

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);
  const output = new Float32Array(1);

  // With delay=0.8, at progress=0.2 the adjusted progress would be negative
  // rawProgress = 0.2 * speed + offset where speed = 1/(1-0.4) = 1.667, offset = -0.667
  // rawProgress = 0.2 * 1.667 - 0.667 = -0.334 -> should clamp to 0
  computeAnimationFrameCPUOptimized(0.2, true, vectors, 0, output);

  // At clamped progress=0, drop phase starts at fromValues
  assertEqual(output[0], 100, 'Should be at from value when progress is clamped to 0');
});

await test('computeAnimationFrameCPUOptimized: should clamp progress above 1', () => {
  const delays = new Float32Array([0]); // No delay
  const fromValues = new Float32Array([100]);
  const toValues = new Float32Array([50]);
  const minValue = 0;

  const vectors = precomputeCPUVectors(delays, fromValues, toValues);
  const output = new Float32Array(1);

  // Progress > 1 should be treated same as progress = 1
  computeAnimationFrameCPUOptimized(1.5, true, vectors, minValue, output);

  assertApproxEqual(output[0], minValue, 1, 'Should be at baseline when progress > 1');
});

// =============================================================================
// Tests: Easing behavior
// =============================================================================

await test('Easing: drop phase should use ease-in (starts slow)', () => {
  const delays = new Float32Array([0]);
  const fromValues = new Float32Array([100]);
  const toValues = new Float32Array([0]);
  const minValue = 0;
  const output = new Float32Array(1);

  // At 25% progress with ease-in cubic (t^3), eased = 0.25^3 = 0.0156
  // So we should still be close to the start value
  computeAnimationFrameCPU(0.25, true, delays, fromValues, toValues, minValue, output);

  // Ease-in starts slow, so at 25% progress we should be above 75
  assert(output[0] > 75, 'Ease-in should start slow (value should be > 75 at 25% progress)');
});

await test('Easing: rise phase should use ease-out (starts fast)', () => {
  const delays = new Float32Array([0]);
  const fromValues = new Float32Array([100]);
  const toValues = new Float32Array([100]);
  const minValue = 0;
  const output = new Float32Array(1);

  // At 25% progress with ease-out cubic (1-(1-t)^3), eased approx 0.578
  // Rising from 0 to 100, we should be around 58
  computeAnimationFrameCPU(0.25, false, delays, fromValues, toValues, minValue, output);

  // Ease-out starts fast, so at 25% progress we should be above 25 (linear would be at 25)
  assert(output[0] > 25, 'Ease-out should start fast (value should be > 25 at 25% progress)');
});

// =============================================================================
// Tests: Performance (basic smoke tests)
// =============================================================================

await test('Performance: should handle 100k points', () => {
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

  // Should complete within reasonable time (< 50ms for 100k points)
  assert(duration < 50, `Should process 100k points quickly, took ${duration.toFixed(2)}ms`);

  // Verify output is populated
  let nonZero = 0;
  for (let i = 0; i < count; i++) {
    if (output[i] !== 0) nonZero++;
  }
  assert(nonZero > 0, 'Output should have non-zero values');
});

await test('Performance: precompute should be fast', () => {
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

  assert(duration < 20, `Precompute should be fast, took ${duration.toFixed(2)}ms`);
  assertEqual(vectors.speeds.length, count, 'Should have all speeds');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('GPU Animation (CPU Fallback) Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter((r) => !r.passed)) {
    console.log(`  [☒] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
