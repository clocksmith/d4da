import { useEffect, useState } from 'preact/hooks';
import type { RoomJobs } from '../../rooms/jobs';
import { currentPolicy } from '../../rooms/policy';
import type { RoomService } from '../../rooms/room';
import type { RoomAction, RoomState } from '../../rooms/types';

export function RoomJobControls({ room, service, jobs, action, busy }: {
  room: RoomState; service: RoomService; jobs: RoomJobs;
  action: (label: string, work: (signal: AbortSignal) => Promise<void>) => Promise<void>; busy: boolean;
}) {
  const [, render] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [replicas, setReplicas] = useState(2);
  const [status, setStatus] = useState('Complete forecasting is optional.');
  useEffect(() => jobs.subscribe(() => render(value => value + 1)), [jobs]);
  const owner = room.room.payload.owner === service.identity.keyId;
  const publicRoom = currentPolicy(room).payload.visibility === 'public';
  const modelReady = !!room.models?.length;
  const providers = [...jobs.providers.values()].filter(p => p.advert.body.availability.acceptingJobs && Date.parse(p.advert.expiresAt) > Date.now());
  // A provider that disconnected or expired loses its checkbox. It must also lose its place in the
  // selection, or the room would authorize and count a key the owner can no longer see or untick.
  const chosen = selected.filter(id => providers.some(provider => provider.advert.fromPeerId === id));
  async function run(signal: AbortSignal) {
    const policy = currentPolicy(await service.get(room.room.payload.id)).payload;
    const members = new Map(policy.members.map(member => [member.keyId, member]));
    for (const keyId of chosen) members.set(keyId, { keyId,
      actions: [...new Set<RoomAction>([...members.get(keyId)?.actions ?? [], 'read', 'execute'])] });
    await service.setPolicy(room.room.payload.id, { visibility: 'public', publicRead: policy.publicRead,
      publicServe: policy.publicServe, allowJobs: true, members: [...members.values()] });
    const result = await jobs.run(room.room.payload.id, chosen, replicas, signal);
    setStatus('Accepted complete forecast from ' + replicas + ' provider keys. ' + Math.round(result.payload.costs.durationMs) + ' ms including coordination.');
  }
  return <div className="room-jobs"><h3>Optional complete forecasts</h3>
    <p>Each selected provider executes the whole model on this room's public inputs. Results must agree within the qualified tolerance. Keys identify participants; they do not prove separate operators or hardware.</p>
    <button disabled={busy || !publicRoom || !modelReady} onClick={() => action('Updating forecast contribution', async () => {
      const enabled = !jobs.isProviding(room.room.payload.id); await jobs.provide(room.room.payload.id, enabled);
      setStatus(enabled ? 'Offering one complete job at a time while this tab is open.' : 'Complete-job contribution stopped.');
    })}>{jobs.isProviding(room.room.payload.id) ? 'Stop forecast contribution' : 'Contribute complete forecasts'}</button>
    <button disabled={busy} onClick={() => action('Finding connected forecast providers', () => jobs.discover())}>Find forecast providers</button>
    {owner && <>
      {providers.map(provider => <label key={provider.advert.fromPeerId}><input type="checkbox" aria-label={'Use forecast provider ' + provider.advert.fromPeerId}
        checked={selected.includes(provider.advert.fromPeerId)} onChange={event => setSelected(values => event.currentTarget.checked
          ? [...values, provider.advert.fromPeerId] : values.filter(id => id !== provider.advert.fromPeerId))} />
        Provider <code>{provider.advert.fromPeerId.slice(7, 23)}</code> · {provider.advert.body.availability.activeJobs} active jobs</label>)}
      <label>Complete replicas<select aria-label="Complete replicas" value={replicas} onChange={event => setReplicas(Number(event.currentTarget.value))}>
        {[1, 2, 3].map(n => <option value={n} key={n}>{n}</option>)}</select></label>
      <button disabled={busy || !publicRoom || !modelReady || chosen.length < replicas} onClick={() => action('Comparing complete peer forecasts', run)}>
        Authorize selected providers and forecast</button>
      <button disabled={busy || !room.poolday?.length} onClick={() => action('Reproducing the frozen peer forecast locally', async signal => {
        const result = await jobs.reproduce(room.room.payload.id, signal);
        setStatus('Local reproduction accepted on the same frozen input. ' + Math.round(result.payload.costs.preparationMs + result.payload.costs.durationMs) + ' ms including model preparation.');
      })}>Reproduce peer forecast locally</button>
      <button disabled={busy || !currentPolicy(room).payload.allowJobs} onClick={() => action('Revoking peer execution', async () => {
        const policy = currentPolicy(await service.get(room.room.payload.id)).payload;
        await service.setPolicy(room.room.payload.id, { visibility: policy.visibility, publicRead: policy.publicRead,
          publicServe: policy.publicServe, allowJobs: false, members: policy.members });
        setStatus('Future complete peer jobs revoked by the room policy.');
      })}>Revoke peer execution</button>
    </>}
    <p role="status">{status}</p>
    <p className="room-muted">{room.poolday?.length ?? 0} accepted peer comparisons retained. Private rooms cannot delegate work through this interface.</p>
    {jobs.failures.length > 0 && <details><summary>Peer execution failures ({jobs.failures.length})</summary>
      {jobs.failures.slice(-10).map((failure, i) => <p key={i}>{failure}</p>)}</details>}
  </div>;
}
