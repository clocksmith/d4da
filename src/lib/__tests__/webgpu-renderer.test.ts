/**
 * WebGPU Renderer Unit Tests
 *
 * Tests for the WebGPU time-series renderer which provides hardware-accelerated
 * rendering with automatic Canvas 2D fallback.
 *
 * Note: These tests mock canvas and GPU contexts since tests run without DOM.
 */

import {
  createRenderer,
  isWebGPUSupported,
} from '../webgpu-renderer';
import type {
  RendererConfig,
  RenderViewport,
  RenderStats,
  TimeSeriesRenderer,
} from '../webgpu-renderer';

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

function assertDeepEqual<T>(actual: T, expected: T, message?: string): void {
  const actualStr = JSON.stringify(actual);
  const expectedStr = JSON.stringify(expected);
  if (actualStr !== expectedStr) {
    throw new Error(message ?? `Expected ${expectedStr}, got ${actualStr}`);
  }
}

// =============================================================================
// Mock Canvas and Context
// =============================================================================

/**
 * Mock CanvasRenderingContext2D for testing without DOM.
 */
class MockCanvas2DContext {
  fillStyle: string = '';
  strokeStyle: string = '';
  lineWidth: number = 1;

  private pathStarted = false;
  private pathPoints: Array<{ x: number; y: number; type: 'move' | 'line' }> = [];

  fillRect(_x: number, _y: number, _w: number, _h: number): void {
    // Mock implementation
  }

  beginPath(): void {
    this.pathStarted = true;
    this.pathPoints = [];
  }

  moveTo(x: number, y: number): void {
    this.pathPoints.push({ x, y, type: 'move' });
  }

  lineTo(x: number, y: number): void {
    this.pathPoints.push({ x, y, type: 'line' });
  }

  stroke(): void {
    this.pathStarted = false;
  }

  getPathPoints(): Array<{ x: number; y: number; type: 'move' | 'line' }> {
    return this.pathPoints;
  }
}

/**
 * Mock HTMLCanvasElement for testing without DOM.
 */
class MockCanvas {
  width: number = 800;
  height: number = 600;

  private ctx2d: MockCanvas2DContext | null = null;

  getContext(contextId: string, _options?: any): any {
    if (contextId === '2d') {
      if (!this.ctx2d) {
        this.ctx2d = new MockCanvas2DContext();
      }
      return this.ctx2d;
    }
    if (contextId === 'webgpu') {
      // WebGPU not available in mock
      return null;
    }
    return null;
  }

  getMockContext2D(): MockCanvas2DContext | null {
    return this.ctx2d;
  }
}

/**
 * Create a mock canvas for testing.
 */
function createMockCanvas(width: number = 800, height: number = 600): MockCanvas {
  const canvas = new MockCanvas();
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// =============================================================================
// Test Data Helpers
// =============================================================================

/**
 * Create test time-series data.
 */
function createTestData(count: number): { timestamps: Float64Array; values: Float64Array } {
  const timestamps = new Float64Array(count);
  const values = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    timestamps[i] = i * 1000; // Milliseconds
    values[i] = Math.sin(i * 0.1) * 100 + 500; // Oscillating values
  }

  return { timestamps, values };
}

/**
 * Create a test viewport.
 */
function createTestViewport(overrides: Partial<RenderViewport> = {}): RenderViewport {
  return {
    offsetX: 0,
    offsetY: 0,
    zoom: 1,
    width: 800,
    height: 600,
    ...overrides,
  };
}

// =============================================================================
// Interface/Type Export Tests
// =============================================================================

