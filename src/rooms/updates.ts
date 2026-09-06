import { issueComparison, type ForecastExecutor, type ForecastOptions } from './forecast';
import { allowed, currentPolicy } from './policy';
import { canonicalize } from '../lib/signed-record';
import { experimentHeads } from './experiments';
import { publishForecastStream } from './typed-streams';
import type { RoomService } from './room';
import type { ModelId, RoomState } from './types';

export interface UpdateStatus {
  phase: 'idle' | 'waiting' | 'running' | 'failed' | 'stopped' | 'limit';
  completedBatches: number;
  reason: string | null;
  sourceHead: string | null;
}

/** One bounded local subscription; immutable versions are never coalesced away. */
export class RoomUpdates {
  readonly status: UpdateStatus = { phase: 'idle', completedBatches: 0, reason: null, sourceHead: null };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private stopped = false;
  private pendingHead: string | null = null;
  private lastAttempt: string | null = null;
  private failedRecovery: string | null = null;
  private observation = 0;
  private abort: AbortController | undefined;
  private unsubscribe: () => void;
  private listeners = new Set<() => void>();

  constructor(readonly service: RoomService, readonly roomId: string, readonly executor: ForecastExecutor,
    readonly models: ModelId[], readonly options: { coalesceMs: number; maxBatches: number; experimentHash?: string; prepare?: ForecastOptions['prepare'] }) {
    if (!models.length || models.length > 4 || new Set(models).size !== models.length || !Number.isSafeInteger(options.coalesceMs) ||
        options.coalesceMs < 0 || options.coalesceMs > 5000 || !Number.isInteger(options.maxBatches) || options.maxBatches < 1 || options.maxBatches > 128) {
      throw new Error('Invalid room update budget');
    }
    this.unsubscribe = service.subscribe(state => {
      if (state.room.payload.id === roomId) void this.observe(state).catch(error => {
        if (!this.stopped) { this.status.phase = 'failed'; this.status.reason = String(error); this.changed(); }
      });
    });
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private changed() { for (const listener of this.listeners) listener(); }
  async start() { await this.observe(await this.service.get(this.roomId)); }
  private unpublished(state: RoomState) {
    const runs = new Set(state.runs.filter(run => run.payload.subscription?.experimentHash === this.options.experimentHash).map(run => run.recordHash));
    const output = state.experiments?.find(record => record.recordHash === this.options.experimentHash)?.payload.outputStreamId;
    const published = new Set(state.versions.filter(version => version.payload.descriptor.id === output && version.payload.lineage?.kind === 'forecast')
      .map(version => version.payload.lineage?.kind === 'forecast' ? version.payload.lineage.resultHash : ''));
    return state.results.filter(result => runs.has(result.payload.runHash) && !published.has(result.recordHash));
  }
  private async recoveryKey(state: RoomState) {
    const experiment = state.experiments?.find(record => record.recordHash === this.options.experimentHash);
    return canonicalize([currentPolicy(state).recordHash, experiment ? await experimentHeads(state, this.service.store, experiment.payload) : [],
      this.unpublished(state).map(result => result.recordHash).sort()]);
  }
  private async observe(state: RoomState) {
    if (this.stopped) return;
    const observation = ++this.observation;
    if (!allowed(state, this.service.identity.keyId, 'contribute')) { this.stop('Contribution permission is not active'); return; }
    const experiment = this.options.experimentHash ? state.experiments?.find(record => record.recordHash === this.options.experimentHash) : undefined;
    if (this.options.experimentHash && !experiment) { this.stop('Experiment was removed or is not available'); return; }
    const versions = state.versions.filter(v => v.payload.descriptor.id === state.room.payload.target.streamId);
    const heads = experiment ? await experimentHeads(state, this.service.store, experiment.payload) : [versions.at(-1)?.recordHash ?? 'missing:target'];
    if (this.stopped || observation !== this.observation) return;
    const head = canonicalize(heads);
    this.status.sourceHead = heads[0];
    if (heads.some(head => head.startsWith('missing:'))) { this.status.phase = 'waiting'; this.status.reason = 'Waiting for accepted input streams'; this.changed(); return; }
    const results = new Set(state.results.map(r => r.payload.runHash));
    const caughtUp = experiment ? state.runs.some(run => run.payload.subscription?.experimentHash === experiment.recordHash &&
      canonicalize(run.payload.subscription.inputHeads) === head) : this.models.every(model => state.runs.some(run => run.payload.model === model &&
      results.has(run.recordHash) && run.payload.dependencies.includes(heads[0]) && !run.payload.conditioning &&
      run.payload.horizon === state.room.payload.target.horizon && run.payload.season === state.room.payload.target.season &&
      run.payload.stepMs === state.room.payload.target.stepMs));
    if (experiment) this.status.completedBatches = state.runs.filter(run => run.payload.subscription?.experimentHash === experiment.recordHash).length;
    const recovery = !!experiment && this.unpublished(state).length > 0;
    if (recovery && await this.recoveryKey(state) === this.failedRecovery) return;
    if (this.stopped || observation !== this.observation) return;
    if (!recovery && (caughtUp || head === this.lastAttempt)) return;
    this.pendingHead = head;
    if (!this.running && !this.timer) {
      this.status.phase = 'waiting'; this.status.reason = null; this.changed();
      // The first event starts the window. A continuous feed cannot postpone
      // execution forever by repeatedly resetting a trailing debounce.
      this.timer = setTimeout(() => { this.timer = undefined; void this.flush().catch(error => {
        if (!this.stopped) { this.status.phase = 'failed'; this.status.reason = String(error); this.changed(); }
      }); }, this.options.coalesceMs);
    }
  }
  private async flush() {
    if (this.stopped || this.running || !this.pendingHead) return;
    const state = await this.service.get(this.roomId);
    if (this.stopped) return;
    const experiment = state.experiments?.find(record => record.recordHash === this.options.experimentHash);
    const recovery = experiment ? this.unpublished(state) : [];
    if (experiment) this.status.completedBatches = state.runs.filter(run => run.payload.subscription?.experimentHash === experiment.recordHash).length;
    if (!recovery.length && this.status.completedBatches >= Math.min(this.options.maxBatches, experiment?.payload.maxBatches ?? Infinity)) {
      this.status.phase = 'limit'; this.status.reason = 'Automatic batch budget reached; start another explicit subscription to continue.';
      this.stopped = true; this.unsubscribe(); this.changed(); return;
    }
    this.running = true; this.lastAttempt = this.pendingHead; this.pendingHead = null;
    this.abort = new AbortController(); this.status.phase = 'running'; this.changed();
    try {
      for (const result of recovery) {
        this.abort.signal.throwIfAborted();
        await publishForecastStream(this.service, this.roomId, result.recordHash, experiment!.payload.outputStreamId, experiment!.payload.name);
      }
      // A saved accepted result survives a restart between result commit and stream publication.
      // Recover its publication without another computation or budget charge.
      if (recovery.length) { this.failedRecovery = null; this.status.phase = 'idle'; return; }
      const compared = await issueComparison(this.service, this.roomId, this.executor, this.models,
        { signal: this.abort.signal, updatePolicy: 'release', prepare: this.options.prepare, experimentHash: this.options.experimentHash });
      if (compared.failures.length) throw new Error(compared.failures.map(f => f.model + ': ' + f.reason).join('\n'));
      if (this.options.experimentHash) {
        const state = await this.service.get(this.roomId);
        const experiment = state.experiments!.find(record => record.recordHash === this.options.experimentHash)!;
        for (const result of compared.results) {
          this.abort.signal.throwIfAborted();
          await publishForecastStream(this.service, this.roomId, result.recordHash, experiment.payload.outputStreamId, experiment.payload.name);
        }
      }
      if (!this.stopped) this.status.phase = 'idle';
    } catch (error) {
      if (recovery.length) this.failedRecovery = await this.recoveryKey(state);
      if (!this.stopped) { this.status.phase = 'failed'; this.status.reason = String(error); }
    } finally {
      if (experiment) this.status.completedBatches = (await this.service.get(this.roomId)).runs.filter(run => run.payload.subscription?.experimentHash === experiment.recordHash).length;
      else this.status.completedBatches++;
      this.running = false; this.abort = undefined; this.changed();
      if (recovery.length) this.lastAttempt = null;
      if (!this.stopped) await this.observe(await this.service.get(this.roomId));
    }
  }
  stop(reason = 'Automatic forecasting stopped') {
    this.stopped = true; this.unsubscribe(); clearTimeout(this.timer); this.timer = undefined; this.abort?.abort();
    this.status.phase = 'stopped'; this.status.reason = reason; this.changed();
  }
}
