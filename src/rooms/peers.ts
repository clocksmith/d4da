import { canonicalize, digestBytes, parseCanonical, signRecord, type SignedRecord } from '../lib/signed-record';
import { reconstruct, validateManifest, makeArtifact } from './artifacts';
import { currentPolicy } from './policy';
import { RoomService } from './room';
import { authorizedBytes, buildHead, mergePeerRoom, requirePublicTransfer, sharedManifests, validateHead, type RoomHead } from './peer-inventory';
import { decodeFrame, readControl, sendFrames, signControl, type RoomControl, type RoomTransport } from './peer-wire';
import { DELIVERY_SCHEMA, TRANSFER_SCHEMA, roomRecordHashes, validateCustodyRecord } from './custody';
import type { ChunkManifest, RoomBundle, RoomState, RoomTransfer, RoomDelivery } from './types';

const REQUEST_TIMEOUT_MS = 30000;
const HEAD_LEASE_MS = 60000;

type RemoteHead = { peer: string; issuer: string; head: RoomHead; expiresAt: string };
type Pending = { peer: string; roomId: string; policyHash: string | null; hash?: string; size?: number;
  bytes?: Uint8Array; received: number; resolve: (value: unknown) => void; reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>; cleanup: () => void; started: number };

/** One room protocol over established channels. No private room transport. */
export class RoomPeers {
  readonly heads = new Map<string, RemoteHead>();
  readonly failures: { at: string; operation: string; reason: string; reference: string | null }[] = [];
  readonly transfers: SignedRecord<RoomTransfer>[] = [];
  readonly quarantine: NonNullable<RoomState['quarantine']> = [];
  readonly metrics = { acceptedBytes: 0, sentBytes: 0, rejectedContributions: 0, retries: 0, verificationMs: 0, relayBytes: null as number | null };
  private serving = new Map<string, { until: number; timer: ReturnType<typeof setTimeout> }>();
  private ownHeads = new Map<string, RoomHead>();
  private sentHeads = new Map<string, { peer: string; head: RoomHead; expires: number }>();
  private acceptedHeads = new Set<string>();
  private pending = new Map<string, Pending>();
  private identities = new Map<string, string>();
  private seen = new Map<string, number>();
  private queues = new Map<string, { tail: Promise<void>; count: number }>();
  private stopListening: () => void;
  private closed = false;
  private subscription: () => void;
  private listeners = new Set<() => void>();

