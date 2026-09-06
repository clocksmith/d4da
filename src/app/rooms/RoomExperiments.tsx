import { useEffect, useState } from 'preact/hooks';
import { createExperiment } from '../../rooms/experiments';
import { executeForecastRun, type ForecastExecutor } from '../../rooms/forecast';
import { prepareDopplerModel } from '../../rooms/model';
import { allowed } from '../../rooms/policy';
import { snapshot, utcNow, type RoomService } from '../../rooms/room';
import { publishForecastStream, publishScenario } from '../../rooms/typed-streams';
import { RoomUpdates, type UpdateStatus } from '../../rooms/updates';
import type { ForecastExperiment, ModelId, RoomState } from '../../rooms/types';
import type { SignedRecord } from '../../lib/signed-record';

type Action = (label: string, work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
type Props = { room: RoomState; service: RoomService; executor: ForecastExecutor; action: Action; busy: boolean };

function ExperimentControl({ room, service, executor, action, busy, record }: Props & { record: SignedRecord<ForecastExperiment> }) {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const specification = record.payload;
  const runs = room.runs.filter(run => run.payload.subscription?.experimentHash === record.recordHash);
  const result = room.results.filter(result => runs.some(run => run.recordHash === result.payload.runHash)).at(-1);
  const incomplete = runs.filter(run => !room.results.some(result => result.payload.runHash === run.recordHash));
  const unpublished = room.results.filter(result => runs.some(run => run.recordHash === result.payload.runHash) &&
    !room.versions.some(version => version.payload.descriptor.id === specification.outputStreamId &&
      version.payload.lineage?.kind === 'forecast' && version.payload.lineage.resultHash === result.recordHash));
  const prepare = async (model: ModelId, signal?: AbortSignal) => {
    if (model === 'chronos-bolt-tiny') await prepareDopplerModel(service, room.room.payload.id, { signal });
  };
  useEffect(() => {
    if (!enabled) return;
    const updates = new RoomUpdates(service, room.room.payload.id, executor, [specification.model], {
      ...specification, experimentHash: record.recordHash, prepare,
    });
    const off = updates.subscribe(() => setStatus({ ...updates.status }));
    void updates.start().catch(error => setStatus({ phase: 'failed', reason: String(error), completedBatches: runs.length, sourceHead: null }));
    return () => { off(); updates.stop(); };
  }, [enabled, record.recordHash, service, executor]);
  return <article className="room-card">
    <strong>{specification.name}</strong><p>{specification.model} · {runs.length}/{specification.maxBatches} saved attempts</p>
    <label><input type="checkbox" checked={enabled} disabled={!allowed(room, service.identity.keyId, 'contribute')}
      onChange={event => setEnabled(event.currentTarget.checked)} /> Update this forecast stream on this device</label>
    {status && <p role="status">{status.phase}{status.reason ? ' · ' + status.reason : ''}</p>}
    {result && <p>Latest median: {result.payload.output.point.map(value => value.toFixed(3)).join(', ')} · {result.payload.completedAt}</p>}
    {incomplete.map(run => <p key={run.recordHash}>A frozen attempt has no accepted result.
      <button disabled={busy || enabled || !allowed(room, service.identity.keyId, 'contribute')} onClick={() => action('Retrying the frozen forecast', async signal => {
        const result = await executeForecastRun(service, run, executor, { signal, prepare });
        await publishForecastStream(service, room.room.payload.id, result.recordHash, specification.outputStreamId, specification.name);
      })}>Retry saved inputs</button></p>)}
    {unpublished.map(result => <p key={result.recordHash}>A saved result is waiting to become a forecast stream.
      <button disabled={busy || enabled || !allowed(room, service.identity.keyId, 'contribute')}
        onClick={() => action('Publishing the saved result', async () => {
          await publishForecastStream(service, room.room.payload.id, result.recordHash, specification.outputStreamId, specification.name);
        })}>Retry saved publication</button></p>)}
  </article>;
}

export function RoomExperiments(props: Props) {
  const { room, service, action, busy } = props;
  const descriptors = [...new Map(room.versions.map(version => [version.payload.descriptor.id, version.payload.descriptor])).values()];
  const observations = descriptors.filter(descriptor => descriptor.kind === 'observation');
  const futures = descriptors.filter(descriptor => descriptor.kind !== 'observation');
  const [resultHash, setResultHash] = useState('');
  const [assumption, setAssumption] = useState('');
  const [values, setValues] = useState('');
  const [scenarioTarget, setScenarioTarget] = useState(room.room.payload.target.streamId);
  const [name, setName] = useState('');
  const [model, setModel] = useState<ModelId>('seasonal-regression');
  const [target, setTarget] = useState(room.room.payload.target.streamId);
  const [history, setHistory] = useState('');
  const [future, setFuture] = useState('');
  const canContribute = !busy && allowed(room, service.identity.keyId, 'contribute');
  const streamOptions = () => observations.map(descriptor => <option key={descriptor.id} value={descriptor.id}>{descriptor.name} · {descriptor.unit}</option>);
  return <details className="room-experiments"><summary>Scenarios and forecast streams</summary>
    <p>Keep assumptions separate from observations. Use a saved forecast or a declared scenario as a future input to seasonal regression.</p>
    <form onSubmit={event => { event.preventDefault(); void action('Publishing forecast stream', async () => {
      const run = room.runs.find(run => run.recordHash === room.results.find(result => result.recordHash === resultHash)?.payload.runHash);
      if (!run) throw new Error('Choose a saved forecast');
      await publishForecastStream(service, room.room.payload.id, resultHash, 'forecast:' + crypto.randomUUID(), run.payload.model + ' forecast');
    }); }}>
      <label>Saved forecast<select aria-label="Saved forecast" required value={resultHash} onChange={event => setResultHash(event.currentTarget.value)}>
        <option value="">Choose a result</option>{room.results.map(result => <option key={result.recordHash} value={result.recordHash}>
          {room.runs.find(run => run.recordHash === result.payload.runHash)?.payload.model} · {result.payload.completedAt}</option>)}</select></label>
      <button disabled={!canContribute || !resultHash}>Publish as forecast stream</button>
    </form>
    <form onSubmit={event => { event.preventDefault(); void action('Saving scenario', async () => {
      const input = await snapshot(await service.get(room.room.payload.id), service.store, scenarioTarget, utcNow());
      const descriptor = observations.find(descriptor => descriptor.id === scenarioTarget)!;
      const declared = values.split(/[\s,]+/).filter(Boolean);
      if (declared.length !== room.room.payload.target.horizon) throw new Error('Provide one scenario value for each forecast period');
      const timestamps = declared.map((_, index) => new Date(Date.parse(input.timestamps.at(-1)!) +
        (index + 1) * (descriptor.stepMs ?? room.room.payload.target.stepMs)).toISOString());
      await publishScenario(service, room.room.payload.id, 'scenario:' + crypto.randomUUID(), assumption, timestamps, declared, descriptor.unit, scenarioTarget);
      setAssumption(''); setValues('');
    }); }}>
      <label>Scenario variable<select aria-label="Scenario variable" value={scenarioTarget} onChange={event => setScenarioTarget(event.currentTarget.value)}>{streamOptions()}</select></label>
      <label>Assumption<textarea required maxLength={4096} value={assumption} onInput={event => setAssumption(event.currentTarget.value)} /></label>
      <label>Next {room.room.payload.target.horizon} values<input required value={values} onInput={event => setValues(event.currentTarget.value)} placeholder="One value per period, separated by commas" /></label>
      <button disabled={!canContribute}>Save declared scenario</button>
    </form>
    <form onSubmit={event => { event.preventDefault(); void action('Saving forecast subscription', async () => {
      const futureDescriptor = futures.find(descriptor => descriptor.id === future);
      if (!!history !== !!future || (future && (!futureDescriptor || futureDescriptor.kind === 'observation'))) throw new Error('Pair the observed history and its future stream');
      const covariates = history && futureDescriptor && futureDescriptor.kind !== 'observation'
        ? [{ historyStreamId: history, futureStreamId: future, kind: futureDescriptor.kind }] : [];
      await createExperiment(service, room.room.payload.id, { name, outputStreamId: 'forecast:' + crypto.randomUUID(), targetStreamId: target,
        model, covariates, coalesceMs: 500, maxBatches: 32, maxCascadeDepth: 4 });
      setName('');
    }); }}>
      <label>Forecast stream name<input required maxLength={120} value={name} onInput={event => setName(event.currentTarget.value)} /></label>
      <label>Target variable<select aria-label="Target variable" value={target} onChange={event => setTarget(event.currentTarget.value)}>{streamOptions()}</select></label>
      <label>Forecast model<select aria-label="Forecast model" value={model} onChange={event => {
        const chosen = event.currentTarget.value;
        if (chosen === 'last-value' || chosen === 'seasonal-naive' || chosen === 'seasonal-regression' || chosen === 'chronos-bolt-tiny') setModel(chosen);
        if (chosen !== 'seasonal-regression') { setHistory(''); setFuture(''); }
      }}><option value="last-value">Last value</option><option value="seasonal-naive">Seasonal naive</option>
        <option value="seasonal-regression">Seasonal regression</option><option value="chronos-bolt-tiny">Chronos-Bolt through Doppler</option></select></label>
      {model === 'seasonal-regression' && <><label>Optional input history<select aria-label="Input history" value={history} onChange={event => setHistory(event.currentTarget.value)}>
        <option value="">No additional input</option>{streamOptions()}</select></label>
        <label>Its future forecast or scenario<select aria-label="Future input" value={future} onChange={event => setFuture(event.currentTarget.value)}>
          <option value="">No additional input</option>{futures.map(descriptor => <option key={descriptor.id} value={descriptor.id}>{descriptor.kind}: {descriptor.name}</option>)}</select></label></>}
      <button disabled={!canContribute}>Save forecast subscription</button>
    </form>
    <p className="room-muted">Subscriptions start only when you enable them here. Their 32 saved-attempt budget survives reloads. Conditional intervals use the supplied future values; they do not propagate uncertainty in those inputs.</p>
    {(room.experiments ?? []).map(record => <ExperimentControl {...props} key={record.recordHash} record={record} />)}
  </details>;
}
