import { useMemo, useState } from 'preact/hooks';
import { COMPARISON_ROOMS, type ComparisonRoom } from '../../rooms/data-library';
import { STARTER_ROOMS, type StarterRoom } from '../../rooms/starters';
import type { RoomState } from '../../rooms/types';

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const points = useMemo(() => {
    if (values.length < 2) return '';
    const min = Math.min(...values), span = Math.max(...values) - min || 1;
    return values.map((value, i) => (i / (values.length - 1) * 240).toFixed(2) + ',' + (54 - (value - min) / span * 46).toFixed(2)).join(' ');
  }, [values]);
  if (!points) return <div className="starter-spark" />;
  return <svg className="starter-spark" viewBox="0 0 240 60" preserveAspectRatio="none" aria-hidden="true">
    <polyline points={points} fill="none" stroke={color} stroke-width="1.5" vector-effect="non-scaling-stroke" />
  </svg>;
}

type TemplateKind = 'all' | 'comparisons' | 'series';
type RoomTemplate = {
  id: string; title: string; category: string;
  question: string; description: string; streams: StarterRoom[]; target: StarterRoom;
} & ({ kind: 'comparisons'; preset: ComparisonRoom } | { kind: 'series'; starter: StarterRoom });

const ROOM_TEMPLATES: RoomTemplate[] = [
  ...COMPARISON_ROOMS.map(preset => {
    const streams = preset.streams.map(id => STARTER_ROOMS.find(starter => starter.id === id)!);
    return { ...preset, id: 'comparison:' + preset.id, kind: 'comparisons' as const, preset, streams,
      target: streams.find(starter => starter.id === preset.target)! };
  }),
  ...STARTER_ROOMS.map(starter => ({ ...starter, id: 'series:' + starter.id, kind: 'series' as const,
    starter, streams: [starter], target: starter })),
];
const TEMPLATE_SEARCH = new Map(ROOM_TEMPLATES.map(template => [template.id,
  [template.title, template.category, template.question, template.description,
    ...template.streams.map(stream => stream.title)].join(' ').toLowerCase()]));
const EMPTY_ROOMS: RoomState[] = [];
const ROOM_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

// Match stream identities, not titles or presumed equality of captured bytes.
// A saved room can contain additional series or newer versions of the same data.
function indexTemplateRooms(rooms: RoomState[]): Map<string, RoomState[]> {
  const indexed = rooms.map(room => ({ room, streams: new Set(room.versions
    .filter(version => version.payload.descriptor.kind === 'observation')
    .map(version => version.payload.descriptor.id)) }))
    .sort((left, right) => right.room.room.payload.createdAt.localeCompare(left.room.room.payload.createdAt));
  return new Map(ROOM_TEMPLATES.map(template => [template.id,
    indexed.filter(entry => entry.room.room.payload.target.streamId === template.target.descriptor.id &&
      template.streams.every(stream => entry.streams.has(stream.descriptor.id))).map(entry => entry.room)]));
}

