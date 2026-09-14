import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { observationStreams } from '../../rooms/data-library';
import { snapshot, utcNow, type RoomService } from '../../rooms/room';
import type { InputSnapshot, RoomState, StreamDescriptor } from '../../rooms/types';
import './stream-comparison.css';

type LoadedStream = { descriptor: StreamDescriptor; input: InputSnapshot | null; error: string | null };
type Point = { time: number; value: number };
type Bounds = [number, number];
type PlotStream = { descriptor: StreamDescriptor; points: Point[]; color: string; mean: number; deviation: number };
type Pointer = { x: number; y: number };
const COLORS = ['#daf902', '#ffb76b', '#87befa', '#f59da4', '#74dac1', '#c2b9f2', '#efc77b'];
const DAY = 86400000;
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const axisNumber = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 });

// Keep extrema in chronological order. Only the viewport's points are sampled;
// original observations remain available for inspection and forecasting.
function chartPoints(points: Point[]) {
  if (points.length <= 600) return points;
  const selected = [points[0]!];
  const width = Math.ceil(points.length / 298);
  for (let start = 1; start < points.length - 1; start += width) {
    const end = Math.min(points.length - 1, start + width);
    let low = start, high = start;
    for (let index = start + 1; index < end; index++) {
      if (points[index]!.value < points[low]!.value) low = index;
      if (points[index]!.value > points[high]!.value) high = index;
    }
    selected.push(points[Math.min(low, high)]!);
    if (low !== high) selected.push(points[Math.max(low, high)]!);
  }
  selected.push(points[points.length - 1]!);
  return selected;
}

function boundary(points: Point[], time: number, after = false) {
  let left = 0, right = points.length;
  while (left < right) {
    const mid = (left + right) >>> 1;
    if (points[mid]!.time < time || (after && points[mid]!.time === time)) left = mid + 1;
    else right = mid;
  }
  return left;
}

function constrain(next: Bounds, domain: Bounds): Bounds {
  const fullSpan = domain[1] - domain[0];
  const minimumSpan = Math.min(fullSpan, Math.max(1, fullSpan / 10000));
  const span = Math.min(fullSpan, Math.max(minimumSpan, next[1] - next[0]));
  const start = Math.max(domain[0], Math.min(domain[1] - span, next[0]));
  return [start, start + span];
}

function dateLabel(time: number, span: number) {
  const iso = new Date(time).toISOString();
  return span < DAY ? iso.slice(11, 19) : span < 120 * DAY ? iso.slice(5, 10) : iso.slice(0, 10);
}

