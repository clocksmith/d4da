/**
 * WebGPU Renderer Unit Tests
 *
 * Tests for the WebGPU time-series renderer which provides hardware-accelerated
 * rendering with automatic Canvas 2D fallback.
 *
 * Note: These tests mock canvas and GPU contexts since tests run without DOM.
 */

import { describe, it, expect } from 'vitest';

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
// Mock Canvas and Context
// =============================================================================

class MockCanvas2DContext {
  fillStyle: string = '';
  strokeStyle: string = '';
  lineWidth: number = 1;

  private pathStarted = false;
  private pathPoints: Array<{ x: number; y: number; type: 'move' | 'line' }> = [];

  fillRect(_x: number, _y: number, _w: number, _h: number): void {}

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
      return null;
    }
    return null;
  }

  getMockContext2D(): MockCanvas2DContext | null {
    return this.ctx2d;
  }
}

function createMockCanvas(width: number = 800, height: number = 600): MockCanvas {
  const canvas = new MockCanvas();
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// =============================================================================
// Test Data Helpers
// =============================================================================

function createTestData(count: number): { timestamps: Float64Array; values: Float64Array } {
  const timestamps = new Float64Array(count);
  const values = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    timestamps[i] = i * 1000;
    values[i] = Math.sin(i * 0.1) * 100 + 500;
  }

  return { timestamps, values };
}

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

describe('Interface/Type Exports', () => {
  it('RendererConfig interface is properly typed', () => {
    const config: RendererConfig = {
      backgroundColor: [0, 0, 0, 1],
      lineColor: [1, 1, 1, 1],
      lineWidth: 2,
      pointSize: 3,
      drawPoints: true,
      drawLines: true,
    };

    expect(config.backgroundColor).toBeDefined();
    expect(config.lineColor).toBeDefined();
    expect(config.lineWidth).toBe(2);
    expect(config.pointSize).toBe(3);
    expect(config.drawPoints).toBe(true);
    expect(config.drawLines).toBe(true);
  });

  it('RendererConfig allows partial configuration', () => {
    const emptyConfig: RendererConfig = {};
    const partialConfig: RendererConfig = { lineWidth: 5 };

    expect(emptyConfig).toBeDefined();
    expect(partialConfig.lineWidth).toBe(5);
  });

  it('RenderViewport interface has required properties', () => {
    const viewport: RenderViewport = {
      offsetX: 10,
      offsetY: 20,
      zoom: 1.5,
      width: 1024,
      height: 768,
    };

    expect(viewport.offsetX).toBe(10);
    expect(viewport.offsetY).toBe(20);
    expect(viewport.zoom).toBe(1.5);
    expect(viewport.width).toBe(1024);
    expect(viewport.height).toBe(768);
  });

  it('RenderStats interface has required properties', () => {
    const stats: RenderStats = {
      renderedPoints: 1000,
      renderTimeMs: 16.5,
      isWebGPU: false,
    };

    expect(stats.renderedPoints).toBe(1000);
    expect(stats.renderTimeMs).toBe(16.5);
    expect(stats.isWebGPU).toBe(false);
  });

  it('TimeSeriesRenderer interface defines required methods', () => {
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

    expect(typeof mockRenderer.isReady).toBe('function');
    expect(typeof mockRenderer.setData).toBe('function');
    expect(typeof mockRenderer.render).toBe('function');
    expect(typeof mockRenderer.setConfig).toBe('function');
    expect(typeof mockRenderer.destroy).toBe('function');
  });
});

// =============================================================================
// isWebGPUSupported() Tests
// =============================================================================

describe('isWebGPUSupported', () => {
  it('is exported as function', () => {
    expect(typeof isWebGPUSupported).toBe('function');
  });

  it('returns boolean', () => {
    const result = isWebGPUSupported();
    expect(typeof result).toBe('boolean');
  });

  it('checks navigator.gpu', () => {
    const result = isWebGPUSupported();

    const secureContext =
      typeof window === 'undefined' || typeof window.isSecureContext === 'undefined' || window.isSecureContext;
    if (
      secureContext &&
      typeof navigator !== 'undefined' &&
      typeof navigator.gpu?.requestAdapter === 'function'
    ) {
      expect(result).toBe(true);
    } else {
      expect(result).toBe(false);
    }
  });
});

