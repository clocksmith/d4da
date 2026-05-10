/**
 * Debug Overlay Component
 *
 * Real-time performance metrics visualization overlay:
 * - TTIP (Time-To-Interactive-Paint) histogram
 * - Memory usage gauge
 * - LOD (Level-of-Detail) indicator
 * - Frame rate monitor
 *
 * @see TODO.md Section 1.5 "Implement Debug Overlay"
 */

import { useRef, useEffect, useState, useCallback } from 'preact/hooks';
import type { FunctionComponent } from 'preact';

// =============================================================================
// Types
// =============================================================================

/** Performance metrics snapshot. */
export interface PerformanceMetrics {
  /** Frames per second. */
  fps: number;
  /** Frame time in milliseconds. */
  frameTime: number;
  /** Current LOD level (1 = full detail). */
  lod: number;
  /** Memory usage in MB (if available). */
  memoryMB?: number;
  /** Memory limit in MB (if available). */
  memoryLimitMB?: number;
  /** Number of visible data points. */
  visiblePoints: number;
  /** Total data points. */
  totalPoints: number;
  /** Zoom level. */
  zoom: number;
}

interface Props {
  /** Current performance metrics (updated externally). */
  metrics: PerformanceMetrics;
  /** Whether overlay is visible. Default: true. */
  visible?: boolean;
  /** Position of overlay. Default: 'top-right'. */
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  /** Compact mode (smaller overlay). Default: false. */
  compact?: boolean;
}

// =============================================================================
// Histogram Utilities
// =============================================================================

const HISTOGRAM_SIZE = 60; // 60 frames of history

/** Rolling histogram buffer. */
class HistogramBuffer {
  private values: number[] = [];
  private maxSize: number;

  constructor(maxSize: number = HISTOGRAM_SIZE) {
    this.maxSize = maxSize;
  }

  push(value: number): void {
    this.values.push(value);
    if (this.values.length > this.maxSize) {
      this.values.shift();
    }
  }

  getValues(): number[] {
    return [...this.values];
  }

  getStats(): { min: number; max: number; avg: number } {
    if (this.values.length === 0) {
      return { min: 0, max: 0, avg: 0 };
    }
    const min = Math.min(...this.values);
    const max = Math.max(...this.values);
    const avg = this.values.reduce((a, b) => a + b, 0) / this.values.length;
    return { min, max, avg };
  }
}

// =============================================================================
// Sub-components
// =============================================================================

/** Mini histogram visualization. */
const MiniHistogram: FunctionComponent<{
  values: number[];
  height: number;
  color: string;
  warningThreshold?: number;
  dangerThreshold?: number;
}> = ({ values, height, color, warningThreshold, dangerThreshold }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const h = canvas.height;

    // Clear
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, width, h);

    if (values.length === 0) return;

    // Find scale
    const max = Math.max(...values, 1);
    const barWidth = width / HISTOGRAM_SIZE;

    // Draw bars
    for (let i = 0; i < values.length; i++) {
      const value = values[i];
      const barHeight = (value / max) * (h - 2);
      const x = i * barWidth;
      const y = h - barHeight - 1;

      // Color based on thresholds
      let barColor = color;
      if (dangerThreshold && value > dangerThreshold) {
        barColor = '#ff4444';
      } else if (warningThreshold && value > warningThreshold) {
        barColor = '#ffaa00';
      }

      ctx.fillStyle = barColor;
      ctx.fillRect(x, y, barWidth - 1, barHeight);
    }

    // Draw threshold lines
    if (warningThreshold) {
      const y = h - (warningThreshold / max) * (h - 2) - 1;
      ctx.strokeStyle = '#ffaa00';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    if (dangerThreshold) {
      const y = h - (dangerThreshold / max) * (h - 2) - 1;
      ctx.strokeStyle = '#ff4444';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }, [values, height, color, warningThreshold, dangerThreshold]);

  return (
    <canvas
      ref={canvasRef}
      width={HISTOGRAM_SIZE}
      height={height}
      style={{ width: '100%', height: `${height}px`, imageRendering: 'pixelated' }}
    />
  );
};

