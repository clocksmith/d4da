/** Qualification-only observer of the adapters actually returned to app workers.
 * It forwards the original adapter/device; it does not substitute an executor.
 */
export async function observeRoomWorkers(page) {
  await page.addInitScript(() => {
    const OriginalWorker = window.Worker;
    window.__roomWorkerEvidence = { adapters: [], errors: [], workers: [] };
    const observe = () => {
      const original = navigator.gpu?.requestAdapter.bind(navigator.gpu);
      if (!original) return;
      navigator.gpu.requestAdapter = async (...args) => {
        const adapter = await original(...args);
        const info = adapter?.info;
        postMessage({ __d4daWorkerAdapter: true, adapter: adapter ? {
          vendor: info?.vendor ?? null, architecture: info?.architecture ?? null,
          device: info?.device ?? null, description: info?.description ?? null,
          isFallbackAdapter: info?.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null,
          features: [...adapter.features], maxBufferSize: adapter.limits.maxBufferSize,
        } : null, userAgent: navigator.userAgent });
        return adapter;
      };
    };
    window.Worker = class extends OriginalWorker {
      constructor(url, options) {
        const absolute = new URL(String(url), location.href).href;
        const observed = options?.type === 'module';
        const wrapper = observed ? URL.createObjectURL(new Blob([
          'import ' + JSON.stringify(absolute) + ';\n(' + observe.toString() + ')();',
        ], { type: 'text/javascript' })) : null;
        super(wrapper ?? url, options);
        window.__roomWorkerEvidence.workers.push({ url: absolute, observed });
        this.addEventListener('message', event => {
          if (event.data?.__d4daWorkerAdapter) window.__roomWorkerEvidence.adapters.push({ worker: absolute, ...event.data });
        });
        this.addEventListener('error', event => window.__roomWorkerEvidence.errors.push({ worker: absolute, message: event.message }));
        if (wrapper) this.addEventListener('message', () => URL.revokeObjectURL(wrapper), { once: true });
      }
    };
  });
}
