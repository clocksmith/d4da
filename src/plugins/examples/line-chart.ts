/**
 * Line Chart Plugin
 *
 * A basic line chart visualization for time-series data.
 * Demonstrates core plugin SDK usage.
 */

import type { PluginManifest, PluginDefinition, Viewport } from '../types';

// =============================================================================
// Manifest
// =============================================================================

export const manifest: PluginManifest = {
  id: 'line-chart' as any,
  name: 'Line Chart',
  version: '1.0.0' as any,
  author: 'D4DA Team',
  description: 'Simple line chart for visualizing time-series data with smooth curves and grid.',
  entry: 'index.js',
  permissions: ['data:read', 'render:canvas', 'ui:toast'],
  pricing: { type: 'free' },
  category: 'visualization',
  tags: ['chart', 'line', 'time-series', 'basic'],
  icon: '📈',
};

// =============================================================================
// Plugin Implementation
// =============================================================================

export const plugin: PluginDefinition = {
  async init(sdk) {
    const canvas = sdk.render.getCanvas();
    const ctx = sdk.render.getContext2D();
    if (!ctx) {
      sdk.ui.toast('Failed to get canvas context', 'error');
      return;
    }

    // Configuration
    const config = {
      lineColor: '#00ff41',
      lineWidth: 2,
      gridColor: '#333',
      backgroundColor: '#0a0a0a',
      axisColor: '#666',
      labelColor: '#888',
      padding: { top: 20, right: 20, bottom: 40, left: 60 },
    };

    // Data state
    let data: { timestamps: Float64Array; values: Float64Array } | null = null;
    let viewport: Viewport = { xMin: 0, xMax: 1000, yMin: 0, yMax: 100 };

    // Load initial data
    try {
      const feeds = await sdk.data.listFeeds();
      if (feeds.length > 0) {
        const df = await sdk.data.query(feeds[0].id);
        const timestamps = df.getFloat64('timestamp');
        const values = df.getFloat64('value');

        if (timestamps && values) {
          data = { timestamps, values };

          // Auto-fit viewport
          const xMin = timestamps[0];
          const xMax = timestamps[timestamps.length - 1];
          let yMin = Infinity, yMax = -Infinity;
          for (let i = 0; i < values.length; i++) {
            if (values[i] < yMin) yMin = values[i];
            if (values[i] > yMax) yMax = values[i];
          }
          const yPadding = (yMax - yMin) * 0.1;
          viewport = { xMin, xMax, yMin: yMin - yPadding, yMax: yMax + yPadding };
        }
      }
    } catch (err) {
      console.error('Failed to load data:', err);
    }

    // Resize canvas to fill container
    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      if (rect) {
        canvas.width = rect.width * window.devicePixelRatio;
        canvas.height = rect.height * window.devicePixelRatio;
        canvas.style.width = rect.width + 'px';
        canvas.style.height = rect.height + 'px';
        ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
      }
    };
    resize();
    window.addEventListener('resize', resize);

    // Coordinate transforms
    const toCanvasX = (x: number): number => {
      const width = canvas.width / window.devicePixelRatio;
      const plotWidth = width - config.padding.left - config.padding.right;
      return config.padding.left + ((x - viewport.xMin) / (viewport.xMax - viewport.xMin)) * plotWidth;
    };

    const toCanvasY = (y: number): number => {
      const height = canvas.height / window.devicePixelRatio;
      const plotHeight = height - config.padding.top - config.padding.bottom;
      return config.padding.top + (1 - (y - viewport.yMin) / (viewport.yMax - viewport.yMin)) * plotHeight;
    };

    // Draw grid
    const drawGrid = () => {
      const width = canvas.width / window.devicePixelRatio;
      const height = canvas.height / window.devicePixelRatio;

      ctx.strokeStyle = config.gridColor;
      ctx.lineWidth = 0.5;

      // Vertical lines (time)
      const xSteps = 10;
      const xStep = (viewport.xMax - viewport.xMin) / xSteps;
      for (let i = 0; i <= xSteps; i++) {
        const x = toCanvasX(viewport.xMin + i * xStep);
        ctx.beginPath();
        ctx.moveTo(x, config.padding.top);
        ctx.lineTo(x, height - config.padding.bottom);
        ctx.stroke();
      }

      // Horizontal lines (value)
      const ySteps = 5;
      const yStep = (viewport.yMax - viewport.yMin) / ySteps;
      for (let i = 0; i <= ySteps; i++) {
        const y = toCanvasY(viewport.yMin + i * yStep);
        ctx.beginPath();
        ctx.moveTo(config.padding.left, y);
        ctx.lineTo(width - config.padding.right, y);
        ctx.stroke();
      }
    };

    // Draw axes
    const drawAxes = () => {
      const width = canvas.width / window.devicePixelRatio;
      const height = canvas.height / window.devicePixelRatio;

      ctx.strokeStyle = config.axisColor;
      ctx.lineWidth = 1;
      ctx.fillStyle = config.labelColor;
      ctx.font = '10px monospace';

      // X axis labels
      const xSteps = 5;
      const xStep = (viewport.xMax - viewport.xMin) / xSteps;
      for (let i = 0; i <= xSteps; i++) {
        const val = viewport.xMin + i * xStep;
        const x = toCanvasX(val);
        const date = new Date(val);
        const label = `${date.getMonth() + 1}/${date.getDate()}`;
        const textWidth = ctx.measureText(label).width;
        ctx.fillText(label, x - textWidth / 2, height - config.padding.bottom + 15);
      }

      // Y axis labels
      const ySteps = 5;
      const yStep = (viewport.yMax - viewport.yMin) / ySteps;
      for (let i = 0; i <= ySteps; i++) {
        const val = viewport.yMin + i * yStep;
        const y = toCanvasY(val);
        const label = val.toFixed(1);
        ctx.fillText(label, 5, y + 4);
      }
    };

    // Draw line
    const drawLine = () => {
      if (!data) return;

      ctx.strokeStyle = config.lineColor;
      ctx.lineWidth = config.lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      ctx.beginPath();
      let started = false;

      for (let i = 0; i < data.timestamps.length; i++) {
        const x = toCanvasX(data.timestamps[i]);
        const y = toCanvasY(data.values[i]);

        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }

      ctx.stroke();
    };

    // Main render function
    const render = () => {
      const width = canvas.width / window.devicePixelRatio;
      const height = canvas.height / window.devicePixelRatio;

      // Clear
      ctx.fillStyle = config.backgroundColor;
      ctx.fillRect(0, 0, width, height);

      // Draw layers
      drawGrid();
      drawLine();
      drawAxes();

      // Title
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('Line Chart', config.padding.left, 14);
    };

    // Start animation loop
    const frame = sdk.render.requestFrame(() => {
      render();
    });

    // Store cleanup function
    (sdk as any).__cleanup = () => {
      frame.cancel();
      window.removeEventListener('resize', resize);
    };

    sdk.ui.toast('Line Chart loaded', 'success');
  },

  destroy() {
    // Cleanup handled via __cleanup
  },

  onViewportChange(viewport) {
    // Would update viewport and re-render
  },
};

