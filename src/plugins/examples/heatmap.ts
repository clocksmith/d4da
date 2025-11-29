/**
 * Heatmap Plugin
 *
 * Correlation matrix heatmap for visualizing relationships between data series.
 * Uses color gradients to show correlation strength.
 */

import type { PluginManifest, PluginDefinition } from '../types';

// =============================================================================
// Manifest
// =============================================================================

export const manifest: PluginManifest = {
  id: 'correlation-heatmap' as any,
  name: 'Correlation Heatmap',
  version: '1.0.0' as any,
  author: 'D4DA Team',
  description: 'Visualize correlations between multiple time-series as a color-coded matrix.',
  entry: 'index.js',
  permissions: ['data:read', 'render:canvas', 'ui:toast'],
  pricing: { type: 'free' },
  category: 'analysis',
  tags: ['heatmap', 'correlation', 'matrix', 'analysis'],
  icon: '🔥',
};

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Calculate Pearson correlation coefficient between two arrays.
 */
function pearsonCorrelation(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n === 0) return 0;

  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0, sumY2 = 0;

  for (let i = 0; i < n; i++) {
    sumX += x[i];
    sumY += y[i];
    sumXY += x[i] * y[i];
    sumX2 += x[i] * x[i];
    sumY2 += y[i] * y[i];
  }

  const numerator = n * sumXY - sumX * sumY;
  const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));

  if (denominator === 0) return 0;
  return numerator / denominator;
}

/**
 * Interpolate between two colors.
 */
function interpolateColor(color1: number[], color2: number[], t: number): string {
  const r = Math.round(color1[0] + (color2[0] - color1[0]) * t);
  const g = Math.round(color1[1] + (color2[1] - color1[1]) * t);
  const b = Math.round(color1[2] + (color2[2] - color1[2]) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Get color for correlation value (-1 to 1).
 */
function getCorrelationColor(value: number): string {
  const negative = [255, 68, 68];   // Red
  const neutral = [40, 40, 40];      // Dark gray
  const positive = [0, 255, 65];     // Green

  if (value < 0) {
    return interpolateColor(negative, neutral, value + 1);
  } else {
    return interpolateColor(neutral, positive, value);
  }
}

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
      backgroundColor: '#0a0a0a',
      borderColor: '#333',
      labelColor: '#888',
      valueColor: '#fff',
      cellPadding: 2,
      labelPadding: 80,
    };

    // Generate demo series data
    const seriesNames = ['BTC', 'ETH', 'GOLD', 'SPY', 'BONDS'];
    const seriesCount = seriesNames.length;
    const dataPoints = 100;

    // Generate correlated random data
    const generateSeries = (): number[][] => {
      const base = Array.from({ length: dataPoints }, () => Math.random());
      const series: number[][] = [];

      for (let i = 0; i < seriesCount; i++) {
        const correlation = (i === 0) ? 1 : (Math.random() * 1.6 - 0.8);
        const noise = Array.from({ length: dataPoints }, () => Math.random());

        series.push(
          base.map((v, j) => v * correlation + noise[j] * (1 - Math.abs(correlation)))
        );
      }

      return series;
    };

    const seriesData = generateSeries();

    // Calculate correlation matrix
    const correlationMatrix: number[][] = [];
    for (let i = 0; i < seriesCount; i++) {
      correlationMatrix[i] = [];
      for (let j = 0; j < seriesCount; j++) {
        correlationMatrix[i][j] = pearsonCorrelation(seriesData[i], seriesData[j]);
      }
    }

    // Resize handler
    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      if (rect) {
        const size = Math.min(rect.width, rect.height);
        canvas.width = size * window.devicePixelRatio;
        canvas.height = size * window.devicePixelRatio;
        canvas.style.width = size + 'px';
        canvas.style.height = size + 'px';
      }
    };
    resize();
    window.addEventListener('resize', resize);

    // Draw functions
    const drawHeatmap = () => {
      const dpr = window.devicePixelRatio;
      const size = canvas.width / dpr;
      const gridSize = size - config.labelPadding;
      const cellSize = gridSize / seriesCount;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Title
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('Correlation Matrix', 10, 16);

      // Draw cells
      for (let i = 0; i < seriesCount; i++) {
        for (let j = 0; j < seriesCount; j++) {
          const value = correlationMatrix[i][j];
          const x = config.labelPadding + j * cellSize;
          const y = config.labelPadding + i * cellSize;

          // Cell background
          ctx.fillStyle = getCorrelationColor(value);
          ctx.fillRect(
            x + config.cellPadding,
            y + config.cellPadding,
            cellSize - config.cellPadding * 2,
            cellSize - config.cellPadding * 2
          );

          // Cell border
          ctx.strokeStyle = config.borderColor;
          ctx.lineWidth = 1;
          ctx.strokeRect(
            x + config.cellPadding,
            y + config.cellPadding,
            cellSize - config.cellPadding * 2,
            cellSize - config.cellPadding * 2
          );

          // Value text
          ctx.fillStyle = config.valueColor;
          ctx.font = '10px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            value.toFixed(2),
            x + cellSize / 2,
            y + cellSize / 2
          );
        }
      }

      // Row labels (left)
      ctx.fillStyle = config.labelColor;
      ctx.font = '11px monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < seriesCount; i++) {
        const y = config.labelPadding + i * cellSize + cellSize / 2;
        ctx.fillText(seriesNames[i], config.labelPadding - 10, y);
      }

      // Column labels (top)
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';

      for (let j = 0; j < seriesCount; j++) {
        const x = config.labelPadding + j * cellSize + cellSize / 2;
        ctx.save();
        ctx.translate(x, config.labelPadding - 10);
        ctx.rotate(-Math.PI / 4);
        ctx.fillText(seriesNames[j], 0, 0);
        ctx.restore();
      }

      ctx.restore();
    };

    const drawLegend = () => {
      const dpr = window.devicePixelRatio;
      const size = canvas.width / dpr;
      const legendWidth = 20;
      const legendHeight = 100;
      const legendX = size - 40;
      const legendY = config.labelPadding + 20;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Gradient
      const gradient = ctx.createLinearGradient(legendX, legendY + legendHeight, legendX, legendY);
      gradient.addColorStop(0, 'rgb(255, 68, 68)');
      gradient.addColorStop(0.5, 'rgb(40, 40, 40)');
      gradient.addColorStop(1, 'rgb(0, 255, 65)');

      ctx.fillStyle = gradient;
      ctx.fillRect(legendX, legendY, legendWidth, legendHeight);

      ctx.strokeStyle = config.borderColor;
      ctx.strokeRect(legendX, legendY, legendWidth, legendHeight);

      // Labels
      ctx.fillStyle = config.labelColor;
      ctx.font = '9px monospace';
      ctx.textAlign = 'left';

      ctx.fillText('+1', legendX + legendWidth + 5, legendY + 4);
      ctx.fillText('0', legendX + legendWidth + 5, legendY + legendHeight / 2 + 3);
      ctx.fillText('-1', legendX + legendWidth + 5, legendY + legendHeight + 4);

      ctx.restore();
    };

    // Main render
    const render = () => {
      const dpr = window.devicePixelRatio;
      const size = canvas.width / dpr;

      ctx.resetTransform();
      ctx.scale(dpr, dpr);

      // Clear
      ctx.fillStyle = config.backgroundColor;
      ctx.fillRect(0, 0, size, size);

      ctx.resetTransform();

      // Draw
      drawHeatmap();
      drawLegend();
    };

    // Animation loop
    const frame = sdk.render.requestFrame(() => {
      render();
    });

    // Cleanup
    (sdk as any).__cleanup = () => {
      frame.cancel();
      window.removeEventListener('resize', resize);
    };

    sdk.ui.toast('Correlation Heatmap loaded', 'success');
  },

  destroy() {
    // Cleanup via __cleanup
  },
};