export function StarterRooms({ open, compare, busy, mode = 'all', rooms = EMPTY_ROOMS, resume }: {
  open: (starter: StarterRoom) => void; compare: (preset: ComparisonRoom) => void; busy: boolean;
  mode?: TemplateKind; rooms?: RoomState[]; resume?: (id: string) => void;
}) {
  const [kind, setKind] = useState<TemplateKind>('comparisons');
  const [query, setQuery] = useState('');
  const matchesByTemplate = useMemo(() => indexTemplateRooms(rooms), [rooms]);
  const activeKind = mode === 'all' ? kind : mode;
  const search = query.trim().toLowerCase();
  const visible = useMemo(() => ROOM_TEMPLATES.filter(template =>
    (activeKind === 'all' || template.kind === activeKind) && TEMPLATE_SEARCH.get(template.id)!.includes(search)), [activeKind, search]);

  return <section className="room-template-picker" aria-label="New room templates">
    <div className="room-template-toolbar">
      <label className="room-search-field"><span className="room-sr-only">Find a starting point</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
        <input type="search" value={query} placeholder="Search oil, weather, rates, AI..."
          onInput={event => setQuery(event.currentTarget.value)} />
      </label>
      {mode === 'all' && <div className="room-segmented" role="group" aria-label="Template type">
        <button type="button" aria-pressed={kind === 'comparisons'} onClick={() => setKind('comparisons')}>Comparisons <span>{COMPARISON_ROOMS.length}</span></button>
        <button type="button" aria-pressed={kind === 'series'} onClick={() => setKind('series')}>Single series <span>{STARTER_ROOMS.length}</span></button>
        <button type="button" aria-pressed={kind === 'all'} onClick={() => setKind('all')}>All <span>{ROOM_TEMPLATES.length}</span></button>
      </div>}
    </div>
    <p className="room-template-caption">{STARTER_ROOMS.length} captured datasets, arranged into different starting points. No live rooms or new releases.</p>
    {!visible.length && <div role="status" className="room-library-no-results"><strong>No matching templates</strong>
      <p>Try another topic, view all templates, or start from a CSV.</p>
      <button type="button" className="room-quiet" onClick={() => { setQuery(''); setKind('all'); }}>Reset search</button>
    </div>}
    {(['comparisons', 'series'] as const).map(group => {
      const entries = visible.filter(template => template.kind === group);
      if (!entries.length) return null;
      return <section key={group} className="room-template-group" aria-label={group === 'comparisons' ? 'Comparison templates' : 'Single-series templates'}>
        <div className="room-section-heading"><h3>{group === 'comparisons' ? 'Compare several series' : 'Start with one series'}</h3>
          <span>{entries.length} {entries.length === 1 ? 'template' : 'templates'}</span></div>
        <div className="room-template-grid">{entries.map(template => {
          const matches = resume ? matchesByTemplate.get(template.id) ?? EMPTY_ROOMS : EMPTY_ROOMS;
          const target = template.target;
          return <article className="room-template-card" key={template.id} data-template={template.id} style={{ '--template-color': target.color }}>
            <div className="room-template-eyebrow"><span className="starter-category">{template.category}</span>
              <span className="room-template-badge">{template.streams.length} series</span></div>
            <h4>{template.title}</h4>
            <p className="room-template-question">{template.question}</p>
            <div className="room-template-target">
              <Sparkline values={target.preview} color={target.color} />
              <small><span className="room-template-target-dot" aria-hidden="true" /> Forecast target: {target.title}</small>
            </div>
            <span className="preset-streams">{template.streams.map(stream => <span key={stream.id} style={{ borderColor: stream.color }}>{stream.title}</span>)}</span>
            <details className="room-template-setup"><summary>Data and forecast setup</summary>
              <p>{template.description}</p>
              <p>{target.descriptor.unit} / {target.descriptor.stepMs === 604800000 ? 'weekly' : 'daily'} / next {target.horizon} {target.horizon === 1 ? 'observation' : 'observations'}</p>
              {target.first && target.last && <p>Captured target history: <time dateTime={target.first}>{target.first}</time> to <time dateTime={target.last}>{target.last}</time></p>}
              <p>Forecasts predict the target series. Other series provide comparison context.</p>
            </details>
            <div className="room-template-actions">
              {matches.length === 1 && <div className="room-template-resume">
                <small title={matches[0].room.payload.title}>Saved: {matches[0].room.payload.title}</small>
                <button type="button" className="room-primary" disabled={busy} onClick={() => resume?.(matches[0].room.payload.id)}
                  aria-label={'Open saved room ' + matches[0].room.payload.title}>Open saved room <span aria-hidden="true">&rarr;</span></button>
              </div>}
              {matches.length > 1 && <details className="room-template-matches">
                <summary>Choose a saved room <span>{matches.length}</span></summary>
                <p>Same series and forecast target. Data versions and other room contents may differ.</p>
                {matches.map(match => <button type="button" key={match.room.payload.id} disabled={busy}
                  onClick={() => resume?.(match.room.payload.id)}>
                  <strong>{match.room.payload.title}</strong>
                  <small>Created {ROOM_DATE.format(new Date(match.room.payload.createdAt))} / {match.room.payload.id.slice(0, 8)}</small>
                </button>)}
              </details>}
              {matches.length === 1 && <small className="room-template-match-note">Same series and target; saved data may differ.</small>}
              <button type="button" className={matches.length ? 'room-quiet room-template-create' : 'room-primary'} disabled={busy}
                data-starter={template.kind === 'series' ? target.id : undefined}
                aria-label={(matches.length ? 'Create another room from ' : 'Create a room from ') + template.title}
                onClick={() => template.kind === 'comparisons' ? compare(template.preset) : open(template.starter)}>
                {matches.length ? 'Create another room' : 'Create room'} <span aria-hidden="true">+</span></button>
            </div>
          </article>;
        })}</div>
      </section>;
    })}
  </section>;
}