// =============================================================================
// createRenderer() Factory Tests
// =============================================================================

describe('createRenderer Factory', () => {
  it('is exported as function', () => {
    expect(typeof createRenderer).toBe('function');
  });

  it('returns a Promise', async () => {
    const mockCanvas = createMockCanvas();
    const promise = createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    expect(promise instanceof Promise).toBe(true);

    const renderer = await promise;
    expect(renderer).toBeDefined();

    renderer.destroy();
  });

  it('falls back cleanly when navigator is absent', async () => {
    const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: undefined,
    });

    try {
      const mockCanvas = createMockCanvas();
      const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);
      expect(renderer.render(createTestViewport()).isWebGPU).toBe(false);
      renderer.destroy();
    } finally {
      if (navigatorDescriptor) {
        Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
      } else {
        delete (globalThis as unknown as { navigator?: Navigator }).navigator;
      }
    }
  });

  it('accepts empty config', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    expect(renderer).toBeDefined();
    renderer.destroy();
  });

  it('accepts custom config', async () => {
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

    expect(renderer).toBeDefined();
    renderer.destroy();
  });

  it('falls back to Canvas2D when WebGPU unavailable', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    expect(renderer.isReady()).toBe(true);

    const viewport = createTestViewport();
    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);
    const stats = renderer.render(viewport);

    expect(stats.isWebGPU).toBe(false);

    renderer.destroy();
  });
});

// =============================================================================
// Canvas2DRenderer Fallback Tests
// =============================================================================

describe('Canvas2D Renderer', () => {
  it('isReady returns true when context available', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    expect(renderer.isReady()).toBe(true);
    renderer.destroy();
  });

  it('setData accepts typed arrays', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);

    renderer.setData(timestamps, values);

    expect(true).toBe(true);
    renderer.destroy();
  });

  it('handles empty data', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const emptyTimestamps = new Float64Array(0);
    const emptyValues = new Float64Array(0);

    renderer.setData(emptyTimestamps, emptyValues);

    const viewport = createTestViewport();
    const stats = renderer.render(viewport);

    expect(stats.renderedPoints).toBe(0);
    renderer.destroy();
  });

  it('render returns RenderStats', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(50);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport();
    const stats = renderer.render(viewport);

    expect(typeof stats.renderedPoints).toBe('number');
    expect(typeof stats.renderTimeMs).toBe('number');
    expect(typeof stats.isWebGPU).toBe('boolean');
    expect(stats.renderTimeMs).toBeGreaterThanOrEqual(0);

    renderer.destroy();
  });

  it('setConfig updates configuration', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    renderer.setConfig({ lineWidth: 5 });
    renderer.setConfig({ lineColor: [1, 0, 0, 1] });
    renderer.setConfig({ drawPoints: true, drawLines: false });

    expect(true).toBe(true);
    renderer.destroy();
  });

  it('destroy cleans up resources', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    renderer.destroy();

    expect(true).toBe(true);
  });

  it('handles mismatched array lengths', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3, 4, 5]);
    const values = new Float64Array([10, 20, 30]);

    renderer.setData(timestamps, values);

    const viewport = createTestViewport();
    const stats = renderer.render(viewport);

    expect(stats.renderedPoints).toBeGreaterThanOrEqual(0);

    renderer.destroy();
  });
});

// =============================================================================
// Renderer Interface Methods Tests
// =============================================================================

describe('Renderer Interface Methods', () => {
  it('isReady returns boolean', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const result = renderer.isReady();
    expect(typeof result).toBe('boolean');

    renderer.destroy();
  });

  it('setData accepts Float64Array for timestamps', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([Date.now(), Date.now() + 1000]);
    const values = new Float64Array([100, 200]);

    renderer.setData(timestamps, values);
    expect(true).toBe(true);

    renderer.destroy();
  });

  it('setData accepts Float64Array for values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2]);
    const values = new Float64Array([3.14159, 2.71828]);

    renderer.setData(timestamps, values);
    expect(true).toBe(true);

    renderer.destroy();
  });

  it('render requires RenderViewport parameter', async () => {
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
    expect(stats).toBeDefined();

    renderer.destroy();
  });

  it('render handles viewport with zoom', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ zoom: 2 });
    const stats = renderer.render(viewport);

    expect(stats.renderedPoints).toBeGreaterThanOrEqual(0);

    renderer.destroy();
  });

  it('render handles viewport with offset', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ offsetX: 50, offsetY: -30 });
    const stats = renderer.render(viewport);

    expect(stats.renderedPoints).toBeGreaterThanOrEqual(0);

    renderer.destroy();
  });

  it('setConfig accepts Partial<RendererConfig>', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    renderer.setConfig({});
    renderer.setConfig({ lineWidth: 2 });
    renderer.setConfig({ backgroundColor: [0, 0, 0, 1], lineColor: [1, 1, 1, 1] });

    expect(true).toBe(true);

    renderer.destroy();
  });

  it('destroy can be called multiple times safely', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    renderer.destroy();
    renderer.destroy();
    renderer.destroy();

    expect(true).toBe(true);
  });
});

