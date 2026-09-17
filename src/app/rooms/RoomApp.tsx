import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getSigningIdentity } from '../../lib/signed-record';
import { RoomService, snapshot, utcNow } from '../../rooms/room';
import { IndexedRoomStore } from '../../rooms/store';
import { roomSource, refreshRoomSource } from '../../rooms/source-updates';
import { issueComparison } from '../../rooms/forecast';
import { prepareDopplerModel } from '../../rooms/model';
import { WorkerForecastExecutor } from '../../rooms/worker-executor';
import { csvDescriptor, parseSeriesCsv } from '../../rooms/csv';
import { allowed, currentPolicy } from '../../rooms/policy';
import { portableRoomAction } from '../../rooms/portable-client';
import { createRoomMesh } from '../../rooms/mesh-transport';
import { RoomPeers } from '../../rooms/peers';
import type { InputSnapshot, ModelId, RoomState } from '../../rooms/types';
import { ForecastChart } from './ForecastChart';
import { StarterRooms } from './StarterRooms';
import { DataPicker } from './DataPicker';
import { StreamComparison } from './StreamComparison';
import { addLibraryData, openComparisonRoom, type ComparisonRoom, type DataChoice } from '../../rooms/data-library';
import { openStarterRoom, type StarterRoom } from '../../rooms/starters';
import { RotatingFour, LoadingFour } from '../../components/RotatingFour';
import { RoomSharing, type RoomPeerSession } from './RoomSharing';
import { RoomJobs } from '../../rooms/jobs';
import { RoomReview } from './RoomReview';
import { RoomAutomation } from './RoomAutomation';
import { RoomExperiments } from './RoomExperiments';
import { RoomDialog } from './RoomDialog';
import './rooms.css';
import './room-journeys.css';

const MODELS: { id: ModelId; label: string }[] = [
  { id: 'last-value', label: 'Last value' }, { id: 'seasonal-naive', label: 'Seasonal naive' },
  { id: 'seasonal-regression', label: 'Seasonal regression' }, { id: 'chronos-bolt-tiny', label: 'Chronos-Bolt · Doppler' },
];
const selectedRoom = () => decodeURIComponent((location.hash.split('/')[1] ?? '').split('?')[0]);
const ROOM_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
type Panel = 'new' | 'data' | 'csv' | 'share' | 'join' | 'history' | 'settings' | 'automation' | 'review' | 'more' | null;

