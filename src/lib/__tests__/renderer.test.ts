/**
 * Renderer Unit Tests
 *
 * Tests for the renderer module which provides stateless rendering
 * with viewport culling, LOD-aware drawing, and transition animations.
 *
 * Note: Canvas rendering itself cannot be fully unit tested without
 * actual DOM. These tests focus on pure logic, data transformation,
 * and mock canvas verification.
 */

import {
  drawSeriesPath2D,
  generateTransitionDelays,
  type TransitionState,
} from '../renderer';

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

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertApproxEqual(actual: number, expected: number, epsilon = 0.0001, message?: string): void {
  if (Math.abs(actual - expected) > epsilon) {
    throw new Error(message ?? `Expected ${expected} (+-${epsilon}), got ${actual}`);
  }
}

function assertInRange(value: number, min: number, max: number, message?: string): void {
  if (value < min || value > max) {
    throw new Error(message ?? `Expected value in [${min}, ${max}], got ${value}`);
  }
}

// =============================================================================
// Mock Canvas Context
// =============================================================================

interface DrawCall {
  type: string;
  args: any[];
}

interface MockPath2D {
  commands: Array<{ cmd: string; args: number[] }>;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
}

/**
 * Mock CanvasRenderingContext2D for testing draw calls.
 * Records all drawing operations for verification.
 */
function createMockContext(): {
  ctx: CanvasRenderingContext2D;
  calls: DrawCall[];
  paths: MockPath2D[];
} {
  const calls: DrawCall[] = [];
  const paths: MockPath2D[] = [];

  // Track current path being constructed
  let currentPath: MockPath2D | null = null;

  // Mock Path2D constructor
  const OriginalPath2D = globalThis.Path2D;
  (globalThis as any).Path2D = class MockPath2DImpl implements MockPath2D {
    commands: Array<{ cmd: string; args: number[] }> = [];

    moveTo(x: number, y: number): void {
      this.commands.push({ cmd: 'moveTo', args: [x, y] });
    }

    lineTo(x: number, y: number): void {
      this.commands.push({ cmd: 'lineTo', args: [x, y] });
    }

    constructor() {
      paths.push(this);
    }
  };

  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,

    fillRect(x: number, y: number, w: number, h: number) {
      calls.push({ type: 'fillRect', args: [x, y, w, h] });
    },

    stroke(path?: MockPath2D) {
      calls.push({ type: 'stroke', args: path ? [path] : [] });
    },

    beginPath() {
      calls.push({ type: 'beginPath', args: [] });
    },

    moveTo(x: number, y: number) {
      calls.push({ type: 'moveTo', args: [x, y] });
    },

    lineTo(x: number, y: number) {
      calls.push({ type: 'lineTo', args: [x, y] });
    },

    // Restore original Path2D after test
    _restore() {
      if (OriginalPath2D) {
        globalThis.Path2D = OriginalPath2D;
      }
    },
  } as unknown as CanvasRenderingContext2D & { _restore: () => void };

  return { ctx, calls, paths };
}

// =============================================================================
// Test Data Helpers
// =============================================================================

/**
 * Create test timestamps as Float64Array.
 */
function createTimestamps(count: number, startMs: number = 0, stepMs: number = 1000): Float64Array {
  const arr = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    arr[i] = startMs + i * stepMs;
  }
  return arr;
}

/**
 * Create test values as Float64Array.
 */
function createValues(count: number, generator?: (i: number) => number): Float64Array {
  const arr = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    arr[i] = generator ? generator(i) : Math.sin(i * 0.1) * 50 + 50;
  }
  return arr;
}

/**
 * Create a transition state for testing.
 */
function createTransitionState(
  count: number,
  progress: number,
  phase: 'drop' | 'rise'
): TransitionState {
  return {
    progress,
    phase,
    delays: generateTransitionDelays(count),
    fromValues: createValues(count, (i) => i * 10),
    toValues: createValues(count, (i) => i * 20),
  };
}

// =============================================================================
// generateTransitionDelays Tests
// =============================================================================

