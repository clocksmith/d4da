import { useState } from 'preact/hooks';
import { localReuseProblem, observationStreams, type DataChoice } from '../../rooms/data-library';
import { STARTER_ROOMS } from '../../rooms/starters';
import type { RoomState } from '../../rooms/types';

export function DataPicker({ room, rooms, keyId, busy, pick, csv, close }: {
  room: RoomState; rooms: RoomState[]; keyId: string; busy: boolean;
  pick: (choice: DataChoice) => void; csv: () => void; close: () => void;
}) {
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<'all' | 'captured' | 'local'>('all');
  const query = search.trim().toLocaleLowerCase();
  const existing = new Set(room.versions.map(version => version.payload.descriptor.id));
  const matches = (...parts: string[]) => parts.join(' ').toLocaleLowerCase().includes(query);
  const captured = scope === 'local' ? [] : STARTER_ROOMS.filter(entry => matches(entry.title, entry.category, entry.descriptor.unit, entry.descriptor.rights.attribution));
  const local = scope === 'captured' ? [] : rooms.filter(origin => origin.room.payload.id !== room.room.payload.id)
    .flatMap(origin => observationStreams(origin).map(descriptor => ({ origin, descriptor })))
    .filter(({ origin, descriptor }) => matches(descriptor.name, descriptor.unit, origin.room.payload.title, descriptor.rights.attribution));
  return <section className="room-card data-library" aria-label="Add existing data">
    <div className="comparison-heading"><div><p className="room-eyebrow">DATA LIBRARY</p><h2>Add data, not another upload</h2></div>
      <button onClick={close}>Close library</button></div>
    <p>Keep the source's units, cadence, permissions, and release metadata. Adding data does not start a forecast or share it with peers.</p>
    <label className="library-search">Search data<input type="search" value={search} placeholder="Oil, temperature, page views, a room name..."
      onInput={event => setSearch(event.currentTarget.value)} /></label>
    <div className="library-filters" aria-label="Data location">
      <button aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All available</button>
      <button aria-pressed={scope === 'captured'} onClick={() => setScope('captured')}>Captured starters</button>
      <button aria-pressed={scope === 'local'} onClick={() => setScope('local')}>On this device</button>
    </div>
    {captured.length > 0 && <><h3>Captured history</h3><p>Bundled snapshots, not live feeds. No API key required.</p>
      <div className="library-grid">{captured.map(starter => <article className="library-item" key={'starter:' + starter.id}>
        <span className="room-eyebrow">{starter.category} / {starter.descriptor.unit}</span><h4>{starter.title}</h4>
        <p>{starter.description}</p><small>{starter.descriptor.rights.attribution}</small>
        <button disabled={busy || existing.has(starter.descriptor.id)} onClick={() => pick({ kind: 'starter', starter })}>
          {existing.has(starter.descriptor.id) ? 'Already in this room' : 'Add captured history'}</button>
      </article>)}</div></>}
    {local.length > 0 && <><h3>Streams already on this device</h3><p>Copies retain available revisions. This room records a new acquisition time; it does not inherit an earlier forecasting cutoff.</p>
      <div className="library-grid">{local.map(({ origin, descriptor }) => {
        const problem = localReuseProblem(origin, descriptor, keyId);
        return <article className="library-item" key={origin.room.payload.id + ':' + descriptor.id}>
          <span className="room-eyebrow">LOCAL / {descriptor.unit}</span><h4>{descriptor.name}</h4>
          <p>From {origin.room.payload.title}</p><small>{descriptor.rights.attribution}</small>
          {problem && <p role="note">{problem}</p>}
          <button disabled={busy || !!problem || existing.has(descriptor.id)} onClick={() => pick({ kind: 'local', roomId: origin.room.payload.id, streamId: descriptor.id })}>
            {existing.has(descriptor.id) ? 'Already in this room' : 'Reuse local stream'}</button>
        </article>;
      })}</div></>}
    {!captured.length && !local.length && <p role="status">No matching streams. Try a source name or import a CSV.</p>}
    <div className="library-footer"><button disabled={busy} onClick={csv}>Import or update CSV</button>
      <a href="#explorer">Browse the wider source catalog</a></div>
    <p className="library-note">Explorer has a separate cache. Its cached series are not yet included here; catalog listings alone do not establish available data or reuse permission.</p>
  </section>;
}
