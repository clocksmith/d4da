// app/workers/catalog-index-worker.js
//
// Web Worker that loads, parses, normalizes, and validates the catalog
// index off the main thread. The catalog index is a 1.3MB JSON blob with
// 277×768 float32 embeddings packed as base64 — JSON.parse + base64 decode
// + validation runs ~100–300ms on the main thread, which freezes the
// loader animation at page start.
//
// Protocol (request -> response, all via postMessage):
//   IN:  { id, type: "load", url }
//   OUT: { id, type: "loaded", index }                    on success
//   OUT: { id, type: "error", message, name }             on failure
//
// The returned `index` object is structured-cloneable (plain JS values
// only). Float32 arrays are NOT pre-decoded here — the index keeps
// embeddingsPackedBase64 as a string and consumers decode lazily.

import {
  normalizeCatalogIndex,
  validateCatalogIndexEmbeddings
} from "../../core/catalog/catalog-index.js";

self.addEventListener("message", async (event) => {
  const data = event?.data;
  if (!data || typeof data !== "object") return;
  const { id, type, url } = data;
  if (type !== "load") return;
  try {
    const res = await fetch(String(url || ""), { method: "GET" });
    if (!res.ok) {
      throw new Error(`catalog index fetch failed ${res.status} ${url}`);
    }
    const raw = await res.json();
    const normalized = normalizeCatalogIndex(raw);
    validateCatalogIndexEmbeddings(normalized, { requireEmbeddings: true });
    self.postMessage({ id, type: "loaded", index: normalized });
  } catch (error) {
    self.postMessage({
      id,
      type: "error",
      message: String(error?.message || error || "unknown error"),
      name: String(error?.name || "Error")
    });
  }
});