// =============================================================================
// Bundle Export
// =============================================================================

export const bundle = `
// Correlation Heatmap Plugin Bundle
(function() {
  const sdk = window.d4da;
  if (!sdk) { console.error('D4DA SDK not found'); return; }

  const canvas = sdk.render.getCanvas();
  const ctx = sdk.render.getContext2D();
  if (!ctx) { sdk.ui.toast('No canvas context', 'error'); return; }

  const config = {
    backgroundColor: '#0a0a0a',
    borderColor: '#333',
    labelColor: '#888',
    valueColor: '#fff',
    cellPadding: 2,
    labelPadding: 80,
  };

  // Resize
  function resize() {
    const size = Math.min(window.innerWidth, window.innerHeight);
    canvas.width = size;
    canvas.height = size;
  }
  resize();
  window.addEventListener('resize', resize);

  // Series names
  const names = ['BTC', 'ETH', 'GOLD', 'SPY', 'BONDS'];
  const N = names.length;

  // Generate random correlation matrix (symmetric)
  const matrix = [];
  for (let i = 0; i < N; i++) {
    matrix[i] = [];
    for (let j = 0; j < N; j++) {
      if (i === j) matrix[i][j] = 1;
      else if (j < i) matrix[i][j] = matrix[j][i];
      else matrix[i][j] = Math.random() * 2 - 1;
    }
  }

  // Color interpolation
  function getColor(v) {
    if (v < 0) {
      const t = v + 1;
      return 'rgb(' + Math.round(255 - 215*t) + ',' + Math.round(68 - 28*t) + ',' + Math.round(68 - 28*t) + ')';
    } else {
      const t = v;
      return 'rgb(' + Math.round(40 - 40*t) + ',' + Math.round(40 + 215*t) + ',' + Math.round(40 + 25*t) + ')';
    }
  }

  function render() {
    const size = canvas.width;
    const gridSize = size - config.labelPadding;
    const cellSize = gridSize / N;

    ctx.fillStyle = config.backgroundColor;
    ctx.fillRect(0, 0, size, size);

    // Title
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('Correlation Matrix', 10, 16);

    // Cells
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const v = matrix[i][j];
        const x = config.labelPadding + j * cellSize;
        const y = config.labelPadding + i * cellSize;

        ctx.fillStyle = getColor(v);
        ctx.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);

        ctx.strokeStyle = config.borderColor;
        ctx.strokeRect(x + 2, y + 2, cellSize - 4, cellSize - 4);

        ctx.fillStyle = config.valueColor;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(v.toFixed(2), x + cellSize/2, y + cellSize/2);
      }
    }

    // Labels
    ctx.fillStyle = config.labelColor;
    ctx.font = '11px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < N; i++) {
      ctx.fillText(names[i], config.labelPadding - 10, config.labelPadding + i * cellSize + cellSize/2);
    }
    ctx.textAlign = 'center';
    for (let j = 0; j < N; j++) {
      ctx.save();
      ctx.translate(config.labelPadding + j * cellSize + cellSize/2, config.labelPadding - 10);
      ctx.rotate(-Math.PI/4);
      ctx.fillText(names[j], 0, 0);
      ctx.restore();
    }
  }

  sdk.render.requestFrame(render);
  sdk.ui.toast('Correlation Heatmap loaded', 'success');
})();
`;