// =============================================================================
// Bundle Export (for standalone use)
// =============================================================================

export const bundle = `
// Line Chart Plugin Bundle
(function() {
  const sdk = window.d4da;
  if (!sdk) { console.error('D4DA SDK not found'); return; }

  const config = {
    lineColor: '#00ff41',
    lineWidth: 2,
    gridColor: '#333',
    backgroundColor: '#0a0a0a',
    padding: { top: 20, right: 20, bottom: 40, left: 60 },
  };

  const canvas = sdk.render.getCanvas();
  const ctx = sdk.render.getContext2D();
  if (!ctx) { sdk.ui.toast('No canvas context', 'error'); return; }

  // Resize
  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener('resize', resize);

  // Demo data
  const N = 100;
  const timestamps = new Float64Array(N);
  const values = new Float64Array(N);
  const now = Date.now();
  for (let i = 0; i < N; i++) {
    timestamps[i] = now - (N - 1 - i) * 86400000;
    values[i] = Math.sin(i / 10) * 40 + 50 + Math.random() * 10;
  }

  // Viewport
  const vp = {
    xMin: timestamps[0],
    xMax: timestamps[N-1],
    yMin: 0,
    yMax: 100
  };

  // Transforms
  const toX = (x) => config.padding.left + ((x - vp.xMin) / (vp.xMax - vp.xMin)) * (canvas.width - config.padding.left - config.padding.right);
  const toY = (y) => config.padding.top + (1 - (y - vp.yMin) / (vp.yMax - vp.yMin)) * (canvas.height - config.padding.top - config.padding.bottom);

  // Render
  function render() {
    ctx.fillStyle = config.backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Grid
    ctx.strokeStyle = config.gridColor;
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 10; i++) {
      const x = config.padding.left + (i / 10) * (canvas.width - config.padding.left - config.padding.right);
      ctx.beginPath(); ctx.moveTo(x, config.padding.top); ctx.lineTo(x, canvas.height - config.padding.bottom); ctx.stroke();
    }
    for (let i = 0; i <= 5; i++) {
      const y = config.padding.top + (i / 5) * (canvas.height - config.padding.top - config.padding.bottom);
      ctx.beginPath(); ctx.moveTo(config.padding.left, y); ctx.lineTo(canvas.width - config.padding.right, y); ctx.stroke();
    }

    // Line
    ctx.strokeStyle = config.lineColor;
    ctx.lineWidth = config.lineWidth;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x = toX(timestamps[i]);
      const y = toY(values[i]);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Title
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('Line Chart', config.padding.left, 14);
  }

  sdk.render.requestFrame(render);
  sdk.ui.toast('Line Chart loaded', 'success');
})();
`;
