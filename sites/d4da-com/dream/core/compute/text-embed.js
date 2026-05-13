// core/compute/text-embed.js
//
// Wrapper around the runtime embedProvider for the `text.embed.v0`
// Compute.Run op. Emits modelId + modelHashHex provenance from the
// provider's response so receipts can prove which embedder was used.

function ensureFiniteFloat32(vec, label) {
  if (!(vec instanceof Float32Array)) throw new Error(`${label}: expected Float32Array`);
  for (let i = 0; i < vec.length; i++) {
    if (!Number.isFinite(vec[i])) throw new Error(`${label}: non-finite at index ${i}`);
  }
}

function readProvenance(embedRes) {
  const modelId = String(embedRes?.embedModelId || "");
  const modelHashHex = String(embedRes?.embedModelHash?.hex || "");
  if (!modelId) throw new Error("text.embed.v0: provider response missing embedModelId");
  if (!modelHashHex) throw new Error("text.embed.v0: provider response missing embedModelHash.hex");
  return { modelId, modelHashHex };
}

export async function runTextEmbed({ text, nowIso, embedProvider } = {}) {
  if (!embedProvider || typeof embedProvider.embed !== "function") {
    return { ok: false, error: { code: "text.embed.embed_failed", message: "text.embed.v0: embedProvider not configured" } };
  }
  const src = String(text == null ? "" : text);
  if (!src.trim()) {
    return { ok: false, error: { code: "text.embed.empty_text", message: "text.embed.v0: text is empty" } };
  }
  let res;
  try {
    res = await embedProvider.embed({ text: src, nowIso: String(nowIso || new Date().toISOString()) });
  } catch (err) {
    return { ok: false, error: { code: "text.embed.embed_failed", message: `text.embed.v0: ${String(err?.message || err)}` } };
  }
  try {
    const embedding = res?.embedding;
    if (!(embedding instanceof Float32Array)) {
      throw new Error("provider response missing embedding (Float32Array)");
    }
    ensureFiniteFloat32(embedding, "text.embed.v0: embedding");
    const { modelId, modelHashHex } = readProvenance(res);
    return {
      ok: true,
      embedding,
      dim: embedding.length,
      modelId,
      modelHashHex
    };
  } catch (err) {
    return { ok: false, error: { code: "text.embed.embed_failed", message: `text.embed.v0: ${String(err?.message || err)}` } };
  }
}