  constructor(readonly service: RoomService, readonly transport: RoomTransport) {
    this.stopListening = transport.subscribe((peer, data) => {
      const queue = this.queues.get(peer) ?? { tail: Promise.resolve(), count: 0 };
      this.queues.set(peer, queue);
      if (queue.count >= 512 || (typeof data === 'string' ? data.length > 64 * 1024 : data.byteLength > 16428)) return;
      queue.count++;
      queue.tail = queue.tail.then(() => this.receive(peer, data)).catch(error => this.failure('receive', error, peer)).finally(() => { queue.count--; });
    });
    this.subscription = service.subscribe(state => {
      if (this.serving.has(state.room.payload.id)) {
        this.ownHeads.delete(state.room.payload.id);
        // Discovery requests get a fresh policy; unsolicited updates carry only
        // metadata leases. Model/data bytes remain request-driven.
      }
    });
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private changed() { for (const listener of this.listeners) listener(); }
  private failure(operation: string, error: unknown, reference: string | null) {
    this.failures.push({ at: new Date().toISOString(), operation, reason: String(error), reference }); this.changed();
  }
  async enable(roomId: string, retainUntil = new Date(Date.now() + 3600000).toISOString()) {
    const until = Date.parse(retainUntil);
    if (!Number.isFinite(until) || until <= Date.now() || until > Date.now() + 86400000) throw new Error('Seed retention must end within the next 24 hours');
    const head = await buildHead(this.service, roomId);
    if (until <= Date.now()) throw new Error('Seed retention expired during preparation');
    this.disable(roomId);
    this.serving.set(roomId, { until, timer: setTimeout(() => this.disable(roomId), until - Date.now()) });
    this.ownHeads.set(roomId, head); this.changed();
  }
  retention(roomId: string): string | null {
    const seed = this.serving.get(roomId);
    return seed && seed.until > Date.now() ? new Date(seed.until).toISOString() : null;
  }
  disable(roomId: string) {
    clearTimeout(this.serving.get(roomId)?.timer); this.serving.delete(roomId); this.ownHeads.delete(roomId); this.changed();
  }
  private async head(roomId: string) {
    if (!this.retention(roomId)) throw new Error('Local serving is disabled or its retention expired');
    let head = this.ownHeads.get(roomId);
    if (!head) { head = await buildHead(this.service, roomId); this.ownHeads.set(roomId, head); }
    if (!this.retention(roomId)) throw new Error('Seed retention expired during inventory preparation');
    return head;
  }
  private async control(peer: string, kind: RoomControl['kind'], roomId: string, policyHash: string | null,
    requestId: string, body: unknown) {
    if (this.closed) throw new Error('Room network is closed');
    const text = await signControl(this.service.identity, { kind, roomId, policyHash, requestId,
      fromPeer: this.transport.peerId, toPeer: peer,
      expiresAt: new Date(Date.now() + (kind === 'head' ? HEAD_LEASE_MS : REQUEST_TIMEOUT_MS)).toISOString(), body });
    if (!this.transport.send(peer, text)) throw new Error('Room peer is disconnected');
  }
  private finish(id: string, value: unknown, error?: Error) {
    const job = this.pending.get(id); if (!job) return;
    this.pending.delete(id); clearTimeout(job.timer); job.cleanup();
    if (error) job.reject(error); else job.resolve(value);
  }
  private request(peer: string, kind: RoomControl['kind'], roomId: string, policyHash: string | null,
    body: unknown, options: { hash?: string; size?: number; signal?: AbortSignal } = {}): Promise<unknown> {
    if (options.signal?.aborted) return Promise.reject(new Error('Peer request cancelled'));
    if (this.pending.size >= 16) return Promise.reject(new Error('Peer request queue limit'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const cancel = () => this.finish(id, null, new Error('Peer request cancelled'));
      options.signal?.addEventListener('abort', cancel, { once: true });
      const timer = setTimeout(() => this.finish(id, null, new Error('Peer request expired')), REQUEST_TIMEOUT_MS);
      this.pending.set(id, { peer, roomId, policyHash, hash: options.hash, size: options.size, received: 0,
        resolve, reject, timer, started: performance.now(), cleanup: () => options.signal?.removeEventListener('abort', cancel) });
      this.control(peer, kind, roomId, policyHash, id, body).catch(error => this.finish(id, null, error));
    });
  }
  private async receive(peer: string, data: string | ArrayBuffer) {
    if (this.closed) return;
    if (typeof data !== 'string') {
      const frame = decodeFrame(data); const pending = this.pending.get(frame.requestId);
      if (!pending || pending.peer !== peer || !pending.bytes || frame.offset !== pending.received ||
          frame.offset + frame.bytes.length > pending.bytes.length) throw new Error('Unrequested, overlapping or out-of-bounds room frame');
      pending.bytes.set(frame.bytes, frame.offset); pending.received += frame.bytes.length;
      if (pending.received === pending.bytes.length) {
        const started = performance.now();
        const observedHash = await digestBytes(pending.bytes);
        this.metrics.verificationMs += performance.now() - started;
        if (observedHash !== pending.hash) {
          const retained = this.quarantine.filter(item => item.retained).reduce((sum, item) => sum + item.sizeBytes, 0) + pending.bytes.length <= 8 * 1024 * 1024;
          if (retained) await this.service.store.putBytes(observedHash, pending.bytes);
          this.quarantine.push({ roomId: pending.roomId, at: new Date().toISOString(), provider: this.identities.get(peer)!, expectedHash: pending.hash!,
            observedHash, sizeBytes: pending.bytes.length, retained });
          this.metrics.rejectedContributions++; this.finish(frame.requestId, null, new Error('Corrupt peer contribution rejected')); return;
        }
        const remote = this.heads.get(peer + ':' + pending.roomId);
        if (!remote || remote.head.policies.at(-1)!.recordHash !== pending.policyHash || Date.parse(remote.expiresAt) <= Date.now()) {
          this.finish(frame.requestId, null, new Error('Transfer policy lease changed or expired')); return;
        }
        await validateHead(remote.head, remote.issuer, this.service.identity.keyId);
        await this.service.store.putBytes(pending.hash!, pending.bytes);
        this.metrics.acceptedBytes += pending.bytes.length;
        const receipt = await signRecord(TRANSFER_SCHEMA, { roomId: pending.roomId, policyHash: pending.policyHash!,
          requestId: frame.requestId, artifactHash: pending.hash, sizeBytes: pending.bytes.length,
          provider: remote.issuer, receiver: this.service.identity.keyId, acceptedAt: new Date().toISOString(),
          durationMs: performance.now() - pending.started } satisfies RoomTransfer, this.service.identity);
        this.transfers.push(receipt); this.finish(frame.requestId, pending.bytes); this.changed();
      }
      return;
    }
    // Other application protocols can use the same mesh channels.
    if (!data.includes('d4da.room-control/v1')) return;
    // The shared transport also carries original signed Poolday messages.
    if (parseCanonical<{ peerControlVersion?: string }>(data, 64 * 1024).peerControlVersion === 'reploid_peer_control/v1') return;
    const record = await readControl(data, peer, this.transport.peerId);
    const p = record.payload;
    const key = this.identities.get(peer);
    if (key && key !== record.issuer) throw new Error('Peer key changed without a new connection identity');
    this.identities.set(peer, record.issuer);
    const replay = peer + ':' + p.kind + ':' + p.requestId;
    if (this.seen.has(replay)) throw new Error('Replayed room control');
    this.seen.set(replay, Date.now());
    if (this.seen.size > 4096) for (const [id, time] of this.seen) if (time < Date.now() - 60000) this.seen.delete(id);
    if (p.kind === 'receipt') {
      const receipt = p.body as SignedRecord<RoomDelivery>;
      const sent = this.sentHeads.get(peer + ':' + receipt.payload?.manifestHash);
      if (!sent || sent.expires <= Date.now() || receipt.payload.receiver !== record.issuer ||
          receipt.payload.sender !== this.service.identity.keyId || receipt.payload.roomId !== p.roomId ||
          receipt.payload.policyHash !== p.policyHash) throw new Error('Unrequested room delivery acknowledgement');
      const bytes = await reconstruct(sent.head.manifest, this.service.store);
      const bundle = parseCanonical<RoomBundle>(new TextDecoder().decode(bytes), 32 * 1024 * 1024);
      await this.service.mutate(p.roomId, async state => {
        requirePublicTransfer(state, this.service.identity.keyId, record.issuer);
        await validateCustodyRecord(state, receipt);
        const acknowledged = roomRecordHashes(bundle.state);
        state.outbox = state.outbox.filter(item => !acknowledged.has(item.hash));
        if (!state.deliveries?.some(item => item.recordHash === receipt.recordHash)) state.deliveries = [...state.deliveries ?? [], receipt];
      });
      this.sentHeads.delete(peer + ':' + receipt.payload.manifestHash);
      this.changed(); return;
    }
    if (p.kind === 'head') {
      const pending = this.pending.get(p.requestId);
      if (!pending || pending.peer !== peer || pending.roomId !== p.roomId || pending.hash) throw new Error('Unrequested room head');
      const head = p.body as RoomHead;
      await validateHead(head, record.issuer, this.service.identity.keyId);
      if (head.room.payload.id !== p.roomId || head.policies.at(-1)!.recordHash !== p.policyHash) throw new Error('Room head scope mismatch');
      const old = this.heads.get(peer + ':' + p.roomId);
      if (old) for (let i = 0; i < old.head.policies.length; i++) {
        if (head.policies[i]?.recordHash !== old.head.policies[i].recordHash) throw new Error('Peer policy rollback or fork');
      }
      this.heads.set(peer + ':' + p.roomId, { peer, issuer: record.issuer, head, expiresAt: p.expiresAt });
      this.finish(p.requestId, head); this.changed(); return;
    }
    if (p.kind === 'ready' || p.kind === 'error') {
      const pending = this.pending.get(p.requestId);
      if (!pending || pending.peer !== peer || pending.roomId !== p.roomId) throw new Error('Unrequested peer reply');
      if (p.kind === 'error') { this.finish(p.requestId, null, new Error(String(p.body))); return; }
      const body = p.body as { hash: string; sizeBytes: number };
      if (pending.policyHash !== p.policyHash || pending.hash !== body.hash || pending.size !== body.sizeBytes ||
          pending.bytes || body.sizeBytes > 1024 * 1024) throw new Error('Peer bytes differ from exact requested chunk');
      pending.bytes = new Uint8Array(body.sizeBytes); return;
    }
    if (p.kind === 'discover' || p.kind === 'get') {
      try {
        const state = await this.service.get(p.roomId);
        requirePublicTransfer(state, this.service.identity.keyId, record.issuer);
        const head = await this.head(p.roomId); const policyHash = currentPolicy(state).recordHash;
        if (p.kind === 'discover') {
          for (const [key, sent] of this.sentHeads) if (sent.expires <= Date.now()) this.sentHeads.delete(key);
          if (this.sentHeads.size >= 128) throw new Error('Outstanding room lease limit');
          this.sentHeads.set(peer + ':' + head.manifest.hash, { peer, head, expires: Date.now() + HEAD_LEASE_MS });
          await this.control(peer, 'head', p.roomId, policyHash, p.requestId, head); return;
        }
        if (p.policyHash !== policyHash) throw new Error('Request uses a stale room policy');
        const body = p.body as { hash: string; sizeBytes: number };
        if (!Number.isSafeInteger(body.sizeBytes) || body.sizeBytes < 1 || body.sizeBytes > 1024 * 1024) throw new Error('Requested chunk exceeds bound');
        const leased = [...this.sentHeads.values()].find(sent => sent.peer === peer && sent.expires > Date.now() &&
          sent.head.room.payload.id === p.roomId && (sent.head.manifest.hash === body.hash || sent.head.manifest.chunks.some(chunk => chunk.hash === body.hash)));
        const bytes = await authorizedBytes(this.service, state, leased?.head ?? head, body.hash);
        if (bytes.length !== body.sizeBytes) throw new Error('Requested size differs from artifact');
        await this.control(peer, 'ready', p.roomId, policyHash, p.requestId, body);
        await sendFrames(this.transport, peer, p.requestId, bytes, async () => {
          if (!this.retention(p.roomId) || this.closed) throw new Error('Serving stopped or its retention expired');
          const current = await this.service.get(p.roomId);
          requirePublicTransfer(current, this.service.identity.keyId, record.issuer);
          if (currentPolicy(current).recordHash !== policyHash) throw new Error('Room policy changed while serving');
        });
        this.metrics.sentBytes += bytes.length;
      } catch (error) { await this.control(peer, 'error', p.roomId, p.policyHash, p.requestId, String(error)); }
    }
  }
  async discover(roomId: string, expectedRoot?: string, signal?: AbortSignal) {
    const peers = this.transport.peers().slice(0, 8);
    const results = await Promise.allSettled(peers.map(peer =>
      this.request(peer, 'discover', roomId, null, {}, { signal })));
    const responded = new Set<string>();
    for (const [index, result] of results.entries()) {
      if (result.status === 'rejected') { this.heads.delete(peers[index] + ':' + roomId); this.failure('discover', result.reason, roomId); }
      else responded.add(peers[index]);
    }
    const heads = [...this.heads.values()].filter(r => responded.has(r.peer) && r.head.room.payload.id === roomId && Date.parse(r.expiresAt) > Date.now());
    if (!heads.length) throw new Error('No authorized room peers responded');
    if (expectedRoot && heads.some(r => r.head.room.recordHash !== expectedRoot)) throw new Error('Room invitation root mismatch');
    return heads;
  }
  async fetchArtifact(roomId: string, manifest: ChunkManifest, signal?: AbortSignal): Promise<Uint8Array> {
    validateManifest(manifest);
    try { return await reconstruct(manifest, this.service.store); } catch { /* exact missing chunks are fetched below */ }
    for (const [index, chunk] of manifest.chunks.entries()) {
      if (signal?.aborted) throw new Error('Peer recovery cancelled');
      const cached = await this.service.store.getBytes(chunk.hash);
      if (cached?.length === chunk.sizeBytes && await digestBytes(cached) === chunk.hash) continue;
      let candidates = [...this.heads.values()].filter(r => r.head.room.payload.id === roomId && this.transport.peers().includes(r.peer) &&
        r.head.inventory.some(ref => ref.hash === chunk.hash || ref.hash === manifest.hash)).sort((a, b) => a.peer.localeCompare(b.peer));
      if (!candidates.length) throw new Error('No authorized custody for chunk ' + chunk.hash);
      // Rotate preferred custody per chunk: one available peer is sufficient,
      // while multiple peers contribute without split-model computation.
      candidates = [...candidates.slice(index % candidates.length), ...candidates.slice(0, index % candidates.length)];
      let accepted = false;
      for (const candidate of candidates) {
        try {
          // Keep a full request budget inside the signed custody lease. The
          // receive path still rejects expired or changed policy before commit.
          if (Date.parse(candidate.expiresAt) <= Date.now() + REQUEST_TIMEOUT_MS) await this.request(candidate.peer, 'discover', roomId, null, {}, { signal });
          const current = this.heads.get(candidate.peer + ':' + roomId)!;
          await this.request(candidate.peer, 'get', roomId, current.head.policies.at(-1)!.recordHash, chunk,
            { hash: chunk.hash, size: chunk.sizeBytes, signal });
          accepted = true; break;
        } catch (error) { this.metrics.retries++; this.failure('chunk', error, chunk.hash); }
      }
      if (!accepted) throw new Error('All contributions failed for chunk ' + chunk.hash);
    }
    return reconstruct(manifest, this.service.store);
  }
  async sync(roomId: string, expectedRoot: string, signal?: AbortSignal) {
    const heads = await this.discover(roomId, expectedRoot, signal);
    let completed = 0;
    for (const remote of heads.sort((a, b) => b.head.policies.length - a.head.policies.length || a.peer.localeCompare(b.peer))) {
      try {
      if (this.acceptedHeads.has(remote.head.manifest.hash) && await this.service.store.load(roomId)) {
        await this.acknowledge(remote); completed++; continue;
      }
      const bytes = await this.fetchArtifact(roomId, remote.head.manifest, signal);
      const bundle = parseCanonical<RoomBundle>(new TextDecoder().decode(bytes), 32 * 1024 * 1024);
      if (bundle.schema !== 'd4da.room-bundle/v1' || bundle.completeness !== 'metadata-only' || bundle.artifacts.length ||
          bundle.state.room.recordHash !== expectedRoot) throw new Error('Peer metadata differs from the room invitation');
      for (const manifest of sharedManifests(bundle.state)) await this.fetchArtifact(roomId, manifest, signal);
      for (const source of remote.head.sources) await this.fetchArtifact(roomId, source, signal);
      await mergePeerRoom(this.service, bundle.state);
      this.acceptedHeads.add(remote.head.manifest.hash);
      await this.acknowledge(remote); completed++;
      } catch (error) { this.failure('sync-head', error, remote.head.manifest.hash); }
    }
    if (!completed) throw new Error('No complete peer room could be accepted');
    if (this.failures.length || this.transfers.length || this.quarantine.length) {
      await this.service.mutate(roomId, async state => {
        for (const failure of this.failures) if (!state.failures.some(f => canonicalize(f) === canonicalize(failure))) state.failures.push(failure);
        for (const receipt of this.transfers.filter(r => r.payload.roomId === roomId)) {
          if (!state.transfers?.some(r => r.recordHash === receipt.recordHash)) state.transfers = [...state.transfers ?? [], receipt];
        }
        for (const contribution of this.quarantine) {
          if (contribution.roomId !== roomId) continue;
          if (!state.quarantine?.some(q => canonicalize(q) === canonicalize(contribution))) state.quarantine = [...state.quarantine ?? [], contribution];
        }
      });
    }
    this.changed(); return this.service.get(roomId);
  }
  private async acknowledge(remote: RemoteHead) {
    const existing = (await this.service.get(remote.head.room.payload.id)).deliveries?.find(receipt =>
      receipt.payload.manifestHash === remote.head.manifest.hash && receipt.payload.sender === remote.issuer &&
      receipt.payload.receiver === this.service.identity.keyId && receipt.payload.policyHash === remote.head.policies.at(-1)!.recordHash);
    const receipt = existing ?? await signRecord(DELIVERY_SCHEMA, { roomId: remote.head.room.payload.id,
      policyHash: remote.head.policies.at(-1)!.recordHash, manifestHash: remote.head.manifest.hash,
      sender: remote.issuer, receiver: this.service.identity.keyId, acceptedAt: new Date().toISOString() } satisfies RoomDelivery, this.service.identity);
    await this.service.mutate(receipt.payload.roomId, async state => {
      await validateCustodyRecord(state, receipt);
      if (!state.deliveries?.some(record => record.recordHash === receipt.recordHash)) state.deliveries = [...state.deliveries ?? [], receipt];
    });
    // Acknowledgement follows the durable room commit. Failed delivery does not
    // undo acceptance; a future discovery retries the same immutable history.
    try { await this.control(remote.peer, 'receipt', receipt.payload.roomId, receipt.payload.policyHash, crypto.randomUUID(), receipt); }
    catch (error) { this.failure('acknowledge', error, receipt.recordHash); }
  }
  close() {
    this.closed = true; this.stopListening(); this.subscription();
    for (const seed of this.serving.values()) clearTimeout(seed.timer);
    this.serving.clear();
    for (const id of [...this.pending.keys()]) this.finish(id, null, new Error('Room network closed'));
    this.heads.clear(); this.ownHeads.clear(); this.sentHeads.clear(); this.changed();
  }
}