/** Memory gauge visualization. */
const MemoryGauge: FunctionComponent<{
  usedMB?: number;
  limitMB?: number;
  height: number;
}> = ({ usedMB, limitMB, height }) => {
  if (usedMB === undefined) {
    return <div style={{ color: '#666', fontSize: '10px' }}>Memory: N/A</div>;
  }

  const percentage = limitMB ? (usedMB / limitMB) * 100 : 0;
  const color = percentage > 90 ? '#ff4444' : percentage > 70 ? '#ffaa00' : '#00ff41';

  return (
    <div style={{ height: `${height}px` }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        fontSize: '10px',
        marginBottom: '2px',
      }}>
        <span>Memory</span>
        <span>{usedMB.toFixed(0)} / {limitMB?.toFixed(0) ?? '?'} MB</span>
      </div>
      <div style={{
        height: '6px',
        background: '#222',
        borderRadius: '3px',
        overflow: 'hidden',
      }}>
        <div style={{
          height: '100%',
          width: `${Math.min(100, percentage)}%`,
          background: color,
          transition: 'width 0.3s ease',
        }} />
      </div>
    </div>
  );
};

/** LOD indicator. */
const LODIndicator: FunctionComponent<{
  lod: number;
  zoom: number;
}> = ({ lod, zoom }) => {
  // LOD 1 = full detail, higher = more decimation
  const detailPercent = Math.max(0, Math.min(100, 100 / lod));
  const color = lod <= 1 ? '#00ff41' : lod <= 4 ? '#ffaa00' : '#ff4444';

  return (
    <div style={{ fontSize: '10px' }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        marginBottom: '2px',
      }}>
        <span>LOD</span>
        <span style={{ color }}>{lod}x ({detailPercent.toFixed(0)}%)</span>
      </div>
      <div style={{
        display: 'flex',
        gap: '2px',
      }}>
        {[1, 2, 4, 8, 16].map(level => (
          <div
            key={level}
            style={{
              flex: 1,
              height: '4px',
              background: lod >= level ? color : '#333',
              opacity: lod >= level ? 1 : 0.3,
            }}
          />
        ))}
      </div>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        fontSize: '9px',
        color: '#666',
        marginTop: '2px',
      }}>
        <span>Detail</span>
        <span>Speed</span>
      </div>
    </div>
  );
};

// =============================================================================
// Main Component
// =============================================================================

