export class WorkerRuntime {
  constructor({ kind = 'dream', fallback = null, options = {} } = {}) {
    this.kind = kind;
    this.fallback = fallback;
    this.options = options;
    this.nextId = 1;
    this.pending = new Map();
    this.worker = null;
    this.workerFailed = false;

    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./intent-worker.js', import.meta.url), { type: 'module' });
        this.worker.addEventListener('message', (event) => this.handleMessage(event.data || {}));
        this.worker.addEventListener('error', (event) => this.handleWorkerFailure(event.error || event.message || event));
        this.worker.addEventListener('messageerror', (event) => this.handleWorkerFailure(event));
      } catch (error) {
        console.warn('grid intent worker unavailable; using main thread runtime', error);
        this.workerFailed = true;
      }
    }
  }

  async runIntent(packet, ctx = {}) {
    if (!this.worker || this.workerFailed) return this.runFallback(packet, ctx);

    const id = this.nextId++;
    return new Promise((resolve) => {
      const timeoutId = setTimeout(() => {
        clearInterval(watch);
        this.pending.delete(id);
        this.worker?.postMessage({ type: 'cancel', id });
        resolve({ error: 'Intent worker execution timed out after 15 seconds.' });
      }, 15000);

      const watch = setInterval(() => {
        if (ctx.isAborted?.()) {
          clearInterval(watch);
          clearTimeout(timeoutId);
          this.worker?.postMessage({ type: 'cancel', id });
          resolve({ aborted: true });
        }
      }, 50);

      this.pending.set(id, {
        resolve: (res) => {
          clearTimeout(timeoutId);
          resolve(res);
        },
        packet,
        ctx,
        watch,
      });
      this.worker.postMessage({ type: 'run', id, kind: this.kind, options: this.options, packet });
    });
  }

  handleMessage(msg) {
    const row = this.pending.get(msg.id);
    if (!row) return;
    if (msg.type === 'status') {
      row.ctx.onStatus?.(msg.text, msg.kind);
      return;
    }
    if (msg.type === 'partial') {
      row.ctx.onPartialSpec?.(msg.spec);
      return;
    }
    this.pending.delete(msg.id);
    clearInterval(row.watch);
    if (msg.type === 'result') {
      row.resolve(msg.result);
    } else if (msg.type === 'error') {
      row.resolve({ error: msg.error || 'intent worker failed' });
    }
  }

  handleWorkerFailure(error) {
    console.warn('grid intent worker failed; falling back to main thread runtime', error);
    this.workerFailed = true;
    this.worker?.terminate();
    this.worker = null;
    const rows = [...this.pending.entries()];
    this.pending.clear();
    for (const [, row] of rows) {
      clearInterval(row.watch);
      this.runFallback(row.packet, row.ctx).then(row.resolve);
    }
  }

  async runFallback(packet, ctx) {
    if (!this.fallback) return { error: 'intent worker unavailable and no fallback runtime configured' };
    return this.fallback.runIntent(packet, ctx);
  }
}