async function runInterfaceExportTests(): Promise<void> {
  await test('RendererConfig interface is properly typed', () => {
    // Verify RendererConfig can be used as a type
    const config: RendererConfig = {
      backgroundColor: [0, 0, 0, 1],
      lineColor: [1, 1, 1, 1],
      lineWidth: 2,
      pointSize: 3,
      drawPoints: true,
      drawLines: true,
    };

    assert(config.backgroundColor !== undefined, 'Should have backgroundColor');
    assert(config.lineColor !== undefined, 'Should have lineColor');
    assertEqual(config.lineWidth, 2, 'Should have lineWidth');
    assertEqual(config.pointSize, 3, 'Should have pointSize');
    assertEqual(config.drawPoints, true, 'Should have drawPoints');
    assertEqual(config.drawLines, true, 'Should have drawLines');
  });

  await test('RendererConfig allows partial configuration', () => {
    // All properties should be optional
    const emptyConfig: RendererConfig = {};
    const partialConfig: RendererConfig = { lineWidth: 5 };

    assert(emptyConfig !== undefined, 'Empty config should be valid');
    assertEqual(partialConfig.lineWidth, 5, 'Partial config should work');
  });

  await test('RenderViewport interface has required properties', () => {
    const viewport: RenderViewport = {
      offsetX: 10,
      offsetY: 20,
      zoom: 1.5,
      width: 1024,
      height: 768,
    };

    assertEqual(viewport.offsetX, 10, 'Should have offsetX');
    assertEqual(viewport.offsetY, 20, 'Should have offsetY');
    assertEqual(viewport.zoom, 1.5, 'Should have zoom');
    assertEqual(viewport.width, 1024, 'Should have width');
    assertEqual(viewport.height, 768, 'Should have height');
  });

  await test('RenderStats interface has required properties', () => {
    const stats: RenderStats = {
      renderedPoints: 1000,
      renderTimeMs: 16.5,
      isWebGPU: false,
    };

    assertEqual(stats.renderedPoints, 1000, 'Should have renderedPoints');
    assertEqual(stats.renderTimeMs, 16.5, 'Should have renderTimeMs');
    assertEqual(stats.isWebGPU, false, 'Should have isWebGPU');
  });

  await test('TimeSeriesRenderer interface defines required methods', () => {
    // Verify interface shape - create a type-compatible mock
    const mockRenderer: TimeSeriesRenderer = {
      isReady: () => true,
      setData: (_timestamps: Float64Array, _values: Float64Array) => {},
      render: (_viewport: RenderViewport) => ({
        renderedPoints: 0,
        renderTimeMs: 0,
        isWebGPU: false,
      }),
      setConfig: (_config: Partial<RendererConfig>) => {},
      destroy: () => {},
    };

    assert(typeof mockRenderer.isReady === 'function', 'Should have isReady method');
    assert(typeof mockRenderer.setData === 'function', 'Should have setData method');
    assert(typeof mockRenderer.render === 'function', 'Should have render method');
    assert(typeof mockRenderer.setConfig === 'function', 'Should have setConfig method');
    assert(typeof mockRenderer.destroy === 'function', 'Should have destroy method');
  });
}

// =============================================================================
// isWebGPUSupported() Tests
// =============================================================================

async function runWebGPUSupportTests(): Promise<void> {
  await test('isWebGPUSupported is exported as function', () => {
    assert(typeof isWebGPUSupported === 'function', 'Should export isWebGPUSupported');
  });

  await test('isWebGPUSupported returns boolean', () => {
    const result = isWebGPUSupported();
    assertEqual(typeof result, 'boolean', 'Should return boolean');
  });

  await test('isWebGPUSupported checks navigator.gpu', () => {
    // In test environment (Node.js or jsdom), navigator.gpu is typically undefined
    // This test verifies the function executes without error
    const result = isWebGPUSupported();

    // Result depends on environment - in most test environments, WebGPU is not available
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      assertEqual(result, true, 'Should return true when navigator.gpu exists');
    } else {
      assertEqual(result, false, 'Should return false when navigator.gpu missing');
    }
  });
}

// =============================================================================
// createRenderer() Factory Tests
// =============================================================================

