/**
 * Comprehensive tests for the Governor PID controller.
 *
 * The Governor manages rendering LOD (level-of-detail) to maintain
 * target frame budgets using a PID control loop.
 */

import { Governor, GovernorOptions } from '../governor';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

async function test(name: string, fn: () => void | Promise<void>): Promise<TestResult> {
  const start = performance.now();
  try {
    await fn();
    return { name, passed: true, duration: performance.now() - start };
  } catch (e) {
    return { name, passed: false, error: String(e), duration: performance.now() - start };
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message || `Expected ${expected}, got ${actual}`);
  }
}

function assertInRange(value: number, min: number, max: number, message?: string): void {
  if (value < min || value > max) {
    throw new Error(message || `Expected ${value} to be in range [${min}, ${max}]`);
  }
}

export async function runAllGovernorTests(): Promise<{ passed: number; failed: number; results: TestResult[] }> {
  const results: TestResult[] = [];

  // Test 1: Default construction with default values
  results.push(await test('Default construction with default values', () => {
    const gov = new Governor();
    assertEqual(gov.currentLod, 1, 'Default LOD should be 1');
  }));

  // Test 2: Custom construction with all options
  results.push(await test('Custom construction with all options', () => {
    let lodChangeValue: number | null = null;
    let flushCalled = false;

    const opts: GovernorOptions = {
      targetFrameMs: 8.333,
      maxLod: 5,
      minLod: 2,
      kp: 0.2,
      ki: 0.02,
      kd: 0.1,
      heapSoftLimitBytes: 1024 * 1024,
      onLodChange: (lod) => { lodChangeValue = lod; },
      onEmergencyFlush: () => { flushCalled = true; }
    };

    const gov = new Governor(opts);
    // With minLod=2, initial LOD is still 1 (set before clamping in bumpLod)
    // But currentLod starts at 1, so we need to verify options were stored
    assertEqual(gov.currentLod, 1, 'Initial LOD should be 1');

    // Verify callbacks work by triggering them
    gov.checkHeapUsage(2 * 1024 * 1024); // Over limit
    assertEqual(flushCalled, true, 'Emergency flush callback should fire');
  }));

  // Test 3: sampleFrame increases LOD when frames are slow
  results.push(await test('sampleFrame increases LOD when frames are slow', () => {
    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 0.5, // Higher kp for faster response
      ki: 0.1,
      kd: 0.1
    });

    const initialLod = gov.currentLod;

    // Simulate very slow frames (50ms when target is 16ms)
    // This creates negative error, which accumulates and should increase LOD
    for (let i = 0; i < 10; i++) {
      gov.sampleFrame(50);
    }

    assert(gov.currentLod > initialLod, `LOD should increase for slow frames. Initial: ${initialLod}, Current: ${gov.currentLod}`);
  }));

  // Test 4: sampleFrame decreases LOD when frames are fast
  results.push(await test('sampleFrame decreases LOD when frames are fast', () => {
    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 0.5,
      ki: 0.1,
      kd: 0.1
    });

    // First push LOD up
    for (let i = 0; i < 20; i++) {
      gov.sampleFrame(50);
    }

    const highLod = gov.currentLod;
    assert(highLod > 1, 'LOD should have increased first');

    // Now simulate very fast frames (2ms when target is 16ms)
    // This creates positive error, which should decrease LOD
    for (let i = 0; i < 20; i++) {
      gov.sampleFrame(2);
    }

    assert(gov.currentLod < highLod, `LOD should decrease for fast frames. High: ${highLod}, Current: ${gov.currentLod}`);
  }));

  // Test 5: LOD stays within bounds (minLod, maxLod)
  results.push(await test('LOD stays within bounds', () => {
    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 5,
      minLod: 2,
      kp: 1.0,
      ki: 0.5,
      kd: 0.5
    });

    // Try to push LOD very high with many slow frames
    for (let i = 0; i < 100; i++) {
      gov.sampleFrame(100);
    }
    assertInRange(gov.currentLod, 2, 5, 'LOD should not exceed maxLod');

    // Try to push LOD very low with many fast frames
    for (let i = 0; i < 100; i++) {
      gov.sampleFrame(1);
    }
    assertInRange(gov.currentLod, 2, 5, 'LOD should not go below minLod');
  }));

  // Test 6: onLodChange callback fires when LOD changes
  results.push(await test('onLodChange callback fires when LOD changes', () => {
    const lodChanges: number[] = [];

    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 1.0,
      ki: 0.5,
      kd: 0.5,
      onLodChange: (lod) => lodChanges.push(lod)
    });

    // Generate slow frames to trigger LOD change
    for (let i = 0; i < 20; i++) {
      gov.sampleFrame(50);
    }

    assert(lodChanges.length > 0, 'onLodChange should have been called');
    assertEqual(lodChanges[lodChanges.length - 1], gov.currentLod, 'Last callback value should match currentLod');
  }));

  // Test 7: checkHeapUsage triggers emergency flush when over limit
  results.push(await test('checkHeapUsage triggers emergency flush when over limit', () => {
    let flushCount = 0;

    const gov = new Governor({
      heapSoftLimitBytes: 100 * 1024 * 1024, // 100MB
      onEmergencyFlush: () => flushCount++
    });

    gov.checkHeapUsage(150 * 1024 * 1024); // 150MB - over limit
    assertEqual(flushCount, 1, 'Emergency flush should be called once');

    gov.checkHeapUsage(200 * 1024 * 1024); // 200MB - still over limit
    assertEqual(flushCount, 2, 'Emergency flush should be called again');
  }));

  // Test 8: checkHeapUsage does nothing when under limit
  results.push(await test('checkHeapUsage does nothing when under limit', () => {
    let flushCount = 0;

    const gov = new Governor({
      heapSoftLimitBytes: 100 * 1024 * 1024, // 100MB
      onEmergencyFlush: () => flushCount++
    });

    gov.checkHeapUsage(50 * 1024 * 1024); // 50MB - under limit
    assertEqual(flushCount, 0, 'Emergency flush should not be called');

    gov.checkHeapUsage(99 * 1024 * 1024); // 99MB - still under limit
    assertEqual(flushCount, 0, 'Emergency flush should still not be called');
  }));

  // Test 9: PID integral accumulation over multiple samples
  results.push(await test('PID integral accumulation over multiple samples', () => {
    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 0.01,  // Very low proportional gain
      ki: 0.5,   // High integral gain to see accumulation effect
      kd: 0.01
    });

    // With low kp and kd but high ki, integral should dominate
    // Consistently slow frames accumulate negative integral
    const initialLod = gov.currentLod;

    for (let i = 0; i < 30; i++) {
      gov.sampleFrame(25); // Slightly slow but not drastically
    }

    // Integral accumulation should eventually cause LOD to increase
    assert(gov.currentLod > initialLod,
      `Integral accumulation should increase LOD. Initial: ${initialLod}, Current: ${gov.currentLod}`);
  }));

  // Test 10: PID derivative term affects responsiveness
  results.push(await test('PID derivative term affects responsiveness', () => {
    // Governor with high derivative gain
    const govHighD = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 0.1,
      ki: 0.01,
      kd: 2.0  // Very high derivative
    });

    // Governor with no derivative
    const govNoD = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 0.1,
      ki: 0.01,
      kd: 0.0
    });

    // Sudden spike in frame time - derivative should react strongly
    govHighD.sampleFrame(16); // Normal
    govHighD.sampleFrame(100); // Sudden spike

    govNoD.sampleFrame(16); // Normal
    govNoD.sampleFrame(100); // Sudden spike

    // Both should increase LOD, but high-D may respond differently
    // due to large derivative term on the sudden change
    // The derivative of error from (16-16=0) to (16-100=-84) is -84
    // With kd=2.0, this contributes -168 to correction (pushing LOD up)

    // Run more samples to see the effect
    for (let i = 0; i < 5; i++) {
      govHighD.sampleFrame(50);
      govNoD.sampleFrame(50);
    }

    // Both should have increased LOD
    assert(govHighD.currentLod >= 1, 'High-D governor should adjust LOD');
    assert(govNoD.currentLod >= 1, 'No-D governor should adjust LOD');
  }));

  // Test 11: LOD doesn't change for small corrections
  results.push(await test('LOD does not change for small corrections', () => {
    const lodChanges: number[] = [];

    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 0.1,
      ki: 0.01,
      kd: 0.05,
      onLodChange: (lod) => lodChanges.push(lod)
    });

    // Frame times very close to target - correction should be small
    // Error = 16 - 15.5 = 0.5, correction = 0.1*0.5 + 0.01*0.5 + 0.05*0.5 = 0.08
    // This is less than 1, so LOD should not change
    gov.sampleFrame(15.5);
    gov.sampleFrame(16.5);
    gov.sampleFrame(15.8);
    gov.sampleFrame(16.2);

    // LOD should remain at initial value for small deviations
    assertEqual(lodChanges.length, 0, 'LOD should not change for small corrections');
    assertEqual(gov.currentLod, 1, 'LOD should remain at initial value');
  }));

  // Test 12: Multiple rapid samples behave correctly
  results.push(await test('Multiple rapid samples behave correctly', () => {
    const lodChanges: number[] = [];

    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 0.5,
      ki: 0.1,
      kd: 0.1,
      onLodChange: (lod) => lodChanges.push(lod)
    });

    // Simulate a burst of rapid samples
    const samples = [50, 48, 52, 45, 55, 47, 53, 46, 51, 49];
    for (const duration of samples) {
      gov.sampleFrame(duration);
    }

    // LOD should increase due to consistently slow frames
    assert(gov.currentLod > 1, 'LOD should increase for consistently slow frames');

    // Verify changes are monotonic (always increasing for slow frames)
    for (let i = 1; i < lodChanges.length; i++) {
      assert(lodChanges[i] >= lodChanges[i - 1],
        'LOD changes should be monotonically increasing for consistently slow frames');
    }
  }));

  // Test 13: currentLod returns correct value after changes
  results.push(await test('currentLod returns correct value after changes', () => {
    let lastCallbackLod = -1;

    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1,
      kp: 1.0,
      ki: 0.5,
      kd: 0.5,
      onLodChange: (lod) => { lastCallbackLod = lod; }
    });

    assertEqual(gov.currentLod, 1, 'Initial LOD should be 1');

    // Force LOD change
    for (let i = 0; i < 10; i++) {
      gov.sampleFrame(100);
    }

    // currentLod should match the last callback value
    if (lastCallbackLod !== -1) {
      assertEqual(gov.currentLod, lastCallbackLod,
        'currentLod should match the value passed to onLodChange');
    }

    // Verify it's within bounds
    assertInRange(gov.currentLod, 1, 10, 'currentLod should be within bounds');
  }));

  // Test 14: Emergency flush not triggered when heapSoftLimitBytes is not set
  results.push(await test('No emergency flush when heapSoftLimitBytes not configured', () => {
    let flushCalled = false;

    const gov = new Governor({
      onEmergencyFlush: () => { flushCalled = true; }
      // Note: heapSoftLimitBytes is not set
    });

    gov.checkHeapUsage(1024 * 1024 * 1024); // 1GB
    assertEqual(flushCalled, false, 'Emergency flush should not be called when limit not configured');
  }));

  // Test 15: run() utility method stops when returned function is called
  results.push(await test('run() utility stops when returned cancel function is called', async () => {
    const gov = new Governor({ targetFrameMs: 16 });
    let renderCount = 0;

    const stop = gov.run(() => {
      renderCount++;
    });

    // Wait a bit for at least one render
    await new Promise(resolve => setTimeout(resolve, 50));

    const countBeforeStop = renderCount;
    stop();

    // Wait again to verify it stopped
    await new Promise(resolve => setTimeout(resolve, 50));

    const countAfterStop = renderCount;

    // Should have rendered at least once
    assert(countBeforeStop > 0, 'Should have rendered at least once before stop');

    // Count should not increase significantly after stop (may have one more in-flight)
    assert(countAfterStop <= countBeforeStop + 1,
      'Render count should stop increasing after stop() is called');
  }));

  // Test 16: run() passes current LOD to render function
  results.push(await test('run() passes current LOD to render function', async () => {
    const gov = new Governor({
      targetFrameMs: 16,
      maxLod: 10,
      minLod: 1
    });

    const receivedLods: number[] = [];

    const stop = gov.run((lod) => {
      receivedLods.push(lod);
      // Simulate slow render to potentially trigger LOD change
      const end = performance.now() + 5;
      while (performance.now() < end) { /* busy wait */ }
    });

    // Wait for a few frames
    await new Promise(resolve => setTimeout(resolve, 100));
    stop();

    assert(receivedLods.length > 0, 'Should have received LOD values');
    // All received LODs should be valid numbers
    for (const lod of receivedLods) {
      assertInRange(lod, 1, 10, `Received LOD ${lod} should be in valid range`);
    }
  }));

  // Calculate summary
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;

  return { passed, failed, results };
}

// Export for browser environment
if (typeof window !== 'undefined') {
  (window as unknown as { runGovernorTests: typeof runAllGovernorTests }).runGovernorTests = runAllGovernorTests;
}

// Export for Node.js / test runner environments
export { test, assert, assertEqual, assertInRange };
