import { createForecastProviderAdvert, createForecastIntent, assignForecastJob, validateForecastAssignment,
  createForecastReceipt, verifyForecastReceipt, acceptForecastAgreement, createSignedPeerMessage,
  verifyForecastPeerMessage, PEER_MESSAGE_TYPES, hashDopplerEvidence,
  type ProviderAdvert, type PeerMessage, type ForecastModel, type ForecastIntent, type ForecastAssignment,
  type ForecastReceipt, type ForecastExecution, type RouteDecision, type ForecastEpisode } from '@reploid/poolday-forecast';
import { canonicalize, digestRecord, parseCanonical, signRecord } from '../lib/signed-record';
import { makeArtifact } from './artifacts';
import { prepareForecastRuns, executeForecastRun, type ForecastExecutor, validateOutput } from './forecast';
import { validateHistory } from './forecast-history';
import { requireJobDomain } from './job-history';
import { currentPolicy, requireAllowed } from './policy';
import { pooldayModel, pooldayRequest } from './poolday-model';
import type { RoomPeers } from './peers';
import type { RoomTransport } from './peer-wire';
import { RoomService, utcNow } from './room';
import { WorkerForecastExecutor } from './worker-executor';
import { RESULT_SCHEMA, requireHash, type ChunkManifest, type ExecutionCosts, type ForecastResult, type RoomState } from './types';

type AssignmentBody = { assignment: ForecastAssignment; intent: ForecastIntent; advert: ProviderAdvert; route: RouteDecision };
type ResultBody = { assignmentHash: string; receipt: ForecastReceipt | null; error: string | null };
type OwnedExecutor = ForecastExecutor & { close(): void };
type Pending = { provider: string; peer: string; resolve: (receipt: ForecastReceipt) => void;
  reject: (error: Error) => void; cleanup: () => void; messages: PeerMessage[] };

/** Optional complete jobs over the same channels, using original Poolday records. */
export class RoomJobs {
  readonly providers = new Map<string, { peer: string; advert: ProviderAdvert }>();
  readonly failures: string[] = [];
  readonly metrics = { sentControlBytes: 0, receivedControlBytes: 0, rejectedMessages: 0, cancelledAssignments: 0 };
  private identities = new Map<string, string>();
  private providing = new Set<string>();
  private active = new Map<string, { roomId: string; requester: string; controller: AbortController }>();
  private pending = new Map<string, Pending>();
  private cancelled = new Map<string, number>();
  private model: ForecastModel | null = null;
  private executor: OwnedExecutor | null = null;
  private closed = false;
  private requesting = false;
  private requestController: AbortController | null = null;
  private seen = new Map<string, number>();
  private listeners = new Set<() => void>();
  private queued = 0;
  private stopped: () => void;
  private unsubscribe: () => void;
  private timer: ReturnType<typeof setInterval>;

