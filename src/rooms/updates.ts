import { issueComparison, type ForecastExecutor, type ForecastOptions } from './forecast';
import { allowed } from './policy';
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
  private abort: AbortController | undefined;
  private unsubscribe: () => void;
  private listeners = new Set<() => void>();

  constructor(readonly service: RoomService, readonly roomId: string, readonly executor: ForecastExecutor,
    readonly models: ModelId[], readonly options: { coalesceMs: number; maxBatches: number; prepare?: ForecastOptions['prepare'] }) {
    if (!models.length || models.length > 4 || new Set(models).size !== models.length || !Number.isSafeInteger(options.coalesceMs) ||
        options.coalesceMs < 0 || options.coalesceMs > 5000 || !Number.isInteger(options.maxBatches) || options.maxBatches < 1 || options.maxBatches > 128) {
      throw new Error('Invalid room update budget');
    }
    this.unsubscribe = service.subscribe(state => {
      if (state.room.payload.id === roomId) this.observe(state);
    });
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private changed() { for (const listener of this.listeners) listener(); }
  async start() { this.observe(await this.service.get(this.roomId)); }
  private observe(state: RoomState) {
    if (this.stopped) return;
    if (!allowed(state, this.service.identity.keyId, 'contribute')) { this.stop('Contribution permission is not active'); return; }
    const versions = state.versions.filter(v => v.payload.descriptor.id === state.room.payload.target.streamId);
    const head = versions.at(-1)?.recordHash ?? null;
    if (!head) return;
    this.status.sourceHead = head;
    const results = new Set(state.results.map(r => r.payload.runHash));
    const caughtUp = this.models.every(model => state.runs.some(run => run.payload.model === model &&
      results.has(run.recordHash) && run.payload.dependencies.includes(head)));
    if (caughtUp || head === this.lastAttempt) return;
    this.pendingHead = head;
    if (!this.running && !this.timer) {
      this.status.phase = 'waiting'; this.status.reason = null; this.changed();
      // The first event starts the window. A continuous feed cannot postpone
      // execution forever by repeatedly resetting a trailing debounce.
      this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, this.options.coalesceMs);
    }
  }
  private async flush() {
    if (this.stopped || this.running || !this.pendingHead) return;
    if (this.status.completedBatches >= this.options.maxBatches) {
      this.status.phase = 'limit'; this.status.reason = 'Automatic batch budget reached; start another explicit subscription to continue.';
      this.stopped = true; this.unsubscribe(); this.changed(); return;
    }
    this.running = true; this.lastAttempt = this.pendingHead; this.pendingHead = null;
    this.abort = new AbortController(); this.status.phase = 'running'; this.changed();
    try {
      const compared = await issueComparison(this.service, this.roomId, this.executor, this.models,
        { signal: this.abort.signal, updatePolicy: 'release', prepare: this.options.prepare });
      if (compared.failures.length) throw new Error(compared.failures.map(f => f.model + ': ' + f.reason).join('\n'));
      if (!this.stopped) this.status.phase = 'idle';
    } catch (error) {
      if (!this.stopped) { this.status.phase = 'failed'; this.status.reason = String(error); }
    } finally {
      this.status.completedBatches++;
      this.running = false; this.abort = undefined; this.changed();
      if (!this.stopped && this.pendingHead) this.observe(await this.service.get(this.roomId));
    }
  }
  stop(reason = 'Automatic forecasting stopped') {
    this.stopped = true; this.unsubscribe(); clearTimeout(this.timer); this.timer = undefined; this.abort?.abort();
    this.status.phase = 'stopped'; this.status.reason = reason; this.changed();
  }
}