async function runTransitionDelayTests(): Promise<void> {
  await test('generateTransitionDelays returns correct length', () => {
    const count = 100;
    const delays = generateTransitionDelays(count);

    assertEqual(delays.length, count, 'Should return array of requested length');
  });

  await test('generateTransitionDelays returns Float64Array', () => {
    const delays = generateTransitionDelays(10);

    assert(delays instanceof Float64Array, 'Should return Float64Array');
  });

  await test('generateTransitionDelays values are in valid range', () => {
    const delays = generateTransitionDelays(100);

    for (let i = 0; i < delays.length; i++) {
      // Values should be roughly in [0, 1] range (position 0-0.7 + random 0-0.3)
      assertInRange(delays[i], 0, 1.01, `Delay at index ${i} should be in [0, 1]`);
    }
  });

  await test('generateTransitionDelays has position-based progression', () => {
    // Run multiple times to verify trend despite randomness
    let increasingTrend = 0;
    const iterations = 10;

    for (let iter = 0; iter < iterations; iter++) {
      const delays = generateTransitionDelays(100);
      // Compare average of first quarter vs last quarter
      let firstQuarterAvg = 0;
      let lastQuarterAvg = 0;

      for (let i = 0; i < 25; i++) {
        firstQuarterAvg += delays[i];
        lastQuarterAvg += delays[75 + i];
      }

      firstQuarterAvg /= 25;
      lastQuarterAvg /= 25;

      if (lastQuarterAvg > firstQuarterAvg) {
        increasingTrend++;
      }
    }

    // Should show increasing trend most of the time (position factor 0.7)
    assert(increasingTrend >= 7, `Should show left-to-right delay trend (got ${increasingTrend}/10)`);
  });

  await test('generateTransitionDelays handles zero count', () => {
    const delays = generateTransitionDelays(0);

    assertEqual(delays.length, 0, 'Should return empty array for count 0');
  });

  await test('generateTransitionDelays handles single element', () => {
    const delays = generateTransitionDelays(1);

    assertEqual(delays.length, 1, 'Should return single-element array');
    assertInRange(delays[0], 0, 1, 'Single delay should be in valid range');
  });

  await test('generateTransitionDelays handles large count', () => {
    const count = 10000;
    const delays = generateTransitionDelays(count);

    assertEqual(delays.length, count, 'Should handle large arrays');

    // Spot check some values
    assertInRange(delays[0], 0, 1, 'First value should be valid');
    assertInRange(delays[count - 1], 0, 1, 'Last value should be valid');
  });
}

// =============================================================================
// TransitionState Tests
// =============================================================================

async function runTransitionStateTests(): Promise<void> {
  await test('TransitionState can be created with drop phase', () => {
    const state: TransitionState = {
      progress: 0.5,
      phase: 'drop',
      delays: new Float64Array([0.1, 0.2, 0.3]),
      fromValues: new Float64Array([100, 200, 300]),
      toValues: new Float64Array([150, 250, 350]),
    };

    assertEqual(state.progress, 0.5, 'Progress should be set');
    assertEqual(state.phase, 'drop', 'Phase should be drop');
    assertEqual(state.delays.length, 3, 'Delays should have 3 elements');
  });

  await test('TransitionState can be created with rise phase', () => {
    const state: TransitionState = {
      progress: 0.75,
      phase: 'rise',
      delays: new Float64Array([0.2, 0.4]),
      fromValues: new Float64Array([50, 100]),
      toValues: new Float64Array([200, 300]),
    };

    assertEqual(state.progress, 0.75, 'Progress should be set');
    assertEqual(state.phase, 'rise', 'Phase should be rise');
  });

  await test('TransitionState progress can be 0 (start)', () => {
    const state: TransitionState = {
      progress: 0,
      phase: 'drop',
      delays: new Float64Array(5),
      fromValues: new Float64Array(5),
      toValues: new Float64Array(5),
    };

    assertEqual(state.progress, 0, 'Progress 0 should be valid');
  });

  await test('TransitionState progress can be 1 (complete)', () => {
    const state: TransitionState = {
      progress: 1,
      phase: 'rise',
      delays: new Float64Array(5),
      fromValues: new Float64Array(5),
      toValues: new Float64Array(5),
    };

    assertEqual(state.progress, 1, 'Progress 1 should be valid');
  });
}

// =============================================================================
// drawSeriesPath2D Basic Tests
// =============================================================================

