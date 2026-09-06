import { useEffect, useState } from 'preact/hooks';
import { RoomUpdates, type UpdateStatus } from '../../rooms/updates';
import { prepareDopplerModel } from '../../rooms/model';
import { roomSource, refreshRoomSource } from '../../rooms/source-updates';
import { SOURCE_POLL_MS } from '../../rooms/source-requests';
import { allowed } from '../../rooms/policy';
import type { ForecastExecutor } from '../../rooms/forecast';
import type { RoomService } from '../../rooms/room';
import type { ModelId, RoomState } from '../../rooms/types';
import type { RoomPeers } from '../../rooms/peers';

export function RoomAutomation({ room, service, executor, models, peers }: {
  room: RoomState; service: RoomService; executor: ForecastExecutor; models: ModelId[]; peers?: RoomPeers;
}) {
  const id = room.room.payload.id;
  const [enabled, setEnabled] = useState(false);
  const [poll, setPoll] = useState(false);
  const [sourceStatus, setSourceStatus] = useState('');
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const modelKey = models.join(',');
  const source = roomSource(room);
  const canContribute = allowed(room, service.identity.keyId, 'contribute');
  useEffect(() => {
    setEnabled(localStorage.getItem('d4da-room-auto:' + id) === 'on');
    setPoll(false); setSourceStatus('');
  }, [id]);
  useEffect(() => {
    if (!enabled) { setStatus(null); return; }
    const updates = new RoomUpdates(service, id, executor, models, { coalesceMs: 500, maxBatches: 32,
      prepare: async (model, signal) => {
        if (model === 'chronos-bolt-tiny') await prepareDopplerModel(service, id, { signal,
          peers: peers ? (manifest, stop) => peers.fetchArtifact(id, manifest, stop) : undefined });
      } });
    const unsubscribe = updates.subscribe(() => setStatus({ ...updates.status }));
    void updates.start().catch(error => setStatus({ phase: 'failed', reason: String(error), completedBatches: 0, sourceHead: null }));
    return () => { unsubscribe(); updates.stop(); };
  }, [enabled, id, service, executor, modelKey, peers]);
  useEffect(() => {
    if (!poll || !source || !canContribute) return;
    const abort = new AbortController(); let running = false;
    const check = async () => {
      if (running) return; running = true;
      try {
        const version = await refreshRoomSource(service, id, abort.signal);
        if (abort.signal.aborted) return;
        setSourceStatus((version ? 'New source version accepted at ' : 'Source unchanged at ') + new Date().toLocaleTimeString());
      } catch (error) {
        if (!abort.signal.aborted) {
          setSourceStatus('Source update failed: ' + String(error));
        }
      } finally { running = false; }
    };
    void check(); const timer = setInterval(() => { void check(); }, SOURCE_POLL_MS);
    return () => { abort.abort(); clearInterval(timer); };
  }, [poll, id, service, source?.id, canContribute]);
  return <div className="room-automation">
    <label><input type="checkbox" checked={enabled} disabled={!canContribute} onChange={event => {
      const value = event.currentTarget.checked; localStorage.setItem('d4da-room-auto:' + id, value ? 'on' : 'off'); setEnabled(value);
    }} /> Refresh selected forecasts when accepted target data changes</label>
    {status && <p role="status" className="room-muted">Automatic forecasts: {status.phase} · {status.completedBatches}/32 batches in this session{status.reason ? ' · ' + status.reason : ''}</p>}
    {source && <><label><input type="checkbox" checked={poll} disabled={!canContribute}
      onChange={event => setPoll(event.currentTarget.checked)} /> Check source every five minutes while this room is open</label>
      {sourceStatus && <p role="status" className="room-muted">{sourceStatus}</p>}</>}
    <p className="room-muted">Updates arriving together share one comparison. Every source version and earlier forecast remains available. Private data stays on this device.</p>
  </div>;
}
