import { createForecastProviderAdvert, createForecastIntent, assignForecastJob, validateForecastAssignment,
  createForecastReceipt, verifyForecastReceipt, acceptForecastAgreement, createSignedPeerMessage,
  verifyForecastPeerMessage, PEER_MESSAGE_TYPES, hashDopplerEvidence,
  type ProviderAdvert, type PeerMessage, type ForecastModel, type ForecastIntent, type ForecastAssignment,
  type ForecastReceipt, type ForecastExecution, type RouteDecision, type ForecastEpisode } from '@reploid/poolday-forecast';
import { canonicalize, digestRecord, parseCanonical, signRecord } from '../lib/signed-record';
import { makeArtifact } from './artifacts';
import { prepareForecastRuns, type ForecastExecutor, validateOutput } from './forecast';
import { validateHistory } from './forecast-history';
import { requireJobDomain } from './job-history';
import { currentPolicy, requireAllowed } from './policy';
import { pooldayModel, pooldayRequest } from './poolday-model';
import type { RoomPeers } from './peers';
import type { RoomTransport } from './peer-wire';
import { RoomService, utcNow } from './room';
import { WorkerForecastExecutor } from './worker-executor';
import { RESULT_SCHEMA, type ExecutionCosts, type ForecastResult, type RoomState } from './types';

type AssignmentBody = { assignment: ForecastAssignment; intent: ForecastIntent; advert: ProviderAdvert; route: RouteDecision };
type ResultBody = { assignmentHash: string; receipt: ForecastReceipt | null; error: string | null };
type OwnedExecutor = ForecastExecutor & { close(): void };
type Pending = { provider: string; peer: string; resolve: (receipt: ForecastReceipt) => void;
  reject: (error: Error) => void; cleanup: () => void; messages: PeerMessage[] };

/** Optional complete jobs over the same channels, using original Poolday records. */
export class RoomJobs {
  readonly providers = new Map<string, { peer: string; advert: ProviderAdvert }>();
  readonly failures: string[] = [];
  readonly metrics = { sentControlBytes: 0, receivedControlBytes: 0, rejectedMessages: 0 };
  private identities = new Map<string, string>();
  private providing = new Set<string>();
  private active = new Map<string, { roomId: string; requester: string; controller: AbortController }>();
  private pending = new Map<string, Pending>();
  private model: ForecastModel | null = null;
  private executor: OwnedExecutor | null = null;
  private closed = false;
  private requesting = false;
  private seen = new Map<string, number>();
  private listeners = new Set<() => void>();
  private queued = 0;
  private stopped: () => void;
  private unsubscribe: () => void;
  private timer: ReturnType<typeof setInterval>;

