import { useState } from 'preact/hooks';
import { localReuseProblem, observationStreams, type DataChoice } from '../../rooms/data-library';
import { STARTER_ROOMS } from '../../rooms/starters';
import type { RoomState, StreamDescriptor } from '../../rooms/types';

type Choice = { key: string; choice: DataChoice; descriptor: StreamDescriptor; origin: string; problem: string | null };

export function DataPicker({ room, rooms, keyId, busy, pick, csv }: {
  room: RoomState; rooms: RoomState[]; keyId: string; busy: boolean;
  pick: (choices: DataChoice[]) => void; csv: () => void;
}) {
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<'all' | 'captured' | 'local'>('all');
  const [selected, setSelected] = useState<Map<string, Choice>>(new Map());
  const existing = new Set(room.versions.map(version => version.payload.descriptor.id));
  const choices: Choice[] = [
    ...STARTER_ROOMS.map(starter => ({ key: 'starter:' + starter.id, choice: { kind: 'starter' as const, starter },
      descriptor: starter.descriptor, origin: 'Captured / ' + starter.category, problem: null })),
    ...rooms.filter(origin => origin.room.payload.id !== room.room.payload.id).flatMap(origin => observationStreams(origin).map(descriptor => ({
      key: origin.room.payload.id + ':' + descriptor.id,
      choice: { kind: 'local' as const, roomId: origin.room.payload.id, streamId: descriptor.id },
      descriptor, origin: 'Local / ' + origin.room.payload.title, problem: localReuseProblem(origin, descriptor, keyId),
    }))),
  ];
  const query = search.trim().toLocaleLowerCase();
  const visible = choices.filter(entry => (scope === 'all' || (scope === 'captured') === (entry.choice.kind === 'starter')) &&
    [entry.descriptor.name, entry.descriptor.unit, entry.origin, entry.descriptor.rights.attribution].join(' ').toLocaleLowerCase().includes(query));
  // After a partial import, exclude streams already committed to the room.
  const pending = [...selected.values()].filter(entry => !existing.has(entry.descriptor.id) &&
    choices.some(current => current.key === entry.key && !current.problem));
  return <form className="data-library" onSubmit={event => { event.preventDefault(); if (pending.length && !busy) pick(pending.map(entry => entry.choice)); }}>
    <fieldset disabled={busy}>
      <div className="library-search-row"><label>Search data<input type="search" value={search} placeholder="Name, source, or room"
        onInput={event => setSearch(event.currentTarget.value)} /></label>
        <label>Location<select value={scope} onChange={event => {
          const value = event.currentTarget.value;
          if (value === 'all' || value === 'captured' || value === 'local') setScope(value);
        }}><option value="all">All data</option><option value="captured">Captured</option><option value="local">On this device</option></select></label></div>
      <p className="room-muted">Captured data is a saved snapshot, not a live feed. Your forecast target stays unchanged.</p>
      <div className="library-list">{visible.map(entry => {
        const reason = existing.has(entry.descriptor.id) ? 'Already in room' : entry.problem;
        return <label className="library-choice" key={entry.key} data-disabled={!!reason}>
          <input type="checkbox" disabled={!!reason} checked={!reason && selected.get(entry.descriptor.id)?.key === entry.key}
            onChange={() => setSelected(previous => {
              const next = new Map(previous);
              if (next.get(entry.descriptor.id)?.key === entry.key) next.delete(entry.descriptor.id);
              else next.set(entry.descriptor.id, entry);
              return next;
            })} />
          <span><strong>{entry.descriptor.name}</strong><small>{entry.origin} / {entry.descriptor.unit}</small>
            <small>{reason ?? entry.descriptor.rights.attribution}</small></span>
        </label>;
      })}</div>
      {!visible.length && <p role="status" className="room-empty-note">No matching data. Try another search or import a CSV.</p>}
    </fieldset>
    <div className="room-dialog-actions"><button type="button" disabled={busy} onClick={csv}>Import CSV</button>
      <button type="submit" className="room-primary" disabled={busy || !pending.length}>Add selected{pending.length ? ' (' + pending.length + ')' : ''}</button></div>
    <details><summary>Sources and reuse</summary><p>Units, permissions and revisions are preserved. Local copies record a new acquisition time, not an earlier forecasting cutoff.</p>
      <a href="#explorer">Open Data Explorer</a><p>Explorer has a separate cache; its cached series are not included in this list.</p></details>
  </form>;
}
