import { LoadingFour } from '../../components/RotatingFour';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createCanvasRenderer, createRenderer, type TimeSeriesRenderer } from '../../lib/webgpu-renderer';
import type { ForecastResult, InputSnapshot } from '../../rooms/types';

type Series = Pick<InputSnapshot, 'timestamps' | 'values'>;
const COLORS = ['#8bc5ff', '#ffca83', '#ceaaff', '#daf902'];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });

export function ForecastChart({ input, results, unit, color = '#daf902' }: {
  input: Series | null; results: (ForecastResult & { label?: string })[]; unit: string; color?: string;
}) {
  const gpu = useRef<HTMLCanvasElement>(null), fallback = useRef<HTMLCanvasElement>(null), overlay = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLDivElement>(null), renderer = useRef<TimeSeriesRenderer | null>(null);
  const [ready, setReady] = useState(0), [forceCanvas, setForceCanvas] = useState(false);
  const [backend, setBackend] = useState('loading');
  const [range, setRange] = useState<[number, number] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const gesture = useRef<{ x: number; range: [number, number] } | null>(null);
  const pinch = useRef<{ distance: number; range: [number, number] } | null>(null);
  const pointers = useRef(new Map<number, number>());
  const times = useMemo(() => Float64Array.from(input?.timestamps ?? [], Date.parse), [input]);
  const values = useMemo(() => Float64Array.from(input?.values ?? []), [input]);
  const first = times[0] ?? 0, last = times.at(-1) ?? 1;
  const step = times.length > 1 ? times[1] - times[0] : 86400000;
  const end = Math.max(last + step, ...results.flatMap(result => result.output.timestamps.map(Date.parse)));
  const bounds: [number, number] = range ?? [Math.max(first, last - 365 * 86400000), end];
  const latestIndex = hover ?? Math.max(0, values.length - 1);

  function constrain(next: [number, number]): [number, number] {
    const span = Math.min(end - first, Math.max(step * Math.min(7, Math.max(1, times.length - 1)), next[1] - next[0]));
    const start = Math.max(first, Math.min(end - span, next[0]));
    return [start, start + span];
  }
  function zoom(factor: number, center = 0.5) {
    const anchor = bounds[0] + (bounds[1] - bounds[0]) * center;
    const span = (bounds[1] - bounds[0]) * factor;
    setRange(constrain([anchor - span * center, anchor + span * (1 - center)]));
  }
  useEffect(() => { setRange(null); setHover(null); }, [first, last]);
  useEffect(() => {
    let disposed = false;
    const config = { backgroundColor: [0.047, 0.067, 0.059, 1] as [number, number, number, number] };
    const initialize = forceCanvas ? Promise.resolve(createCanvasRenderer(fallback.current!, config)) :
      createRenderer(gpu.current!, config, fallback.current!, () => setForceCanvas(true));
    void initialize.then(instance => {
      if (disposed) { instance.destroy(); return; }
      renderer.current = instance; setReady(n => n + 1);
    });
    return () => { disposed = true; renderer.current?.destroy(); renderer.current = null; };
  }, [forceCanvas]);
  useEffect(() => {
    if (!input || !renderer.current || !surface.current) return;
    const instance = renderer.current;
    let frame = 0;
    const draw = () => {
      frame = 0;
      const started = performance.now();
      const box = surface.current!;
      const width = box.clientWidth, height = box.clientHeight, ratio = Math.min(devicePixelRatio || 1, 3);
      const pad = { left: 62, right: 18, top: 16, bottom: 32 };
      const w = width - pad.left - pad.right, h = height - pad.top - pad.bottom;
      if (w <= 0 || h <= 0) return;
      const a = bounds[0], b = bounds[1];
      let lo = 0, hi = times.length - 1;
      while (lo < hi && times[lo + 1] < a) lo++;
      while (hi > lo && times[hi - 1] > b) hi--;
      const visibleValues = Array.from(values.subarray(lo, hi + 1));
      for (const result of results) result.output.timestamps.forEach((date, i) => {
        if (Date.parse(date) >= a && Date.parse(date) <= b) visibleValues.push(...result.output.quantiles[i]);
      });
      let min = Infinity, max = -Infinity;
      for (const value of visibleValues) { min = Math.min(min, value); max = Math.max(max, value); }
      const margin = (max - min || Math.max(1, Math.abs(max) * 0.05)) * 0.12;
      min -= margin; max += margin;
      const x = (time: number) => pad.left + (time - a) / (b - a) * w;
      const y = (value: number) => pad.top + (max - value) / (max - min) * h;
      for (const canvas of [gpu.current!, fallback.current!]) {
        canvas.style.left = pad.left + 'px'; canvas.style.top = pad.top + 'px';
        canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
        if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
        if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
      }
      const rgb = color.match(/\w\w/g)!.map(hex => parseInt(hex, 16) / 255);
      instance.setConfig({ lineColor: [rgb[0], rgb[1], rgb[2], 1], lineWidth: 1.8 * ratio });
      // Cull before upload. Exact source arrays remain unchanged for hover and
      // execution; visual selection never enters a forecast snapshot.
      instance.setData(times.subarray(lo, hi + 1), values.subarray(lo, hi + 1));
      const stats = instance.render({ offsetX: 0, offsetY: 0, zoom: 1, width: w * ratio, height: h * ratio,
        timeRange: [a, b], valueRange: [min, max] });
      gpu.current!.style.visibility = stats.isWebGPU ? 'visible' : 'hidden';
      fallback.current!.style.visibility = stats.isWebGPU ? 'hidden' : 'visible';
      setBackend(stats.isWebGPU ? 'webgpu' : 'canvas2d');
      const canvas = overlay.current!;
      canvas.width = width * ratio; canvas.height = height * ratio;
      const ctx = canvas.getContext('2d')!; ctx.scale(ratio, ratio);
      ctx.font = '11px ui-monospace, monospace';
      for (let i = 0; i <= 4; i++) {
        const value = min + (max - min) * i / 4;
        ctx.strokeStyle = '#ffffff12'; ctx.beginPath(); ctx.moveTo(pad.left, y(value)); ctx.lineTo(width - pad.right, y(value)); ctx.stroke();
        ctx.fillStyle = '#8b9b91'; ctx.fillText(new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value), 2, y(value) + 4);
      }
      for (let i = 0; i <= 2; i++) {
        const time = a + (b - a) * i / 2;
        ctx.textAlign = i === 0 ? 'left' : i === 2 ? 'right' : 'center';
        ctx.fillText(new Date(time).toISOString().slice(0, 10), x(time), height - 8);
      }
      ctx.textAlign = 'left'; ctx.save(); ctx.beginPath(); ctx.rect(pad.left, pad.top, w, h); ctx.clip();
      if (results.length && last >= a && last <= b) {
        ctx.fillStyle = '#ffffff04'; ctx.fillRect(x(last), pad.top, width - x(last), h);
        ctx.setLineDash([4, 4]); ctx.strokeStyle = '#819166'; ctx.beginPath(); ctx.moveTo(x(last), pad.top); ctx.lineTo(x(last), pad.top + h); ctx.stroke(); ctx.setLineDash([]);
      }
      results.forEach((result, index) => {
        const output = result.output;
        ctx.fillStyle = COLORS[index % COLORS.length]; ctx.strokeStyle = ctx.fillStyle;
        ctx.globalAlpha = 0.13; ctx.beginPath();
        output.timestamps.forEach((date, i) => { const px = x(Date.parse(date)), py = y(output.quantiles[i][0]); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
        for (let i = output.timestamps.length - 1; i >= 0; i--) ctx.lineTo(x(Date.parse(output.timestamps[i])), y(output.quantiles[i].at(-1)!));
        ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; ctx.lineWidth = 1.8;
        ctx.beginPath(); output.timestamps.forEach((date, i) => i ? ctx.lineTo(x(Date.parse(date)), y(output.point[i])) : ctx.moveTo(x(Date.parse(date)), y(output.point[i]))); ctx.stroke();
        output.timestamps.forEach((date, i) => {
          const px = x(Date.parse(date));
          if (output.timestamps.length === 1) { ctx.globalAlpha = .4; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(px, y(output.quantiles[i][0])); ctx.lineTo(px, y(output.quantiles[i].at(-1)!)); ctx.stroke(); ctx.globalAlpha = 1; }
          ctx.beginPath(); ctx.arc(px, y(output.point[i]), 3, 0, Math.PI * 2); ctx.fill();
        });
      });
      if (hover !== null && times[hover] >= a && times[hover] <= b) {
        const px = x(times[hover]), py = y(values[hover]);
        ctx.strokeStyle = '#d1dcc3'; ctx.setLineDash([3, 4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px, pad.top); ctx.lineTo(px, pad.top + h); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      // CPU frame work, not GPU timing or a device qualification claim.
      box.dataset.renderMs = (performance.now() - started).toFixed(3);
      box.dataset.renderedPoints = String(stats.renderedPoints);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const resize = new ResizeObserver(schedule); resize.observe(surface.current); schedule();
    return () => { resize.disconnect(); cancelAnimationFrame(frame); };
  }, [input, results, ready, range, hover, color]);
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!input) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoom(Math.exp(Math.max(-100, Math.min(100, event.deltaY)) * .004), Math.max(0, Math.min(1, (event.clientX - rect.left - 62) / (rect.width - 80))));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [input, range, end]);
  return <figure className="room-graph" data-renderer={backend} data-loading={!input}>
    <div className="graph-toolbar"><div className="graph-reading" aria-live="off">
      <strong>{input ? number.format(values[latestIndex]) : '—'}</strong><span>{unit}</span>
      <small>{input?.timestamps[latestIndex]?.slice(0, 10) ?? 'Loading observations'}</small>
    </div><div className="graph-ranges" aria-label="Chart range">
      {([{ label: '3M', days: 90 }, { label: '1Y', days: 365 }, { label: 'All', days: 0 }]).map(({ label, days }) => <button key={label} type="button" disabled={!input}
        onClick={() => setRange([days ? Math.max(first, last - days * 86400000) : first, end])}>{label}</button>)}
      <button type="button" aria-label="Zoom in" disabled={!input} onClick={() => zoom(.65)}>+</button>
      <button type="button" aria-label="Zoom out" disabled={!input} onClick={() => zoom(1.5)}>−</button>
    </div></div>
    {!input && <div className="graph-loading" role="status"><LoadingFour label="Loading observations" size={1} /></div>}
    <div ref={surface} className="graph-surface" tabIndex={0} role="group" aria-label={'Interactive observations and forecast intervals in ' + unit + '. Arrow keys inspect, plus and minus zoom, Home resets.'}
      onKeyDown={event => {
        if (!input) return;
        if (event.key === '+' || event.key === '=') zoom(.65);
        else if (event.key === '-') zoom(1.5);
        else if (event.key === 'Home') { setRange([first, end]); setHover(null); }
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') setHover(Math.max(0, Math.min(values.length - 1, latestIndex + (event.key === 'ArrowLeft' ? -1 : 1))));
        else return;
        event.preventDefault();
      }} onPointerDown={event => {
        if (!input) return;
        event.currentTarget.setPointerCapture(event.pointerId); pointers.current.set(event.pointerId, event.clientX);
        gesture.current = { x: event.clientX, range: bounds };
        if (pointers.current.size === 2) { const [a, b] = [...pointers.current.values()]; pinch.current = { distance: Math.abs(a - b), range: bounds }; }
      }} onPointerMove={event => {
        if (!input) return;
        const width = event.currentTarget.clientWidth - 80;
        if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, event.clientX);
        if (pinch.current && pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()], origin = pinch.current;
          const span = (origin.range[1] - origin.range[0]) * origin.distance / Math.max(1, Math.abs(a - b));
          const center = (origin.range[0] + origin.range[1]) / 2;
          setRange(constrain([center - span / 2, center + span / 2])); return;
        }
        if (gesture.current && pointers.current.size) {
          const origin = gesture.current, delta = (event.clientX - origin.x) / width * (origin.range[1] - origin.range[0]);
          setRange(constrain([origin.range[0] - delta, origin.range[1] - delta]));
        }
        const time = bounds[0] + (event.clientX - event.currentTarget.getBoundingClientRect().left - 62) / width * (bounds[1] - bounds[0]);
        let left = 0, right = times.length - 1;
        while (left < right) { const mid = (left + right) >>> 1; if (times[mid] < time) left = mid + 1; else right = mid; }
        setHover(left > 0 && Math.abs(times[left - 1] - time) < Math.abs(times[left] - time) ? left - 1 : left);
      }} onPointerUp={event => { pointers.current.delete(event.pointerId); gesture.current = null; pinch.current = null; }}
      onPointerCancel={() => { pointers.current.clear(); gesture.current = null; pinch.current = null; }}
      onPointerLeave={() => { if (!pointers.current.size) setHover(null); }}>
      <canvas ref={gpu} className="graph-line" aria-hidden="true" /><canvas ref={fallback} className="graph-line" aria-hidden="true" />
      <canvas ref={overlay} className="graph-overlay room-chart" role="img" aria-label={'Observed series and forecast intervals in ' + unit} />
    </div><figcaption className="graph-legend"><span style={{ color }}>Observed</span>
      {results.map((result, i) => <span key={result.runHash} style={{ color: COLORS[i % COLORS.length] }}>{result.label ?? 'Forecast ' + (i + 1)}</span>)}
      <small>{results.length ? 'Forecast bands · 10–90%' : 'Scroll to zoom · drag to explore'}</small></figcaption>
  </figure>;
}