function ComparisonPlot({ streams, target }: { streams: PlotStream[]; target: string }) {
  const [window, setWindow] = useState<'all' | 'overlap'>('overlap');
  const [scale, setScale] = useState<'auto' | 'original' | 'standardized'>('auto');
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [range, setRange] = useState<Bounds | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [size, setSize] = useState({ width: 800, height: 360 });
  const surface = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Pointer>());
  const gesture = useRef<{ range: Bounds; center: number; distance: number } | null>(null);
  const active = useMemo(() => streams.filter(stream => !hidden.has(stream.descriptor.id)), [streams, hidden]);
  const units = new Set(active.map(stream => stream.descriptor.unit));
  const sharedUnit = units.size === 1 ? active[0]!.descriptor.unit : null;
  const standardized = scale === 'standardized' || sharedUnit === null;
  const starts = streams.map(stream => stream.points[0]!.time);
  const ends = streams.map(stream => stream.points[stream.points.length - 1]!.time);
  const from = window === 'overlap' ? Math.max(...starts) : Math.min(...starts);
  const through = window === 'overlap' ? Math.min(...ends) : Math.max(...ends);
  const noOverlap = from > through;
  const domain: Bounds = noOverlap ? [Math.min(...starts), Math.max(...ends)]
    : from === through ? [from - DAY / 2, through + DAY / 2] : [from, through];
  const bounds = constrain(range ?? domain, domain);
  const view = useRef({ bounds, domain });
  view.current = { bounds, domain };
  const pad = { left: 62, right: 18, top: 20, bottom: 32 };
  const width = Math.max(1, size.width - pad.left - pad.right);
  const height = Math.max(1, size.height - pad.top - pad.bottom);
  const span = bounds[1] - bounds[0];
  const dateTicks = size.width < 520 ? 3 : 5;

  useEffect(() => {
    setRange(null); setHover(null); setDragging(false);
    pointers.current.clear(); gesture.current = null;
  }, [streams, window]);
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const resize = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0 && box.height > 0) setSize({ width: box.width, height: box.height });
    });
    resize.observe(element);
    return () => resize.disconnect();
  }, []);

  function changeRange(next: Bounds) {
    const selected = constrain(next, view.current.domain);
    view.current = { ...view.current, bounds: selected };
    setRange(selected); setHover(null);
  }
  function reset() { changeRange(domain); }
  function zoom(factor: number, center = 0.5) {
    const [a, b] = view.current.bounds;
    const anchor = a + (b - a) * center;
    const nextSpan = (b - a) * factor;
    changeRange([anchor - nextSpan * center, anchor + nextSpan * (1 - center)]);
  }
  function pan(fraction: number) {
    const [a, b] = view.current.bounds;
    changeRange([a + (b - a) * fraction, b + (b - a) * fraction]);
  }
  function fractionAt(clientX: number) {
    const rect = surface.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left - pad.left) / width));
  }
  function beginGesture() {
    const [a, b] = [...pointers.current.values()];
    gesture.current = a ? {
      range: [...view.current.bounds],
      center: b ? (a.x + b.x) / 2 : a.x,
      distance: b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 0,
    } : null;
    setDragging(Boolean(a));
  }

  // Non-passive wheel handling is local to the chart, not the page.
  const wheelHandler = useRef<(event: WheelEvent) => void>(() => {});
  wheelHandler.current = event => {
    if (noOverlap || !active.length) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
    if (event.shiftKey || (!event.ctrlKey && Math.abs(event.deltaX) > Math.abs(event.deltaY))) {
      pan((event.shiftKey ? event.deltaY : event.deltaX) * unit / width);
    } else {
      zoom(Math.exp(Math.max(-100, Math.min(100, event.deltaY * unit)) * 0.004), fractionAt(event.clientX));
    }
  };
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => wheelHandler.current(event);
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const plotted = useMemo(() => active.map(stream => {
    const start = boundary(stream.points, bounds[0]);
    const end = boundary(stream.points, bounds[1], true);
    // Include boundary neighbours for clipped line continuity. Hover never
    // substitutes interpolated values for recorded observations.
    const visible = stream.points.slice(Math.max(0, start - 1), Math.min(stream.points.length, end + 1));
    const points = chartPoints(visible).map(point => ({
      time: point.time,
      value: standardized ? (point.value - stream.mean) / stream.deviation : point.value,
    }));
    return { stream, points, start, end };
  }), [active, bounds[0], bounds[1], standardized]);
  const vertical = useMemo(() => {
    let low = Infinity, high = -Infinity;
    for (const entry of plotted) for (const point of entry.points) {
      low = Math.min(low, point.value); high = Math.max(high, point.value);
    }
    if (!Number.isFinite(low) || !Number.isFinite(high)) return [-1, 1];
    const margin = (high - low || Math.max(1, Math.abs(high) * 0.05)) * 0.08;
    return [low - margin, high + margin];
  }, [plotted]);
  const low = vertical[0]!, high = vertical[1]!;
  const x = (time: number) => (time - bounds[0]) / span * width;
  const y = (value: number) => (high - value) / (high - low) * height;
  const readings = plotted.map(entry => {
    let point: Point | undefined;
    if (entry.end > entry.start) {
      if (hover === null) point = entry.stream.points[entry.end - 1];
      else {
        const index = Math.min(entry.end - 1, Math.max(entry.start, boundary(entry.stream.points, hover)));
        point = entry.stream.points[index];
        const previous = index > entry.start ? entry.stream.points[index - 1] : undefined;
        if (previous && point && Math.abs(previous.time - hover) < Math.abs(point.time - hover)) point = previous;
      }
    }
    return { ...entry, point };
  });
  const disabled = noOverlap || !active.length;

  return <>
    <div className="comparison-overlay-toolbar">
      <div className="library-filters" aria-label="Comparison history">
        <button type="button" aria-pressed={window === 'overlap'} onClick={() => setWindow('overlap')}>Overlapping dates</button>
        <button type="button" aria-pressed={window === 'all'} onClick={() => setWindow('all')}>All history</button>
      </div>
      <div className="library-filters" aria-label="Vertical scale">
        <button type="button" aria-pressed={standardized} onClick={() => setScale('standardized')}>Standardized</button>
        <button type="button" aria-pressed={!standardized} disabled={sharedUnit === null}
          title={sharedUnit === null ? 'Original-unit overlays require visible streams with the same unit.' : 'Use a shared axis in ' + sharedUnit}
          onClick={() => setScale('original')}>Original units</button>
      </div>
    </div>
    <p className="comparison-overlay-explanation">{standardized
      ? 'Standardized per stream: 0 is its mean; 1 is one standard deviation. The reference is its full loaded history and stays fixed while you pan or zoom.'
      : 'One shared vertical axis in ' + sharedUnit + '. Values are not normalized.'}
      {' '}Lines connect recorded observations; no values are filled in. Readouts always show original units.</p>
    <div className="comparison-overlay-legend" aria-label="Visible observation streams">
      {streams.map(stream => <button type="button" key={stream.descriptor.id} aria-pressed={!hidden.has(stream.descriptor.id)}
        onClick={() => setHidden(previous => {
          const next = new Set(previous);
          if (next.has(stream.descriptor.id)) next.delete(stream.descriptor.id); else next.add(stream.descriptor.id);
          return next;
        })}>
        <span className="comparison-overlay-swatch" style={{ backgroundColor: stream.color }} aria-hidden="true" />
        <span>{stream.descriptor.name}</span>
        {stream.descriptor.id === target && <small>Target</small>}
      </button>)}
    </div>
    <div className="comparison-overlay-controls">
      <span>{standardized ? 'Standard deviations' : sharedUnit} <small>/ UTC</small></span>
      <div>
        <button type="button" disabled={disabled || bounds[0] <= domain[0]} onClick={() => pan(-0.2)} aria-label="Pan to earlier dates">Earlier</button>
        <button type="button" disabled={disabled || bounds[1] >= domain[1]} onClick={() => pan(0.2)} aria-label="Pan to later dates">Later</button>
        <button type="button" disabled={disabled} onClick={() => zoom(0.65)} aria-label="Zoom in">+</button>
        <button type="button" disabled={disabled} onClick={() => zoom(1.5)} aria-label="Zoom out">-</button>
        <button type="button" disabled={disabled} onClick={reset}>Reset view</button>
      </div>
    </div>
    <div ref={surface} className="comparison-overlay-surface" data-dragging={dragging} tabIndex={0} role="group"
      aria-label="Interactive comparison. Drag to pan; scroll or pinch to zoom. Arrow keys pan, plus and minus zoom, Home resets."
      onKeyDown={event => {
        if (disabled) return;
        if (event.key === 'ArrowLeft') pan(-0.1);
        else if (event.key === 'ArrowRight') pan(0.1);
        else if (event.key === '+' || event.key === '=') zoom(0.65);
        else if (event.key === '-') zoom(1.5);
        else if (event.key === 'Home') reset();
        else if (event.key === 'Escape') setHover(null);
        else return;
        event.preventDefault();
      }}>
      {noOverlap && <p className="comparison-overlay-empty" role="status">These streams have no overlapping dates. Choose All history to compare their coverage.</p>}
      {!active.length && !noOverlap && <p className="comparison-overlay-empty" role="status">Select a stream in the legend to show its line.</p>}
      <svg width="100%" height="100%" viewBox={'0 0 ' + size.width + ' ' + size.height} role="img"
        aria-label={'Overlaid observations, ' + new Date(bounds[0]).toISOString() + ' to ' + new Date(bounds[1]).toISOString()}
        onDblClick={reset}
        onPointerDown={event => {
          if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
          surface.current?.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          beginGesture(); setHover(null);
        }}
        onPointerMove={event => {
          if (disabled) return;
          if (pointers.current.has(event.pointerId)) {
            pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
            const origin = gesture.current;
            const [a, b] = [...pointers.current.values()];
            if (origin && a) {
              if (b && origin.distance) {
                const center = (a.x + b.x) / 2;
                const nextSpan = (origin.range[1] - origin.range[0]) * origin.distance / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
                const anchor = origin.range[0] + fractionAt(origin.center) * (origin.range[1] - origin.range[0]);
                const start = anchor - fractionAt(center) * nextSpan;
                changeRange([start, start + nextSpan]);
              } else {
                const delta = (a.x - origin.center) / width * (origin.range[1] - origin.range[0]);
                changeRange([origin.range[0] - delta, origin.range[1] - delta]);
              }
            }
          } else {
            const current = view.current.bounds;
            setHover(current[0] + fractionAt(event.clientX) * (current[1] - current[0]));
          }
        }}
        onPointerUp={event => {
          pointers.current.delete(event.pointerId);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          beginGesture();
        }}
        onPointerCancel={() => { pointers.current.clear(); gesture.current = null; setDragging(false); setHover(null); }}
        onLostPointerCapture={event => {
          if (pointers.current.delete(event.pointerId)) beginGesture();
        }}
        onPointerLeave={() => { if (!pointers.current.size) setHover(null); }}>
        {!disabled && <>
          {Array.from({ length: 5 }, (_, index) => {
            const value = low + (high - low) * index / 4;
            return <g key={index}>
              <line x1={pad.left} x2={size.width - pad.right} y1={pad.top + y(value)} y2={pad.top + y(value)} className="comparison-overlay-grid" />
              <text x={pad.left - 9} y={pad.top + y(value) + 4} text-anchor="end">{axisNumber.format(value)}</text>
            </g>;
          })}
          {Array.from({ length: dateTicks }, (_, index) => {
            const time = bounds[0] + span * index / (dateTicks - 1);
            return <text key={index} x={pad.left + x(time)} y={size.height - 9}
              text-anchor={index === 0 ? 'start' : index === dateTicks - 1 ? 'end' : 'middle'}>{dateLabel(time, span)}</text>;
          })}
          <svg x={pad.left} y={pad.top} width={width} height={height} viewBox={'0 0 ' + width + ' ' + height} overflow="hidden">
            {low <= 0 && high >= 0 && <line x1={0} x2={width} y1={y(0)} y2={y(0)} className="comparison-overlay-zero" />}
            {plotted.map(entry => <g key={entry.stream.descriptor.id}>
              <polyline points={entry.points.map(point => x(point.time) + ',' + y(point.value)).join(' ')}
                stroke={entry.stream.color} stroke-width={entry.stream.descriptor.id === target ? 2.4 : 1.8}
                fill="none" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
              {entry.points.length === 1 && <circle cx={x(entry.points[0]!.time)} cy={y(entry.points[0]!.value)} r="3" fill={entry.stream.color} />}
            </g>)}
            {hover !== null && <>
              <line x1={x(hover)} x2={x(hover)} y1={0} y2={height} className="comparison-overlay-crosshair" />
              {readings.map(({ stream, point }) => point && <circle key={stream.descriptor.id} cx={x(point.time)}
                cy={y(standardized ? (point.value - stream.mean) / stream.deviation : point.value)} r="4" fill={stream.color} stroke="#0c110f" stroke-width="2" />)}
            </>}
          </svg>
        </>}
      </svg>
    </div>
    <p className="comparison-overlay-help">Drag to pan. Scroll or pinch to zoom. Shift-scroll moves through time. Double-click resets.
      <span>{new Date(bounds[0]).toISOString().slice(0, 10)} to {new Date(bounds[1]).toISOString().slice(0, 10)} / UTC</span></p>
    {!noOverlap && <div className="comparison-overlay-readings" aria-live="off">
      {readings.map(({ stream, point, start, end }) => <div key={stream.descriptor.id}>
        <span className="comparison-overlay-reading-name"><i style={{ backgroundColor: stream.color }} />{stream.descriptor.name}</span>
        <strong>{point ? number.format(point.value) : 'No observations'} <small>{point ? stream.descriptor.unit : ''}</small></strong>
        <span>{point ? new Date(point.time).toISOString().replace('T', ' ').replace('.000Z', ' UTC') : 'in this window'}</span>
        <small>{hover === null ? 'Latest visible' : 'Nearest recorded observation'} / {(end - start).toLocaleString()} in view</small>
      </div>)}
    </div>}
  </>;
}

