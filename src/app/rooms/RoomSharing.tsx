import { useEffect, useState } from 'preact/hooks';
import { canonicalize } from '../../lib/signed-record';
import { createRoomMesh, roomPeerId, type RoomRendezvous } from '../../rooms/mesh-transport';
import { RoomPeers } from '../../rooms/peers';
import { currentPolicy } from '../../rooms/policy';
import type { RoomService } from '../../rooms/room';
import { requireHash, type RoomState } from '../../rooms/types';
import type { RoomJobs } from '../../rooms/jobs';
import { RoomJobControls } from './RoomJobControls';
import type { MeshConnectionStats } from '../../network/mesh-signaling';

export interface RoomPeerSession {
  connection: ReturnType<typeof createRoomMesh>;
  peers: RoomPeers;
  jobs: RoomJobs;
}
type Invitation = { roomId: string; root: string };
type ConnectionMessage = Invitation & { schema: 'd4da.room-connect/v1'; kind: 'invitation' | 'offer' | 'answer';
  from: string; to: string | null; sdp: RTCSessionDescriptionInit | null; rendezvous?: RoomRendezvous };

export function RoomSharing({ room, service, session, start, action, busy, visible }: {
  room: RoomState | null; service: RoomService; session: RoomPeerSession | null;
  start: () => RoomPeerSession; action: (label: string, work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  busy: boolean; visible: boolean;
}) {
  const [message, setMessage] = useState('');
  const [reply, setReply] = useState('');
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [follow, setFollow] = useState(false);
  const [status, setStatus] = useState('Peer contribution is off.');
  const [seedMinutes, setSeedMinutes] = useState(60);
  const [storage, setStorage] = useState<{ persistent: boolean; used: number | null; quota: number | null } | null>(null);
  const [connections, setConnections] = useState<MeshConnectionStats[] | null>(null);
  const [relayOnly, setRelayOnly] = useState(false);
  const [, render] = useState(0);

  useEffect(() => session?.peers.subscribe(() => render(n => n + 1)), [session]);
  useEffect(() => {
    if (!follow || !session || !room) return;
    const abort = new AbortController(); let running = false;
    const tick = async () => {
      if (running || !session.connection.transport.peers().length) return;
      running = true;
      try {
        await session.peers.sync(room.room.payload.id, room.room.recordHash, abort.signal);
        setStatus('Connected history checked at ' + new Date().toLocaleTimeString());
      } catch (error) { if (!abort.signal.aborted) setStatus('Update waiting: ' + String(error)); }
      finally { running = false; }
    };
    const timer = setInterval(() => { void tick(); }, 10000);
    return () => { clearInterval(timer); abort.abort(); };
  }, [follow, session, room?.room.recordHash]);

  async function synchronize(signal: AbortSignal) {
    const target = invitation ?? (room ? { roomId: room.room.payload.id, root: room.room.recordHash } : null);
    if (!target) throw new Error('Open an invitation before receiving a room');
    const active = start();
    await active.peers.sync(target.roomId, target.root, signal);
    location.hash = 'rooms/' + encodeURIComponent(target.roomId);
    setStatus('Room and model bytes accepted. You can fork this room to make your own forecasts.');
  }

  async function acceptMessage(automatic = false) {
    if (message.length > 100000) throw new Error('Connection message exceeds its limit');
    const incoming = JSON.parse(message) as ConnectionMessage;
    requireHash(incoming.root); roomPeerId(incoming.from);
    if (incoming.schema !== 'd4da.room-connect/v1' || typeof incoming.roomId !== 'string' ||
        !incoming.roomId || incoming.roomId.length > 128) throw new Error('Invalid room invitation');
    const active = start(); const mesh = active.connection.mesh; const localId = active.connection.transport.peerId;
    active.connection.network?.setRelayOnly(relayOnly);
    if (incoming.kind !== 'invitation' && incoming.to !== localId) throw new Error('Connection message is for another peer');
    const target = { roomId: incoming.roomId, root: incoming.root };
    if (incoming.kind === 'invitation') {
      setInvitation(target);
      if (active.connection.transport.peers().includes(incoming.from)) {
        setReply(''); setMessage(''); setStatus('Peer is already connected. Choose Receive / sync to check this room.'); return;
      }
      if (incoming.rendezvous) active.connection.attach(incoming.rendezvous, incoming.from);
      if (automatic) {
        if (!incoming.rendezvous) throw new Error('This invitation requires manual connection-message exchange');
        await active.connection.connect(incoming.rendezvous, incoming.from);
        setReply(''); setMessage(''); setStatus('Connecting automatically. Choose Receive / sync when the peer appears.'); return;
      }
      const sdp = await mesh.createDirectOffer(roomPeerId(incoming.from));
      setReply(canonicalize({ ...target, schema: incoming.schema, kind: 'offer', from: localId, to: incoming.from, sdp,
        ...(incoming.rendezvous ? { rendezvous: incoming.rendezvous } : {}) }));
      setStatus('Send the connection reply to the room host. Then paste their answer here.');
    } else if (incoming.kind === 'offer') {
      const owned = await service.get(target.roomId);
      if (owned.room.recordHash !== target.root) throw new Error('Invitation root does not match the retained room');
      await active.peers.enable(target.roomId, active.peers.retention(target.roomId) ?? new Date(Date.now() + seedMinutes * 60000).toISOString());
      if (incoming.sdp?.type !== 'offer' || typeof incoming.sdp.sdp !== 'string' || incoming.sdp.sdp.length > 64000) throw new Error('Invalid connection offer');
      const sdp = await mesh.acceptDirectOffer(roomPeerId(incoming.from), incoming.sdp);
      setReply(canonicalize({ ...target, schema: incoming.schema, kind: 'answer', from: localId, to: incoming.from, sdp }));
      setStatus('Send this answer back. Keep this tab open while it serves the room.');
    } else if (incoming.kind === 'answer') {
      if (!invitation || canonicalize(invitation) !== canonicalize(target) || incoming.sdp?.type !== 'answer' ||
          typeof incoming.sdp.sdp !== 'string' || incoming.sdp.sdp.length > 64000) throw new Error('Unexpected connection answer');
      await mesh.acceptDirectAnswer(roomPeerId(incoming.from), incoming.sdp);
      setStatus('Connection accepted. Choose Receive / sync once the peer is connected.');
    } else throw new Error('Unknown connection message');
    setMessage('');
  }

  return <section className="room-sharing-content" hidden={!visible}>
    {room && <>
      <div className="room-invite-actions"><label>Invitation stays available for<select aria-label="Seed for" value={seedMinutes} disabled={busy}
        onChange={event => setSeedMinutes(Number(event.currentTarget.value))}>
        <option value={15}>15 minutes</option><option value={60}>1 hour</option><option value={240}>4 hours</option></select></label>
        <button className="room-primary" disabled={busy || currentPolicy(room).payload.visibility !== 'public'}
          onClick={() => action('Preparing room invitation', async () => {
            const active = start(); await active.peers.enable(room.room.payload.id, new Date(Date.now() + seedMinutes * 60000).toISOString());
            active.connection.network?.setRelayOnly(relayOnly);
            const rendezvous = active.connection.invitation(room.room.payload.id, active.peers.retention(room.room.payload.id)!,
              () => !!active.peers.retention(room.room.payload.id));
            setReply(canonicalize({ schema: 'd4da.room-connect/v1', kind: 'invitation', roomId: room.room.payload.id,
              root: room.room.recordHash, from: active.connection.transport.peerId, to: null, sdp: null, rendezvous } satisfies ConnectionMessage));
            setStatus('Serving permitted room bytes. Send the invitation to a consenting participant.');
          })}>Create invitation</button></div>
      {currentPolicy(room).payload.visibility !== 'public' && <p className="room-muted">Enable public sharing above before creating an invitation.</p>}
    </>}
    {reply && <label className="room-connection-reply">Send this message<textarea readOnly rows={3} value={reply} onFocus={event => event.currentTarget.select()} />
      <button onClick={() => action('Copying connection reply', async () => navigator.clipboard.writeText(reply))}>Copy message</button></label>}
    <details className="room-incoming" open={!room}><summary>{room ? 'Connect another participant' : 'Invitation'}</summary>
      <label><span className="room-sr-only">Invitation or connection message</span><textarea rows={4} value={message} placeholder="Paste the message from the other participant"
        onInput={event => setMessage(event.currentTarget.value)} /></label>
      <button className={room ? '' : 'room-primary'} disabled={busy || !message} onClick={() => action('Connecting peer', () => acceptMessage(true))}>Connect</button>
      <details className="room-connection-options"><summary>Manual connection and relay options</summary>
        <label><input type="checkbox" checked={relayOnly} disabled={busy} onChange={event => {
          const value = event.currentTarget.checked; setRelayOnly(value); session?.connection.network?.setRelayOnly(value);
        }} /> Require a relay for new connections</label>
        <button disabled={busy || !message} onClick={() => action('Connecting peer', () => acceptMessage())}>Accept connection message</button>
      </details>
    </details>
    {session && <div className="room-sync-actions">
      <button disabled={busy} onClick={() => action('Receiving room history', synchronize)}>Receive / sync</button>
      <label><input type="checkbox" checked={follow} onChange={event => setFollow(event.currentTarget.checked)} /> Follow connected updates</label>
    </div>}
    <p role="status" className="room-muted">{status} {session ? session.connection.transport.peers().length + ' connected peers.' : ''}</p>
    {room && <details><summary>Serving and local storage</summary>
      <p>{session?.peers.retention(room.room.payload.id) ? 'Seeding ends at ' + session.peers.retention(room.room.payload.id) : 'Seeding is off.'} Closing this tab also stops serving.</p>
      <button disabled={!session || busy} onClick={() => { session?.peers.disable(room.room.payload.id);
        session?.connection.stopInvitation(room.room.payload.id); setStatus('Serving stopped on this device.'); }}>Stop seeding</button>
      <button disabled={busy || !navigator.storage?.persist} onClick={() => action('Requesting durable local storage', async () => {
        const persistent = await navigator.storage.persist(); const estimate = await navigator.storage.estimate();
        setStorage({ persistent, used: estimate.usage ?? null, quota: estimate.quota ?? null });
      })}>Keep local data between visits</button>
      {storage && <p>{storage.persistent ? 'Browser persistence granted.' : 'Browser persistence was not granted.'}
        {' Stored ' + (storage.used?.toLocaleString() ?? 'unknown') + ' bytes; quota ' + (storage.quota?.toLocaleString() ?? 'unknown') + ' bytes.'}</p>}
    </details>}
    {session && <details><summary>Connection diagnostics</summary>
      <p>{session.peers.metrics.acceptedBytes.toLocaleString()} verified bytes received / {session.peers.metrics.rejectedContributions} corrupt contributions rejected / {session.peers.metrics.retries} retries</p>
      <p>Connection code: <code>{session.connection.transport.peerId}</code></p>
      <p>{session.connection.network?.status.configured ? 'TURN fallback is configured with expiring credentials.' : 'Direct ICE is available. The relay service has not supplied TURN credentials.'}
        {' Signaling: ' + (session.connection.network?.status.signaling ?? 'off') + '.'}</p>
      <p>Relay-only connections require a configured TURN service. Existing connections change transport only when reconnected.</p>
      {session.connection.status.error && <p role="status">{session.connection.status.error}</p>}
      {session.connection.network?.status.error && <p role="status">{session.connection.network.status.error}</p>}
      {session.connection.transport.peers().map(peer => <button key={peer} disabled={busy}
        onClick={() => action('Reconnecting peer', () => session.connection.reconnect(peer))}>Reconnect {peer.slice(0, 12)}</button>)}
      <button disabled={busy} onClick={() => action('Measuring peer connections', async () => setConnections(await session.connection.mesh.connectionStats()))}>Measure connections</button>
      {connections && <div className="room-connection-stats">{connections.map(connection => <p key={connection.peerId}>
        {connection.peerId.slice(0, 12)} / {connection.localType ?? 'unknown'} to {connection.remoteType ?? 'unknown'} / {connection.protocol ?? 'unknown protocol'}
        {' / sent ' + (connection.bytesSent?.toLocaleString() ?? 'unknown') + ' bytes / received ' + (connection.bytesReceived?.toLocaleString() ?? 'unknown') + ' bytes'}
        {connection.error && ' / ' + connection.error}</p>)}<p>Connection counters include transport overhead. Unknown counters are not zero; these measurements do not establish independent operation.</p></div>}
      {session.peers.failures.slice(-10).map((failure, index) => <p key={index}>{failure.at} / {failure.reason}</p>)}
    </details>}
    {session && room && <details><summary>Shared compute</summary><RoomJobControls key={room.room.recordHash} room={room} service={service} jobs={session.jobs} action={action} busy={busy} /></details>}
  </section>;
}