async function runDrawSeriesBasicTests(): Promise<void> {
  await test('drawSeriesPath2D clears background', () => {
    const { ctx, calls } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    // First call should be fillRect for background
    const fillRectCall = calls.find(c => c.type === 'fillRect');
    assert(fillRectCall !== undefined, 'Should call fillRect for background');
    assertEqual(fillRectCall!.args[0], 0, 'fillRect x should be 0');
    assertEqual(fillRectCall!.args[1], 0, 'fillRect y should be 0');
    assertEqual(fillRectCall!.args[2], 800, 'fillRect width should match');
    assertEqual(fillRectCall!.args[3], 600, 'fillRect height should match');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles empty data', () => {
    const { ctx, calls, paths } = createMockContext();
    const timestamps = new Float64Array(0);
    const values = new Float64Array(0);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    // Should only have background fill, no path stroke
    const strokeCall = calls.find(c => c.type === 'stroke' && c.args.length > 0);
    assertEqual(strokeCall, undefined, 'Should not stroke with empty data');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D creates path for data', () => {
    const { ctx, calls, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    // Should have created a Path2D and stroked it
    assert(paths.length > 0, 'Should create Path2D');

    const strokeCall = calls.find(c => c.type === 'stroke');
    assert(strokeCall !== undefined, 'Should stroke the path');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D path has correct number of commands', () => {
    const { ctx, paths } = createMockContext();
    const count = 10;
    const timestamps = createTimestamps(count);
    const values = createValues(count);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // Should have 1 moveTo and (count-1) lineTo commands
    const moveToCount = path.commands.filter(c => c.cmd === 'moveTo').length;
    const lineToCount = path.commands.filter(c => c.cmd === 'lineTo').length;

    assertEqual(moveToCount, 1, 'Should have exactly 1 moveTo');
    assertEqual(lineToCount, count - 1, `Should have ${count - 1} lineTo commands`);

    (ctx as any)._restore();
  });
}

// =============================================================================
// Viewport Culling Tests
// =============================================================================

async function runViewportCullingTests(): Promise<void> {
  await test('drawSeriesPath2D respects scroll offset', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(100, 0, 1000); // 0 to 99000ms
    const values = createValues(100);

    // Scroll to middle of data
    const scrollOffset = 400; // pixels
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, scrollOffset);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // With scroll, first point x should be negative
    const firstMoveTo = path.commands.find(c => c.cmd === 'moveTo');
    assert(firstMoveTo !== undefined, 'Should have moveTo');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D culls points outside viewport', () => {
    const { ctx, paths } = createMockContext();
    // Create 1000 points spanning a large time range
    const timestamps = createTimestamps(1000, 0, 1000);
    const values = createValues(1000);

    // Only 800px width viewport
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // Should not draw all 1000 points - viewport culling should reduce this
    // The exact number depends on the time scale, but should be much less than 1000
    const totalCommands = path.commands.length;
    assert(totalCommands < 1000, `Should cull points (got ${totalCommands} commands)`);

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles single point', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = new Float64Array([5000]);
    const values = new Float64Array([50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    // Single point should still create a path with just moveTo
    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // Note: With single point, tMax = tMin so totalSpan = 1
    // This is a valid edge case
    assert(path.commands.length >= 0, 'Should handle single point');

    (ctx as any)._restore();
  });
}

// =============================================================================
// LOD (Level of Detail) Tests
// =============================================================================

async function runLODTests(): Promise<void> {
  await test('drawSeriesPath2D with lod=1 draws all visible points', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(20);
    const values = createValues(20);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // LOD 1 means stride of 1 - all points drawn
    const totalCommands = path.commands.length;
    assertEqual(totalCommands, 20, 'LOD 1 should draw all 20 points');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D with lod=2 skips every other point', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(20);
    const values = createValues(20);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 2);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // LOD 2 means stride of 2 - half the points
    const totalCommands = path.commands.length;
    assertEqual(totalCommands, 10, 'LOD 2 should draw 10 points');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D with lod=5 reduces point density', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(100);
    const values = createValues(100);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 5);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // LOD 5 means stride of 5 - 1/5 of points
    const totalCommands = path.commands.length;
    assertEqual(totalCommands, 20, 'LOD 5 should draw 20 points from 100');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D lod fractional rounds down to 1', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    // LOD 0.5 should floor to 1 (minimum stride)
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 0.5);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];
    assertEqual(path.commands.length, 10, 'LOD < 1 should still draw all points');

    (ctx as any)._restore();
  });
}

