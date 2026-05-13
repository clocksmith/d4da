// adapters/web/web-worker-compute-provider.js
//
// Main-thread companion to compute-run-worker.js. Spawns a worker pointed
// at the worker entry URL, manages a requestId -> Promise map, and
// exposes a `workerComputeProvider.run({...})` matching the contract expected
// by `core/effects/handlers/worker-run.js` and the worker-bound Compute.Run
// transport in `core/effects/handlers/compute-run.js`.
//
// Production wiring constructs one provider per workerScript URL at app
// startup; bundles can declare a custom workerScript via Worker.Run args
// to opt into a specialised worker (e.g., one that pre-loads a Tesseract
// WASM core for lower-latency OCR).

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

function newRequestId() {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function makeWebWorkerComputeProvider({
  workerFactory,
  defaultTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
} = {}) {
  if (typeof workerFactory !== "function") {
    throw new Error("makeWebWorkerComputeProvider: workerFactory function required (returns { postMessage, addEventListener, removeEventListener, terminate })");
  }
  // Lazy-init the worker: first run() spawns it; subsequent run()s reuse.
  let worker = null;
  const pending = new Map();
  let messageHandler = null;

  function ensureWorker() {
    if (worker) return worker;
    worker = workerFactory();
    if (!worker || typeof worker.postMessage !== "function" || typeof worker.addEventListener !== "function") {
      throw new Error("makeWebWorkerComputeProvider: workerFactory must return a Worker-shaped object");
    }
    messageHandler = (ev) => {
      const data = ev?.data;
      if (!data || typeof data !== "object" || typeof data.requestId !== "string") return;
      const slot = pending.get(data.requestId);
      if (!slot) return;
      pending.delete(data.requestId);
      if (slot.timer) clearTimeout(slot.timer);
      slot.resolve(data);
    };
    worker.addEventListener("message", messageHandler);
    return worker;
  }

  return {
    async run({ opId, params, upstream, nowIso, workerScript: _workerScript }) {
      const w = ensureWorker();
      const requestId = newRequestId();
      const message = { requestId, opId, params, upstream, nowIso };
      const timeoutMs = Number.isFinite(Number(message?.timeoutMs)) ? Number(message.timeoutMs) : defaultTimeoutMs;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pending.has(requestId)) {
            pending.delete(requestId);
            reject(new Error(`workerComputeProvider: timeout after ${timeoutMs}ms for opId=${opId}`));
          }
        }, timeoutMs);
        pending.set(requestId, { resolve: (reply) => {
          // Unwrap: workers reply with { requestId, ok, result, error? }.
          // The op's own outcome (ok, value/text/etc., error) lives in
          // reply.result. A worker-level exception is in reply.error.
          if (reply.result && typeof reply.result === "object") {
            resolve(reply.result);
          } else if (reply.error) {
            resolve({ ok: false, error: reply.error });
          } else {
            resolve({ ok: !!reply.ok });
          }
        }, timer });
        try {
          w.postMessage(message);
        } catch (err) {
          if (pending.has(requestId)) pending.delete(requestId);
          clearTimeout(timer);
          reject(err);
        }
      });
    },
    dispose() {
      if (worker) {
        if (messageHandler && typeof worker.removeEventListener === "function") {
          worker.removeEventListener("message", messageHandler);
        }
        if (typeof worker.terminate === "function") worker.terminate();
        worker = null;
        messageHandler = null;
        for (const slot of pending.values()) {
          if (slot.timer) clearTimeout(slot.timer);
        }
        pending.clear();
      }
    }
  };
}