  constructor(readonly service: RoomService, readonly transport: RoomTransport, readonly peers: RoomPeers,
    private makeExecutor: () => OwnedExecutor = () => new WorkerForecastExecutor()) {
    this.stopped = transport.subscribe((peer, text) => {
      if (typeof text !== 'string' || text.length > 65536 || this.queued >= 32 || this.closed) return;
      let message: PeerMessage;
      try { message = parseCanonical<PeerMessage>(text, 65536); } catch { return; }
      if (message.peerControlVersion !== 'reploid_peer_control/v1') return;
      this.queued++;
      this.metrics.receivedControlBytes += new TextEncoder().encode(text).length;
      void this.receive(peer, message).catch(error => { this.metrics.rejectedMessages++; this.failure(error); })
        .finally(() => { this.queued--; });
    });
    this.unsubscribe = service.subscribe(state => {
      for (const active of this.active.values()) if (state.room.payload.id === active.roomId) {
        try { requireAllowed(state, service.identity.keyId, 'execute'); }
        catch { active.controller.abort(new Error('Room revoked execution permission')); }
      }
    });
    this.timer = setInterval(() => {
      for (const [id, value] of this.providers) if (!transport.peers().includes(value.peer) || Date.parse(value.advert.expiresAt) <= Date.now()) this.providers.delete(id);
      if (this.providing.size) void this.advertise().catch(error => this.failure(error));
      this.changed();
    }, 10000);
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private changed() { for (const listener of this.listeners) listener(); }
  private failure(error: unknown) { this.failures.push(String(error)); if (this.failures.length > 1000) this.failures.shift(); this.changed(); }
  isProviding(roomId: string) { return this.providing.has(roomId); }
  private identity() { return this.service.identity; }
  private async send(peer: string, type: string, body: object, recipient: string | null, expiresAt = new Date(Date.now() + 60000).toISOString()) {
    const identity = this.identity();
    const message = await createSignedPeerMessage({ type, fromPeerId: identity.keyId, publicKey: identity.publicKey,
      privateKey: identity.privateKey, toPeerId: recipient, body, expiresAt });
    this.sendOriginal(peer, message); return message;
  }
  private sendOriginal(peer: string, message: unknown) {
    const text = canonicalize(message), bytes = new TextEncoder().encode(text).length;
    if (this.closed || bytes > 65536 || this.transport.bufferedBytes(peer) > 256 * 1024 || !this.transport.send(peer, text)) throw new Error('Peer control unavailable or over its byte budget');
    this.metrics.sentControlBytes += bytes;
  }
  async discover() {
    for (const peer of this.transport.peers()) await this.send(peer, PEER_MESSAGE_TYPES.HEARTBEAT,
      { schema: 'reploid.pool.forecast-discovery/v1' }, null);
  }
  async provide(roomId: string, enabled: boolean) {
    if (enabled) {
      const state = await this.service.get(roomId);
      requireAllowed(state, this.identity().keyId, 'read');
      if (currentPolicy(state).payload.visibility !== 'public') throw new Error('Only explicitly public rooms can offer peer forecasting');
      this.model = await pooldayModel(this.service.store);
      this.executor ??= this.makeExecutor(); this.providing.add(roomId);
      await this.advertise();
    } else {
      this.providing.delete(roomId);
      for (const value of this.active.values()) if (value.roomId === roomId) value.controller.abort(new Error('Provider stopped contribution'));
      if (!this.providing.size) { this.executor?.close(); this.executor = null; }
      await this.advertise();
    }
    this.changed();
  }
  private async advertise(peer?: string) {
    if (!this.model || this.closed) return;
    const advert = await createForecastProviderAdvert({ identity: this.identity(), model: this.model,
      expiresAt: new Date(Date.now() + 60000).toISOString(), availability: { acceptingJobs: this.providing.size > 0,
        activeJobs: this.active.size, maxConcurrentJobs: 1, maxJobMs: 120000, expectedLatencyMs: null } });
    for (const target of peer ? [peer] : this.transport.peers()) this.sendOriginal(target, advert);
  }
  private async receive(peer: string, incoming: PeerMessage) {
    const broadcast = incoming.type === PEER_MESSAGE_TYPES.PROVIDER_ADVERT || incoming.type === PEER_MESSAGE_TYPES.HEARTBEAT;
    const message = await verifyForecastPeerMessage(incoming, { type: incoming.type, recipient: broadcast ? incoming.toPeerId : this.identity().keyId });
    if (this.closed || !this.transport.peers().includes(peer)) return;
    if (message.toPeerId !== null && message.toPeerId !== this.identity().keyId) throw new Error('Wrong job control recipient');
    const prior = this.identities.get(peer);
    if (prior && prior !== message.fromPeerId) throw new Error('Signing identity changed on an established channel');
    this.identities.set(peer, message.fromPeerId);
    for (const [hash, expiry] of this.seen) if (expiry <= Date.now()) this.seen.delete(hash);
    if (this.seen.has(message.messageHash)) return;
    if (this.seen.size >= 1024) throw new Error('Peer job replay window is full');
    this.seen.set(message.messageHash, Date.parse(message.expiresAt));
    if (message.type === PEER_MESSAGE_TYPES.PROVIDER_ADVERT) {
      const advert = message as ProviderAdvert;
      if (advert.body.providerId !== advert.fromPeerId || !Array.isArray(advert.body.models) || advert.body.models.length !== 1) throw new Error('Malformed provider advertisement');
      if (this.providers.size >= 8 && !this.providers.has(advert.fromPeerId)) throw new Error('Provider discovery bound reached');
      this.providers.set(advert.fromPeerId, { peer, advert }); this.changed();
    } else if (message.type === PEER_MESSAGE_TYPES.HEARTBEAT) {
      if (message.body.schema === 'reploid.pool.forecast-discovery/v1') await this.advertise(peer);
      else if (message.body.schema === 'reploid.pool.forecast-cancel/v1') {
        const active = this.active.get(String(message.body.assignmentHash));
        if (active?.requester === message.fromPeerId) active.controller.abort(new Error('Requester cancelled this complete job'));
      }
    } else if (message.type === PEER_MESSAGE_TYPES.ASSIGNMENT_CLAIM) {
      await this.execute(peer, message as unknown as PeerMessage<AssignmentBody>);
    } else if (message.type === PEER_MESSAGE_TYPES.EXECUTION_RESULT) {
      const body = message.body as unknown as ResultBody, pending = this.pending.get(body.assignmentHash);
      if (!pending || pending.peer !== peer || pending.provider !== message.fromPeerId) throw new Error('Unrequested complete job result');
      pending.messages.push(message);
      this.pending.delete(body.assignmentHash); pending.cleanup();
      if (body.receipt && body.error === null) pending.resolve(body.receipt);
      else pending.reject(new Error(typeof body.error === 'string' ? body.error.slice(0, 4096) : 'Malformed peer result'));
    }
  }
  private async execute(peer: string, message: PeerMessage<AssignmentBody>) {
    const { assignment, intent, advert, route } = message.body;
    if (message.fromPeerId !== intent.fromPeerId || assignment.providerId !== this.identity().keyId ||
        !this.providing.has(intent.body.domain.roomId) || this.active.size >= 1 || !this.executor) throw new Error('Provider did not opt into this complete job or has no capacity');
    const controller = new AbortController(), executor = this.executor;
    const timer = setTimeout(() => controller.abort(new Error('Provider execution budget expired')), Math.min(120000, assignment.providerLimits.maxJobMs));
    const stopExecutor = () => { executor.close(); if (this.executor === executor) this.executor = null; };
    controller.signal.addEventListener('abort', stopExecutor, { once: true });
    this.active.set(assignment.assignmentHash, { roomId: intent.body.domain.roomId, requester: intent.fromPeerId, controller });
    const started = performance.now(), beforeBytes = this.peers.metrics.acceptedBytes;
    let receipt: ForecastReceipt | null = null, error: string | null = null;
    try {
      const expectedModel = await pooldayModel(this.service.store);
      await validateForecastAssignment({ assignment, intent, advert, route, expectedModel });
      await this.peers.sync(intent.body.domain.roomId, intent.body.domain.roomRoot, controller.signal);
      const state = await this.service.get(intent.body.domain.roomId);
      await validateHistory(state, this.service.store);
      const run = await requireJobDomain(state, intent);
      const request = await pooldayRequest(run.payload, assignment);
      const preparationMs = performance.now() - started;
      if (controller.signal.aborted) throw controller.signal.reason;
      const executed = await executor.execute(run.payload, controller.signal, { assignmentHash: request.assignmentHash });
      await requireJobDomain(await this.service.get(state.room.payload.id), intent);
      if (controller.signal.aborted || this.closed || !this.providing.has(state.room.payload.id)) throw new Error('Peer execution no longer authorized');
      if (!executed.modelReceipt) throw new Error('Actual Doppler execution receipt is required');
      receipt = await createForecastReceipt({ identity: this.identity(), assignment, request, output: executed.output,
        executionReceipt: executed.modelReceipt, costs: { ...executed.costs,
          preparationMs: executed.costs.preparationMs + preparationMs, relayBytes: null } });
      await this.archive(state.room.payload.id, { assignment, intent, advert, route, receipt,
        receivedArtifactBytes: this.peers.metrics.acceptedBytes - beforeBytes });
    } catch (failure) {
      error = String(failure).slice(0, 4096); this.failure(error);
      await this.service.recordFailure(intent.body.domain.roomId, 'peer-execute', failure, assignment.assignmentHash);
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener('abort', stopExecutor); this.active.delete(assignment.assignmentHash);
      if (!this.executor && this.providing.size && !this.closed) this.executor = this.makeExecutor();
    }
    if (!this.closed) await this.send(peer, PEER_MESSAGE_TYPES.EXECUTION_RESULT, { assignmentHash: assignment.assignmentHash, receipt, error } satisfies ResultBody, intent.fromPeerId);
    this.changed();
  }
  private async archive(roomId: string, records: unknown) {
    const bytes = new TextEncoder().encode(canonicalize(records));
    if (bytes.length > 1024 * 1024) throw new Error('Peer job evidence exceeds the archive budget');
    const artifact = await makeArtifact(bytes);
    for (const [hash, part] of artifact.artifacts) await this.service.store.putBytes(hash, part);
    await this.service.mutate(roomId, async state => {
      const manifests = new Map((state.pooldayArtifacts ?? []).map(m => [m.hash, m]));
      if (manifests.size >= 4096) throw new Error('Peer job archive is full');
      manifests.set(artifact.manifest.hash, artifact.manifest); state.pooldayArtifacts = [...manifests.values()];
    });
    return artifact.manifest.hash;
  }
  private request(peer: string, body: AssignmentBody, messages: PeerMessage[], signal: AbortSignal): Promise<ForecastReceipt> {
    const { assignment } = body;
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const cancel = () => {
        const pending = this.pending.get(assignment.assignmentHash); if (!pending) return;
        this.pending.delete(assignment.assignmentHash); pending.cleanup(); reject(new Error('Complete job cancelled or expired'));
        void this.send(peer, PEER_MESSAGE_TYPES.HEARTBEAT, { schema: 'reploid.pool.forecast-cancel/v1', assignmentHash: assignment.assignmentHash }, assignment.providerId).catch(e => this.failure(e));
      };
      const timer = setTimeout(cancel, Math.min(assignment.providerLimits.maxJobMs, Date.parse(assignment.expiresAt) - Date.now()));
      signal.addEventListener('abort', cancel, { once: true });
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', cancel); };
      this.pending.set(assignment.assignmentHash, { peer, provider: assignment.providerId, resolve, reject, cleanup, messages });
      void this.send(peer, PEER_MESSAGE_TYPES.ASSIGNMENT_CLAIM, body, assignment.providerId, assignment.expiresAt).then(message => {
        messages.push(message as unknown as PeerMessage);
      }).catch(error => { this.pending.delete(assignment.assignmentHash); cleanup(); reject(error); });
    });
  }
  async run(roomId: string, providerIds: string[], replicas: number, signal?: AbortSignal) {
    if (this.closed || this.requesting) throw new Error('A complete forecast request is already active or closed');
    this.requesting = true;
    const controller = new AbortController(); const cancel = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', cancel, { once: true }); if (signal?.aborted) cancel();
    const messages: PeerMessage[] = [], executions: ForecastExecution[] = [];
    let intent: ForecastIntent | null = null;
    let planned: Awaited<ReturnType<typeof assignForecastJob>> | null = null;
    const started = performance.now(), before = this.metrics.sentControlBytes + this.metrics.receivedControlBytes;
    try {
      const state = await this.service.get(roomId); requireAllowed(state, this.identity().keyId, 'contribute');
      const model = await pooldayModel(this.service.store);
      const local = new WorkerForecastExecutor();
      let record;
      try { [record] = await prepareForecastRuns(this.service, roomId, local, ['chronos-bolt-tiny']); }
      finally { local.close(); }
      const policy = currentPolicy(state);
      intent = await createForecastIntent({ identity: this.identity(), model,
        domain: { roomId, roomRoot: state.room.recordHash, policyHash: policy.recordHash, runHash: record.recordHash, snapshotHash: record.payload.snapshotHash },
        config: { horizon: record.payload.horizon, quantiles: record.payload.quantiles, stepMs: record.payload.stepMs, lastObservation: record.payload.snapshot.timestamps.at(-1)! },
        policy: { schema: 'reploid.pool.forecast-policy/v1', id: policy.recordHash, sensitivity: 'public', providerIds,
          replicas, maxJobMs: policy.payload.maxJobMs, absoluteTolerance: 0.002, relativeTolerance: 0.0002 },
        expiresAt: new Date(Date.now() + Math.min(240000, policy.payload.maxJobMs + 30000)).toISOString() });
      await requireJobDomain(await this.service.get(roomId), intent);
      const adverts = providerIds.map(id => this.providers.get(id)?.advert).filter((advert): advert is ProviderAdvert => !!advert);
      planned = await assignForecastJob({ intent, adverts, expectedModel: model, assignmentAttemptId: crypto.randomUUID() });
      await this.archive(roomId, { intent, adverts, ...planned });
      if (!planned.ok) throw new Error(planned.reason);
      await this.peers.enable(roomId);
      const frozenIntent = intent, route = planned.route;
      const outcomes = await Promise.allSettled(planned.assignments.map(async assignment => {
        const provider = this.providers.get(assignment.providerId);
        if (!provider) throw new Error('Selected provider disappeared');
        const receipt = await this.request(provider.peer, { assignment, intent: frozenIntent, advert: provider.advert, route }, messages, controller.signal);
        const request = await pooldayRequest(record.payload, assignment);
        const execution: ForecastExecution = { assignment, advert: provider.advert, route, request, receipt };
        executions.push(execution);
        await verifyForecastReceipt({ ...execution, expectedModel: model });
        return execution;
      }));
      for (const outcome of outcomes) if (outcome.status === 'rejected') throw outcome.reason;
      executions.sort((a, b) => planned!.assignments.findIndex(v => v.assignmentId === a.assignment.assignmentId) - planned!.assignments.findIndex(v => v.assignmentId === b.assignment.assignmentId));
      if (controller.signal.aborted) throw new Error('Complete forecast cancelled before acceptance');
      await requireJobDomain(await this.service.get(roomId), intent);
      const verificationStart = performance.now();
      const accepted = await acceptForecastAgreement({ identity: this.identity(), intent, executions, expectedModel: model });
      const verificationMs = performance.now() - verificationStart;
      const episode: ForecastEpisode = { intent, executions, agreement: accepted.agreement, acceptance: accepted.acceptance };
      const costs: ExecutionCosts = { durationMs: performance.now() - started,
        preparationMs: accepted.verified.reduce((sum, entry) => sum + entry.costs.preparationMs, 0),
        inputBytes: accepted.verified.reduce((sum, entry) => sum + entry.costs.inputBytes, 0),
        outputBytes: accepted.verified.reduce((sum, entry) => sum + entry.costs.outputBytes, 0),
        modelBytes: accepted.verified.reduce((sum, entry) => sum + entry.costs.modelBytes, 0),
        retries: 0, replicas: executions.length, verificationMs, relayBytes: null, energyJoules: null,
        controlBytes: this.metrics.sentControlBytes + this.metrics.receivedControlBytes - before, reviewMs: null };
      const signed = await this.service.mutate(roomId, async current => {
        await requireJobDomain(current, frozenIntent);
        validateOutput(record.payload, accepted.output);
        const result = await signRecord(RESULT_SCHEMA, { roomId, runHash: record.recordHash, attemptId: crypto.randomUUID(),
          completedAt: utcNow(), executor: executions[0].assignment.providerId, execution: 'peer', backend: 'doppler-pack/browser-webgpu',
          output: accepted.output, costs, acceptance: 'accepted', comparison: null,
          poolday: { assignmentHash: await hashDopplerEvidence(executions[0].assignment), providerReceiptHash: accepted.agreement.receiptHashes[0],
            acceptanceHash: accepted.acceptanceHash }, modelReceipt: executions[0].receipt.forecast.executionReceipt } satisfies ForecastResult, this.identity());
        current.poolday = [...current.poolday ?? [], episode]; current.results.push(result);
        current.outbox.push({ id: crypto.randomUUID(), kind: 'result', hash: result.recordHash }); return result;
      });
      await this.archive(roomId, { ...episode, messages, costs }); return signed;
    } catch (error) {
      const reference = await this.archive(roomId, { intent, planned, messages, executions, failure: String(error), elapsedMs: performance.now() - started });
      await this.service.recordFailure(roomId, 'peer-forecast', error, reference); throw error;
    } finally { controller.abort(); signal?.removeEventListener('abort', cancel); this.requesting = false; this.changed(); }
  }
  close() {
    this.closed = true; this.stopped(); this.unsubscribe(); clearInterval(this.timer);
    for (const job of this.active.values()) job.controller.abort(new Error('Job service closed'));
    for (const job of this.pending.values()) { job.cleanup(); job.reject(new Error('Job service closed')); }
    this.pending.clear(); this.executor?.close(); this.executor = null; this.providing.clear(); this.changed();
  }
}
