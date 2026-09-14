import { useEffect, useRef, useState } from 'preact/hooks';
import { Fragment } from 'preact';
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
import './rooms.css';
import './room-journeys.css';

const MODELS: { id: ModelId; label: string }[] = [
  { id: 'last-value', label: 'Last value' }, { id: 'seasonal-naive', label: 'Seasonal naive' },
  { id: 'seasonal-regression', label: 'Seasonal regression' }, { id: 'chronos-bolt-tiny', label: 'Chronos-Bolt · Doppler' },
];
const selectedRoom = () => decodeURIComponent((location.hash.split('/')[1] ?? '').split('?')[0]);

export function RoomApp() {
  const [loaded, setLoaded] = useState(false);
  const [service, setService] = useState<RoomService | null>(null);
  const [rooms, setRooms] = useState<RoomState[]>([]);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [input, setInput] = useState<InputSnapshot | null>(null);
  const [tab, setTab] = useState<'streams' | 'forecasts' | 'share'>('streams');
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
  const [csvOpen, setCsvOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [csvTarget, setCsvTarget] = useState('new');
  const [correctMetadata, setCorrectMetadata] = useState(false);
  const [peerSession, setPeerSession] = useState<RoomPeerSession | null>(null);
  const peerRef = useRef<RoomPeerSession | null>(null);
  const [, refreshPeers] = useState(0);
  const executor = useRef<WorkerForecastExecutor | null>(null);
  const abort = useRef<AbortController | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const importRoom = useRef<HTMLInputElement>(null);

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
    setTab('streams'); setDataOpen(false); setCsvOpen(false);
  }, [room?.room.payload.id]);

  async function action(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (abort.current) return;
    setError(''); setNotice(''); setBusy(label); abort.current = new AbortController();
    try { await work(abort.current.signal); }
    catch (e) { setError(String(e)); }
    finally { setBusy(''); abort.current = null; }
  }
  const open = (id: string) => {
    setTab('streams'); setDataOpen(false); setCsvOpen(false);
    location.hash = 'rooms/' + encodeURIComponent(id);
  };
  function chooseTab(next: typeof tab) {
    setTab(next); setDataOpen(false); setCsvOpen(false);
  }
  function beginCsv(destination: string) {
    const descriptor = room?.versions.filter(v => v.payload.descriptor.id === destination).at(-1)?.payload.descriptor;
    setCsvTarget(destination); setDataOpen(false); setCsvOpen(true); setCorrectMetadata(false);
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
    await action('Opening ' + starter.title, async signal => {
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
      setCsvOpen(false); open(destination.room.payload.id);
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
  const observationCount = room ? new Set(room.versions.filter(v => v.payload.descriptor.kind === 'observation').map(v => v.payload.descriptor.id)).size : 0;
  const csvCreatesRoom = !room || csvTarget === 'new';
  const csvExisting = !csvCreatesRoom && csvTarget !== 'append'
    ? room.versions.filter(v => v.payload.descriptor.id === csvTarget).at(-1)?.payload.descriptor : undefined;
  const csvForm = csvOpen && <form className="room-card room-csv room-csv-inline" onSubmit={e => { e.preventDefault(); upload.current?.click(); }}>
    <div className="room-row"><h2>{csvCreatesRoom ? 'Start a room from CSV' : csvExisting ? 'Update ' + csvExisting.name : 'Add a comparison series'}</h2>
      <button type="button" onClick={() => setCsvOpen(false)}>Cancel</button></div>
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
    <button type="submit" className="room-primary" disabled={!!busy || !service || (!csvCreatesRoom && !canContribute)}>Choose CSV and import</button>
  </form>;

  return <main className="room-app">
    <header className="room-header"><a href="#rooms" className="room-brand" aria-label="D4DA rooms"><span aria-hidden="true">d<RotatingFour size={0.85} />da</span><small>rooms</small></a>
      <details className="room-other-tools"><summary>More tools</summary><div>
        <a href="#explorer">Data Explorer</a><p>A separate data browser. Your room comparisons and forecasts stay here.</p>
      </div></details><span className="room-local">Stored on this device</span></header>
    <div className={"room-layout" + (!rooms.length ? " room-layout-empty" : "")}>
      <aside className="room-sidebar" hidden={!rooms.length}><p className="room-eyebrow">YOUR WORKROOMS</p>
        {rooms.map(item => <button className={room?.room.payload.id === item.room.payload.id ? 'selected' : ''}
          onClick={() => open(item.room.payload.id)} key={item.room.payload.id}>{item.room.payload.title}<small>{item.versions.length} versions · {item.results.length} forecasts</small></button>)}
        <button onClick={() => { setCsvOpen(false); setDataOpen(false); location.hash = 'rooms'; }} className="room-outline">+ Open a room</button>
      </aside>
      <section className="room-workspace">
        {busy && <div role="status" className="room-status"><span className="room-loading-mark" aria-hidden="true"><RotatingFour size={0.6} /></span><span>{busy}</span><button onClick={() => abort.current?.abort()}>Cancel</button></div>}
        {error && <div role="alert" className="room-error">{error}</div>}
        {notice && <div role="status" className="room-notice">{notice}</div>}
        <Fragment key="room-content">{!loaded ? <div role="status"><LoadingFour label="Opening your rooms" /></div> : !room ? <>
          <ol className="room-journey-map" aria-label="Room workflow"><li>Open a question</li><li>Add and explore data</li><li>Compare forecasts</li><li>Share or fork</li></ol>
          <StarterRooms open={starter => { void newStarter(starter); }} busy={!service || !!busy}
            compare={(preset: ComparisonRoom) => { if (service) void action('Opening comparison room', async signal => {
              const created = await openComparisonRoom(service, preset, signal);
              setTab('streams'); setDataOpen(false); open(created.room.payload.id);
            }); }} />
          <div className="room-import-row"><span>Your own question?</span>
            <button disabled={!!busy || !service} onClick={() => csvOpen ? setCsvOpen(false) : beginCsv('new')}>Start from CSV</button>
            <button disabled={!!busy || !service} onClick={() => importRoom.current?.click()}>Import a room</button>
            <button onClick={() => { const join = document.getElementById('room-join'); if (join instanceof HTMLDetailsElement) { join.open = true; join.scrollIntoView({ block: 'center' }); join.querySelector('textarea')?.focus(); } }}>Join a room</button>
          </div>
          {csvForm}
        </> : <>
          <p className="room-eyebrow">{currentPolicy(room).payload.visibility === 'local' ? 'LOCAL ROOM' : 'PUBLIC SHARING PERMITTED'}</p>
          <h1>{room.room.payload.title}</h1><p className="room-intro">{room.room.payload.question}</p>
          <nav className="room-tabs" aria-label="Room actions">
            <button aria-pressed={tab === 'streams'} onClick={() => chooseTab('streams')}>Explore data</button>
            <button aria-pressed={tab === 'forecasts'} onClick={() => chooseTab('forecasts')}>Forecasts</button>
            <button aria-pressed={tab === 'share'} onClick={() => chooseTab('share')}>Share / keep a copy</button>
          </nav>
          {tab === 'streams' && <section className="room-journey-actions" aria-label="Explore recorded data">
            <div><h2>Compare recorded histories</h2><p>{observationCount} observation {observationCount === 1 ? 'series' : 'series'} in this room. Add data to overlay it on the chart.</p></div>
            <div className="room-journey-buttons"><button className="room-primary" disabled={!!busy || !canContribute}
              onClick={() => { setCsvOpen(false); setDataOpen(!dataOpen); }}>{dataOpen ? 'Close data library' : 'Add data'}</button>
              {roomSource(room) && <button disabled={!!busy || !canContribute} onClick={() => action('Checking target data', async signal => {
                const version = await refreshRoomSource(service!, room.room.payload.id, signal);
                setNotice(version ? 'New target observations saved. Existing forecasts keep their earlier inputs; run forecasts again to use the update.' : 'The target source has no changed observations in this release.');
              })}>Check target for updates</button>}
            </div>
          </section>}
          {tab === 'streams' && dataOpen && service && <DataPicker key={room.room.payload.id} room={room} rooms={rooms} keyId={service.identity.keyId} busy={!!busy}
            close={() => setDataOpen(false)} csv={() => beginCsv('append')}
            pick={(choice: DataChoice) => { void action('Adding existing data', async signal => {
              await addLibraryData(service, room.room.payload.id, choice, signal);
              setDataOpen(false);
              setNotice('Data added to the chart. The forecast target is still ' + targetName + '.');
            }); }} />}
          {tab === 'streams' && csvForm}
          {tab === 'streams' && service && <StreamComparison key={room.room.payload.id} room={room} service={service} />}
          {tab === 'streams' && <>
            <div className="room-next-step"><div><strong>Want to look ahead?</strong><p>Forecasts predict <strong>{targetName}</strong>. The other lines are comparison context, not automatic forecast inputs.</p></div>
              <button onClick={() => chooseTab('forecasts')}>Go to forecasts</button></div>
            <details className="room-card room-provenance"><summary>Data history and sources <small>{room.versions.length} saved versions</small></summary>
            <p>Target: {targetName} / {input?.values.length ?? 0} eligible observations / {room.room.payload.target.unit}.</p>
            <button disabled={!!busy || !canContribute || !targetDescriptor} onClick={() => beginCsv(room.room.payload.target.streamId)}>Update an existing series from CSV</button>
            <p>Earlier forecasts retain their exact inputs. Historical release instants may be unknown.</p>{room.versions.map(v => <p key={v.recordHash}><strong>Version {v.payload.sequence}</strong> · {v.payload.publishedAt}<br />
              {v.payload.sourceReleaseLabel ?? v.payload.descriptor.name}<br /><a href={v.payload.descriptor.rights.sourceUrl} target="_blank" rel="noreferrer">{v.payload.descriptor.rights.attribution}</a> · <a href={v.payload.descriptor.rights.licenseUrl} target="_blank" rel="noreferrer">Permission</a><br /><code>{v.recordHash}</code></p>)}</details>
          </>}
          {tab === 'forecasts' && <section className="room-card room-forecast-workspace"><div className="room-row"><div><p className="room-eyebrow">PREDICTIONS / ONE TARGET</p><h2>Forecast {targetName}</h2></div>
            <button className="room-primary" disabled={!!busy || !input || !canContribute} onClick={compare}>Run forecasts</button></div>
            <p>Predict the next {room.room.payload.target.horizon} {room.room.payload.target.horizon === 1 ? 'observation' : 'observations'} in {room.room.payload.target.unit} using this target's recorded history. Opening this tab does not start a run.</p>
            <p className="room-muted">Other series on the exploration chart are context only. They are not inputs to this standard forecast comparison.</p>
            {latestResults.some(result => result.outdated) && <p className="room-forecast-stale">Newer target data is available. Run forecasts again to use it; the earlier results remain saved.</p>}
            {!input && <p>No eligible target history is available. <button onClick={() => chooseTab('streams')}>Go to data</button></p>}
            <label className="room-model-toggle"><input type="checkbox" checked={useModel} onChange={e => setUseModel(e.currentTarget.checked)} /> Include Chronos-Bolt · 37 MB first download</label>
            <details className="room-advanced"><summary>Model and evaluation options</summary><p>Chronos-Bolt runs locally through Doppler. All models receive the same frozen input series.</p><label>Model choice<select aria-label="Model choice" value={selection} onChange={event => {
              const value = event.currentTarget.value;
              if (value === 'all' || value === 'fixed' || value === 'rolling' || value === 'admitted' || value === 'analog') setSelection(value);
            }}><option value="all">Compare every selected model</option><option value="fixed">Pinned first model · no history</option>
              <option value="rolling">Lowest recent error · rolling control</option><option value="admitted">Lowest reviewed error</option>
              <option value="analog">Reviewed cases with similar recent history</option></select></label>
            {selection !== 'all' && <p className="room-muted">Selection uses up to 24 paired prospective outcomes, with at least four required. Otherwise it uses the first selected model. Each decision retains its eligible evidence and reason.</p>}
            </details><p className="room-muted">10–90% intervals are estimates, not guarantees.</p>
            {latestResults.length ? <ForecastChart input={input} results={latestResults.map(r => ({ ...r.result.payload, label: r.model.label }))} unit={room.room.payload.target.unit} />
              : input && <div className="room-forecast-empty"><strong>No predictions yet</strong><p>Run forecasts to compare the selected methods on the same saved target history. Nothing runs until you ask.</p></div>}
            {latestResults.length > 0 && <div className="room-table-wrap"><table><thead><tr><th>Model</th><th>Next period</th><th>Median</th><th>10–90% interval</th><th>Execution</th></tr></thead><tbody>
              {latestResults.map(({ model, result, outdated }) => <tr key={result.recordHash}><td>{model.label}{outdated && <small>Earlier inputs · newer observations available</small>}</td><td>{result.payload.output.timestamps[0].slice(0, 10)}</td>
                <td>{result.payload.output.point[0].toFixed(2)}</td><td>{result.payload.output.quantiles[0][0].toFixed(2)} to {result.payload.output.quantiles[0].at(-1)!.toFixed(2)}</td>
                <td>{result.payload.execution} · {Math.round(result.payload.costs.durationMs)} ms</td></tr>)}</tbody></table></div>}
            <details><summary>Retained runs and failures ({room.runs.length} / {room.failures.length})</summary>
              {room.runs.map(r => <p key={r.recordHash}>{r.payload.model} · cutoff {r.payload.snapshot.cutoff}
                {r.payload.selection && <> · {r.payload.selection.policy.mode} · {r.payload.selection.cases.length} paired outcomes · {r.payload.selection.reason}</>}
                <br /><code>{r.recordHash}</code></p>)}
              {room.failures.map((failure, i) => <p key={i}>{failure.at} · {failure.reason}</p>)}</details>
            {service && <RoomReview room={room} service={service} action={action} busy={!!busy} />}
          </section>}
          {tab === 'share' && <section className="room-card"><h2>Keep a copy or share the investigation</h2>
            <p>This room is stored on this device. Export a portable copy, branch your work, or explicitly permit collaboration below.</p>
            <div className="room-portable-choices"><article><h3>Keep a portable copy</h3><p>Download the permitted data, forecasts and retained history together. Use Import a room on the home screen to reopen the file.</p>
            <button disabled={!!busy} onClick={saveBundle}>Export complete room</button></article>
            <article><h3>Try a different investigation</h3><p>Fork a separate room while preserving the original investigation.</p>
            <button disabled={!!busy} onClick={() => action('Forking room', async signal => {
              const fork = await portableRoomAction({ kind: 'fork', roomId: room.room.payload.id }, signal);
              if ('roomId' in fork) open(fork.roomId);
            })}>Fork room</button></article></div>
            <h3>Choose who may receive the data</h3>
            <p className="room-muted">Peer contribution is optional. Public sharing applies only to data and models with redistribution permission.</p>
            <button disabled={!!busy || room.room.payload.owner !== service?.identity.keyId} onClick={() => action('Updating sharing permission', async () => {
              const policy = currentPolicy(room).payload; const enable = policy.visibility === 'local';
              await service!.setPolicy(room.room.payload.id, { visibility: enable ? 'public' : 'local', publicRead: enable,
                publicServe: enable, allowJobs: false, members: policy.members });
              if (!enable) peerRef.current?.peers.disable(room.room.payload.id);
              setNotice(enable ? 'Public sharing permission saved.' : 'Future public sharing disabled on this device.');
            })}>{currentPolicy(room).payload.visibility === 'local' ? 'Permit public sharing' : 'Stop public sharing'}</button>
          </section>}
        </>}</Fragment>
        {room && service && executor.current && <details key="room-automation" className="room-card" hidden={tab !== 'forecasts'}><summary>Continuous updates and experiments</summary>
          <RoomAutomation key={room.room.recordHash} room={room} service={service} executor={executor.current}
            models={MODELS.filter(m => useModel || m.id !== 'chronos-bolt-tiny').map(m => m.id)} peers={peerSession?.peers} />
          <RoomExperiments key={'experiments:' + room.room.recordHash} room={room} service={service} executor={executor.current} action={action} busy={!!busy} />
        </details>}
        {service && <details id="room-join" className="room-sharing-disclosure" open={!!room} hidden={!!room && tab !== 'share'}><summary>{room ? 'Connect with another room participant' : 'Have an invitation? Join a room'}</summary><RoomSharing key="room-sharing" room={room} service={service} session={peerSession} start={startPeers} action={action}
          busy={!!busy} visible={!room || tab === 'share'} /></details>}
        <input hidden type="file" ref={upload} accept=".csv,text/csv" onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void readCsv(file); }} />
        <input hidden type="file" ref={importRoom} accept=".json,application/json" onChange={e => {
          const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!file || !service) return;
          void action('Importing room', async signal => {
            const imported = await portableRoomAction({ kind: 'import', file }, signal); if ('roomId' in imported) open(imported.roomId);
          });
        }} />
      </section>
    </div>
  </main>;
}
