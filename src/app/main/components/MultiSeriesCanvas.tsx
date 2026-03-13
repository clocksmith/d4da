import type { FunctionComponent } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { precomputeCPUVectors, type CPUAnimationVectors } from '../../../lib/gpu-animation';
import type { TransitionState } from '../../../lib/renderer';
import { formatValue } from '../format';

export type CanvasSeries = {
  id: string;
  label: string;
  timestamps: Float64Array;
  values: Float64Array;
  color: string;
};

// Pre-computed easing lookup tables for CPU animation
const EASE_IN_LUT = new Float32Array(256);
const EASE_OUT_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const t = i / 255;
  EASE_IN_LUT[i] = t * t * t;
  EASE_OUT_LUT[i] = 1 - Math.pow(1 - t, 3);
}

export const MultiSeriesCanvas: FunctionComponent<{
  width: number;
  height: number;
  series: CanvasSeries[];
  onHover?: (data: { x: number; date: string; values: { label: string; value: number; color: string }[] } | null) => void;
  transition?: TransitionState | null;
}> = ({ width, height, series, onHover, transition }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const transitionRef = useRef<TransitionState | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  const animVectorsRef = useRef<CPUAnimationVectors | null>(null);
  const animOutputRef = useRef<Float32Array | null>(null);

  useEffect(() => {
    transitionRef.current = transition || null;

    if (transition) {
      animVectorsRef.current = precomputeCPUVectors(
        new Float32Array(transition.delays),
        new Float32Array(transition.fromValues),
        new Float32Array(transition.toValues),
      );
      animOutputRef.current = new Float32Array(transition.delays.length);
    } else {
      animVectorsRef.current = null;
      animOutputRef.current = null;
    }
  }, [transition]);

  const draw = useCallback((currentTransition: TransitionState | null) => {
    const canvas = canvasRef.current;
    if (!canvas || series.length === 0) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const padding = 20;
    const chartHeight = height - padding * 2;
    const chartWidth = width;

    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padding + (chartHeight / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    if (currentTransition && currentTransition.progress < 1) {
      ctx.strokeStyle = 'rgba(218, 249, 2, 0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const baselineY = padding + chartHeight;
      ctx.moveTo(0, baselineY);
      ctx.lineTo(width, baselineY);
      ctx.stroke();
    }

    series.forEach((s, idx) => {
      if (s.timestamps.length <= 1) {
        // Single point or empty: nothing meaningful to draw as a line
        if (s.timestamps.length === 1) {
          const x = chartWidth / 2;
          const y = height / 2;
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(x, y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }

      const vals = Array.from(s.values);
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const range = max - min || 1;

      ctx.strokeStyle = s.color;
      ctx.lineWidth = idx === 0 ? 2 : 1.5;
      ctx.beginPath();

      const isNearEnd = currentTransition && currentTransition.progress > 0.95;
      const stride = currentTransition && !isNearEnd ? Math.max(1, Math.floor(s.timestamps.length / 2000)) : 1;
      const numAnimPoints = currentTransition ? currentTransition.delays.length : 0;

      for (let i = 0; i < s.timestamps.length; i += stride) {
        const x = (i / (s.timestamps.length - 1)) * chartWidth;

        let value = vals[i];
        if (currentTransition && idx === 0 && animVectorsRef.current && animOutputRef.current) {
          const animIdx = Math.floor((i / s.timestamps.length) * numAnimPoints);
          const clampedAnimIdx = Math.min(animIdx, numAnimPoints - 1);

          const vectors = animVectorsRef.current;
          const isDropPhase = currentTransition.phase === 'drop';
          const easeLut = isDropPhase ? EASE_IN_LUT : EASE_OUT_LUT;

          const rawProgress = currentTransition.progress * vectors.speeds[clampedAnimIdx]! + vectors.offsets[clampedAnimIdx]!;
          const adjustedProgress = rawProgress < 0 ? 0 : rawProgress > 1 ? 1 : rawProgress;
          const easedProgress = easeLut[(adjustedProgress * 255) | 0]!;

          if (isDropPhase) {
            const fromVal = vectors.fromValues[clampedAnimIdx]!;
            value = fromVal + (min - fromVal) * easedProgress;
          } else {
            const toVal = vectors.toValues[clampedAnimIdx]!;
            value = min + (toVal - min) * easedProgress;
          }
        }

        const normalized = (value - min) / range;
        const y = padding + chartHeight * (1 - normalized);

        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });

    return { chartWidth, chartHeight, padding };
  }, [height, series, width]);

  const animStartRef = useRef<number>(0);
  const phaseDuration = 500;

  useEffect(() => {
    let isActive = true;

    const animate = () => {
      if (!isActive || !transitionRef.current) return;
      const elapsed = performance.now() - animStartRef.current;
      const progress = Math.min(1, elapsed / phaseDuration);
      const currentTransition = { ...transitionRef.current, progress };
      draw(currentTransition);
      if (progress < 1) {
        animationFrameRef.current = requestAnimationFrame(animate);
      }
    };

    if (transition) {
      animStartRef.current = performance.now();
      transitionRef.current = transition;
      animate();
    } else {
      transitionRef.current = null;
      draw(null);
    }

    return () => {
      isActive = false;
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, [transition?.phase, transition, draw]);

  useEffect(() => {
    if (transition) return;
    const layout = draw(null);
    const canvas = canvasRef.current;
    if (!canvas || series.length === 0) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || !layout) return;
    const { chartWidth, padding } = layout;

    if (mousePos && series[0] && series[0].timestamps.length > 1) {
      const dataIndex = Math.round((mousePos.x / chartWidth) * (series[0].timestamps.length - 1));
      const clampedIndex = Math.max(0, Math.min(dataIndex, series[0].timestamps.length - 1));
      const crossX = (clampedIndex / (series[0].timestamps.length - 1)) * chartWidth;

      ctx.strokeStyle = '#555';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(crossX, padding);
      ctx.lineTo(crossX, height - padding);
      ctx.stroke();
      ctx.setLineDash([]);

      const values = series.map((s) => ({
        label: s.label,
        value: s.values[Math.min(clampedIndex, s.values.length - 1)] ?? 0,
        color: s.color,
      }));
      const ts = series[0].timestamps[clampedIndex]!;
      onHover?.({ x: crossX, date: new Date(ts).toLocaleString(), values });

      values.forEach((v, idx) => {
        const y = padding + 12 + idx * 14;
        ctx.fillStyle = v.color;
        ctx.font = '10px monospace';
        ctx.fillText(`${v.label}: ${formatValue(v.value)}`, 10, y);
      });
    } else {
      onHover?.(null);
    }
  }, [draw, height, mousePos, onHover, series, transition, width]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, []);

  const handleMouseLeave = useCallback(() => {
    setMousePos(null);
    onHover?.(null);
  }, [onHover]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{
        display: 'block',
        cursor: 'crosshair',
        border: '1px solid var(--d4-border-subtle)',
        borderRadius: 'var(--d4-radius-md)',
      }}
      onMouseMove={handleMouseMove as any}
      onMouseLeave={handleMouseLeave}
    />
  );
};