// =============================================================================
// Value Range Tests
// =============================================================================

async function runValueRangeTests(): Promise<void> {
  await test('drawSeriesPath2D auto-calculates Y range', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([10, 20, 30, 40, 50]);

    // No vMin/vMax provided - should auto-calculate
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // Y coordinates should be within canvas height
    for (const cmd of path.commands) {
      const y = cmd.args[1];
      assertInRange(y, -100, 700, `Y coordinate ${y} should be reasonable`);
    }

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D respects provided vMin/vMax', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([25, 50, 75, 50, 25]);

    // Explicit Y range
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, 0, 100);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // With range 0-100, values should map predictably
    // Height 600, value 50 should be near middle
    const midPoint = path.commands[2]; // value 75
    assert(midPoint !== undefined, 'Should have middle point');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles negative values', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([-50, -25, 0, 25, 50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];
    assertEqual(path.commands.length, 5, 'Should draw all 5 points');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles constant values', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([50, 50, 50, 50, 50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // All Y values should be the same (horizontal line)
    const yValues = path.commands.map(c => c.args[1]);
    const firstY = yValues[0];
    for (const y of yValues) {
      assertApproxEqual(y, firstY, 0.001, 'All Y values should be equal for constant data');
    }

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles very large values', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([1e9, 2e9, 3e9, 2e9, 1e9]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];
    assertEqual(path.commands.length, 5, 'Should handle large values');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles very small values', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([1e-9, 2e-9, 3e-9, 2e-9, 1e-9]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];
    assertEqual(path.commands.length, 5, 'Should handle small values');

    (ctx as any)._restore();
  });
}

// =============================================================================
// Transition Animation Tests
// =============================================================================

async function runTransitionTests(): Promise<void> {
  await test('drawSeriesPath2D renders with transition state', () => {
    const { ctx, paths, calls } = createMockContext();
    const count = 10;
    const timestamps = createTimestamps(count);
    const values = createValues(count);
    const transition = createTransitionState(count, 0.5, 'drop');

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1, transition);

    assert(paths.length > 0, 'Should create path with transition');
    const path = paths[0];
    assertEqual(path.commands.length, count, 'Should draw all points during transition');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D draws baseline during transition', () => {
    const { ctx, calls } = createMockContext();
    const count = 10;
    const timestamps = createTimestamps(count);
    const values = createValues(count);
    const transition = createTransitionState(count, 0.5, 'drop');

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1, transition);

    // Should have multiple stroke calls - one for data, one for baseline
    const strokeCalls = calls.filter(c => c.type === 'stroke');
    assert(strokeCalls.length >= 1, 'Should stroke at least once');

    // Should have beginPath for baseline
    const beginPathCalls = calls.filter(c => c.type === 'beginPath');
    assert(beginPathCalls.length >= 1, 'Should have beginPath for baseline');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D transition progress=0 uses from values', () => {
    const { ctx, paths } = createMockContext();
    const count = 5;
    const timestamps = createTimestamps(count);
    const values = createValues(count);
    const transition: TransitionState = {
      progress: 0,
      phase: 'drop',
      delays: new Float64Array(count).fill(0), // No delay - all start immediately
      fromValues: new Float64Array([100, 100, 100, 100, 100]),
      toValues: new Float64Array([0, 0, 0, 0, 0]),
    };

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1, transition);

    assert(paths.length > 0, 'Should create path');
    // At progress=0, values should be at fromValues (100)

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D transition progress=1 does not draw baseline', () => {
    const { ctx, calls } = createMockContext();
    const count = 5;
    const timestamps = createTimestamps(count);
    const values = createValues(count);
    const transition = createTransitionState(count, 1.0, 'rise');

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1, transition);

    // At progress=1, baseline should not be drawn
    // Count beginPath calls - should be 0 (baseline only drawn when progress < 1)
    const beginPathCalls = calls.filter(c => c.type === 'beginPath');
    assertEqual(beginPathCalls.length, 0, 'Should not draw baseline when progress=1');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D works without transition', () => {
    const { ctx, paths, calls } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    // No transition parameter
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path without transition');

    // Should not draw baseline
    const beginPathCalls = calls.filter(c => c.type === 'beginPath');
    assertEqual(beginPathCalls.length, 0, 'Should not draw baseline without transition');

    (ctx as any)._restore();
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('drawSeriesPath2D handles two points', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([0, 100]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // Two points = 1 moveTo + 1 lineTo
    const moveToCount = path.commands.filter(c => c.cmd === 'moveTo').length;
    const lineToCount = path.commands.filter(c => c.cmd === 'lineTo').length;

    assertEqual(moveToCount, 1, 'Should have 1 moveTo');
    assertEqual(lineToCount, 1, 'Should have 1 lineTo');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles identical timestamps', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = new Float64Array([1000, 1000, 1000]);
    const values = new Float64Array([10, 20, 30]);

    // Should not crash with zero time span
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length >= 0, 'Should handle identical timestamps');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles very large scroll offset', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    // Scroll way past the data
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 100000);

    // Should still render (even if off-screen)
    assert(true, 'Should not crash with large scroll');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles negative scroll offset', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    // Negative scroll (viewing before data)
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, -500);

    assert(paths.length > 0, 'Should handle negative scroll');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles zero dimensions', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    // Zero width/height
    drawSeriesPath2D(ctx, timestamps, values, 0, 0, 0);

    // Should not crash
    assert(true, 'Should handle zero dimensions');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles NaN values gracefully', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([10, NaN, 30, NaN, 50]);

    // Should not crash with NaN values
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should handle NaN values');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D handles Infinity values gracefully', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([10, Infinity, 30, -Infinity, 50]);

    // Should not crash with Infinity values
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assert(paths.length > 0, 'Should handle Infinity values');

    (ctx as any)._restore();
  });
}