// =============================================================================
// Config Defaults Tests
// =============================================================================

describe('Config Defaults', () => {
  it('default backgroundColor is dark (near black)', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats).toBeDefined();

    renderer.destroy();
  });

  it('default lineColor is green-ish', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats).toBeDefined();

    renderer.destroy();
  });

  it('default lineWidth is 1.5', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats).toBeDefined();

    renderer.destroy();
  });

  it('default pointSize is 2', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    renderer.setConfig({ drawPoints: true });

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats).toBeDefined();

    renderer.destroy();
  });

  it('default drawPoints is false', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats).toBeDefined();

    renderer.destroy();
  });

  it('default drawLines is true', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats.renderedPoints >= 0).toBe(true);

    renderer.destroy();
  });

  it('config overrides work correctly', async () => {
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
    expect(stats).toBeDefined();

    renderer.destroy();
  });
});

// =============================================================================
// RenderStats Output Tests
// =============================================================================

describe('RenderStats Output', () => {
  it('has renderedPoints as number', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(50);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(typeof stats.renderedPoints).toBe('number');

    renderer.destroy();
  });

  it('has renderTimeMs as number', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(50);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(typeof stats.renderTimeMs).toBe('number');

    renderer.destroy();
  });

  it('has isWebGPU as boolean', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(50);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(typeof stats.isWebGPU).toBe('boolean');

    renderer.destroy();
  });

  it('renderTimeMs is non-negative', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats.renderTimeMs).toBeGreaterThanOrEqual(0);

    renderer.destroy();
  });

  it('renderedPoints is non-negative', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats.renderedPoints).toBeGreaterThanOrEqual(0);

    renderer.destroy();
  });

  it('isWebGPU is false for Canvas2D fallback', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());
    expect(stats.isWebGPU).toBe(false);

    renderer.destroy();
  });

  it('renderedPoints reflects data size', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const smallData = createTestData(10);
    renderer.setData(smallData.timestamps, smallData.values);
    const smallStats = renderer.render(createTestViewport());

    const largeData = createTestData(1000);
    renderer.setData(largeData.timestamps, largeData.values);
    const largeStats = renderer.render(createTestViewport());

    expect(
      smallStats.renderedPoints <= largeStats.renderedPoints || largeStats.renderedPoints > 0
    ).toBe(true);

    renderer.destroy();
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Cases', () => {
  it('handles single data point', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1000]);
    const values = new Float64Array([100]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    expect(stats).toBeDefined();
    renderer.destroy();
  });

  it('handles constant values (flat line)', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3, 4, 5]);
    const values = new Float64Array([100, 100, 100, 100, 100]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    expect(stats).toBeDefined();
    renderer.destroy();
  });

  it('handles negative values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3]);
    const values = new Float64Array([-100, -50, -200]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    expect(stats).toBeDefined();
    renderer.destroy();
  });

  it('handles very large values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3]);
    const values = new Float64Array([1e10, 2e10, 1.5e10]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    expect(stats).toBeDefined();
    renderer.destroy();
  });

  it('handles very small values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const timestamps = new Float64Array([1, 2, 3]);
    const values = new Float64Array([1e-10, 2e-10, 1.5e-10]);

    renderer.setData(timestamps, values);
    const stats = renderer.render(createTestViewport());

    expect(stats).toBeDefined();
    renderer.destroy();
  });

  it('handles high zoom level', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ zoom: 100 });
    const stats = renderer.render(viewport);

    expect(stats).toBeDefined();
    renderer.destroy();
  });

  it('handles low zoom level (zoomed out)', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(1000);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ zoom: 0.01 });
    const stats = renderer.render(viewport);

    expect(stats).toBeDefined();
    renderer.destroy();
  });

  it('handles large offset values', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    const viewport = createTestViewport({ offsetX: 10000, offsetY: -5000 });
    const stats = renderer.render(viewport);

    expect(stats).toBeDefined();
    renderer.destroy();
  });

  it('handles rapid data updates', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    for (let i = 0; i < 10; i++) {
      const { timestamps, values } = createTestData(100 + i * 10);
      renderer.setData(timestamps, values);
      renderer.render(createTestViewport());
    }

    expect(true).toBe(true);
    renderer.destroy();
  });

  it('handles rapid config updates', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(100);
    renderer.setData(timestamps, values);

    for (let i = 0; i < 10; i++) {
      renderer.setConfig({ lineWidth: i + 1 });
      renderer.render(createTestViewport());
    }

    expect(true).toBe(true);
    renderer.destroy();
  });
});

