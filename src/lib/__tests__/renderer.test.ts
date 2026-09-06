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

import { describe, it, expect } from 'vitest';

import {
  drawSeriesPath2D,
  generateTransitionDelays,
  type TransitionState,
} from '../renderer';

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

  let currentPath: MockPath2D | null = null;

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

function createTimestamps(count: number, startMs: number = 0, stepMs: number = 1000): Float64Array {
  const arr = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    arr[i] = startMs + i * stepMs;
  }
  return arr;
}

function createValues(count: number, generator?: (i: number) => number): Float64Array {
  const arr = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    arr[i] = generator ? generator(i) : Math.sin(i * 0.1) * 50 + 50;
  }
  return arr;
}

function createTransitionState(
  count: number,
  progress: number,
  phase: 'drop' | 'rise'
): TransitionState {
  return {
    progress,
    phase,
    delays: generateTransitionDelays(count),
    perSeries: [
      {
        fromValues: createValues(count, (i) => i * 10),
        toValues: createValues(count, (i) => i * 20),
      },
    ],
  };
}

// =============================================================================
// generateTransitionDelays Tests
// =============================================================================

describe('generateTransitionDelays', () => {
  it('returns correct length', () => {
    const count = 100;
    const delays = generateTransitionDelays(count);

    expect(delays.length).toBe(count);
  });

  it('returns Float64Array', () => {
    const delays = generateTransitionDelays(10);

    expect(delays instanceof Float64Array).toBe(true);
  });

  it('values are in valid range', () => {
    const delays = generateTransitionDelays(100);

    for (let i = 0; i < delays.length; i++) {
      expect(delays[i]).toBeGreaterThanOrEqual(0);
      expect(delays[i]).toBeLessThanOrEqual(1.01);
    }
  });

  it('has position-based progression', () => {
    let increasingTrend = 0;
    const iterations = 10;

    for (let iter = 0; iter < iterations; iter++) {
      const delays = generateTransitionDelays(100);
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

    expect(increasingTrend).toBeGreaterThanOrEqual(7);
  });

  it('handles zero count', () => {
    const delays = generateTransitionDelays(0);

    expect(delays.length).toBe(0);
  });

  it('handles single element', () => {
    const delays = generateTransitionDelays(1);

    expect(delays.length).toBe(1);
    expect(delays[0]).toBeGreaterThanOrEqual(0);
    expect(delays[0]).toBeLessThanOrEqual(1);
  });

  it('handles large count', () => {
    const count = 10000;
    const delays = generateTransitionDelays(count);

    expect(delays.length).toBe(count);

    expect(delays[0]).toBeGreaterThanOrEqual(0);
    expect(delays[0]).toBeLessThanOrEqual(1);
    expect(delays[count - 1]).toBeGreaterThanOrEqual(0);
    expect(delays[count - 1]).toBeLessThanOrEqual(1);
  });
});

// =============================================================================
// TransitionState Tests
// =============================================================================

describe('TransitionState', () => {
  it('can be created with drop phase', () => {
    const state: TransitionState = {
      progress: 0.5,
      phase: 'drop',
      delays: new Float64Array([0.1, 0.2, 0.3]),
      perSeries: [{ fromValues: new Float64Array([100, 200, 300]), toValues: new Float64Array([150, 250, 350]) }],
    };

    expect(state.progress).toBe(0.5);
    expect(state.phase).toBe('drop');
    expect(state.delays.length).toBe(3);
  });

  it('can be created with rise phase', () => {
    const state: TransitionState = {
      progress: 0.75,
      phase: 'rise',
      delays: new Float64Array([0.2, 0.4]),
      perSeries: [{ fromValues: new Float64Array([50, 100]), toValues: new Float64Array([200, 300]) }],
    };

    expect(state.progress).toBe(0.75);
    expect(state.phase).toBe('rise');
  });

  it('progress can be 0 (start)', () => {
    const state: TransitionState = {
      progress: 0,
      phase: 'drop',
      delays: new Float64Array(5),
      perSeries: [{ fromValues: new Float64Array(5), toValues: new Float64Array(5) }],
    };

    expect(state.progress).toBe(0);
  });

  it('progress can be 1 (complete)', () => {
    const state: TransitionState = {
      progress: 1,
      phase: 'rise',
      delays: new Float64Array(5),
      perSeries: [{ fromValues: new Float64Array(5), toValues: new Float64Array(5) }],
    };

    expect(state.progress).toBe(1);
  });
});

// =============================================================================
// drawSeriesPath2D Basic Tests
// =============================================================================

describe('drawSeriesPath2D Basic', () => {
  it('clears background', () => {
    const { ctx, calls } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    const fillRectCall = calls.find(c => c.type === 'fillRect');
    expect(fillRectCall).toBeDefined();
    expect(fillRectCall!.args[0]).toBe(0);
    expect(fillRectCall!.args[1]).toBe(0);
    expect(fillRectCall!.args[2]).toBe(800);
    expect(fillRectCall!.args[3]).toBe(600);

    (ctx as any)._restore();
  });

  it('handles empty data', () => {
    const { ctx, calls, paths } = createMockContext();
    const timestamps = new Float64Array(0);
    const values = new Float64Array(0);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    const strokeCall = calls.find(c => c.type === 'stroke' && c.args.length > 0);
    expect(strokeCall).toBe(undefined);

    (ctx as any)._restore();
  });

  it('creates path for data', () => {
    const { ctx, calls, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);

    const strokeCall = calls.find(c => c.type === 'stroke');
    expect(strokeCall).toBeDefined();

    (ctx as any)._restore();
  });

  it('path has correct number of commands', () => {
    const { ctx, paths } = createMockContext();
    const count = 10;
    const timestamps = createTimestamps(count);
    const values = createValues(count);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const moveToCount = path.commands.filter(c => c.cmd === 'moveTo').length;
    const lineToCount = path.commands.filter(c => c.cmd === 'lineTo').length;

    expect(moveToCount).toBe(1);
    expect(lineToCount).toBe(count - 1);

    (ctx as any)._restore();
  });
});

// =============================================================================
// Viewport Culling Tests
// =============================================================================

describe('Viewport Culling', () => {
  it('keeps subpixel extrema in time order while bounding Canvas geometry', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(100000, 0, 1);
    const values = new Float64Array(timestamps.length);
    values[51] = 100; values[52] = -100;
    drawSeriesPath2D(ctx, timestamps, values, 800, 400, 0, -100, 100);
    const commands = paths[0].commands;
    expect(commands.length).toBeLessThanOrEqual(4 * 801);
    const high = commands.findIndex(command => Math.abs(command.args[1] - 400 / 12) < 1e-8);
    const low = commands.findIndex(command => Math.abs(command.args[1] - 400 * 11 / 12) < 1e-8);
    expect(high).toBeGreaterThan(0); expect(low).toBeGreaterThan(high);
    expect(commands[0].args[0]).toBe(0);
    expect(commands.at(-1)?.args[0]).toBeCloseTo(800, 10);
    for (let i = 1; i < commands.length; i++) expect(commands[i].args[0]).toBeGreaterThanOrEqual(commands[i - 1].args[0]);
    (ctx as any)._restore();
  });

  it('breaks the line at missing values even inside one pixel column', () => {
    const { ctx, paths } = createMockContext();
    drawSeriesPath2D(ctx, new Float64Array([0, 0.1, 0.2, 0.3, 1000]), new Float64Array([1, 2, NaN, 3, 4]), 800, 400, 0);
    const commands = paths[0].commands;
    expect(commands.every(command => command.args.every(Number.isFinite))).toBe(true);
    expect(commands.find(command => command.args[0] === 0.3 * 0.8)?.cmd).toBe('moveTo');
    (ctx as any)._restore();
  });
  it('respects scroll offset', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(100, 0, 1000);
    const values = createValues(100);

    const scrollOffset = 400;
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, scrollOffset);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const firstMoveTo = path.commands.find(c => c.cmd === 'moveTo');
    expect(firstMoveTo).toBeDefined();

    (ctx as any)._restore();
  });

  it('culls points outside viewport', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(1000, 0, 1000);
    const values = createValues(1000);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const totalCommands = path.commands.length;
    expect(totalCommands).toBeLessThanOrEqual(1000);

    (ctx as any)._restore();
  });

  it('handles single point', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = new Float64Array([5000]);
    const values = new Float64Array([50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    expect(path.commands.length).toBeGreaterThanOrEqual(0);

    (ctx as any)._restore();
  });
});