export const DebugOverlay: FunctionComponent<Props> = ({
  metrics,
  visible = true,
  position = 'top-right',
  compact = false,
}) => {
  const [frameTimeHistory] = useState(() => new HistogramBuffer());
  const [fpsHistory] = useState(() => new HistogramBuffer());

  // Update histograms
  useEffect(() => {
    frameTimeHistory.push(metrics.frameTime);
    fpsHistory.push(metrics.fps);
  }, [metrics.frameTime, metrics.fps, frameTimeHistory, fpsHistory]);

  if (!visible) return null;

  const positionStyles: Record<string, preact.JSX.CSSProperties> = {
    'top-left': { top: '10px', left: '10px' },
    'top-right': { top: '10px', right: '10px' },
    'bottom-left': { bottom: '10px', left: '10px' },
    'bottom-right': { bottom: '10px', right: '10px' },
  };

  const fpsColor = metrics.fps >= 55 ? '#00ff41' : metrics.fps >= 30 ? '#ffaa00' : '#ff4444';

  return (
    <div
      style={{
        position: 'absolute',
        ...positionStyles[position],
        width: compact ? '140px' : '180px',
        background: 'rgba(0, 0, 0, 0.85)',
        border: '1px solid #333',
        borderRadius: '4px',
        padding: '8px',
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#ccc',
        zIndex: 1000,
        pointerEvents: 'none',
        userSelect: 'none',
      }}
    >
      {/* FPS Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '6px',
        paddingBottom: '4px',
        borderBottom: '1px solid #333',
      }}>
        <span style={{ fontWeight: 'bold' }}>DEBUG</span>
        <span style={{ color: fpsColor, fontSize: '14px', fontWeight: 'bold' }}>
          {metrics.fps.toFixed(0)} FPS
        </span>
      </div>

      {/* Frame Time Histogram */}
      <div style={{ marginBottom: '8px' }}>
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '10px',
          marginBottom: '2px',
        }}>
          <span>Frame Time</span>
          <span>{metrics.frameTime.toFixed(1)}ms</span>
        </div>
        <MiniHistogram
          values={frameTimeHistory.getValues()}
          height={compact ? 20 : 30}
          color="#00aaff"
          warningThreshold={16.67} // 60fps threshold
          dangerThreshold={33.33} // 30fps threshold
        />
      </div>

      {/* Memory Gauge */}
      {!compact && (
        <div style={{ marginBottom: '8px' }}>
          <MemoryGauge
            usedMB={metrics.memoryMB}
            limitMB={metrics.memoryLimitMB}
            height={20}
          />
        </div>
      )}

      {/* LOD Indicator */}
      <div style={{ marginBottom: '8px' }}>
        <LODIndicator lod={metrics.lod} zoom={metrics.zoom} />
      </div>

      {/* Data Stats */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        fontSize: '10px',
        color: '#888',
        paddingTop: '4px',
        borderTop: '1px solid #333',
      }}>
        <span>Points</span>
        <span>
          {formatNumber(metrics.visiblePoints)} / {formatNumber(metrics.totalPoints)}
        </span>
      </div>

      {/* Zoom */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        fontSize: '10px',
        color: '#888',
        marginTop: '2px',
      }}>
        <span>Zoom</span>
        <span>{metrics.zoom.toFixed(2)}x</span>
      </div>
    </div>
  );
};

// =============================================================================
// Helpers
// =============================================================================

/** Format large numbers with K/M suffixes. */
function formatNumber(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toString();
}

// =============================================================================
// Hook for Collecting Metrics
// =============================================================================

/**
 * Hook for collecting performance metrics.
 * Call this from your render loop.
 */
export function usePerformanceMetrics() {
  const frameTimesRef = useRef<number[]>([]);
  const lastFrameTimeRef = useRef(performance.now());
  const [metrics, setMetrics] = useState<PerformanceMetrics>({
    fps: 60,
    frameTime: 16.67,
    lod: 1,
    visiblePoints: 0,
    totalPoints: 0,
    zoom: 1,
  });

  const recordFrame = useCallback((lod: number, visiblePoints: number, totalPoints: number, zoom: number) => {
    const now = performance.now();
    const frameTime = now - lastFrameTimeRef.current;
    lastFrameTimeRef.current = now;

    frameTimesRef.current.push(frameTime);
    if (frameTimesRef.current.length > 60) {
      frameTimesRef.current.shift();
    }

    // Calculate FPS from recent frames
    const avgFrameTime = frameTimesRef.current.reduce((a, b) => a + b, 0) / frameTimesRef.current.length;
    const fps = 1000 / avgFrameTime;

    // Get memory info if available
    let memoryMB: number | undefined;
    let memoryLimitMB: number | undefined;

    const performanceWithMemory = performance as Performance & {
      memory?: {
        usedJSHeapSize: number;
        jsHeapSizeLimit: number;
      };
    };
    if (performanceWithMemory.memory) {
      memoryMB = performanceWithMemory.memory.usedJSHeapSize / (1024 * 1024);
      memoryLimitMB = performanceWithMemory.memory.jsHeapSizeLimit / (1024 * 1024);
    }

    setMetrics({
      fps,
      frameTime,
      lod,
      memoryMB,
      memoryLimitMB,
      visiblePoints,
      totalPoints,
      zoom,
    });
  }, []);

  return { metrics, recordFrame };
}
