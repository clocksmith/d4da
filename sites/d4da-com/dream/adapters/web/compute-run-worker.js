// adapters/web/compute-run-worker.js
//
// Reference Web Worker entry that mounts the dream Compute.Run dispatch
// surface inside the worker thread. The main-thread companion in
// `adapters/web/web-worker-compute-provider.js` posts request messages
// shaped { requestId, opId, params, upstream, nowIso, embedProvider? } and
// awaits response messages shaped { requestId, ok, ... }.
//
// Inside the worker we instantiate a minimal in-worker kv + blobs surface
// (Map-backed) and a Compute.Run handler bound to those. The model-bearing
// OCR/transcription providers are constructed in worker scope so main-thread
// Compute.Run can preserve receipt semantics while using the worker as
// transport for heavy opIds.

import { makeComputeRunHandler } from "../../core/effects/handlers/compute-run.js";
import { makeBrowserOcrProvider } from "./ocr-provider.js";
import { makeBrowserAudioTranscribeProvider } from "./audio-transcribe-provider.js";
import { makeBrowserAudioDecodeProvider } from "./audio-decode-provider.js";

function makeWorkerKv() {
  const m = new Map();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => { m.set(k, v); },
    del: async (k) => { m.delete(k); }
  };
}

function makeWorkerBlobs() {
  const m = new Map();
  return {
    get: async (k) => m.get(k) ?? null,
    put: async (k, v) => { m.set(k, v); },
    del: async (k) => { m.delete(k); }
  };
}

function buildHandler() {
  const kv = makeWorkerKv();
  const blobs = makeWorkerBlobs();
  return makeComputeRunHandler({
    kv,
    blobs,
    ocrProvider: makeBrowserOcrProvider(),
    audioTranscribeProvider: makeBrowserAudioTranscribeProvider(),
    audioDecodeProvider: makeBrowserAudioDecodeProvider()
  });
}

const handler = buildHandler();

function buildWorkerCtx(upstream, nowIso, params = {}) {
  const map = new Map();
  if (upstream && typeof upstream === "object") {
    const sourceEffectId = typeof upstream.sourceEffectId === "string" && upstream.sourceEffectId
      ? upstream.sourceEffectId
      : (typeof params.sourceEffectId === "string" && params.sourceEffectId ? params.sourceEffectId : "");
    if (sourceEffectId) {
      map.set(sourceEffectId, upstream.value !== undefined ? upstream.value : upstream);
    }
  }
  return {
    nowIso: String(nowIso || new Date().toISOString()),
    getOutcome: (id) => map.get(String(id)) ?? null
  };
}

async function handleRequest({ requestId, opId, params, upstream, nowIso }) {
  try {
    const ctx = buildWorkerCtx(upstream, nowIso, params);
    const eff = { effectId: `wrk_${requestId}`, type: "Compute.Run", args: { opId, params: params || {} } };
    const out = await handler(eff, ctx);
    return { requestId, ok: !!(out && out.ok), result: out };
  } catch (err) {
    return { requestId, ok: false, error: { code: "worker.exception", message: String(err?.message || err) } };
  }
}

const isWebWorker = typeof self !== "undefined" && typeof self.addEventListener === "function" && typeof self.postMessage === "function";
const isNodeWorker = (() => {
  try { return typeof process !== "undefined" && process?.versions?.node && import.meta?.url; }
  catch { return false; }
})();

if (isWebWorker) {
  self.addEventListener("message", async (ev) => {
    const data = ev?.data;
    if (!data || typeof data !== "object" || typeof data.requestId !== "string") return;
    const reply = await handleRequest(data);
    self.postMessage(reply);
  });
} else if (isNodeWorker) {
  const { parentPort } = await import("node:worker_threads");
  if (parentPort) {
    parentPort.on("message", async (data) => {
      if (!data || typeof data !== "object" || typeof data.requestId !== "string") return;
      const reply = await handleRequest(data);
      parentPort.postMessage(reply);
    });
  }
}

// Exported for test suites that exercise handleRequest directly without
// spawning a worker.
export { handleRequest };