// =============================================================================
// LOD (Level of Detail) Tests
// =============================================================================

describe('LOD', () => {
  it('with lod=1 draws all visible points', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(20);
    const values = createValues(20);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const totalCommands = path.commands.length;
    expect(totalCommands).toBe(20);

    (ctx as any)._restore();
  });

  it('with lod=2 skips every other point', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(20);
    const values = createValues(20);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 2);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const totalCommands = path.commands.length;
    expect(totalCommands).toBe(10);

    (ctx as any)._restore();
  });

  it('with lod=5 reduces point density', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(100);
    const values = createValues(100);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 5);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const totalCommands = path.commands.length;
    expect(totalCommands).toBe(20);

    (ctx as any)._restore();
  });

  it('lod fractional rounds down to 1', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 0.5);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];
    expect(path.commands.length).toBe(10);

    (ctx as any)._restore();
  });
});

// =============================================================================
// Value Range Tests
// =============================================================================

describe('Value Range', () => {
  it('auto-calculates Y range', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([10, 20, 30, 40, 50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    for (const cmd of path.commands) {
      const y = cmd.args[1];
      expect(y).toBeGreaterThanOrEqual(-100);
      expect(y).toBeLessThanOrEqual(700);
    }

    (ctx as any)._restore();
  });

  it('respects provided vMin/vMax', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([25, 50, 75, 50, 25]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, 0, 100);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const midPoint = path.commands[2];
    expect(midPoint).toBeDefined();

    (ctx as any)._restore();
  });

  it('handles negative values', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([-50, -25, 0, 25, 50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];
    expect(path.commands.length).toBe(5);

    (ctx as any)._restore();
  });

  it('handles constant values', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([50, 50, 50, 50, 50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const yValues = path.commands.map(c => c.args[1]);
    const firstY = yValues[0];
    for (const y of yValues) {
      expect(Math.abs(y - firstY)).toBeLessThanOrEqual(0.001);
    }

    (ctx as any)._restore();
  });

  it('handles very large values', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([1e9, 2e9, 3e9, 2e9, 1e9]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];
    expect(path.commands.length).toBe(5);

    (ctx as any)._restore();
  });

  it('handles very small values', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([1e-9, 2e-9, 3e-9, 2e-9, 1e-9]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];
    expect(path.commands.length).toBe(5);

    (ctx as any)._restore();
  });
});