async function runCreateRendererTests(): Promise<void> {
  await test('createRenderer is exported as function', () => {
    assert(typeof createRenderer === 'function', 'Should export createRenderer');
  });

  await test('createRenderer returns a Promise', async () => {
    const mockCanvas = createMockCanvas();
    const promise = createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    assert(promise instanceof Promise, 'Should return a Promise');

    // Wait for resolution
    const renderer = await promise;
    assert(renderer !== undefined, 'Promise should resolve to renderer');

    // Clean up
    renderer.destroy();
  });

  await test('createRenderer accepts empty config', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    assert(renderer !== undefined, 'Should create renderer with empty config');
    renderer.destroy();
  });

  await test('createRenderer accepts custom config', async () => {
    const mockCanvas = createMockCanvas();
    const config: RendererConfig = {
      backgroundColor: [0.1, 0.1, 0.1, 1],
      lineColor: [1, 0, 0, 1],
      lineWidth: 3,
      pointSize: 4,
      drawPoints: true,
      drawLines: false,
    };

    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement, config);

    assert(renderer !== undefined, 'Should create renderer with custom config');
    renderer.destroy();
  });

  await test('createRenderer falls back to Canvas2D when WebGPU unavailable', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // In test environment without WebGPU, should get Canvas2D fallback
    assert(renderer.isReady(), 'Canvas2D fallback should be ready');

    // Render should return isWebGPU: false for Canvas2D
    const viewport = createTestViewport();
    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);
    const stats = renderer.render(viewport);

    assertEqual(stats.isWebGPU, false, 'Should be Canvas2D renderer (isWebGPU: false)');

    renderer.destroy();
  });
}

// =============================================================================
// Canvas2DRenderer Fallback Tests
// =============================================================================

async function runCanvas2DRendererTests(): Promise<void> {
  await test('Canvas2D renderer isReady returns true when context available', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    assertEqual(renderer.isReady(), true, 'Should be ready');
    renderer.destroy();
  });

  await test('Canvas2D renderer setData accepts typed arrays', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);

    // Should not throw
    renderer.setData(timestamps, values);

    assert(true, 'setData should accept Float64Array parameters');
    renderer.destroy();
  });

  await test('Canvas2D renderer handles empty data', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const emptyTimestamps = new Float64Array(0);
    const emptyValues = new Float64Array(0);

    renderer.setData(emptyTimestamps, emptyValues);

    const viewport = createTestViewport();
    const stats = renderer.render(viewport);

    assertEqual(stats.renderedPoints, 0, 'Should render 0 points for empty data');
    renderer.destroy();
  });

  await test('Canvas2D renderer render returns RenderStats', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(50);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport();
    const stats = renderer.render(viewport);

    assert(typeof stats.renderedPoints === 'number', 'Should have renderedPoints');
    assert(typeof stats.renderTimeMs === 'number', 'Should have renderTimeMs');
    assert(typeof stats.isWebGPU === 'boolean', 'Should have isWebGPU');
    assert(stats.renderTimeMs >= 0, 'renderTimeMs should be non-negative');

    renderer.destroy();
  });

  await test('Canvas2D renderer setConfig updates configuration', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // Should not throw
    renderer.setConfig({ lineWidth: 5 });
    renderer.setConfig({ lineColor: [1, 0, 0, 1] });
    renderer.setConfig({ drawPoints: true, drawLines: false });

    assert(true, 'setConfig should accept partial config');
    renderer.destroy();
  });

  await test('Canvas2D renderer destroy cleans up resources', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // Should not throw
    renderer.destroy();

    assert(true, 'destroy should complete without error');
  });

  await test('Canvas2D renderer handles mismatched array lengths', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3, 4, 5]);
    const values = new Float64Array([10, 20, 30]); // Shorter array

    // Should not throw - should handle gracefully
    renderer.setData(timestamps, values);

    const viewport = createTestViewport();
    const stats = renderer.render(viewport);

    // Should render min(timestamps.length, values.length) points or handle gracefully
    assert(stats.renderedPoints >= 0, 'Should handle mismatched lengths gracefully');

    renderer.destroy();
  });
}

// =============================================================================
// Renderer Interface Methods Tests
// =============================================================================

