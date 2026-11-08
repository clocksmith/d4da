import type { FunctionComponent } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { precomputeCPUVectors, type CPUAnimationVectors } from '../../../lib/gpu-animation';
import type { TransitionState } from '../../../lib/renderer';
import { formatValue } from '../format';
import { chartTimeDomain, timeFraction, nearestObservation } from '../chart-time';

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
  emphasizedIds?: Set<string> | null;
}> = ({ width, height, series, onHover, transition, emphasizedIds }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pixelRatio = Math.min(globalThis.devicePixelRatio || 1, 2);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const transitionRef = useRef<TransitionState | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const emphasizedIdsRef = useRef<Set<string> | null | undefined>(null);
  emphasizedIdsRef.current = emphasizedIds ?? null;

  const animVectorsPerSeriesRef = useRef<CPUAnimationVectors[]>([]);

  useEffect(() => {
    transitionRef.current = transition || null;

    if (transition) {
      const delaysF32 = new Float32Array(transition.delays);
      animVectorsPerSeriesRef.current = transition.perSeries.map(ps =>
        precomputeCPUVectors(
          delaysF32,
          new Float32Array(ps.fromValues),
          new Float32Array(ps.toValues),
        )
      );
    } else {
      animVectorsPerSeriesRef.current = [];
    }
  }, [transition]);

  const draw = useCallback((currentTransition: TransitionState | null) => {
    const canvas = canvasRef.current;
    if (!canvas || series.length === 0) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const domain = chartTimeDomain(series);

    const padding = 20;
    const chartHeight = height - padding * 2;
    const leftMargin = 56;
    const rightMargin = 52;
    const chartLeft = leftMargin;
    const chartWidth = width - leftMargin - rightMargin;

    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padding + (chartHeight / 4) * i;
      ctx.beginPath();
      ctx.moveTo(chartLeft, y);
      ctx.lineTo(chartLeft + chartWidth, y);
      ctx.stroke();
    }

    if (currentTransition && currentTransition.progress < 1) {
      ctx.strokeStyle = 'rgba(218, 249, 2, 0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const baselineY = padding + chartHeight;
      ctx.moveTo(chartLeft, baselineY);
      ctx.lineTo(chartLeft + chartWidth, baselineY);
      ctx.stroke();
    }

    series.forEach((s, idx) => {
      const emp = emphasizedIdsRef.current;
      const isEmphasized = !emp || emp.size === 0 || emp.has(s.id);
      ctx.globalAlpha = isEmphasized ? 1.0 : 0.25;

      if (s.timestamps.length <= 1) {
        if (s.timestamps.length === 1) {
          const x = chartLeft + timeFraction(s.timestamps[0]!, domain) * chartWidth;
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

      // Y-axis: series[0] on left, series[1] on right
      if (idx <= 1) {
        const isLeft = idx === 0;
        const axisX = isLeft ? chartLeft : chartLeft + chartWidth;
        const tickDir = isLeft ? -1 : 1;

        ctx.strokeStyle = s.color;
        ctx.lineWidth = 0.5;
        ctx.fillStyle = s.color;
        ctx.font = '9px monospace';
        ctx.textAlign = isLeft ? 'right' : 'left';

        // axis spine
        ctx.beginPath();
        ctx.moveTo(axisX, padding);
        ctx.lineTo(axisX, padding + chartHeight);
        ctx.stroke();

        // 5 ticks
        for (let t = 0; t <= 4; t++) {
          const frac = t / 4;
          const tickY = padding + chartHeight * frac;
          const tickValue = max - (max - min) * frac;
          ctx.beginPath();
          ctx.moveTo(axisX, tickY);
          ctx.lineTo(axisX + tickDir * 4, tickY);
          ctx.stroke();
          ctx.fillText(formatValue(tickValue), isLeft ? axisX - 6 : axisX + 6, tickY + 3);
        }

        // series label at top of axis
        ctx.font = '8px monospace';
        ctx.globalAlpha = (isEmphasized ? 1.0 : 0.25) * 0.6;
        const shortLabel = s.label.length > 10 ? s.label.slice(0, 9) + '…' : s.label;
        ctx.fillText(shortLabel, isLeft ? axisX - 6 : axisX + 6, padding - 5);
        ctx.globalAlpha = isEmphasized ? 1.0 : 0.25;
      }

      // Draw line
      ctx.strokeStyle = s.color;
      ctx.lineWidth = emp && emp.size > 0 ? (isEmphasized ? 1.5 : 0.5) : 1;
      ctx.beginPath();

      const isNearEnd = currentTransition && currentTransition.progress > 0.95;
      const stride = currentTransition && !isNearEnd ? Math.max(1, Math.floor(s.timestamps.length / 2000)) : 1;
      const numAnimPoints = currentTransition ? currentTransition.delays.length : 0;

      for (let i = 0; i < s.timestamps.length; i += stride) {
        const x = chartLeft + timeFraction(s.timestamps[i]!, domain) * chartWidth;

        let value = vals[i];
        const seriesVectors = animVectorsPerSeriesRef.current[idx];
        if (currentTransition && seriesVectors) {
          // Map data index to a fractional position in animation-vector space
          // and linearly interpolate to avoid nearest-neighbor quantization error.
          const animPos = s.timestamps.length > 1
            ? (i / (s.timestamps.length - 1)) * (numAnimPoints - 1)
            : 0;
          const lo = animPos | 0; // fast floor
          const hi = Math.min(lo + 1, numAnimPoints - 1);
          const frac = animPos - lo;

          const isDropPhase = currentTransition.phase === 'drop';
          const easeLut = isDropPhase ? EASE_IN_LUT : EASE_OUT_LUT;

          const rawProgress = currentTransition.progress
            * (seriesVectors.speeds[lo]! * (1 - frac) + seriesVectors.speeds[hi]! * frac)
            + (seriesVectors.offsets[lo]! * (1 - frac) + seriesVectors.offsets[hi]! * frac);
          const adjustedProgress = rawProgress < 0 ? 0 : rawProgress > 1 ? 1 : rawProgress;

          if (adjustedProgress >= 1) {
            value = isDropPhase ? min : (vals[i] ?? min);
          } else {
            const easedProgress = easeLut[(adjustedProgress * 255) | 0]!;
            if (isDropPhase) {
              const fromVal = seriesVectors.fromValues[lo]! * (1 - frac) + seriesVectors.fromValues[hi]! * frac;
              value = fromVal + (min - fromVal) * easedProgress;
            } else {
              const toVal = seriesVectors.toValues[lo]! * (1 - frac) + seriesVectors.toValues[hi]! * frac;
              value = min + (toVal - min) * easedProgress;
            }
          }
        }

        const normalized = (value - min) / range;
        const y = padding + chartHeight * (1 - normalized);

        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
    ctx.globalAlpha = 1.0;

    return { chartLeft, chartWidth, chartHeight, padding };
  }, [height, series, width, pixelRatio]);

  const animStartRef = useRef<number>(0);
  const phaseDuration = 433;

  const canvasAnimIdRef = useRef(0);
  useEffect(() => {
    let isActive = true;
    const localAnimId = ++canvasAnimIdRef.current;
    let frameCount = 0;

    const animate = () => {
      if (!isActive || !transitionRef.current) return;
      const elapsed = performance.now() - animStartRef.current;
      const progress = Math.min(1, elapsed / phaseDuration);
      const currentTransition = { ...transitionRef.current, progress };
      draw(currentTransition);
      frameCount++;
      if (progress < 1) {
        animationFrameRef.current = requestAnimationFrame(animate);
      } else {
        console.log(`[Canvas] anim #${localAnimId} complete: ${frameCount} frames, phase=${transitionRef.current.phase}, ${transitionRef.current.perSeries.length} series`);
      }
    };

    if (transition) {
      console.log(`[Canvas] anim #${localAnimId} START: phase=${transition.phase}, ${transition.perSeries.length} series`);
      animStartRef.current = performance.now();
      transitionRef.current = transition;
      animate();
    } else {
      console.log(`[Canvas] anim #${localAnimId} transition=null, drawing static (${series.length} series)`);
      transitionRef.current = null;
      draw(null);
    }

    return () => {
      if (isActive && transition) {
        console.log(`[Canvas] anim #${localAnimId} KILLED after ${frameCount} frames (phase=${transition.phase})`);
      }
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
    const { chartLeft, chartWidth, padding } = layout;

    if (mousePos && series[0] && series[0].timestamps.length > 1) {
      const domain = chartTimeDomain(series);
      const fraction = Math.max(0, Math.min(1, (mousePos.x - chartLeft) / chartWidth));
      const time = domain[0] + fraction * (domain[1] - domain[0]);
      const crossX = chartLeft + fraction * chartWidth;

      ctx.strokeStyle = '#555';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(crossX, padding);
      ctx.lineTo(crossX, height - padding);
      ctx.stroke();
      ctx.setLineDash([]);

      const values = series.flatMap(s => {
        const index = nearestObservation(s.timestamps, time);
        return index === null ? [] : [{ label: s.label, value: s.values[index]!, color: s.color,
          observedAt: new Date(s.timestamps[index]!).toISOString().slice(0, 10) }];
      });
      onHover?.({ x: crossX, date: new Date(time).toISOString().slice(0, 10), values });

      values.forEach((v, idx) => {
        const y = padding + 12 + idx * 14;
        ctx.fillStyle = v.color;
        ctx.font = '10px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`${v.label.replace(/ \(.*\)$/, '')}: ${formatValue(v.value)} · ${v.observedAt}`, chartLeft + 4, y, chartWidth - 8);
      });
    } else {
      onHover?.(null);
    }
  }, [draw, emphasizedIds, height, mousePos, onHover, series, transition, width]);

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
      role="img"
      aria-label={`Historical time-series chart for ${series.map((entry) => entry.label).join(', ')}. Use the Table view for accessible values.`}
      width={Math.round(width * pixelRatio)}
      height={Math.round(height * pixelRatio)}
      style={{
        display: 'block',
        width: `${width}px`,
        height: `${height}px`,
        maxWidth: '100%',
        cursor: 'crosshair',
        border: '1px solid var(--d4-border-subtle)',
        borderRadius: 'var(--d4-radius-md)',
      }}
      onPointerMove={event => handleMouseMove(event)}
      onMouseLeave={handleMouseLeave}
    >
      Historical time-series chart. Use the Table view for accessible values.
    </canvas>
  );
};
