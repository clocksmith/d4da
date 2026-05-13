// adapters/web/catalog-index-loader.js
//
// Main-thread proxy that off-loads catalog-index loading + normalization to
// a Web Worker. The worker handles the heavy synchronous work (JSON.parse
// of a 1.3MB string, base64 decode validation of 277×768 float32
// embeddings) so the rAF-driven loader animation stays smooth at page
// start.
//
// Falls back to the in-process loader (synchronous on the main thread) when
// Worker is not available — e.g. Node test environments. The same async
// API is used in both paths so callers never branch on availability.

const WORKER_URL = new URL("../../app/workers/catalog-index-worker.js", import.meta.url).href;

let WORKER = null;
let SEQ = 0;
const PENDING = new Map();

function ensureWorker() {
  if (WORKER) return WORKER;
  if (typeof Worker === "undefined") return null;
  WORKER = new Worker(WORKER_URL, { type: "module" });
  WORKER.addEventListener("message", (event) => {
    const data = event?.data;
    if (!data || typeof data !== "object") return;
    const { id, type } = data;
    const pending = PENDING.get(id);
    if (!pending) return;
    PENDING.delete(id);
    if (type === "loaded") {
      pending.resolve(data.index);
    } else if (type === "error") {
      const err = new Error(String(data.message || "catalog index worker error"));
      err.name = String(data.name || "Error");
      pending.reject(err);
    }
  });
  WORKER.addEventListener("error", (event) => {
    const message = String(event?.message || "catalog index worker crashed");
    for (const pending of PENDING.values()) {
      pending.reject(new Error(message));
    }
    PENDING.clear();
    try { WORKER.terminate(); } catch { /* ignore */ }
    WORKER = null;
  });
  return WORKER;
}

async function loadInProcess(url) {
  const { normalizeCatalogIndex, validateCatalogIndexEmbeddings } = await import("../../core/catalog/catalog-index.js");
  const res = await fetch(String(url), { method: "GET" });
  if (!res.ok) throw new Error(`catalog index fetch failed ${res.status} ${url}`);
  const raw = await res.json();
  const normalized = normalizeCatalogIndex(raw);
  validateCatalogIndexEmbeddings(normalized, { requireEmbeddings: true });
  return normalized;
}

export async function loadCatalogIndexFromUrl(url) {
  const worker = ensureWorker();
  if (!worker) {
    return loadInProcess(url);
  }
  const id = ++SEQ;
  const promise = new Promise((resolve, reject) => {
    PENDING.set(id, { resolve, reject });
  });
  worker.postMessage({ id, type: "load", url: String(url) });
  return promise;
}

export function disposeCatalogIndexLoader() {
  if (!WORKER) return;
  try { WORKER.terminate(); } catch { /* ignore */ }
  WORKER = null;
  for (const pending of PENDING.values()) {
    pending.reject(new Error("catalog index loader disposed"));
  }
  PENDING.clear();
}