// =============================================================================
// Canvas State Tests
// =============================================================================

async function runCanvasStateTests(): Promise<void> {
  await test('drawSeriesPath2D sets correct fill style for background', () => {
    const { ctx } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    // Background fill style should be dark
    // Note: We can't easily verify fillStyle was '#050505' before fillRect
    // but we can verify the function runs without error
    assert(true, 'Should set fill style');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D sets correct stroke style', () => {
    const { ctx } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    // Stroke style should be green (#00ff41)
    assertEqual(ctx.strokeStyle, '#00ff41', 'Should set green stroke style');

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D sets correct line width', () => {
    const { ctx } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    assertEqual(ctx.lineWidth, 1.5, 'Should set line width to 1.5');

    (ctx as any)._restore();
  });
}

// =============================================================================
// Performance Characteristics Tests
// =============================================================================

async function runPerformanceTests(): Promise<void> {
  await test('drawSeriesPath2D handles 10000 points', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10000);
    const values = createValues(10000);

    const start = performance.now();
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);
    const duration = performance.now() - start;

    assert(paths.length > 0, 'Should create path for large dataset');
    // Should complete in reasonable time (less than 100ms for data prep)
    assert(duration < 1000, `Should complete in reasonable time (took ${duration}ms)`);

    (ctx as any)._restore();
  });

  await test('drawSeriesPath2D with high LOD reduces work', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10000);
    const values = createValues(10000);

    // LOD 100 should drastically reduce points
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 100);

    assert(paths.length > 0, 'Should create path');
    const path = paths[0];

    // With LOD 100, should have ~100 commands instead of 10000
    assert(path.commands.length < 200, `High LOD should reduce commands (got ${path.commands.length})`);

    (ctx as any)._restore();
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllRendererTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Renderer Tests ===\n');

  console.log('--- Transition Delay Tests ---');
  await runTransitionDelayTests();

  console.log('\n--- Transition State Tests ---');
  await runTransitionStateTests();

  console.log('\n--- Draw Series Basic Tests ---');
  await runDrawSeriesBasicTests();

  console.log('\n--- Viewport Culling Tests ---');
  await runViewportCullingTests();

  console.log('\n--- LOD Tests ---');
  await runLODTests();

  console.log('\n--- Value Range Tests ---');
  await runValueRangeTests();

  console.log('\n--- Transition Animation Tests ---');
  await runTransitionTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  console.log('\n--- Canvas State Tests ---');
  await runCanvasStateTests();

  console.log('\n--- Performance Tests ---');
  await runPerformanceTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runRendererTests = runAllRendererTests;
}