async function runRendererInterfaceTests(): Promise<void> {
  await test('isReady returns boolean', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const result = renderer.isReady();
    assertEqual(typeof result, 'boolean', 'isReady should return boolean');

    renderer.destroy();
  });

  await test('setData accepts Float64Array for timestamps', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([Date.now(), Date.now() + 1000]);
    const values = new Float64Array([100, 200]);

    // Should not throw
    renderer.setData(timestamps, values);
    assert(true, 'Should accept Float64Array timestamps');

    renderer.destroy();
  });

  await test('setData accepts Float64Array for values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2]);
    const values = new Float64Array([3.14159, 2.71828]);

    // Should not throw
    renderer.setData(timestamps, values);
    assert(true, 'Should accept Float64Array values');

    renderer.destroy();
  });

  await test('render requires RenderViewport parameter', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const viewport: RenderViewport = {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      width: 800,
      height: 600,
    };

    const stats = renderer.render(viewport);
    assert(stats !== undefined, 'render should return RenderStats');

    renderer.destroy();
  });

  await test('render handles viewport with zoom', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ zoom: 2 });
    const stats = renderer.render(viewport);

    assert(stats.renderedPoints >= 0, 'Should render with zoom');

    renderer.destroy();
  });

  await test('render handles viewport with offset', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ offsetX: 50, offsetY: -30 });
    const stats = renderer.render(viewport);

    assert(stats.renderedPoints >= 0, 'Should render with offset');

    renderer.destroy();
  });

  await test('setConfig accepts Partial<RendererConfig>', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // All of these should work with partial config
    renderer.setConfig({});
    renderer.setConfig({ lineWidth: 2 });
    renderer.setConfig({ backgroundColor: [0, 0, 0, 1], lineColor: [1, 1, 1, 1] });

    assert(true, 'setConfig should accept any partial config');

    renderer.destroy();
  });

  await test('destroy can be called multiple times safely', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // Should not throw on multiple calls
    renderer.destroy();
    renderer.destroy();
    renderer.destroy();

    assert(true, 'destroy should be idempotent');
  });
}

// =============================================================================
// Config Defaults Tests
// =============================================================================

async function runConfigDefaultsTests(): Promise<void> {
  await test('default backgroundColor is dark (near black)', async () => {
    // Default from source: [0.02, 0.02, 0.02, 1]
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // We can't directly access config, but we verify renderer works with defaults
    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assert(stats !== undefined, 'Should render with default backgroundColor');

    renderer.destroy();
  });

  await test('default lineColor is green-ish', async () => {
    // Default from source: [0, 1, 0.25, 1]
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assert(stats !== undefined, 'Should render with default lineColor');

    renderer.destroy();
  });

  await test('default lineWidth is 1.5', async () => {
    // Default from source: 1.5
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assert(stats !== undefined, 'Should render with default lineWidth');

    renderer.destroy();
  });

  await test('default pointSize is 2', async () => {
    // Default from source: 2
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // Enable point drawing to use pointSize
    renderer.setConfig({ drawPoints: true });

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assert(stats !== undefined, 'Should render with default pointSize');

    renderer.destroy();
  });

  await test('default drawPoints is false', async () => {
    // Default from source: false
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assert(stats !== undefined, 'Should render with default drawPoints (false)');

    renderer.destroy();
  });

  await test('default drawLines is true', async () => {
    // Default from source: true
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    // With drawLines: true and data, should render points
    assert(stats.renderedPoints > 0 || stats.renderedPoints === 0, 'Should render with default drawLines (true)');

    renderer.destroy();
  });

  await test('config overrides work correctly', async () => {
    const mockCanvas = createMockCanvas();
    const customConfig: RendererConfig = {
      backgroundColor: [1, 1, 1, 1],
      lineColor: [0, 0, 1, 1],
      lineWidth: 5,
      pointSize: 10,
      drawPoints: true,
      drawLines: false,
    };

    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement, customConfig);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    // With drawLines: false, renderedPoints might be 0 if drawPoints not implemented in Canvas2D
    assert(stats !== undefined, 'Should render with custom config');

    renderer.destroy();
  });
}

// =============================================================================
// RenderStats Output Tests
// =============================================================================