export function RoomApp() {
  const [loaded, setLoaded] = useState(false);
  const [service, setService] = useState<RoomService | null>(null);
  const [rooms, setRooms] = useState<RoomState[]>([]);
  const [roomQuery, setRoomQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState<'all' | 'mine' | 'others'>('all');
  const [roomSort, setRoomSort] = useState<'newest' | 'name'>('newest');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [input, setInput] = useState<InputSnapshot | null>(null);
  const [tab, setTab] = useState<'streams' | 'forecasts'>('streams');
  const [panel, setPanel] = useState<Panel>(null);
  const [shareConfirmed, setShareConfirmed] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [useModel, setUseModel] = useState(true);
  const [selection, setSelection] = useState<'all' | 'fixed' | 'rolling' | 'admitted' | 'analog'>('all');
  const [unit, setUnit] = useState('value');
  const [days, setDays] = useState('1');
  const [season, setSeason] = useState('7');
  const [horizon, setHorizon] = useState('1');
  const [license, setLicense] = useState('');
  const [shareData, setShareData] = useState(false);
  const [csvTarget, setCsvTarget] = useState('new');
  const [correctMetadata, setCorrectMetadata] = useState(false);
  const [peerSession, setPeerSession] = useState<RoomPeerSession | null>(null);
  const peerRef = useRef<RoomPeerSession | null>(null);
  const [, refreshPeers] = useState(0);
  const executor = useRef<WorkerForecastExecutor | null>(null);
  const abort = useRef<AbortController | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const importRoom = useRef<HTMLInputElement>(null);
  const roomLibrary = useMemo(() => rooms.map(state => {
    const streams = [...new Map(state.versions.map(version => [version.payload.descriptor.id, version.payload.descriptor])).values()];
    return { state, streams, createdLabel: ROOM_DATE.format(new Date(state.room.payload.createdAt)),
      search: [state.room.payload.title, state.room.payload.question, state.room.payload.id, ...streams.map(stream => stream.name)].join(' ').toLowerCase() };
  }), [rooms]);
  const visibleRooms = useMemo(() => {
    const query = roomQuery.trim().toLowerCase();
    return roomLibrary.filter(entry => entry.search.includes(query) && (roomFilter === 'all' ||
      (roomFilter === 'mine' ? entry.state.room.payload.owner === service?.identity.keyId : entry.state.room.payload.owner !== service?.identity.keyId)))
      .sort((left, right) => roomSort === 'name'
        ? left.state.room.payload.title.localeCompare(right.state.room.payload.title)
        : right.state.room.payload.createdAt.localeCompare(left.state.room.payload.createdAt));
  }, [roomLibrary, roomQuery, roomFilter, roomSort, service?.identity.keyId]);
  const ownedRoomCount = useMemo(() => rooms.filter(item => item.room.payload.owner === service?.identity.keyId).length,
    [rooms, service?.identity.keyId]);

  useEffect(() => {
    let disposed = false;
    getSigningIdentity().then(identity => {
      if (disposed) return;
      setService(new RoomService(new IndexedRoomStore(), identity));
      executor.current = new WorkerForecastExecutor();
    }).catch(e => setError(String(e)));
    return () => { disposed = true; abort.current?.abort(); executor.current?.close();
      peerRef.current?.jobs.close(); peerRef.current?.peers.close(); peerRef.current?.connection.close(); };
  }, []);

  useEffect(() => {
    if (!service) return;
    let stopped = false, generation = 0;
    const refresh = async () => {
      const currentGeneration = ++generation;
      const list = await service.store.list();
      const selected = list.find(r => r.room.payload.id === selectedRoom()) ?? null;
      let nextInput: InputSnapshot | null = null;
      if (selected?.versions.length) {
        try { nextInput = await snapshot(selected, service.store, selected.room.payload.target.streamId, utcNow()); }
        catch { /* A room without an eligible target history remains inspectable. */ }
      }
      if (stopped || currentGeneration !== generation) return;
      setRooms(list); setRoom(selected); setInput(nextInput); setLoaded(true);
    };
    const update = () => { refresh().catch(e => setError(String(e))); };
    const unsubscribe = service.subscribe(update);
    window.addEventListener('hashchange', update); update();
    return () => { stopped = true; unsubscribe(); window.removeEventListener('hashchange', update); };
  }, [service]);

  useEffect(() => {
    setTab('streams'); setPanel(null); setShareConfirmed(false);
    setUseModel(true); setSelection('all');
  }, [room?.room.payload.id]);

  async function action(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (abort.current) return;
    setError(''); setNotice(''); setBusy(label); abort.current = new AbortController();
    try { await work(abort.current.signal); }
    catch (e) { setError(String(e)); }
    finally { setBusy(''); abort.current = null; }
  }
  const open = (id: string) => {
    setTab('streams'); setPanel(null);
    location.hash = 'rooms/' + encodeURIComponent(id);
  };
  function chooseTab(next: typeof tab) {
    setTab(next); setPanel(null);
  }
  function beginCsv(destination: string) {
    const descriptor = room?.versions.filter(v => v.payload.descriptor.id === destination).at(-1)?.payload.descriptor;
    setCsvTarget(destination); setPanel('csv'); setCorrectMetadata(false);
    setSeason('7'); setHorizon('1');
    setUnit(descriptor?.unit ?? 'value');
    setDays(String((descriptor?.stepMs ?? 86400000) / 86400000));
    setLicense(descriptor?.rights.licenseUrl ?? ''); setShareData(descriptor?.rights.share ?? false);
  }
  function startPeers(): RoomPeerSession {
    if (!service) throw new Error('Room storage is not ready');
    if (!peerRef.current) {
      const connection = createRoomMesh({ discovery: false, identity: service.identity, changed: () => refreshPeers(n => n + 1) });
      const peers = new RoomPeers(service, connection.transport);
      peerRef.current = { connection, peers, jobs: new RoomJobs(service, connection.transport, peers) };
      setPeerSession(peerRef.current);
    }
    return peerRef.current;
  }
  async function newStarter(starter: StarterRoom) {
    if (!service) return;
    await action('Creating room from ' + starter.title, async signal => {
      const created = await openStarterRoom(service, starter, signal);
      setTab('streams'); open(created.room.payload.id);
    });
  }
  async function compare() {
    if (!service || !room || !executor.current) return;
    const runner = executor.current;
    await action('Preparing forecasts', async signal => {
      setTab('forecasts');
      const compared = await issueComparison(service, room.room.payload.id, runner,
        MODELS.filter(m => useModel || m.id !== 'chronos-bolt-tiny').map(m => m.id), { signal,
          ...(selection === 'all' ? {} : { selection: { mode: selection, window: 24, evaluation: 'prospective' as const } }),
          prepare: async model => {
            if (model === 'chronos-bolt-tiny') await prepareDopplerModel(service, room.room.payload.id, { signal,
              peers: peerRef.current ? (manifest, stop) => peerRef.current!.peers.fetchArtifact(room.room.payload.id, manifest, stop) : undefined,
              progress: (done, total) => setBusy('Preparing Doppler model · ' + Math.round(done / total * 100) + '%') });
            setBusy('Running ' + MODELS.find(m => m.id === model)!.label);
          } });
      if (compared.failures.length) throw new Error(compared.failures.map(f => f.model + ': ' + f.reason).join('\n'));
      setNotice('Forecasts saved.');
    });
  }
  async function newComparison(preset: ComparisonRoom) {
    if (!service) return;
    await action('Creating comparison room', async signal => {
      const created = await openComparisonRoom(service, preset, signal);
      open(created.room.payload.id);
    });
  }
  async function saveBundle() {
    if (!service || !room) return;
    await action('Exporting room', async signal => {
      const exported = await portableRoomAction({ kind: 'export', roomId: room.room.payload.id }, signal);
      if (!('blob' in exported)) throw new Error('Missing portable room file');
      const url = URL.createObjectURL(exported.blob);
      const link = document.createElement('a'); link.href = url; link.download = room.room.payload.id + '.d4da.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Export includes permitted data, model artifacts, forecasts and retained failures.');
    });
  }
  async function readCsv(file: File) {
    if (!service) return;
    await action('Importing stream', async () => {
      const rows = parseSeriesCsv(await file.text());
      const existing = room && csvTarget !== 'new' && csvTarget !== 'append'
        ? room.versions.filter(v => v.payload.descriptor.id === csvTarget).at(-1)?.payload.descriptor : undefined;
      const descriptor = existing ?? csvDescriptor(file.name, unit, Number(days) * 86400000, shareData, license);
      const destination = room && csvTarget !== 'new' ? room : await service.create({ title: file.name.replace(/\.csv$/i, ''),
        question: 'What happens next in ' + file.name + '?', target: { streamId: descriptor.id, unit,
          stepMs: descriptor.stepMs!, horizon: Number(horizon), season: Number(season), outcomeRule: 'first-published' } });
      const version = await service.publish(destination.room.payload.id, descriptor, rows, {
        sourceArtifact: new Uint8Array(await file.arrayBuffer()), correctReleaseMetadata: Boolean(existing) && correctMetadata });
      setNotice(version ? 'Stream version saved. Earlier forecasts keep their original inputs.' : 'The imported observations are unchanged.');
      setPanel(null); open(destination.room.payload.id);
    });
  }
  const latestResults = room ? MODELS.flatMap(model => {
    const runs = new Set(room.runs.filter(r => r.payload.model === model.id && r.payload.snapshot.streamId === room.room.payload.target.streamId &&
      !r.payload.conditioning).map(r => r.recordHash));
    const result = room.results.filter(r => runs.has(r.payload.runHash)).at(-1);
    const run = room.runs.find(run => run.recordHash === result?.payload.runHash);
    const head = room.versions.filter(version => version.payload.descriptor.id === room.room.payload.target.streamId).at(-1);
    return result ? [{ model, result, outdated: !!head && !run?.payload.dependencies.includes(head.recordHash) }] : [];
  }) : [];
  const targetDescriptor = room?.versions.filter(v => v.payload.descriptor.id === room.room.payload.target.streamId).at(-1)?.payload.descriptor;
  const targetName = targetDescriptor?.name ?? room?.room.payload.title ?? 'Target series';
  const canContribute = Boolean(room && service && allowed(room, service.identity.keyId, 'contribute'));
  const csvCreatesRoom = !room || csvTarget === 'new';
  const csvExisting = !csvCreatesRoom && csvTarget !== 'append'
    ? room.versions.filter(v => v.payload.descriptor.id === csvTarget).at(-1)?.payload.descriptor : undefined;
  const csvForm = panel === 'csv' && <form className="room-csv" onSubmit={e => { e.preventDefault(); upload.current?.click(); }}>
    <fieldset disabled={!!busy}>
    <p>CSV columns: <code>date,value</code>, optionally <code>source_release</code>. Missing values remain explicit.</p>
    {room && <label>Use this file to<select aria-label="Destination" value={csvTarget} onChange={e => beginCsv(e.currentTarget.value)}>
      <option value="new">Start a new room with this as its forecast target</option>
      <option value="append">Add another series to this comparison</option>
      {[...new Map(room.versions.map(v => [v.payload.descriptor.id, v.payload.descriptor])).values()].filter(d => d.kind === 'observation').map(d =>
        <option value={d.id} key={d.id}>Update existing: {d.name}</option>)}
    </select></label>}
    <p className="room-muted">{csvCreatesRoom ? 'This series becomes the new room\'s forecast target.'
      : csvExisting ? 'This saves a new version. Earlier forecasts retain their original inputs.'
      : 'This adds a line to the history comparison. Forecasts still predict ' + targetName + '.'}</p>
    {csvExisting ? <p>Using saved units ({csvExisting.unit}), cadence and sharing permissions for this series.</p> : <>
      <label>Units<input required value={unit} onInput={e => setUnit(e.currentTarget.value)} /></label>
      <label>Days between observations<input type="number" required min="0.00001" step="any" value={days} onInput={e => setDays(e.currentTarget.value)} /></label>
      <label>License or permission reference<input required placeholder="License URL or your permission statement" value={license} onInput={e => setLicense(e.currentTarget.value)} /></label>
      <label><input type="checkbox" checked={shareData} onChange={e => setShareData(e.currentTarget.checked)} /> I may redistribute these data</label>
    </>}
    {csvCreatesRoom && <fieldset className="room-csv-forecast"><legend>Forecast setup for the new room</legend>
      <label>Season length (observations)<input type="number" required min="1" max="2048" value={season} onInput={e => setSeason(e.currentTarget.value)} /></label>
      <label>Forecast horizon (observations)<input type="number" required min="1" max="64" value={horizon} onInput={e => setHorizon(e.currentTarget.value)} /></label>
    </fieldset>}
    {csvExisting && <details><summary>Release metadata correction</summary>
      <label><input type="checkbox" checked={correctMetadata} onChange={e => setCorrectMetadata(e.currentTarget.checked)} /> Correct release metadata even when values are unchanged</label>
    </details>}
    </fieldset><button type="submit" className="room-primary" disabled={!!busy || !service || (!csvCreatesRoom && !canContribute)}>Choose CSV and import</button>
  </form>;

  const feedback = <>
    {busy && <div role="status" className="room-status"><span>{busy}</span><button onClick={() => abort.current?.abort()}>Cancel</button></div>}
    {error && <div role="alert" className="room-error">{error}</div>}
    {notice && <div role="status" className="room-notice">{notice}<button className="room-quiet" aria-label="Dismiss notice" onClick={() => setNotice('')}>Dismiss</button></div>}
  </>;
  const panelTitles: Record<Exclude<Panel, null>, string> = {
    new: 'Start a new room', data: 'Add data', csv: csvCreatesRoom ? 'New room from CSV' : csvExisting ? 'Update ' + csvExisting.name : 'Add CSV data',
    share: 'Share room', join: 'Join a room', history: 'Sources and history', settings: 'Forecast settings',
    automation: 'Automation and experiments', review: 'Forecast records', more: 'Room options',
  };
  const isPublic = !!room && currentPolicy(room).payload.visibility === 'public';
  const closePanel = () => setPanel(null);
  const plainPanel = panel !== null && panel !== 'share' && panel !== 'join' && panel !== 'automation';

  return <main className="room-app">
    <header className="room-header">
      <a href="#rooms" className="room-brand" aria-label="D4DA rooms" onClick={event => { if (busy) event.preventDefault(); }}>
        <span aria-hidden="true">d<RotatingFour size={0.85} />da</span></a>
      <a href="#rooms" className="room-home-link" onClick={event => { if (busy) event.preventDefault(); }}>Your rooms</a>
      <span className="room-local">Saved in this browser</span>
      <a className="room-explorer-link" href="#explorer" onClick={event => { if (busy) event.preventDefault(); }}>Data Explorer</a>
    </header>
    <div className="room-layout room-layout-empty"><section className="room-workspace">
      {panel === null && feedback}
      {!loaded ? <div role="status"><LoadingFour label="Opening your rooms" /></div> : !room ? <>
        <div className="room-titlebar room-library-titlebar"><div><span className="room-eyebrow">Workspace</span>
          <h1>Your rooms <span className="room-saved-count">{rooms.length}</span></h1>
          <p className="room-muted">Your saved work, ready to reopen. Start something separate from a template or CSV.</p></div>
          <button className="room-primary room-new-button" disabled={!!busy || !service} onClick={() => setPanel('new')}>
            <span aria-hidden="true">+</span> Start a new room</button></div>
        {rooms.length > 0 ? <>
          <div className="room-library-tools">
            <label className="room-search-field"><span className="room-sr-only">Search saved rooms</span>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
              <input type="search" placeholder="Search your rooms or data..." value={roomQuery} onInput={event => setRoomQuery(event.currentTarget.value)} />
            </label>
            <label className="room-library-sort"><span className="room-sr-only">Sort saved rooms</span>
              <select value={roomSort} onChange={event => setRoomSort(event.currentTarget.value === 'name' ? 'name' : 'newest')}>
                <option value="newest">Newest first</option><option value="name">Name A to Z</option>
              </select></label>
          </div>
          <div className="room-library-filterbar"><div className="room-segmented" role="group" aria-label="Filter saved rooms">
            <button aria-pressed={roomFilter === 'all'} onClick={() => setRoomFilter('all')}>All rooms <span>{rooms.length}</span></button>
            <button aria-pressed={roomFilter === 'mine'} onClick={() => setRoomFilter('mine')}>Created by you <span>{ownedRoomCount}</span></button>
            <button aria-pressed={roomFilter === 'others'} onClick={() => setRoomFilter('others')}>From others <span>{rooms.length - ownedRoomCount}</span></button>
          </div><span role="status" className="room-library-count">{visibleRooms.length} {visibleRooms.length === 1 ? 'room' : 'rooms'}</span></div>
          {visibleRooms.length ? <div className="saved-room-list room-library-list" aria-label="Your saved rooms">{visibleRooms.map(({ state: item, streams, createdLabel }) =>
            <button className="room-library-row" key={item.room.payload.id} disabled={!!busy} onClick={() => open(item.room.payload.id)}
              title={item.room.payload.question} aria-label={'Open ' + item.room.payload.title + ', room ' + item.room.payload.id.slice(0, 8)}>
              <span className="room-library-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 4v16h16M7 14l4-5 4 3 5-7" /></svg></span>
              <span className="room-library-info"><strong>{item.room.payload.title}</strong>
                <small className="room-library-series">{streams.length ? streams.slice(0, 3).map(stream => stream.name).join(' / ') : 'No data added yet'}{streams.length > 3 ? ' / +' + (streams.length - 3) + ' more' : ''}</small>
                <small className="room-saved-identity">{item.room.payload.owner === service?.identity.keyId ? 'Created by you' : 'From another owner'}
                  {' / '}<time dateTime={item.room.payload.createdAt}>{createdLabel}</time>
                  {' / '}<code title={item.room.payload.id}>{item.room.payload.id.slice(0, 8)}</code></small></span>
              <span className="saved-room-meta"><strong>{item.results.length}</strong> {item.results.length === 1 ? 'forecast' : 'forecasts'}<small>{streams.length} series</small></span>
              <span className="room-saved-open">Open <span aria-hidden="true">&rarr;</span></span>
            </button>)}</div> : <div className="room-library-no-results"><strong>No rooms match this search</strong>
              <p>Your saved rooms are unchanged.</p><button className="room-quiet" onClick={() => { setRoomQuery(''); setRoomFilter('all'); }}>Reset filters</button></div>}
        </> : <section className="room-saved-empty" aria-label="No saved rooms">
            <h2>No rooms saved here yet</h2>
            <p>Choose Start a new room to browse comparison and single-series templates, or bring a CSV. A room only appears here after you create, join, or import it.</p>
          </section>}
        <section className="room-home-secondary" aria-label="Open an existing room">
          <span className="room-muted">Have an existing room?</span>
          <button className="room-quiet" disabled={!!busy || !service} onClick={() => setPanel('join')}>Join with invitation</button>
          <button className="room-quiet" disabled={!!busy || !service} onClick={() => importRoom.current?.click()}>Import room file</button>
        </section>
      </> : <>
        <div className="room-titlebar"><div><h1>{room.room.payload.title}</h1><p className="room-question">{room.room.payload.question}</p></div>
          <div className="room-title-actions"><button className="room-quiet" disabled={!!busy} onClick={() => setPanel('share')}>Share</button>
            <button className="room-quiet" disabled={!!busy} onClick={() => setPanel('more')} aria-label="More room options">More</button></div></div>
        <div className="room-viewbar"><nav className="room-tabs" aria-label="Room views">
          <button aria-pressed={tab === 'streams'} disabled={!!busy} onClick={() => chooseTab('streams')}>History</button>
          <button aria-pressed={tab === 'forecasts'} disabled={!!busy} onClick={() => chooseTab('forecasts')}>Forecasts</button>
        </nav>
          {tab === 'streams'
            ? <button className="room-primary" disabled={!!busy || !canContribute} onClick={() => setPanel('data')}>Add data</button>
            : <button className="room-primary" disabled={!!busy || !input || !canContribute} onClick={compare}>Run forecast</button>}
        </div>
        {!canContribute && <p className="room-muted">Read-only room. Fork it from More to make your own changes.</p>}
        {tab === 'streams' && service && <StreamComparison key={room.room.payload.id} room={room} service={service} />}
        {tab === 'forecasts' && <section className="room-forecast-workspace" aria-label="Forecast comparison">
          <div className="room-forecast-config"><span>Target <strong>{targetName}</strong></span>
            <span>Next <strong>{room.room.payload.target.horizon} {room.room.payload.target.horizon === 1 ? 'observation' : 'observations'}</strong></span>
            <button className="room-quiet" disabled={!!busy} onClick={() => setPanel('settings')}>{useModel ? '3 baselines + Chronos-Bolt' : '3 baselines'} / Settings</button></div>
          {selection !== 'all' && <p className="room-muted">Model selection: {selection}. Open Settings to change the selection rule.</p>}
          <p className="room-chart-note">Target history only; other series are context. Chronos-Bolt{useModel ? ': 37 MB first download.' : ' is off.'}</p>
          {latestResults.some(result => result.outdated) && <p className="room-forecast-stale">New target data is available. Run again to update the comparison.</p>}
          {!input && <p role="status" className="room-empty-note">No eligible target history. Add or update its data in History before running a forecast.</p>}
          {latestResults.length
            ? <ForecastChart input={input} results={latestResults.map(r => ({ ...r.result.payload, label: r.model.label }))} unit={room.room.payload.target.unit} />
            : input && <div className="room-forecast-empty"><strong>Ready to forecast {targetName}</strong><p>Choose Run forecast to compare the models.</p></div>}
          {latestResults.length > 0 && <>
            <p className="room-chart-note">10-90% intervals are estimates, not guarantees.</p>
            <div className="room-table-wrap"><table><caption className="room-sr-only">Latest saved forecast from each model</caption><thead><tr><th>Model</th><th>Next period</th><th>Median</th><th>10-90% interval</th></tr></thead><tbody>
              {latestResults.map(({ model, result, outdated }) => <tr key={result.recordHash}><td>{model.label}{outdated && <small className="room-stale-label">Earlier inputs</small>}</td>
                <td>{result.payload.output.timestamps[0].slice(0, 10)}</td><td>{result.payload.output.point[0].toFixed(2)}</td>
                <td>{result.payload.output.quantiles[0][0].toFixed(2)} to {result.payload.output.quantiles[0].at(-1)!.toFixed(2)}</td></tr>)}
            </tbody></table></div>
          </>}
        </section>}
        <footer className="room-workspace-footer"><button className="room-quiet" onClick={() => setPanel('history')}>Sources and history</button>
          {tab === 'forecasts' && <button className="room-quiet" onClick={() => setPanel('review')}>Runs and reviews{room.failures.length ? ' / ' + room.failures.length + ' failures' : ''}</button>}
          <span className="room-muted">{isPublic ? 'Public sharing permitted' : 'Local room'}</span></footer>
      </>}

      <RoomDialog open={plainPanel} title={panel ? panelTitles[panel] : 'Room options'} close={closePanel}
        className={panel === 'new' ? 'room-dialog-templates' : ''}>
        {feedback}
        {panel === 'new' && <>
          <div className="room-template-intro"><p>Choose the question you want to explore. Each template creates a separate room.</p>
            <button className="room-outline" disabled={!!busy || !service} onClick={() => beginCsv('new')}>Use your own CSV <span aria-hidden="true">&rarr;</span></button></div>
          <StarterRooms mode="all" rooms={rooms} resume={open} open={starter => { void newStarter(starter); }}
            compare={preset => { void newComparison(preset); }} busy={!service || !!busy} />
        </>}
        {panel === 'csv' && csvForm}
        {panel === 'data' && room && service && <DataPicker key={room.room.payload.id} room={room} rooms={rooms} keyId={service.identity.keyId} busy={!!busy}
          csv={() => beginCsv('append')} pick={choices => { void action('Adding data', async signal => {
            for (const choice of choices) {
              signal.throwIfAborted();
              await addLibraryData(service, room.room.payload.id, choice, signal);
            }
            setPanel(null); setNotice('Data added. Forecast target: ' + targetName + '.');
          }); }} />}
        {panel === 'settings' && room && <fieldset disabled={!!busy}>
          <p>All selected models receive the same frozen target history.</p>
          <label className="room-model-toggle"><input type="checkbox" checked={useModel} onChange={event => setUseModel(event.currentTarget.checked)} />
            Include Chronos-Bolt / 37 MB first download</label>
          <p className="room-muted">Three baselines are always included. Chronos-Bolt runs locally through Doppler.</p>
          <label>Model choice<select aria-label="Model choice" value={selection} onChange={event => {
            const value = event.currentTarget.value;
            if (value === 'all' || value === 'fixed' || value === 'rolling' || value === 'admitted' || value === 'analog') setSelection(value);
          }}><option value="all">Compare every selected model</option><option value="fixed">Pinned first model / no history</option>
            <option value="rolling">Lowest recent error</option><option value="admitted">Lowest reviewed error</option>
            <option value="analog">Similar reviewed cases</option></select></label>
          {selection !== 'all' && <p className="room-muted">Uses up to 24 paired prospective outcomes, with at least four required. Otherwise it uses the first selected model. Each decision retains its evidence and reason.</p>}
        </fieldset>}
        {panel === 'history' && room && <>
          <p>Target: <strong>{targetName}</strong> / {input?.values.length ?? 0} eligible observations / {room.room.payload.target.unit}.</p>
          <div className="room-dialog-actions">
            {roomSource(room) && <button disabled={!!busy || !canContribute} onClick={() => action('Checking target data', async signal => {
              const version = await refreshRoomSource(service!, room.room.payload.id, signal);
              setNotice(version ? 'New target observations saved. Run a new forecast to use them.' : 'No changed observations in this release.');
            })}>Check source for updates</button>}
            <button disabled={!!busy || !canContribute || !targetDescriptor} onClick={() => beginCsv(room.room.payload.target.streamId)}>Update from CSV</button>
          </div>
          <p className="room-muted">Earlier forecasts retain their exact inputs. Historical release instants may be unknown.</p>
          {room.versions.map(version => <details key={version.recordHash}><summary>{version.payload.descriptor.name} / version {version.payload.sequence}</summary>
            <p>{version.payload.publishedAt}<br />{version.payload.sourceReleaseLabel}</p>
            <p>{version.payload.descriptor.unit} / {version.payload.descriptor.calendar}</p>
            <p><a href={version.payload.descriptor.rights.sourceUrl} target="_blank" rel="noreferrer">{version.payload.descriptor.rights.attribution}</a>
              {' / '}<a href={version.payload.descriptor.rights.licenseUrl} target="_blank" rel="noreferrer">Permission</a></p><code>{version.recordHash}</code></details>)}
        </>}
        {panel === 'review' && room && service && <>
          <details open><summary>Runs and failures ({room.runs.length} / {room.failures.length})</summary>
            {room.runs.map(run => <p key={run.recordHash}>{run.payload.model} / cutoff {run.payload.snapshot.cutoff}
              {run.payload.selection && <> / {run.payload.selection.policy.mode} / {run.payload.selection.cases.length} paired outcomes / {run.payload.selection.reason}</>}
              <br /><code>{run.recordHash}</code></p>)}
            {room.failures.map((failure, index) => <p className="room-error" key={index}>{failure.at} / {failure.reason}</p>)}
            {!room.runs.length && <p className="room-muted">No saved runs yet.</p>}
          </details>
          <details><summary>Execution details</summary>{latestResults.map(({ model, result }) => <p key={result.recordHash}>{model.label} / {result.payload.execution} / {Math.round(result.payload.costs.durationMs)} ms<br /><code>{result.recordHash}</code></p>)}</details>
          <RoomReview room={room} service={service} action={action} busy={!!busy} />
        </>}
        {panel === 'more' && room && <div className="room-option-list">
          <button disabled={!!busy} onClick={() => { setPanel(null); void saveBundle(); }}>Export room<span>Download permitted data, forecasts, and history.</span></button>
          <button disabled={!!busy} onClick={() => action('Forking room', async signal => {
            const fork = await portableRoomAction({ kind: 'fork', roomId: room.room.payload.id }, signal);
            if ('roomId' in fork) open(fork.roomId);
          })}>Fork room<span>Continue in a separate investigation.</span></button>
          <button disabled={!!busy} onClick={() => setPanel('automation')}>Automation and experiments<span>Source updates, forecast streams, and scenarios.</span></button>
          <button onClick={() => setPanel('review')}>Runs and reviews<span>Retained results, failures, and observed outcomes.</span></button>
        </div>}
      </RoomDialog>

      {room && service && executor.current && <RoomDialog open={panel === 'automation'} title="Automation and experiments" close={closePanel}>
        {feedback}
        <RoomAutomation key={room.room.recordHash} room={room} service={service} executor={executor.current}
          models={MODELS.filter(model => useModel || model.id !== 'chronos-bolt-tiny').map(model => model.id)} peers={peerSession?.peers} />
        <RoomExperiments key={'experiments:' + room.room.recordHash} room={room} service={service} executor={executor.current} action={action} busy={!!busy} />
      </RoomDialog>}

      {service && <RoomDialog open={panel === 'share' || panel === 'join'} title={room ? 'Share room' : 'Join a room'} close={closePanel}>
        {feedback}
        {room && <details className="room-sharing-permission" open={!isPublic}><summary>{isPublic ? 'Public sharing is permitted' : 'Sharing is off'}</summary>
          <p>Only redistributable data and models may be served. Sharing is optional; keep this tab open to serve an invitation.</p>
          {!isPublic && <label className="room-model-toggle"><input type="checkbox" disabled={!!busy || room.room.payload.owner !== service.identity.keyId}
            checked={shareConfirmed} onChange={event => setShareConfirmed(event.currentTarget.checked)} /> I permit public sharing of eligible room data.</label>}
          <button disabled={!!busy || room.room.payload.owner !== service.identity.keyId || (!isPublic && !shareConfirmed)}
            onClick={() => action('Updating sharing permission', async () => {
              const policy = currentPolicy(room).payload; const enable = policy.visibility === 'local';
              await service.setPolicy(room.room.payload.id, { visibility: enable ? 'public' : 'local', publicRead: enable,
                publicServe: enable, allowJobs: false, members: policy.members });
              if (!enable) peerRef.current?.peers.disable(room.room.payload.id);
              setShareConfirmed(false);
              setNotice(enable ? 'Public sharing permission saved.' : 'Future public sharing disabled on this device.');
            })}>{isPublic ? 'Stop public sharing' : 'Enable public sharing'}</button>
          {room.room.payload.owner !== service.identity.keyId && <p className="room-muted">Only the room owner can change sharing permission.</p>}
        </details>}
        <RoomSharing key="room-sharing" room={room} service={service} session={peerSession} start={startPeers} action={action}
          busy={!!busy} visible={panel === 'share' || panel === 'join'} />
      </RoomDialog>}

      <input hidden type="file" ref={upload} accept=".csv,text/csv" onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void readCsv(file); }} />
      <input hidden type="file" ref={importRoom} accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (!file || !service) return;
        void action('Importing room', async signal => {
          const imported = await portableRoomAction({ kind: 'import', file }, signal); if ('roomId' in imported) open(imported.roomId);
        });
      }} />
    </section></div>
  </main>;
}
