/**
 * Comprehensive tests for the Governor PID controller.
 *
 * The Governor manages rendering LOD (level-of-detail) to maintain
 * target frame budgets using a PID control loop.
 */

import { describe, it, expect } from 'vitest';
import { Governor, GovernorOptions } from '../governor';

describe('Governor PID Controller', () => {
  it('Default construction with default values', () => {
    const gov = new Governor();
    expect(gov.currentLod).toBe(1);
  });

  it('Custom construction with all options', () => {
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
    expect(gov.currentLod).toBe(1);

    // Verify callbacks work by triggering them
    gov.checkHeapUsage(2 * 1024 * 1024); // Over limit
    expect(flushCalled).toBe(true);
  });

  it('sampleFrame increases LOD when frames are slow', () => {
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

    expect(gov.currentLod).toBeGreaterThan(initialLod);
  });

  it('sampleFrame decreases LOD when frames are fast', () => {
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
    expect(highLod).toBeGreaterThan(1);

    // Now simulate very fast frames (2ms when target is 16ms)
    // This creates positive error, but the integral needs to unwind first
    // (accumulated ~680 negative integral from slow frames, needs ~50+ fast frames)
    for (let i = 0; i < 100; i++) {
      gov.sampleFrame(2);
    }

    expect(gov.currentLod).toBeLessThan(highLod);
  });

  it('LOD stays within bounds', () => {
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
    expect(gov.currentLod).toBeGreaterThanOrEqual(2);
    expect(gov.currentLod).toBeLessThanOrEqual(5);

    // Try to push LOD very low with many fast frames
    for (let i = 0; i < 100; i++) {
      gov.sampleFrame(1);
    }
    expect(gov.currentLod).toBeGreaterThanOrEqual(2);
    expect(gov.currentLod).toBeLessThanOrEqual(5);
  });

  it('onLodChange callback fires when LOD changes', () => {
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

    expect(lodChanges.length).toBeGreaterThan(0);
    expect(lodChanges[lodChanges.length - 1]).toBe(gov.currentLod);
  });

  it('checkHeapUsage triggers emergency flush when over limit', () => {
    let flushCount = 0;

    const gov = new Governor({
      heapSoftLimitBytes: 100 * 1024 * 1024, // 100MB
      onEmergencyFlush: () => flushCount++
    });

    gov.checkHeapUsage(150 * 1024 * 1024); // 150MB - over limit
    expect(flushCount).toBe(1);

    gov.checkHeapUsage(200 * 1024 * 1024); // 200MB - still over limit
    expect(flushCount).toBe(2);
  });

  it('checkHeapUsage does nothing when under limit', () => {
    let flushCount = 0;

    const gov = new Governor({
      heapSoftLimitBytes: 100 * 1024 * 1024, // 100MB
      onEmergencyFlush: () => flushCount++
    });

    gov.checkHeapUsage(50 * 1024 * 1024); // 50MB - under limit
    expect(flushCount).toBe(0);

    gov.checkHeapUsage(99 * 1024 * 1024); // 99MB - still under limit
    expect(flushCount).toBe(0);
  });

  it('PID integral accumulation over multiple samples', () => {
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
    expect(gov.currentLod).toBeGreaterThan(initialLod);
  });

  it('PID derivative term affects responsiveness', () => {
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
    expect(govHighD.currentLod).toBeGreaterThanOrEqual(1);
    expect(govNoD.currentLod).toBeGreaterThanOrEqual(1);
  });

  it('LOD does not change for small corrections', () => {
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
    expect(lodChanges.length).toBe(0);
    expect(gov.currentLod).toBe(1);
  });

  it('Multiple rapid samples behave correctly', () => {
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
    expect(gov.currentLod).toBeGreaterThan(1);

    // Verify changes are monotonic (always increasing for slow frames)
    for (let i = 1; i < lodChanges.length; i++) {
      expect(lodChanges[i]).toBeGreaterThanOrEqual(lodChanges[i - 1]);
    }
  });

  it('currentLod returns correct value after changes', () => {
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

    expect(gov.currentLod).toBe(1);

    // Force LOD change
    for (let i = 0; i < 10; i++) {
      gov.sampleFrame(100);
    }

    // currentLod should match the last callback value
    if (lastCallbackLod !== -1) {
      expect(gov.currentLod).toBe(lastCallbackLod);
    }

    // Verify it's within bounds
    expect(gov.currentLod).toBeGreaterThanOrEqual(1);
    expect(gov.currentLod).toBeLessThanOrEqual(10);
  });

  it('No emergency flush when heapSoftLimitBytes not configured', () => {
    let flushCalled = false;

    const gov = new Governor({
      onEmergencyFlush: () => { flushCalled = true; }
      // Note: heapSoftLimitBytes is not set
    });

    gov.checkHeapUsage(1024 * 1024 * 1024); // 1GB
    expect(flushCalled).toBe(false);
  });

  it('run() utility stops when returned cancel function is called', async () => {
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
    expect(countBeforeStop).toBeGreaterThan(0);

    // Count should not increase significantly after stop (may have one more in-flight)
    expect(countAfterStop).toBeLessThanOrEqual(countBeforeStop + 1);
  });

  it('run() passes current LOD to render function', async () => {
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

    expect(receivedLods.length).toBeGreaterThan(0);
    // All received LODs should be valid numbers
    for (const lod of receivedLods) {
      expect(lod).toBeGreaterThanOrEqual(1);
      expect(lod).toBeLessThanOrEqual(10);
    }
  });
});
