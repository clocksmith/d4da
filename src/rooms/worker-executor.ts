import { BaselineExecutor, type ForecastExecutor } from './forecast';
import { DOPPLER_PROFILE } from './model';
import type { ForecastRun, ModelId } from './types';

type Execution = Awaited<ReturnType<ForecastExecutor['execute']>>;
export class WorkerForecastExecutor implements ForecastExecutor {
  private worker = new Worker(new URL('./forecast-worker.ts', import.meta.url), { type: 'module' });
  private pending = new Map<string, { resolve: (value: Execution) => void; reject: (error: Error) => void; cleanup: () => void }>();
  private closed = false;
  constructor() {
    this.worker.onmessage = (event: MessageEvent<{ id: string; result?: Execution; error?: string }>) => {
      const pending = this.pending.get(event.data.id);
      if (!pending) return;
      this.pending.delete(event.data.id); pending.cleanup();
      if (event.data.result) pending.resolve(event.data.result);
      else pending.reject(new Error(event.data.error ?? 'Malformed forecast worker reply'));
    };
    this.worker.onerror = event => { this.close(new Error(event.message)); };
  }
  async modelHash(model: ModelId) {
    return model === 'chronos-bolt-tiny' ? DOPPLER_PROFILE.identity.semanticRoot : new BaselineExecutor().modelHash(model);
  }
  execute(run: ForecastRun, signal?: AbortSignal, binding?: { assignmentHash: string }): Promise<Execution> {
    if (this.closed) return Promise.reject(new Error('Forecast worker is closed'));
    if (signal?.aborted) return Promise.reject(new Error('Forecast cancelled'));
    if (this.pending.size >= 8) return Promise.reject(new Error('Forecast queue is full'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const cancel = () => { this.worker.postMessage({ id, kind: 'cancel' }); };
      signal?.addEventListener('abort', cancel, { once: true });
      this.pending.set(id, { resolve, reject, cleanup: () => signal?.removeEventListener('abort', cancel) });
      const values = Float64Array.from(run.snapshot.values).buffer;
      this.worker.postMessage({ id, kind: 'execute', run: { ...run, snapshot: { ...run.snapshot, values: [] } }, values, binding }, [values]);
    });
  }
  close(reason = new Error('Forecast worker closed')) {
    this.closed = true; this.worker.terminate();
    for (const pending of this.pending.values()) { pending.cleanup(); pending.reject(reason); }
    this.pending.clear();
  }
}