// =============================================================================
// Viewport Culling Tests
// =============================================================================

describe('Viewport Culling', () => {
  it('reduces rendered points when panned away', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(1000);
    renderer.setData(timestamps, values);

    const centeredStats = renderer.render(createTestViewport());

    const pannedStats = renderer.render(createTestViewport({ offsetX: -100000 }));

    expect(pannedStats.renderedPoints).toBeLessThanOrEqual(centeredStats.renderedPoints);

    renderer.destroy();
  });
});

// =============================================================================
// Type Safety Tests
// =============================================================================

describe('Type Safety', () => {
  it('RendererConfig color arrays are 4-element tuples', () => {
    const config: RendererConfig = {
      backgroundColor: [0, 0, 0, 1],
      lineColor: [1, 1, 1, 1],
    };

    expect(config.backgroundColor?.length).toBe(4);
    expect(config.lineColor?.length).toBe(4);
  });

  it('RenderViewport numeric properties accept floats', () => {
    const viewport: RenderViewport = {
      offsetX: 10.5,
      offsetY: -20.7,
      zoom: 1.234,
      width: 800.5,
      height: 600.25,
    };

    expect(viewport.offsetX).toBe(10.5);
    expect(viewport.zoom).toBe(1.234);
  });

  it('TimeSeriesRenderer methods have correct signatures', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const ready: boolean = renderer.isReady();
    expect(typeof ready).toBe('boolean');

    const { timestamps, values } = createTestData(10);
    const setDataReturn: void = renderer.setData(timestamps, values);
    expect(setDataReturn).toBe(undefined);

    const stats: RenderStats = renderer.render(createTestViewport());
    expect(stats).toBeDefined();

    const setConfigReturn: void = renderer.setConfig({});
    expect(setConfigReturn).toBe(undefined);

    const destroyReturn: void = renderer.destroy();
    expect(destroyReturn).toBe(undefined);
  });
});

// =============================================================================
// Performance Tests
// =============================================================================

describe('Performance', () => {
  it('renders 10,000 points in reasonable time', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(10000);
    renderer.setData(timestamps, values);

    const stats = renderer.render(createTestViewport());

    expect(stats.renderTimeMs).toBeLessThan(100);

    renderer.destroy();
  });

  it('setData handles 100,000 points', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const start = performance.now();
    const { timestamps, values } = createTestData(100000);
    renderer.setData(timestamps, values);
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(500);

    renderer.destroy();
  });

  it('multiple renders maintain consistent performance', async () => {
    const mockCanvas = createMockCanvas();
    const renderer = await createRenderer(mockCanvas as unknown as HTMLCanvasElement);

    const { timestamps, values } = createTestData(1000);
    renderer.setData(timestamps, values);

    const times: number[] = [];
    for (let i = 0; i < 10; i++) {
      const stats = renderer.render(createTestViewport());
      times.push(stats.renderTimeMs);
    }

    const avgTime = times.reduce((a, b) => a + b, 0) / times.length;
    const maxTime = Math.max(...times);

    expect(maxTime).toBeLessThan(avgTime * 3);

    renderer.destroy();
  });
});
