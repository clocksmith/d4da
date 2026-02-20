/**
 * Candlestick Chart Plugin
 *
 * OHLC candlestick visualization for financial data.
 * Shows open, high, low, close with colored bodies.
 */

import type { PluginManifest, PluginDefinition } from '../types';

// =============================================================================
// Manifest
// =============================================================================

export const manifest: PluginManifest = {
  id: 'candlestick-chart' as any,
  name: 'Candlestick Chart',
  version: '1.0.0' as any,
  author: 'D4DA Team',
  description: 'OHLC candlestick chart for financial time-series data with volume overlay.',
  entry: 'index.js',
  permissions: ['data:read', 'render:canvas', 'ui:toast'],
  pricing: { type: 'free' },
  category: 'visualization',
  tags: ['chart', 'candlestick', 'ohlc', 'financial', 'trading'],
  icon: '☰',
};

// =============================================================================
// Types
// =============================================================================

interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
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
      upColor: '#00ff41',
      downColor: '#ff4444',
      wickColor: '#888',
      backgroundColor: '#0a0a0a',
      gridColor: '#333',
      labelColor: '#888',
      padding: { top: 20, right: 60, bottom: 40, left: 10 },
      candleWidth: 0.8, // Percentage of slot
    };

    // Generate demo OHLC data
    const generateCandles = (count: number): Candle[] => {
      const candles: Candle[] = [];
      const now = Date.now();
      let price = 100;

      for (let i = 0; i < count; i++) {
        const volatility = 0.02;
        const change = (Math.random() - 0.5) * 2 * volatility * price;
        const open = price;
        const close = price + change;
        const high = Math.max(open, close) + Math.random() * volatility * price;
        const low = Math.min(open, close) - Math.random() * volatility * price;

        candles.push({
          timestamp: now - (count - 1 - i) * 86400000,
          open,
          high,
          low,
          close,
          volume: Math.random() * 1000000,
        });

        price = close;
      }

      return candles;
    };

    const candles = generateCandles(50);

    // Calculate viewport
    let minPrice = Infinity, maxPrice = -Infinity;
    for (const c of candles) {
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
    }
    const priceRange = maxPrice - minPrice;
    const pricePadding = priceRange * 0.1;

    const viewport = {
      xMin: candles[0].timestamp,
      xMax: candles[candles.length - 1].timestamp,
      yMin: minPrice - pricePadding,
      yMax: maxPrice + pricePadding,
    };

    // Resize handler
    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      if (rect) {
        canvas.width = rect.width * window.devicePixelRatio;
        canvas.height = rect.height * window.devicePixelRatio;
        canvas.style.width = rect.width + 'px';
        canvas.style.height = rect.height + 'px';
      }
    };
    resize();
    window.addEventListener('resize', resize);

    // Coordinate transforms
    const getPlotArea = () => {
      const width = canvas.width / window.devicePixelRatio;
      const height = canvas.height / window.devicePixelRatio;
      return {
        x: config.padding.left,
        y: config.padding.top,
        width: width - config.padding.left - config.padding.right,
        height: height - config.padding.top - config.padding.bottom,
      };
    };

    const toCanvasY = (price: number): number => {
      const plot = getPlotArea();
      return plot.y + (1 - (price - viewport.yMin) / (viewport.yMax - viewport.yMin)) * plot.height;
    };

    // Draw functions
    const drawGrid = () => {
      const plot = getPlotArea();
      const dpr = window.devicePixelRatio;

      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.strokeStyle = config.gridColor;
      ctx.lineWidth = 0.5;

      // Horizontal lines
      const steps = 5;
      for (let i = 0; i <= steps; i++) {
        const y = plot.y + (i / steps) * plot.height;
        ctx.beginPath();
        ctx.moveTo(plot.x, y);
        ctx.lineTo(plot.x + plot.width, y);
        ctx.stroke();
      }

      ctx.restore();
    };

    const drawCandles = () => {
      const plot = getPlotArea();
      const dpr = window.devicePixelRatio;
      const candleSlot = plot.width / candles.length;
      const candleWidth = candleSlot * config.candleWidth;

      ctx.save();
      ctx.scale(dpr, dpr);

      for (let i = 0; i < candles.length; i++) {
        const candle = candles[i];
        const x = plot.x + i * candleSlot + candleSlot / 2;
        const isUp = candle.close >= candle.open;

        const openY = toCanvasY(candle.open);
        const closeY = toCanvasY(candle.close);
        const highY = toCanvasY(candle.high);
        const lowY = toCanvasY(candle.low);

        const bodyTop = Math.min(openY, closeY);
        const bodyHeight = Math.abs(closeY - openY) || 1;

        // Wick
        ctx.strokeStyle = config.wickColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, highY);
        ctx.lineTo(x, lowY);
        ctx.stroke();

        // Body
        ctx.fillStyle = isUp ? config.upColor : config.downColor;
        ctx.fillRect(x - candleWidth / 2, bodyTop, candleWidth, bodyHeight);
      }

      ctx.restore();
    };

    const drawPriceAxis = () => {
      const plot = getPlotArea();
      const dpr = window.devicePixelRatio;
      const width = canvas.width / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = config.labelColor;
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';

      const steps = 5;
      for (let i = 0; i <= steps; i++) {
        const price = viewport.yMin + (1 - i / steps) * (viewport.yMax - viewport.yMin);
        const y = plot.y + (i / steps) * plot.height;
        ctx.fillText(price.toFixed(2), width - config.padding.right + 5, y + 4);
      }

      ctx.restore();
    };

    const drawTitle = () => {
      const dpr = window.devicePixelRatio;
      const lastCandle = candles[candles.length - 1];
      const isUp = lastCandle.close >= lastCandle.open;
      const change = ((lastCandle.close - lastCandle.open) / lastCandle.open * 100).toFixed(2);

      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('Candlestick Chart', config.padding.left + 5, 14);

      ctx.fillStyle = isUp ? config.upColor : config.downColor;
      ctx.font = '11px monospace';
      ctx.fillText(`${lastCandle.close.toFixed(2)} (${isUp ? '+' : ''}${change}%)`, config.padding.left + 130, 14);

      ctx.restore();
    };

    // Main render
    const render = () => {
      const dpr = window.devicePixelRatio;
      const width = canvas.width / dpr;
      const height = canvas.height / dpr;

      ctx.resetTransform();
      ctx.scale(dpr, dpr);

      // Clear
      ctx.fillStyle = config.backgroundColor;
      ctx.fillRect(0, 0, width, height);

      ctx.resetTransform();

      // Draw layers
      drawGrid();
      drawCandles();
      drawPriceAxis();
      drawTitle();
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

    sdk.ui.toast('Candlestick Chart loaded', 'success');
  },

  destroy() {
    // Cleanup via __cleanup
  },
};

