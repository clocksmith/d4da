import { useEffect, useState } from 'preact/hooks';
import { observationStreams } from '../../rooms/data-library';
import { snapshot, utcNow, type RoomService } from '../../rooms/room';
import type { InputSnapshot, RoomState, StreamDescriptor } from '../../rooms/types';

type LoadedStream = { descriptor: StreamDescriptor; input: InputSnapshot | null; error: string | null };
const COLORS = ['#daf902', '#ffb76b', '#87befa', '#f59da4', '#74dac1', '#c2b9f2', '#efc77b'];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

// Keep each bucket's extrema in chronological order, not just every nth point.
function chartPoints(points: { time: number; value: number }[]) {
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

export function StreamComparison({ room, service }: { room: RoomState; service: RoomService }) {
  const [loaded, setLoaded] = useState<LoadedStream[] | null>(null);
  const [window, setWindow] = useState<'all' | 'overlap'>('overlap');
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
  const available = (loaded ?? []).flatMap(entry => {
    if (!entry.input) return [];
    const points = entry.input.timestamps.map((time, index) => ({ time: Date.parse(time), value: entry.input!.values[index]! }))
      .filter(point => Number.isFinite(point.time) && Number.isFinite(point.value));
    return points.length ? [{ ...entry, points }] : [];
  });
  const starts = available.map(entry => entry.points[0]!.time);
  const ends = available.map(entry => entry.points[entry.points.length - 1]!.time);
  const from = available.length ? (window === 'overlap' ? Math.max(...starts) : Math.min(...starts)) : 0;
  const through = available.length ? (window === 'overlap' ? Math.min(...ends) : Math.max(...ends)) : 0;
  const noOverlap = available.length > 0 && from > through;
  const target = room.room.payload.target.streamId;
  return <section className="room-card stream-comparison" aria-label="Observation stream comparison">
    <div className="comparison-heading"><div><p className="room-eyebrow">OBSERVATIONS / {observationStreams(room).length} STREAMS</p><h2>The same dates. Different signals.</h2></div>
      <div className="library-filters"><button aria-pressed={window === 'overlap'} onClick={() => setWindow('overlap')}>Overlapping dates</button>
        <button aria-pressed={window === 'all'} onClick={() => setWindow('all')}>All history</button></div></div>
    <p>Shared time axis, separate vertical scales in original units. No normalization or resampling. Lines connect recorded observations, not filled-in data.</p>
    {!loaded && <p role="status">Loading locally stored observations...</p>}
    {loaded && !available.length && <p>No eligible observations are available yet. Add a stream to begin.</p>}
    {noOverlap && <p role="status">These streams have no overlapping date range. Choose All history to see their coverage.</p>}
    {!noOverlap && available.map((entry, index) => {
      const points = entry.points.filter(point => point.time >= from && point.time <= through);
      let low = Infinity, high = -Infinity;
      for (const point of points) { low = Math.min(low, point.value); high = Math.max(high, point.value); }
      const span = high - low || 1;
      const plotted = chartPoints(points).map(point => ({
        x: 10 + 980 * (point.time - from) / (through - from || 1),
        y: high === low ? 70 : 120 - 100 * (point.value - low) / span,
      }));
      return <article className="comparison-series" key={entry.descriptor.id}>
        <div className="comparison-series-label"><h3>{entry.descriptor.name}</h3><span>{entry.descriptor.unit}
          {entry.descriptor.id === target ? ' / Forecast target' : ' / Context only'}</span></div>
        {points.length ? <><div className="comparison-plot"><span>{number.format(high)}</span>
          <svg viewBox="0 0 1000 140" preserveAspectRatio="none" role="img" aria-label={entry.descriptor.name + ', ' + points.length + ' observations in ' + entry.descriptor.unit}>
            <path d="M10 20H990M10 70H990M10 120H990" stroke="#2b332c" fill="none" vector-effect="non-scaling-stroke" />
            <polyline points={plotted.map(point => point.x + ',' + point.y).join(' ')} stroke={COLORS[index % COLORS.length]} stroke-width="2" fill="none" vector-effect="non-scaling-stroke" />
            {plotted.length === 1 && <circle cx={plotted[0]!.x} cy={plotted[0]!.y} r="3" fill={COLORS[index % COLORS.length]} />}
          </svg><span>{number.format(low)}</span></div>
          <div className="comparison-dates"><span>{new Date(from).toISOString().slice(0, 10)}</span><span>{new Date(through).toISOString().slice(0, 10)}</span></div>
          <small>{points.length.toLocaleString()} observations. Latest visible: {number.format(points[points.length - 1]!.value)} {entry.descriptor.unit}, {new Date(points[points.length - 1]!.time).toISOString().slice(0, 10)}.</small>
        </> : <p>No observations within this window.</p>}
        <details><summary>Source and cadence</summary><p>{entry.descriptor.calendar}</p><p>{entry.descriptor.rights.attribution}</p>
          <p>Recorded cadence: {entry.descriptor.stepMs ? entry.descriptor.stepMs / 86400000 + ' days' : 'irregular'}.</p>
          <p>{entry.descriptor.rights.sourceUrl}</p></details>
      </article>;
    })}
    {loaded?.filter(entry => entry.error).map(entry => <p className="room-error" key={entry.descriptor.id}>{entry.descriptor.name}: {entry.error}</p>)}
    <p className="library-note">Comparing histories does not establish causation. The standard forecast comparison uses only the labeled target, not every stream shown here.</p>
  </section>;
}