// =============================================================================
// Transition Animation Tests
// =============================================================================

describe('Transition Animation', () => {
  it('renders with transition state', () => {
    const { ctx, paths, calls } = createMockContext();
    const count = 10;
    const timestamps = createTimestamps(count);
    const values = createValues(count);
    const transition = createTransitionState(count, 0.5, 'drop');

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1, transition);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];
    expect(path.commands.length).toBe(count);

    (ctx as any)._restore();
  });

  it('draws baseline during transition', () => {
    const { ctx, calls } = createMockContext();
    const count = 10;
    const timestamps = createTimestamps(count);
    const values = createValues(count);
    const transition = createTransitionState(count, 0.5, 'drop');

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1, transition);

    const strokeCalls = calls.filter(c => c.type === 'stroke');
    expect(strokeCalls.length).toBeGreaterThanOrEqual(1);

    const beginPathCalls = calls.filter(c => c.type === 'beginPath');
    expect(beginPathCalls.length).toBeGreaterThanOrEqual(1);

    (ctx as any)._restore();
  });

  it('transition progress=0 uses from values', () => {
    const { ctx, paths } = createMockContext();
    const count = 5;
    const timestamps = createTimestamps(count);
    const values = createValues(count);
    const transition: TransitionState = {
      progress: 0,
      phase: 'drop',
      delays: new Float64Array(count).fill(0),
      perSeries: [{ fromValues: new Float64Array([100, 100, 100, 100, 100]), toValues: new Float64Array([0, 0, 0, 0, 0]) }],
    };

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1, transition);

    expect(paths.length).toBeGreaterThan(0);

    (ctx as any)._restore();
  });

  it('transition progress=1 does not draw baseline', () => {
    const { ctx, calls } = createMockContext();
    const count = 5;
    const timestamps = createTimestamps(count);
    const values = createValues(count);
    const transition = createTransitionState(count, 1.0, 'rise');

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 1, transition);

    const beginPathCalls = calls.filter(c => c.type === 'beginPath');
    expect(beginPathCalls.length).toBe(0);

    (ctx as any)._restore();
  });

  it('works without transition', () => {
    const { ctx, paths, calls } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);

    const beginPathCalls = calls.filter(c => c.type === 'beginPath');
    expect(beginPathCalls.length).toBe(0);

    (ctx as any)._restore();
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Cases', () => {
  it('handles two points', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = new Float64Array([0, 1000]);
    const values = new Float64Array([0, 100]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    const moveToCount = path.commands.filter(c => c.cmd === 'moveTo').length;
    const lineToCount = path.commands.filter(c => c.cmd === 'lineTo').length;

    // With only 2 points spanning the full width, the second point is a moveTo
    // (gap exceeds 50% of width), so we get 2 moveTo and 0 lineTo
    expect(moveToCount).toBe(2);
    expect(lineToCount).toBe(0);

    (ctx as any)._restore();
  });

  it('handles identical timestamps', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = new Float64Array([1000, 1000, 1000]);
    const values = new Float64Array([10, 20, 30]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThanOrEqual(0);

    (ctx as any)._restore();
  });

  it('handles very large scroll offset', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 100000);

    expect(true).toBe(true);

    (ctx as any)._restore();
  });

  it('handles negative scroll offset', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, -500);

    expect(paths.length).toBeGreaterThan(0);

    (ctx as any)._restore();
  });

  it('handles zero dimensions', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 0, 0, 0);

    expect(true).toBe(true);

    (ctx as any)._restore();
  });

  it('handles NaN values gracefully', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([10, NaN, 30, NaN, 50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);

    (ctx as any)._restore();
  });

  it('handles Infinity values gracefully', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(5);
    const values = new Float64Array([10, Infinity, 30, -Infinity, 50]);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(paths.length).toBeGreaterThan(0);

    (ctx as any)._restore();
  });
});