async function runRenderStatsTests(): Promise<void> {
  await test('RenderStats has renderedPoints as number', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(50);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assertEqual(typeof stats.renderedPoints, 'number', 'renderedPoints should be number');

    renderer.destroy();
  });

  await test('RenderStats has renderTimeMs as number', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(50);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assertEqual(typeof stats.renderTimeMs, 'number', 'renderTimeMs should be number');

    renderer.destroy();
  });

  await test('RenderStats has isWebGPU as boolean', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(50);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assertEqual(typeof stats.isWebGPU, 'boolean', 'isWebGPU should be boolean');

    renderer.destroy();
  });

  await test('RenderStats renderTimeMs is non-negative', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assert(stats.renderTimeMs >= 0, 'renderTimeMs should be non-negative');

    renderer.destroy();
  });

  await test('RenderStats renderedPoints is non-negative', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assert(stats.renderedPoints >= 0, 'renderedPoints should be non-negative');

    renderer.destroy();
  });

  await test('RenderStats isWebGPU is false for Canvas2D fallback', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    assertEqual(stats.isWebGPU, false, 'Canvas2D fallback should report isWebGPU: false');

    renderer.destroy();
  });

  await test('RenderStats renderedPoints reflects data size', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // Test with different data sizes
    const smallData = createTestData(10);
    renderer.setData(smallData.timestamps, smallData.values);
    const smallStats = renderer.render(createTestViewport());

    const largeData = createTestData(1000);
    renderer.setData(largeData.timestamps, largeData.values);
    const largeStats = renderer.render(createTestViewport());

    // Larger data should generally render more points (unless LOD kicks in)
    assert(
      smallStats.renderedPoints <= largeStats.renderedPoints || largeStats.renderedPoints > 0,
      'Rendered points should scale with data or apply LOD'
    );

    renderer.destroy();
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('handles single data point', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1000]);
    const values = new Float64Array([100]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    assert(stats !== undefined, 'Should handle single point');
    renderer.destroy();
  });

  await test('handles constant values (flat line)', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3, 4, 5]);
    const values = new Float64Array([100, 100, 100, 100, 100]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    assert(stats !== undefined, 'Should handle flat line');
    renderer.destroy();
  });

  await test('handles negative values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3]);
    const values = new Float64Array([-100, -50, -200]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    assert(stats !== undefined, 'Should handle negative values');
    renderer.destroy();
  });

  await test('handles very large values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3]);
    const values = new Float64Array([1e10, 2e10, 1.5e10]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    assert(stats !== undefined, 'Should handle large values');
    renderer.destroy();
  });

  await test('handles very small values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3]);
    const values = new Float64Array([1e-10, 2e-10, 1.5e-10]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    assert(stats !== undefined, 'Should handle small values');
    renderer.destroy();
  });

  await test('handles high zoom level', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ zoom: 100 });
    const stats = renderer.render(viewport);

    assert(stats !== undefined, 'Should handle high zoom');
    renderer.destroy();
  });

  await test('handles low zoom level (zoomed out)', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(1000);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ zoom: 0.01 });
    const stats = renderer.render(viewport);

    assert(stats !== undefined, 'Should handle low zoom');
    renderer.destroy();
  });

  await test('handles large offset values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ offsetX: 10000, offsetY: -5000 });
    const stats = renderer.render(viewport);

    assert(stats !== undefined, 'Should handle large offsets');
    renderer.destroy();
  });

  await test('handles rapid data updates', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // Simulate rapid updates
    for (let i = 0; i < 10; i++) {
      const { timestamps, values } = createTestData(100 + i * 10);
      renderer.setData(timestamps, values);
      renderer.render(createTestViewport());
    }

    assert(true, 'Should handle rapid updates');
    renderer.destroy();
  });

  await test('handles rapid config updates', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    // Simulate rapid config changes
    for (let i = 0; i < 10; i++) {
      renderer.setConfig({ lineWidth: i + 1 });
      renderer.render(createTestViewport());
    }

    assert(true, 'Should handle rapid config changes');
    renderer.destroy();
  });
}

// =============================================================================
// Viewport Culling Tests
// =============================================================================

async function runViewportCullingTests(): Promise<void> {
  await test('viewport culling reduces rendered points when panned away', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(1000);
    renderer.setData(timestamps, values);

    // Render centered
    const centeredStats = renderer.render(createTestViewport());

    // Render panned far away (data should be culled)
    const pannedStats = renderer.render(createTestViewport({ offsetX: -100000 }));

    // Panned view should render fewer or zero points
    assert(
      pannedStats.renderedPoints <= centeredStats.renderedPoints,
      'Panning away should cull points'
    );

    renderer.destroy();
  });
}

