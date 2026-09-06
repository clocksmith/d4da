import { useEffect, useState } from 'preact/hooks';
import { RotatingFour } from '../../components/RotatingFour';
import { loadStarterSource, STARTER_ROOMS, type StarterRoom, type StarterSource } from '../../rooms/starters';
import { ForecastChart } from './ForecastChart';

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return <div className="starter-spark" />;
  const min = Math.min(...values), span = Math.max(...values) - min || 1;
  const points = values.map((value, i) => (i / (values.length - 1) * 240).toFixed(2) + ',' + (54 - (value - min) / span * 46).toFixed(2)).join(' ');
  return <svg className="starter-spark" viewBox="0 0 240 60" preserveAspectRatio="none" aria-hidden="true">
    <polyline points={points} fill="none" stroke={color} stroke-width="1.5" vector-effect="non-scaling-stroke" />
  </svg>;
}

export function StarterRooms({ open, busy }: { open: (starter: StarterRoom) => void; busy: boolean }) {
  const [selected, setSelected] = useState(STARTER_ROOMS[0]);
  const [source, setSource] = useState<StarterSource | null>(null);
  const [error, setError] = useState('');
  const [eiaPreview, setEiaPreview] = useState<number[]>([]);
  useEffect(() => {
    const stop = new AbortController(); setError(''); setSource(null);
    void loadStarterSource(selected.id, stop.signal).then(data => {
      if (stop.signal.aborted) return;
      setSource(data);
      if (selected.id === 'eia') setEiaPreview(data.rows.filter((_, i) => i % 8 === 0).map(row => Number(row.value)));
    }).catch(reason => { if (!stop.signal.aborted) setError(String(reason)); });
    return () => stop.abort();
  }, [selected.id]);
  const series = source ? { timestamps: source.rows.map(row => row.eventTime), values: source.rows.map(row => Number(row.value)) } : null;
  return <>
    <div className="room-home-heading"><div><p className="room-eyebrow">A SPACE FOR WHAT COMES NEXT</p>
      <h1>Follow the data.</h1><p className="room-intro">Explore a series. Compare forecasts. Make it a shared investigation.</p></div>
      <span className="room-hero-mark" aria-hidden="true"><RotatingFour size={2.2} /></span></div>
    <section className="starter-feature" aria-label="Starter preview">
      <div className="room-row"><div><span className="room-eyebrow">{selected.category} / STARTER</span><h2>{selected.title}</h2></div>
        <button className="room-primary" disabled={busy || !source} onClick={() => open(selected)}>Open this room →</button></div>
      {error && <p role="alert">{error}</p>}
      <ForecastChart input={series} results={[]} unit={selected.descriptor.unit} color={selected.color} />
      <p className="starter-source"><a href={selected.descriptor.rights.sourceUrl} target="_blank" rel="noreferrer">{selected.descriptor.dimensions.source ?? 'U.S. Energy Information Administration'}</a>
        <span>{selected.descriptor.stepMs === 604800000 ? 'Weekly' : 'Daily'} · through {(source?.rows.at(-1)?.eventTime.slice(0, 10) ?? selected.last) || '…'}</span></p>
      <details><summary>About this series</summary><p>{selected.description}</p><p>Captured history; forecasts begin after its last observation. This is not a live price feed.</p>
        <a href={selected.descriptor.rights.licenseUrl} target="_blank" rel="noreferrer">Source permission and attribution</a></details>
    </section>
    <div className="room-row starter-heading"><h2>Start with a question</h2><span className="room-muted">7 rooms · no account</span></div>
    <div className="starter-grid">{STARTER_ROOMS.map(starter => <button key={starter.id} className={'starter-card' + (selected.id === starter.id ? ' selected' : '')}
      data-starter={starter.id} aria-label={starter.id === 'eia' ? 'Open EIA room' : 'Open ' + starter.title + ' room'} disabled={busy}
      onPointerEnter={() => setSelected(starter)} onFocus={() => setSelected(starter)} onClick={() => open(starter)}>
      <span className="starter-category">{starter.category}<span aria-hidden="true">↗</span></span><strong>{starter.title}</strong>
      <Sparkline values={starter.id === 'eia' ? eiaPreview : starter.preview} color={starter.color} />
      <small>{starter.descriptor.unit} · {starter.descriptor.stepMs === 604800000 ? 'weekly' : 'daily'}</small>
    </button>)}</div>
  </>;
}