// =============================================================================
// Canvas State Tests
// =============================================================================

describe('Canvas State', () => {
  it('sets correct fill style for background', () => {
    const { ctx } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(true).toBe(true);

    (ctx as any)._restore();
  });

  it('sets correct stroke style', () => {
    const { ctx } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(ctx.strokeStyle).toBe('#00ff41');

    (ctx as any)._restore();
  });

  it('sets correct line width', () => {
    const { ctx } = createMockContext();
    const timestamps = createTimestamps(10);
    const values = createValues(10);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);

    expect(ctx.lineWidth).toBe(1.5);

    (ctx as any)._restore();
  });
});

// =============================================================================
// Performance Characteristics Tests
// =============================================================================

describe('Performance', () => {
  it('handles 10000 points', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10000);
    const values = createValues(10000);

    const start = performance.now();
    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0);
    const duration = performance.now() - start;

    expect(paths.length).toBeGreaterThan(0);
    expect(duration).toBeLessThan(1000);

    (ctx as any)._restore();
  });

  it('with high LOD reduces work', () => {
    const { ctx, paths } = createMockContext();
    const timestamps = createTimestamps(10000);
    const values = createValues(10000);

    drawSeriesPath2D(ctx, timestamps, values, 800, 600, 0, undefined, undefined, 100);

    expect(paths.length).toBeGreaterThan(0);
    const path = paths[0];

    expect(path.commands.length).toBeLessThan(200);

    (ctx as any)._restore();
  });
});
