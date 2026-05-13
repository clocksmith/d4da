import { HeuristicRuntime } from './runtime.js';
import { DreamRuntime } from '../dream/runtime.js';

const cancelled = new Set();
let runtimeKind = null;
let runtimePromise = null;

globalThis.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === 'cancel') {
    cancelled.add(msg.id);
    return;
  }
  if (msg.type !== 'run') return;

  const { id, packet, kind, options } = msg;
  try {
    const runtime = await getRuntime(kind || 'dream', options || {});
    if (cancelled.has(id)) {
      postMessage({ type: 'result', id, result: { aborted: true } });
      return;
    }
    const result = await runtime.runIntent(packet, {
      onStatus: (text, statusKind) => postMessage({ type: 'status', id, text, kind: statusKind }),
      onPartialSpec: (spec) => postMessage({ type: 'partial', id, spec }),
      isAborted: () => cancelled.has(id),
    });
    postMessage({ type: 'result', id, result });
  } catch (error) {
    postMessage({ type: 'error', id, error: error?.message || String(error) });
  } finally {
    cancelled.delete(id);
  }
};

async function getRuntime(kind, options = {}) {
  const cacheKey = `${kind}:${JSON.stringify(options || {})}`;
  if (runtimePromise && runtimeKind === cacheKey) return runtimePromise;
  runtimeKind = cacheKey;
  runtimePromise = createRuntime(kind, options);
  return runtimePromise;
}

async function createRuntime(kind, options = {}) {
  if (kind === 'heuristic') return new HeuristicRuntime();
  return new DreamRuntime({ device: await requestWorkerGpuDevice(), doppler: options.doppler || {} });
}

async function requestWorkerGpuDevice() {
  try {
    const gpu = globalThis.navigator?.gpu;
    if (!gpu) return null;
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    return await adapter.requestDevice();
  } catch (error) {
    console.warn('grid intent worker WebGPU unavailable; using CPU semantic ranker', error);
    return null;
  }
}