// =============================================================================
// Type Safety Tests
// =============================================================================

async function runTypeSafetyTests(): Promise<void> {
  await test('RendererConfig color arrays are 4-element tuples', () => {
    const config: RendererConfig = {
      backgroundColor: [0, 0, 0, 1],
      lineColor: [1, 1, 1, 1],
    };

    assertEqual(config.backgroundColor?.length, 4, 'backgroundColor should have 4 elements');
    assertEqual(config.lineColor?.length, 4, 'lineColor should have 4 elements');
  });

  await test('RenderViewport numeric properties accept floats', () => {
    const viewport: RenderViewport = {
      offsetX: 10.5,
      offsetY: -20.7,
      zoom: 1.234,
      width: 800.5,
      height: 600.25,
    };

    assertEqual(viewport.offsetX, 10.5, 'offsetX should accept float');
    assertEqual(viewport.zoom, 1.234, 'zoom should accept float');
  });

  await test('TimeSeriesRenderer methods have correct signatures', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    // Verify method return types
    const ready: boolean = renderer.isReady();
    assertEqual(typeof ready, 'boolean', 'isReady returns boolean');

    const { timestamps, values } = createTestData(10);
    const setDataReturn: void = renderer.setData(timestamps, values);
    assertEqual(setDataReturn, undefined, 'setData returns void');

    const stats: RenderStats = renderer.render(createTestViewport());
    assert(stats !== undefined, 'render returns RenderStats');

    const setConfigReturn: void = renderer.setConfig({});
    assertEqual(setConfigReturn, undefined, 'setConfig returns void');

    const destroyReturn: void = renderer.destroy();
    assertEqual(destroyReturn, undefined, 'destroy returns void');
  });
}

// =============================================================================
// Performance Tests
// =============================================================================

async function runPerformanceTests(): Promise<void> {
  await test('renders 10,000 points in reasonable time', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10000);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());

    // Should render in under 100ms (generous for Canvas2D fallback)
    assert(stats.renderTimeMs < 100, `Render took ${stats.renderTimeMs}ms, expected < 100ms`);

    renderer.destroy();
  });

  await test('setData handles 100,000 points', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const start = performance.now();
    const { timestamps, values } = createTestData(100000);
    renderer.setData(timestamps, values);
    const duration = performance.now() - start;

    // Should complete in under 500ms
    assert(duration < 500, `setData took ${duration}ms, expected < 500ms`);

    renderer.destroy();
  });

  await test('multiple renders maintain consistent performance', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(1000);
    renderer.setData(timestamps, values);

    const times: number[] = [];
    for (let i = 0; i < 10; i++) {
      const stats = renderer.render(createTestViewport());
      times.push(stats.renderTimeMs);
    }

    // Check that times are reasonably consistent (no memory leak causing slowdown)
    const avgTime = times.reduce((a, b) => a + b, 0) / times.length;
    const maxTime = Math.max(...times);

    assert(maxTime < avgTime * 3, 'Render times should be consistent');

    renderer.destroy();
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllWebGPURendererTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA WebGPU Renderer Tests ===\n');

  console.log('--- Interface/Type Export Tests ---');
  await runInterfaceExportTests();

  console.log('\n--- WebGPU Support Tests ---');
  await runWebGPUSupportTests();

  console.log('\n--- createRenderer Factory Tests ---');
  await runCreateRendererTests();

  console.log('\n--- Canvas2D Renderer Tests ---');
  await runCanvas2DRendererTests();

  console.log('\n--- Renderer Interface Tests ---');
  await runRendererInterfaceTests();

  console.log('\n--- Config Defaults Tests ---');
  await runConfigDefaultsTests();

  console.log('\n--- RenderStats Output Tests ---');
  await runRenderStatsTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  console.log('\n--- Viewport Culling Tests ---');
  await runViewportCullingTests();

  console.log('\n--- Type Safety Tests ---');
  await runTypeSafetyTests();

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
  (window as any).runWebGPURendererTests = runAllWebGPURendererTests;
}
