import { RotatingFour } from '../../components/RotatingFour';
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

export function StarterRooms({ open, compare, busy }: {
  open: (starter: StarterRoom) => void; compare: (preset: ComparisonRoom) => void; busy: boolean;
}) {
  return <>
    <div className="room-home-heading"><div><p className="room-eyebrow">A SPACE FOR WHAT COMES NEXT</p>
      <h1>Start with a comparison.</h1><p className="room-intro">Open a question with its data already together. Compare histories, add a signal, then forecast an explicit target.</p></div>
      <span className="room-hero-mark" aria-hidden="true"><RotatingFour size={2.2} /></span></div>
    <div className="comparison-presets">{COMPARISON_ROOMS.map(preset => {
      const streams = preset.streams.map(id => STARTER_ROOMS.find(starter => starter.id === id)).filter((starter): starter is StarterRoom => !!starter);
      const target = streams.find(starter => starter.id === preset.target);
      return <article className="comparison-preset" key={preset.id}>
        <p className="room-eyebrow">{preset.category} / {streams.length} STREAMS</p><h2>{preset.title}</h2>
        <p>{preset.description}</p><div className="preset-streams">{streams.map(starter => <span key={starter.id} style={{ borderColor: starter.color }}>{starter.title}</span>)}</div>
        <p className="library-note">Forecast target: {target?.title}. Captured history, not a live feed.</p>
        <button className="room-primary" disabled={busy} onClick={() => compare(preset)}>Open comparison room</button>
      </article>;
    })}</div>
    <div className="room-row starter-heading"><h2>Or follow a single series</h2><span className="room-muted">{STARTER_ROOMS.length} captured starters / no account</span></div>
    <div className="starter-grid">{STARTER_ROOMS.map(starter => <button key={starter.id} className="starter-card"
      data-starter={starter.id} aria-label={starter.id === 'eia' ? 'Open EIA room' : 'Open ' + starter.title + ' room'} disabled={busy} onClick={() => open(starter)}>
      <span className="starter-category">{starter.category}</span><strong>{starter.title}</strong>
      <Sparkline values={starter.preview} color={starter.color} />
      <small>{starter.descriptor.unit} / {starter.descriptor.stepMs === 604800000 ? 'weekly' : 'daily'}</small>
    </button>)}</div>
    <p className="library-note">Sources retain their own calendars, coverage, and permissions. Reuse locally stored room streams from Add data without uploading them again.</p>
  </>;
}