  constructor(readonly service: RoomService, readonly transport: RoomTransport,
    readonly peers: Pick<RoomPeers, 'metrics' | 'sync' | 'enable' | 'retention' | 'disable'>,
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
      for (const [id, pending] of this.pending) if (!transport.peers().includes(pending.peer)) {
        this.pending.delete(id); pending.cleanup(); pending.reject(new Error('Assigned forecast provider disconnected'));
      }
      if (this.providing.size) void this.advertise().catch(error => this.failure(error));
      this.changed();
    }, 10000);
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private changed() { for (const listener of this.listeners) listener(); }
  private failure(error: unknown) { this.failures.push(String(error)); if (this.failures.length > 1000) this.failures.shift(); this.changed(); }
  isProviding(roomId: string) { return this.providing.has(roomId); }
  private identity() { return this.service.identity; }
  private async send(peer: string, type: string, body: object, recipient: string | null,
    expiresAt = new Date(Date.now() + 60000).toISOString(), signal?: AbortSignal) {
    const identity = this.identity();
    const message = await createSignedPeerMessage({ type, fromPeerId: identity.keyId, publicKey: identity.publicKey,
      privateKey: identity.privateKey, toPeerId: recipient, body, expiresAt });
    signal?.throwIfAborted();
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
    for (const [key, expiry] of this.cancelled) if (expiry <= Date.now()) this.cancelled.delete(key);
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
        const hash = message.body.assignmentHash; requireHash(hash);
        const key = message.fromPeerId + ':' + hash;
        if (!this.cancelled.has(key) && this.cancelled.size >= 1024) throw new Error('Complete job cancellation window is full');
        if (!this.cancelled.has(key)) this.metrics.cancelledAssignments++;
        this.cancelled.set(key, Math.max(this.cancelled.get(key) ?? 0, Date.parse(message.expiresAt)));
        const active = this.active.get(hash);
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
    if (this.cancelled.has(message.fromPeerId + ':' + assignment.assignmentHash)) throw new Error('Requester cancelled this complete job before admission');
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
      controller.signal.throwIfAborted();
      await this.archive(state.room.payload.id, { assignment, intent, advert, route, receipt,
        receivedArtifactBytes: this.peers.metrics.acceptedBytes - beforeBytes });
    } catch (failure) {
      receipt = null;
      error = String(failure).slice(0, 4096); this.failure(error);
      await this.service.recordFailure(intent.body.domain.roomId, 'peer-execute', failure, assignment.assignmentHash);
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener('abort', stopExecutor); this.active.delete(assignment.assignmentHash);
      if (!this.executor && this.providing.size && !this.closed) this.executor = this.makeExecutor();
    }
    if (!this.closed) await this.send(peer, PEER_MESSAGE_TYPES.EXECUTION_RESULT, { assignmentHash: assignment.assignmentHash, receipt, error } satisfies ResultBody, intent.fromPeerId);
    this.changed();
  }
  private async prepareArchive(records: unknown) {
    const bytes = new TextEncoder().encode(canonicalize(records));
    if (bytes.length > 1024 * 1024) throw new Error('Peer job evidence exceeds the archive budget');
    return makeArtifact(bytes);
  }
  private attachArchive(state: RoomState, manifest: ChunkManifest) {
    const manifests = new Map((state.pooldayArtifacts ?? []).map(m => [m.hash, m]));
    if (manifests.size >= 4096 && !manifests.has(manifest.hash)) throw new Error('Peer job archive is full');
    manifests.set(manifest.hash, manifest); state.pooldayArtifacts = [...manifests.values()];
  }
  private async archive(roomId: string, records: unknown) {
    const artifact = await this.prepareArchive(records);
    await this.service.mutate(roomId, async state => this.attachArchive(state, artifact.manifest), { artifacts: artifact.artifacts });
    return artifact.manifest.hash;
  }
  private request(peer: string, body: AssignmentBody, messages: PeerMessage[], signal: AbortSignal): Promise<ForecastReceipt> {
    const { assignment } = body;
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const dispatch = new AbortController();
      const cancel = () => {
        dispatch.abort(new Error('Complete job cancelled before dispatch'));
        const pending = this.pending.get(assignment.assignmentHash); if (!pending) return;
        this.pending.delete(assignment.assignmentHash); pending.cleanup(); reject(new Error('Complete job cancelled or expired'));
        void this.send(peer, PEER_MESSAGE_TYPES.HEARTBEAT, { schema: 'reploid.pool.forecast-cancel/v1', assignmentHash: assignment.assignmentHash },
          assignment.providerId, assignment.expiresAt).catch(e => this.failure(e));
      };
      const timer = setTimeout(cancel, Math.min(assignment.providerLimits.maxJobMs, Date.parse(assignment.expiresAt) - Date.now()));
      signal.addEventListener('abort', cancel, { once: true });
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', cancel); };
      this.pending.set(assignment.assignmentHash, { peer, provider: assignment.providerId, resolve, reject, cleanup, messages });
      void this.send(peer, PEER_MESSAGE_TYPES.ASSIGNMENT_CLAIM, body, assignment.providerId, assignment.expiresAt, dispatch.signal).then(message => {
        messages.push(message as unknown as PeerMessage);
      }).catch(error => { this.pending.delete(assignment.assignmentHash); cleanup(); reject(error); });
    });
  }
  async run(roomId: string, providerIds: string[], replicas: number, signal?: AbortSignal) {
    if (this.closed || this.requesting) throw new Error('A complete forecast request is already active or closed');
    this.requesting = true;
    const controller = new AbortController(); const cancel = () => controller.abort(signal?.reason);
    this.requestController = controller;
    signal?.addEventListener('abort', cancel, { once: true }); if (signal?.aborted) cancel();
    const messages: PeerMessage[] = [], executions: ForecastExecution[] = [];
    let intent: ForecastIntent | null = null;
    let planned: Awaited<ReturnType<typeof assignForecastJob>> | null = null;
    let jobRetention: string | null = null;
    const started = performance.now(), before = this.metrics.sentControlBytes + this.metrics.receivedControlBytes;
    try {
      const state = await this.service.get(roomId); requireAllowed(state, this.identity().keyId, 'contribute');
      controller.signal.throwIfAborted();
      if ((state.pooldayArtifacts?.length ?? 0) > 4094) throw new Error('Peer job archive has no space for a complete attempt');
      const model = await pooldayModel(this.service.store);
      const local = new WorkerForecastExecutor();
      let record;
      try { [record] = await prepareForecastRuns(this.service, roomId, local, ['chronos-bolt-tiny'], { signal: controller.signal }); }
      finally { local.close(); }
      const policy = currentPolicy(state);
      intent = await createForecastIntent({ identity: this.identity(), model,
        domain: { roomId, roomRoot: state.room.recordHash, policyHash: policy.recordHash, runHash: record.recordHash, snapshotHash: record.payload.snapshotHash },
        config: { horizon: record.payload.horizon, quantiles: record.payload.quantiles, stepMs: record.payload.stepMs, lastObservation: record.payload.snapshot.timestamps.at(-1)! },
        policy: { schema: 'reploid.pool.forecast-policy/v1', id: policy.recordHash, sensitivity: 'public', providerIds,
          replicas, maxJobMs: policy.payload.maxJobMs, absoluteTolerance: 0.002, relativeTolerance: 0.0002 },
        expiresAt: new Date(Date.now() + Math.min(240000, policy.payload.maxJobMs + 30000)).toISOString() });
      await requireJobDomain(await this.service.get(roomId), intent);
      // Freeze the signed advertisements and their channels once. A discovery
      // refresh must not replace the advert hash sealed into this assignment.
      const providers = new Map(providerIds.flatMap(id => {
        const provider = this.providers.get(id);
        return provider ? [[id, structuredClone(provider)] as const] : [];
      }));
      const adverts = [...providers.values()].map(provider => provider.advert);
      planned = await assignForecastJob({ intent, adverts, expectedModel: model, assignmentAttemptId: crypto.randomUUID() });
      await this.archive(roomId, { intent, adverts, ...planned });
      if (!planned.ok) throw new Error(planned.reason);
      if (!this.peers.retention(roomId)) {
        jobRetention = new Date(Date.now() + Math.min(240000, policy.payload.maxJobMs + 30000)).toISOString();
        await this.peers.enable(roomId, jobRetention);
      }
      const frozenIntent = intent, route = planned.route;
      let firstFailure: { reason: unknown } | undefined;
      const outcomes = await Promise.allSettled(planned.assignments.map(async assignment => {
        try {
        const provider = providers.get(assignment.providerId);
        if (!provider) throw new Error('Selected provider disappeared');
        const receipt = await this.request(provider.peer, { assignment, intent: frozenIntent, advert: provider.advert, route }, messages, controller.signal);
        const request = await pooldayRequest(record.payload, assignment);
        const execution: ForecastExecution = { assignment, advert: provider.advert, route, request, receipt };
        executions.push(execution);
        await verifyForecastReceipt({ ...execution, expectedModel: model });
        return execution;
        } catch (reason) {
          // Agreement needs every assigned replica. Stop the other attempts as
          // soon as that is impossible, while still retaining their settled
          // records below. Otherwise a lost provider waits for another peer's
          // unrelated acquisition timeout before the requester sees failure.
          if (!firstFailure) { firstFailure = { reason }; controller.abort(reason); }
          throw reason;
        }
      }));
      if (firstFailure) throw firstFailure.reason;
      for (const outcome of outcomes) if (outcome.status === 'rejected') throw outcome.reason;
      executions.sort((a, b) => planned!.assignments.findIndex(v => v.assignmentId === a.assignment.assignmentId) - planned!.assignments.findIndex(v => v.assignmentId === b.assignment.assignmentId));
      if (controller.signal.aborted) throw new Error('Complete forecast cancelled before acceptance');
      await requireJobDomain(await this.service.get(roomId), intent);
      const verificationStart = performance.now();
      const accepted = await acceptForecastAgreement({ identity: this.identity(), intent, executions, expectedModel: model });
      controller.signal.throwIfAborted();
      const verificationMs = performance.now() - verificationStart;
      const episode: ForecastEpisode = { intent, executions, agreement: accepted.agreement, acceptance: accepted.acceptance };
      const costs: ExecutionCosts = { durationMs: performance.now() - started,
        preparationMs: accepted.verified.reduce((sum, entry) => sum + entry.costs.preparationMs, 0),
        inputBytes: accepted.verified.reduce((sum, entry) => sum + entry.costs.inputBytes, 0),
        outputBytes: accepted.verified.reduce((sum, entry) => sum + entry.costs.outputBytes, 0),
        modelBytes: accepted.verified.reduce((sum, entry) => sum + entry.costs.modelBytes, 0),
        retries: 0, replicas: executions.length, verificationMs, relayBytes: null, energyJoules: null,
        controlBytes: this.metrics.sentControlBytes + this.metrics.receivedControlBytes - before, reviewMs: null };
      const evidence = await this.prepareArchive({ ...episode, messages, costs });
      const signed = await this.service.mutate(roomId, async current => {
        this.attachArchive(current, evidence.manifest);
        await requireJobDomain(current, frozenIntent);
        validateOutput(record.payload, accepted.output);
        const result = await signRecord(RESULT_SCHEMA, { roomId, policyHash: currentPolicy(current).recordHash,
          runHash: record.recordHash, attemptId: crypto.randomUUID(),
          completedAt: utcNow(), executor: executions[0].assignment.providerId, execution: 'peer', backend: 'doppler-pack/browser-webgpu',
          output: accepted.output, costs, acceptance: 'accepted', comparison: null,
          poolday: { assignmentHash: await hashDopplerEvidence(executions[0].assignment), providerReceiptHash: accepted.agreement.receiptHashes[0],
            acceptanceHash: accepted.acceptanceHash }, modelReceipt: executions[0].receipt.forecast.executionReceipt } satisfies ForecastResult, this.identity());
        current.poolday = [...current.poolday ?? [], episode]; current.results.push(result);
        current.outbox.push({ id: crypto.randomUUID(), kind: 'result', hash: result.recordHash }); return result;
      }, { signal: controller.signal, artifacts: evidence.artifacts });
      return signed;
    } catch (error) {
      let reference: string | null = null;
      try { reference = await this.archive(roomId, { intent, planned, messages, executions, failure: String(error), elapsedMs: performance.now() - started }); }
      catch (archiveError) { await this.service.recordFailure(roomId, 'peer-evidence-storage', archiveError, intent?.messageHash ?? null); }
      await this.service.recordFailure(roomId, 'peer-forecast', error, reference); throw error;
    } finally {
      if (jobRetention && this.peers.retention(roomId) === jobRetention) this.peers.disable(roomId);
      controller.abort(); signal?.removeEventListener('abort', cancel); this.requestController = null; this.requesting = false; this.changed();
    }
  }
  async reproduce(roomId: string, signal?: AbortSignal) {
    const state = await this.service.get(roomId);
    const reference = state.results.filter(result => result.payload.execution === 'peer').at(-1);
    const run = state.runs.find(run => run.recordHash === reference?.payload.runHash);
    if (!run || !reference) throw new Error('No accepted peer forecast to reproduce');
    const executor = this.makeExecutor();
    try { return await executeForecastRun(this.service, run, executor, { signal, compareWith: reference.recordHash }); }
    finally { executor.close(); }
  }
  close() {
    this.closed = true; this.stopped(); this.unsubscribe(); clearInterval(this.timer);
    this.requestController?.abort(new Error('Job service closed'));
    for (const job of this.active.values()) job.controller.abort(new Error('Job service closed'));
    for (const job of this.pending.values()) { job.cleanup(); job.reject(new Error('Job service closed')); }
    this.pending.clear(); this.executor?.close(); this.executor = null; this.providing.clear(); this.changed();
  }
}
