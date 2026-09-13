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

  async function action(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (abort.current) return;
    setError(''); setNotice(''); setBusy(label); abort.current = new AbortController();
    try { await work(abort.current.signal); }
    catch (e) { setError(String(e)); }
    finally { setBusy(''); abort.current = null; }
  }
  const open = (id: string) => { location.hash = 'rooms/' + encodeURIComponent(id); };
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
        sourceArtifact: new Uint8Array(await file.arrayBuffer()), correctReleaseMetadata: correctMetadata });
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

  return <main className="room-app">
    <header className="room-header"><a href="#rooms" className="room-brand" aria-label="D4DA rooms"><span aria-hidden="true">d<RotatingFour size={0.85} />da</span><small>rooms</small></a>
      <a href="#explorer">Explorer ↗</a><span className="room-local">Stored on this device</span></header>
    <div className={"room-layout" + (!rooms.length ? " room-layout-empty" : "")}>
      <aside className="room-sidebar" hidden={!rooms.length}><p className="room-eyebrow">YOUR WORKROOMS</p>
        {rooms.map(item => <button className={room?.room.payload.id === item.room.payload.id ? 'selected' : ''}
          onClick={() => open(item.room.payload.id)} key={item.room.payload.id}>{item.room.payload.title}<small>{item.versions.length} versions · {item.results.length} forecasts</small></button>)}
        <button onClick={() => { location.hash = 'rooms'; }} className="room-outline">+ Open a room</button>
      </aside>
      <section className="room-workspace">
        {busy && <div role="status" className="room-status"><span className="room-loading-mark" aria-hidden="true"><RotatingFour size={0.6} /></span><span>{busy}</span><button onClick={() => abort.current?.abort()}>Cancel</button></div>}
        {error && <div role="alert" className="room-error">{error}</div>}
        {notice && <div role="status" className="room-notice">{notice}</div>}
        <Fragment key="room-content">{!loaded ? <div role="status"><LoadingFour label="Opening your rooms" /></div> : !room ? <>
          <StarterRooms open={starter => { void newStarter(starter); }} busy={!service || !!busy}
            compare={(preset: ComparisonRoom) => { if (service) void action('Opening comparison room', async signal => {
              const created = await openComparisonRoom(service, preset, signal);
              setTab('streams'); setDataOpen(false); open(created.room.payload.id);
            }); }} />
          <div className="room-import-row"><span>Your own question?</span>
            <button disabled={!!busy} onClick={() => { setCsvTarget('new'); setCsvOpen(!csvOpen); }}>Add a CSV stream</button>
            <button disabled={!!busy || !service} onClick={() => importRoom.current?.click()}>Import a room</button>
            <button onClick={() => { const join = document.getElementById('room-join'); if (join instanceof HTMLDetailsElement) { join.open = true; join.scrollIntoView({ block: 'center' }); join.querySelector('textarea')?.focus(); } }}>Join a room</button>
          </div>
        </> : <>
          <p className="room-eyebrow">{currentPolicy(room).payload.visibility === 'local' ? 'LOCAL ROOM' : 'PUBLIC SHARING PERMITTED'}</p>
          <h1>{room.room.payload.title}</h1><p className="room-intro">{room.room.payload.question}</p>
          <nav className="room-tabs" aria-label="Room actions">
            <button aria-pressed={tab === 'streams'} onClick={() => setTab('streams')}>1 · Add streams</button>
            <button aria-pressed={tab === 'forecasts'} onClick={() => setTab('forecasts')}>2 · Compare forecasts</button>
            <button aria-pressed={tab === 'share'} onClick={() => setTab('share')}>3 · Share / fork</button>
          </nav>
          {tab === 'streams' && service ? <StreamComparison key={room.room.payload.id} room={room} service={service} />
            : <ForecastChart input={input} results={latestResults.map(r => ({ ...r.result.payload, label: r.model.label }))} unit={room.room.payload.target.unit} />}
          {tab === 'streams' && dataOpen && service && <DataPicker key={room.room.payload.id} room={room} rooms={rooms} keyId={service.identity.keyId} busy={!!busy}
            close={() => setDataOpen(false)} csv={() => { setDataOpen(false); setCsvTarget('append'); setCsvOpen(true); }}
            pick={(choice: DataChoice) => { void action('Adding existing data', async signal => {
              await addLibraryData(service, room.room.payload.id, choice, signal);
              setNotice('Stream added with its source metadata. Forecasts still use the labeled target.');
            }); }} />}
          {tab === 'streams' && <section className="room-card"><h2>Observation history</h2>
            <p>{input?.values.length ?? 0} eligible observations · {room.room.payload.target.unit} · {room.versions.length} immutable versions</p>
            <button disabled={!!busy || !service || !allowed(room, service.identity.keyId, 'contribute')} onClick={() => { setCsvOpen(false); setDataOpen(true); }}>Add data</button>
            <button disabled={!!busy || !service || !allowed(room, service.identity.keyId, 'contribute')} onClick={() => { setCsvTarget('append'); setCsvOpen(true); }}>Import or update CSV</button>

            {roomSource(room) && <>
              <button disabled={!!busy || !service || !allowed(room, service.identity.keyId, 'contribute')} onClick={() => action('Checking source', async signal => {
                const version = await refreshRoomSource(service!, room.room.payload.id, signal);
                setNotice(version ? 'New observations saved as a new version.' : 'No changed observations in this release.');
              })}>Check source update</button></>}
            <details><summary>Versions and provenance</summary><p>Forecasts retain their exact input history. Additional streams keep their own units; comparison forecasts use the target series. Historical release instants may be unknown.</p>{room.versions.map(v => <p key={v.recordHash}><strong>Version {v.payload.sequence}</strong> · {v.payload.publishedAt}<br />
              {v.payload.sourceReleaseLabel ?? v.payload.descriptor.name}<br /><a href={v.payload.descriptor.rights.sourceUrl} target="_blank" rel="noreferrer">{v.payload.descriptor.rights.attribution}</a> · <a href={v.payload.descriptor.rights.licenseUrl} target="_blank" rel="noreferrer">Permission</a><br /><code>{v.recordHash}</code></p>)}</details>
          </section>}
          {tab === 'forecasts' && <section className="room-card"><div className="room-row"><h2>Competing forecasts</h2>
            <button className="room-primary" disabled={!!busy || !input || !service || !allowed(room, service.identity.keyId, 'contribute')} onClick={compare}>Compare forecasts</button></div>
            <label className="room-model-toggle"><input type="checkbox" checked={useModel} onChange={e => setUseModel(e.currentTarget.checked)} /> Include Chronos-Bolt · 37 MB first download</label>
            <details className="room-advanced"><summary>Model and evaluation options</summary><p>Chronos-Bolt runs locally through Doppler. All models receive the same frozen input series.</p><label>Model choice<select aria-label="Model choice" value={selection} onChange={event => {
              const value = event.currentTarget.value;
              if (value === 'all' || value === 'fixed' || value === 'rolling' || value === 'admitted' || value === 'analog') setSelection(value);
            }}><option value="all">Compare every selected model</option><option value="fixed">Pinned first model · no history</option>
              <option value="rolling">Lowest recent error · rolling control</option><option value="admitted">Lowest reviewed error</option>
              <option value="analog">Reviewed cases with similar recent history</option></select></label>
            {selection !== 'all' && <p className="room-muted">Selection uses up to 24 paired prospective outcomes, with at least four required. Otherwise it uses the first selected model. Each decision retains its eligible evidence and reason.</p>}
            </details><p className="room-muted">10–90% intervals are estimates, not guarantees.</p>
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
          {tab === 'share' && <section className="room-card"><h2>Keep your investigation portable</h2>
            <p>Take your data and forecasts with you, or fork a new investigation.</p>
            <button disabled={!!busy} onClick={saveBundle}>Export complete room</button>
            <button disabled={!!busy} onClick={() => action('Forking room', async signal => {
              const fork = await portableRoomAction({ kind: 'fork', roomId: room.room.payload.id }, signal);
              if ('roomId' in fork) open(fork.roomId);
            })}>Fork room</button>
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
        {service && <details id="room-join" className="room-sharing-disclosure" open={!!room} hidden={!!room && tab !== 'share'}><summary>{room ? 'Peer sharing' : 'Have an invitation? Join a room'}</summary><RoomSharing key="room-sharing" room={room} service={service} session={peerSession} start={startPeers} action={action}
          busy={!!busy} visible={!room || tab === 'share'} /></details>}
        {csvOpen && <form className="room-card room-csv" onSubmit={e => { e.preventDefault(); upload.current?.click(); }}><h2>Define the series</h2>
          <p>CSV columns: <code>date,value</code>, optionally <code>source_release</code>. Missing values remain explicit.</p>
          {room && <label>Destination<select aria-label="Destination" value={csvTarget} onChange={e => {
            setCsvTarget(e.currentTarget.value);
            const descriptor = room.versions.filter(v => v.payload.descriptor.id === e.currentTarget.value).at(-1)?.payload.descriptor;
            if (descriptor) { setUnit(descriptor.unit); setDays(String((descriptor.stepMs ?? 86400000) / 86400000));
              setLicense(descriptor.rights.licenseUrl); setShareData(descriptor.rights.share); }
          }}>
            <option value="new">New room</option><option value="append">New stream in this room</option>
            {[...new Map(room.versions.map(v => [v.payload.descriptor.id, v.payload.descriptor])).values()].filter(d => d.kind === 'observation').map(d =>
              <option value={d.id} key={d.id}>Update: {d.name}</option>)}</select></label>}
          <label>Units<input required value={unit} onInput={e => setUnit(e.currentTarget.value)} /></label>
          <label>Days between observations<input type="number" required min="0.00001" step="any" value={days} onInput={e => setDays(e.currentTarget.value)} /></label>
          <label>Season length (observations)<input type="number" required min="1" max="2048" value={season} onInput={e => setSeason(e.currentTarget.value)} /></label>
          <label>Forecast horizon<input type="number" required min="1" max="64" value={horizon} onInput={e => setHorizon(e.currentTarget.value)} /></label>
          <label>License or permission reference<input required placeholder="License URL or your permission statement" value={license} onInput={e => setLicense(e.currentTarget.value)} /></label>
          <label><input type="checkbox" checked={shareData} onChange={e => setShareData(e.currentTarget.checked)} /> I may redistribute these data</label>
          <label><input type="checkbox" checked={correctMetadata} onChange={e => setCorrectMetadata(e.currentTarget.checked)} /> Correct release metadata even when values are unchanged</label>
          <button className="room-primary" disabled={!!busy}>Choose CSV</button></form>}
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
