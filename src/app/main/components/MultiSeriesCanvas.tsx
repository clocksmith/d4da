import type { FunctionComponent } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { precomputeCPUVectors, type CPUAnimationVectors } from '../../../lib/gpu-animation';
import type { TransitionState } from '../../../lib/renderer';
import { formatShortTickDate, formatValue } from '../format';
import { chartTimeDomain, timeFraction, nearestObservation } from '../chart-time';

export type CanvasSeries = {
  id: string;
  label: string;
  unit?: string;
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

function cleanAxisTitle(label: string, unit: string | undefined, maxChars: number): string {
  const base = label.replace(/\s*\([^)]*\)\s*/g, '').trim();
  const unitSuffix = unit ? ` (${unit})` : '';
  const maxBase = Math.max(6, maxChars - unitSuffix.length);
  const shortBase = base.length > maxBase ? `${base.slice(0, maxBase - 1)}…` : base;
  return `${shortBase}${unitSuffix}`;
}

export const MultiSeriesCanvas: FunctionComponent<{
  width: number;
  height: number;
  series: CanvasSeries[];
  onHover?: (data: { x: number; date: string; values: { label: string; unit?: string; value: number; color: string }[] } | null) => void;
  transition?: TransitionState | null;
  emphasizedIds?: Set<string> | null;
}> = ({ width, height, series, onHover, transition, emphasizedIds }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pixelRatio = Math.min(globalThis.devicePixelRatio || 1, 2);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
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

  // Reset hover readout when series set changes so stale points never linger
  useEffect(() => {
    setHoverPos(null);
    onHover?.(null);
  }, [series, onHover]);

  const draw = useCallback((currentTransition: TransitionState | null) => {
    const canvas = canvasRef.current;
    if (!canvas || series.length === 0) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const domain = chartTimeDomain(series);

    const padTop = 26;
    const padBottom = 28;
    const chartHeight = Math.max(40, height - padTop - padBottom);
    const isNarrow = width < 480;
    const leftMargin = isNarrow ? 54 : 66;
    const rightMargin = isNarrow ? 54 : 66;
    const chartLeft = leftMargin;
    const chartWidth = Math.max(40, width - leftMargin - rightMargin);

    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padTop + (chartHeight / 4) * i;
      ctx.beginPath();
      ctx.moveTo(chartLeft, y);
      ctx.lineTo(chartLeft + chartWidth, y);
      ctx.stroke();
    }

    // Intermediate X-axis date ticks with generous spacing
    const domainSpanDays = (domain[1] - domain[0]) / 86_400_000;
    const showYear = domainSpanDays > 390;
    const maxTicks = Math.max(2, Math.min(5, Math.floor(chartWidth / 92) + 1));
    ctx.font = '10px monospace';
    ctx.fillStyle = '#888';
    ctx.textBaseline = 'top';
    for (let i = 0; i < maxTicks; i++) {
      const frac = maxTicks === 1 ? 0 : i / (maxTicks - 1);
      const tx = chartLeft + frac * chartWidth;
      const tVal = domain[0] + frac * (domain[1] - domain[0]);
      ctx.strokeStyle = '#262626';
      ctx.beginPath();
      ctx.moveTo(tx, padTop + chartHeight);
      ctx.lineTo(tx, padTop + chartHeight + 4);
      ctx.stroke();
      ctx.textAlign = i === 0 ? 'left' : i === maxTicks - 1 ? 'right' : 'center';
      ctx.fillText(formatShortTickDate(tVal, showYear), tx, padTop + chartHeight + 7);
    }
    ctx.textBaseline = 'alphabetic';

    series.forEach((s, idx) => {
      const emp = emphasizedIdsRef.current;
      const isEmphasized = !emp || emp.size === 0 || emp.has(s.id);
      ctx.globalAlpha = isEmphasized ? 1.0 : 0.25;

      if (s.timestamps.length <= 1) {
        if (s.timestamps.length === 1) {
          const x = chartLeft + timeFraction(s.timestamps[0]!, domain) * chartWidth;
          const y = padTop + chartHeight / 2;
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }

      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < s.values.length; i++) {
        const v = s.values[i]!;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const range = max - min || 1;

      // Y-axis: series[0] on left, series[1] on right
      if (idx <= 1) {
        const isLeft = idx === 0;
        const axisX = isLeft ? chartLeft : chartLeft + chartWidth;
        const tickDir = isLeft ? -1 : 1;

        ctx.strokeStyle = s.color;
        ctx.lineWidth = 0.75;
        ctx.fillStyle = s.color;
        ctx.font = '10px monospace';
        ctx.textAlign = isLeft ? 'right' : 'left';

        // axis spine
        ctx.beginPath();
        ctx.moveTo(axisX, padTop);
        ctx.lineTo(axisX, padTop + chartHeight);
        ctx.stroke();

        // 5 ticks
        for (let t = 0; t <= 4; t++) {
          const frac = t / 4;
          const tickY = padTop + chartHeight * frac;
          const tickValue = max - (max - min) * frac;
          ctx.beginPath();
          ctx.moveTo(axisX, tickY);
          ctx.lineTo(axisX + tickDir * 4, tickY);
          ctx.stroke();
          ctx.fillText(formatValue(tickValue), isLeft ? axisX - 6 : axisX + 6, tickY + 3);
        }

        // readable axis title + unit anchored cleanly above chart top
        ctx.font = '10px monospace';
        ctx.globalAlpha = (isEmphasized ? 1.0 : 0.25) * 0.9;
        ctx.textAlign = isLeft ? 'left' : 'right';
        ctx.fillText(cleanAxisTitle(s.label, s.unit, isNarrow ? 20 : 30), isLeft ? 8 : width - 8, 14);
        ctx.globalAlpha = isEmphasized ? 1.0 : 0.25;
      }

      // Draw line cleanly at crisp legibility
      ctx.strokeStyle = s.color;
      ctx.lineWidth = emp && emp.size > 0 ? (isEmphasized ? 2 : 0.75) : 1.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();

      const isNearEnd = currentTransition && currentTransition.progress > 0.95;
      const stride = currentTransition && !isNearEnd ? Math.max(1, Math.floor(s.timestamps.length / 2000)) : 1;
      const numAnimPoints = currentTransition ? currentTransition.delays.length : 0;

      for (let i = 0; i < s.timestamps.length; i += stride) {
        const x = chartLeft + timeFraction(s.timestamps[i]!, domain) * chartWidth;

        let value = s.values[i]!;
        const seriesVectors = animVectorsPerSeriesRef.current[idx];
        if (currentTransition && seriesVectors) {
          const animPos = s.timestamps.length > 1
            ? (i / (s.timestamps.length - 1)) * (numAnimPoints - 1)
            : 0;
          const lo = animPos | 0;
          const hi = Math.min(lo + 1, numAnimPoints - 1);
          const frac = animPos - lo;

          const isDropPhase = currentTransition.phase === 'drop';
          const easeLut = isDropPhase ? EASE_IN_LUT : EASE_OUT_LUT;

          const rawProgress = currentTransition.progress
            * (seriesVectors.speeds[lo]! * (1 - frac) + seriesVectors.speeds[hi]! * frac)
            + (seriesVectors.offsets[lo]! * (1 - frac) + seriesVectors.offsets[hi]! * frac);
          const adjustedProgress = rawProgress < 0 ? 0 : rawProgress > 1 ? 1 : rawProgress;

          if (adjustedProgress >= 1) {
            value = isDropPhase ? min : s.values[i]!;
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
        const y = padTop + chartHeight * (1 - normalized);

        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
    ctx.globalAlpha = 1.0;

    return { chartLeft, chartWidth, chartHeight, padding: padTop };
  }, [height, series, width, pixelRatio]);

  const animStartRef = useRef<number>(0);
  const phaseDuration = 120;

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
    if (transition?.phase === 'drop') return;
    const layout = draw(null);
    const canvas = canvasRef.current;
    if (!canvas || series.length === 0) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || !layout) return;
    const { chartLeft, chartWidth, chartHeight, padding } = layout;

    if (hoverPos && series[0] && series[0].timestamps.length > 0) {
      const domain = chartTimeDomain(series);
      const fraction = Math.max(0, Math.min(1, (hoverPos.x - chartLeft) / chartWidth));
      const time = domain[0] + fraction * (domain[1] - domain[0]);
      const crossX = chartLeft + fraction * chartWidth;

      ctx.strokeStyle = '#666';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(crossX, padding);
      ctx.lineTo(crossX, padding + chartHeight);
      ctx.stroke();
      ctx.setLineDash([]);

      const values: { label: string; unit?: string; value: number; color: string; observedAt: string }[] = [];

      series.forEach((s) => {
        const index = nearestObservation(s.timestamps, time);
        if (index === null) return;
        const val = s.values[index]!;
        const ts = s.timestamps[index]!;
        values.push({
          label: s.label,
          unit: s.unit,
          value: val,
          color: s.color,
          observedAt: new Date(ts).toISOString().slice(0, 10),
        });

        let min = Infinity;
        let max = -Infinity;
        for (let i = 0; i < s.values.length; i++) {
          const v = s.values[i]!;
          if (v < min) min = v;
          if (v > max) max = v;
        }
        const range = max - min || 1;
        const px = chartLeft + timeFraction(ts, domain) * chartWidth;
        const py = s.timestamps.length <= 1
          ? padding + chartHeight / 2
          : padding + chartHeight * (1 - (val - min) / range);

        ctx.fillStyle = '#0a0a0a';
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      onHover?.({ x: crossX, date: new Date(time).toISOString().slice(0, 10), values });
    } else {
      onHover?.(null);
    }
  }, [draw, emphasizedIds, height, hoverPos, onHover, series, transition, width]);

  const updatePointerPos = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    setHoverPos({ x: clientX - rect.left, y: clientY - rect.top });
  }, []);

  const handlePointerDown = useCallback((e: PointerEvent) => {
    updatePointerPos(e.clientX, e.clientY);
  }, [updatePointerPos]);

  const handlePointerMove = useCallback((e: PointerEvent) => {
    updatePointerPos(e.clientX, e.clientY);
  }, [updatePointerPos]);

  const handlePointerLeave = useCallback((e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    setHoverPos(null);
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
        touchAction: 'pan-y',
        border: '1px solid var(--d4-border-subtle)',
        borderRadius: 'var(--d4-radius-md)',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      Historical time-series chart. Use the Table view for accessible values.
    </canvas>
  );
};
