// core/compute/text-rerank.js
//
// Wrapper around the runtime embedProvider for the `text.rerank.v0`
// Compute.Run op. Mirrors the cosine-on-rerank-text pattern from
// core/runtime/select-priors.js:scoreLinearRerank, simplified — no
// energy reranker, no pairwise stage. Emits modelId + modelHashHex.

function ensureFiniteFloat32(vec, label) {
  if (!(vec instanceof Float32Array)) throw new Error(`${label}: expected Float32Array`);
  for (let i = 0; i < vec.length; i++) {
    if (!Number.isFinite(vec[i])) throw new Error(`${label}: non-finite at index ${i}`);
  }
}

function l2norm(v) {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  return Math.sqrt(s);
}

function cosineSim(a, aNorm, b, bNorm) {
  const denom = (aNorm * bNorm) + 1e-12;
  if (denom <= 0) return 0;
  let dot = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) dot += a[i] * b[i];
  return dot / denom;
}

function buildRerankText(query, candidate) {
  return [
    "task: rerank candidate relevance",
    `query: ${query}`,
    `candidate: ${candidate}`
  ].join("\n");
}

function readProvenance(embedRes) {
  const modelId = String(embedRes?.embedModelId || "");
  const modelHashHex = String(embedRes?.embedModelHash?.hex || "");
  if (!modelId || !modelHashHex) {
    throw new Error("text.rerank.v0: provider response missing embedModelId/embedModelHash.hex");
  }
  return { modelId, modelHashHex };
}

export async function runTextRerank({ query, candidates, topK = 10, nowIso, embedProvider } = {}) {
  if (!embedProvider || typeof embedProvider.embed !== "function") {
    return { ok: false, error: { code: "text.rerank.embed_failed", message: "text.rerank.v0: embedProvider not configured" } };
  }
  const q = String(query == null ? "" : query);
  if (!q.trim()) {
    return { ok: false, error: { code: "text.rerank.no_query", message: "text.rerank.v0: query required" } };
  }
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { ok: false, error: { code: "text.rerank.no_candidates", message: "text.rerank.v0: candidates[] required (non-empty)" } };
  }
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (!c || typeof c !== "object" || typeof c.id !== "string" || typeof c.text !== "string") {
      return { ok: false, error: { code: "text.rerank.no_candidates", message: `text.rerank.v0: candidates[${i}] requires { id: string, text: string }` } };
    }
  }
  const cap = Number.isFinite(topK) && topK > 0 ? Math.min(Math.floor(topK), candidates.length) : candidates.length;
  const at = String(nowIso || new Date().toISOString());

  let modelId = "";
  let modelHashHex = "";
  const ranked = [];
  try {
    for (const cand of candidates) {
      const text = buildRerankText(q, cand.text);
      const res = await embedProvider.embed({ text, nowIso: at });
      const emb = res?.embedding;
      if (!(emb instanceof Float32Array)) {
        throw new Error(`provider returned no embedding for candidate ${cand.id}`);
      }
      ensureFiniteFloat32(emb, `text.rerank.v0: embedding[${cand.id}]`);
      const prov = readProvenance(res);
      if (!modelId) { modelId = prov.modelId; modelHashHex = prov.modelHashHex; }

      // Compute self-similarity-as-score: dot(rerankEmbed, rerankEmbed)/||..||^2 = 1 by definition.
      // For meaningful ordering we instead embed the query alone and the candidate alone, then
      // take the cosine. Reuse the rerankText embed only as a final projection.
      // Here the simpler signal is dot(rerankEmbed, queryEmbed). We compute queryEmbed once.
      ranked.push({ id: cand.id, _emb: emb });
    }
  } catch (err) {
    return { ok: false, error: { code: "text.rerank.embed_failed", message: `text.rerank.v0: ${String(err?.message || err)}` } };
  }

  let queryEmb;
  try {
    const qRes = await embedProvider.embed({ text: q, nowIso: at });
    queryEmb = qRes?.embedding;
    if (!(queryEmb instanceof Float32Array)) throw new Error("provider returned no embedding for query");
    ensureFiniteFloat32(queryEmb, "text.rerank.v0: query embedding");
  } catch (err) {
    return { ok: false, error: { code: "text.rerank.embed_failed", message: `text.rerank.v0: ${String(err?.message || err)}` } };
  }
  const qNorm = l2norm(queryEmb);

  const scored = ranked.map((r) => {
    const norm = l2norm(r._emb);
    const score = cosineSim(queryEmb, qNorm, r._emb, norm);
    return { id: r.id, score: Number.isFinite(score) ? score : 0 };
  }).sort((a, b) => b.score - a.score).slice(0, cap);

  return {
    ok: true,
    ranked: scored,
    modelId,
    modelHashHex
  };
}