// =============================================================================
// Bundle Export
// =============================================================================

export const bundle = `
// Candlestick Chart Plugin Bundle
(function() {
  const sdk = window.d4da;
  if (!sdk) { console.error('D4DA SDK not found'); return; }

  const canvas = sdk.render.getCanvas();
  const ctx = sdk.render.getContext2D();
  if (!ctx) { sdk.ui.toast('No canvas context', 'error'); return; }

  const config = {
    upColor: '#00ff41',
    downColor: '#ff4444',
    wickColor: '#888',
    backgroundColor: '#0a0a0a',
    gridColor: '#333',
    padding: { top: 20, right: 60, bottom: 40, left: 10 },
  };

  // Resize
  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener('resize', resize);

  // Generate demo OHLC data
  const N = 50;
  const candles = [];
  let price = 100;
  const now = Date.now();

  for (let i = 0; i < N; i++) {
    const vol = 0.02;
    const change = (Math.random() - 0.5) * 2 * vol * price;
    const open = price;
    const close = price + change;
    const high = Math.max(open, close) + Math.random() * vol * price;
    const low = Math.min(open, close) - Math.random() * vol * price;
    candles.push({ timestamp: now - (N - 1 - i) * 86400000, open, high, low, close });
    price = close;
  }

  // Viewport
  let minP = Infinity, maxP = -Infinity;
  candles.forEach(c => { if (c.low < minP) minP = c.low; if (c.high > maxP) maxP = c.high; });
  const pad = (maxP - minP) * 0.1;
  const vp = { yMin: minP - pad, yMax: maxP + pad };

  const toY = (p) => config.padding.top + (1 - (p - vp.yMin) / (vp.yMax - vp.yMin)) * (canvas.height - config.padding.top - config.padding.bottom);

  function render() {
    ctx.fillStyle = config.backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Grid
    ctx.strokeStyle = config.gridColor;
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 5; i++) {
      const y = config.padding.top + (i / 5) * (canvas.height - config.padding.top - config.padding.bottom);
      ctx.beginPath(); ctx.moveTo(config.padding.left, y); ctx.lineTo(canvas.width - config.padding.right, y); ctx.stroke();
    }

    // Candles
    const slot = (canvas.width - config.padding.left - config.padding.right) / N;
    const cw = slot * 0.8;

    for (let i = 0; i < N; i++) {
      const c = candles[i];
      const x = config.padding.left + i * slot + slot / 2;
      const up = c.close >= c.open;

      // Wick
      ctx.strokeStyle = config.wickColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, toY(c.high));
      ctx.lineTo(x, toY(c.low));
      ctx.stroke();

      // Body
      const oY = toY(c.open), cY = toY(c.close);
      ctx.fillStyle = up ? config.upColor : config.downColor;
      ctx.fillRect(x - cw/2, Math.min(oY, cY), cw, Math.abs(cY - oY) || 1);
    }

    // Title
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('Candlestick Chart', config.padding.left + 5, 14);
  }

  sdk.render.requestFrame(render);
  sdk.ui.toast('Candlestick Chart loaded', 'success');
})();
`;