export function StreamComparison({ room, service }: { room: RoomState; service: RoomService }) {
  const [loaded, setLoaded] = useState<LoadedStream[] | null>(null);
  useEffect(() => {
    let active = true;
    setLoaded(null);
    const cutoff = utcNow();
    void Promise.all(observationStreams(room).map(async descriptor => {
      try { return { descriptor, input: await snapshot(room, service.store, descriptor.id, cutoff), error: null }; }
      catch (error) { return { descriptor, input: null, error: String(error) }; }
    })).then(results => { if (active) setLoaded(results); });
    return () => { active = false; };
  }, [room, service]);
  const available = useMemo<PlotStream[]>(() => (loaded ?? []).flatMap((entry, index) => {
    if (!entry.input) return [];
    const points = entry.input.timestamps.map((time, i) => ({ time: Date.parse(time), value: entry.input!.values[i]! }))
      .filter(point => Number.isFinite(point.time) && Number.isFinite(point.value)).sort((a, b) => a.time - b.time);
    if (!points.length) return [];
    let mean = 0, variance = 0;
    points.forEach((point, i) => {
      const delta = point.value - mean;
      mean += delta / (i + 1);
      variance += delta * (point.value - mean);
    });
    return [{ descriptor: entry.descriptor, points, color: COLORS[index % COLORS.length]!, mean,
      deviation: Math.sqrt(Math.max(0, variance / points.length)) || 1 }];
  }), [loaded]);
  const target = room.room.payload.target.streamId;
  return <section className="room-card stream-comparison" aria-label="Observation stream comparison">
    <div className="comparison-heading"><div><p className="room-eyebrow">OBSERVATIONS / {observationStreams(room).length} STREAMS</p>
      <h2>The same dates. Different signals.</h2></div></div>
    {!loaded && <p role="status">Loading locally stored observations...</p>}
    {loaded && !available.length && <p>No eligible observations are available yet. Add a stream to begin.</p>}
    {available.length > 0 && <ComparisonPlot streams={available} target={target} />}
    <div className="comparison-overlay-sources">{available.map(entry => <details key={entry.descriptor.id}>
      <summary>{entry.descriptor.name} / Source and cadence</summary>
      <p>{entry.descriptor.unit} / {entry.descriptor.id === target ? 'Forecast target' : 'Context only'}</p>
      <p>{entry.descriptor.calendar}</p><p>{entry.descriptor.rights.attribution}</p>
      <p>Recorded cadence: {entry.descriptor.stepMs ? entry.descriptor.stepMs / DAY + ' days' : 'irregular'}.</p>
      <p>{entry.descriptor.rights.sourceUrl}</p>
    </details>)}</div>
    {loaded?.filter(entry => entry.error).map(entry => <p className="room-error" key={entry.descriptor.id}>{entry.descriptor.name}: {entry.error}</p>)}
    <p className="library-note">Comparing histories does not establish causation. The standard forecast comparison uses only the labeled target, not every stream shown here.</p>
  </section>;
}
