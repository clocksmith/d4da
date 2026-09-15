import { COMPARISON_ROOMS, type ComparisonRoom } from '../../rooms/data-library';
import { STARTER_ROOMS, type StarterRoom } from '../../rooms/starters';

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return <div className="starter-spark" />;
  const min = Math.min(...values), span = Math.max(...values) - min || 1;
  const points = values.map((value, i) => (i / (values.length - 1) * 240).toFixed(2) + ',' + (54 - (value - min) / span * 46).toFixed(2)).join(' ');
  return <svg className="starter-spark" viewBox="0 0 240 60" preserveAspectRatio="none" aria-hidden="true">
    <polyline points={points} fill="none" stroke={color} stroke-width="1.5" vector-effect="non-scaling-stroke" />
  </svg>;
}

export function StarterRooms({ open, compare, busy, mode = 'comparisons' }: {
  open: (starter: StarterRoom) => void; compare: (preset: ComparisonRoom) => void; busy: boolean;
  mode?: 'comparisons' | 'series';
}) {
  if (mode === 'series') return <div className="starter-grid">{STARTER_ROOMS.map(starter => <button key={starter.id} className="starter-card"
    data-starter={starter.id} aria-label={starter.id === 'eia' ? 'Open EIA room' : 'Open ' + starter.title + ' room'} disabled={busy} onClick={() => open(starter)}>
    <span className="starter-category">{starter.category}</span><strong>{starter.title}</strong>
    <Sparkline values={starter.preview} color={starter.color} />
    <small>{starter.descriptor.unit} / {starter.descriptor.stepMs === 604800000 ? 'weekly' : 'daily'}</small>
  </button>)}</div>;
  return <section className="room-starters" aria-label="Starter comparisons">
    <div className="room-section-heading"><h2>Try a comparison</h2><span>Captured history</span></div>
    <div className="comparison-presets">{COMPARISON_ROOMS.map(preset => {
      const streams = preset.streams.map(id => STARTER_ROOMS.find(starter => starter.id === id)).filter((starter): starter is StarterRoom => !!starter);
      const target = streams.find(starter => starter.id === preset.target);
      return <button className="comparison-preset" key={preset.id} disabled={busy} onClick={() => compare(preset)}
        aria-label={'Open ' + preset.title + ' comparison room'}>
        <span className="starter-category">{preset.category} / {streams.length} series</span><strong>{preset.title}</strong>
        <Sparkline values={target?.preview ?? []} color={target?.color ?? '#daf902'} />
        <span className="preset-streams">{streams.map(starter => <span key={starter.id} style={{ borderColor: starter.color }}>{starter.title}</span>)}</span>
        <small>Target: {target?.title}</small>
      </button>;
    })}</div>
  </section>;
}
