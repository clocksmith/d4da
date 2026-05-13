import { stableStringify } from "../util/stable-json.js";
import { sha256HexString } from "../util/hash.js";
import { base64ToBytes } from "../util/base64.js";

// CatalogIndex is a shipped retrieval asset:
// - deterministic CandidateText per candidate
// - optional packed embeddings (Float32LE, base64) for embed-first retrieval

function normalizeAnnIndex(rawAnn, { embeddingDim = null, candidateIds = new Set() } = {}) {
  if (!rawAnn || typeof rawAnn !== "object") return null;
  const scheme = String(rawAnn.scheme || "");
  if (scheme !== "centroid_ivf_v0") {
    throw new Error(`normalizeCatalogIndex: unsupported ann.scheme (${scheme || "missing"})`);
  }

  const centroidDim = Number.isFinite(rawAnn.centroidDim)
    ? Math.floor(Number(rawAnn.centroidDim))
    : (Number.isFinite(embeddingDim) ? Math.floor(Number(embeddingDim)) : 0);
  if (centroidDim <= 0) {
    throw new Error("normalizeCatalogIndex: ann.centroidDim must be a positive integer");
  }

  const centroidsPackedBase64 = String(rawAnn.centroidsPackedBase64 || "");
  if (!centroidsPackedBase64) {
    throw new Error("normalizeCatalogIndex: ann.centroidsPackedBase64 required");
  }
  const centroidBytes = base64ToBytes(centroidsPackedBase64);
  const centroidVals = float32FromBytes(centroidBytes);
  if ((centroidVals.length % centroidDim) !== 0) {
    throw new Error(
      `normalizeCatalogIndex: ann centroid length mismatch (values=${centroidVals.length}, centroidDim=${centroidDim})`
    );
  }
  const centroidCount = centroidVals.length / centroidDim;
  if (centroidCount <= 0) {
    throw new Error("normalizeCatalogIndex: ann requires at least one centroid");
  }

  const probeCountRaw = Number.isFinite(rawAnn.probeCount) ? Math.floor(Number(rawAnn.probeCount)) : 1;
  const probeCount = Math.min(Math.max(1, probeCountRaw), centroidCount);

  const listsIn = Array.isArray(rawAnn.lists) ? rawAnn.lists : [];
  if (!listsIn.length) throw new Error("normalizeCatalogIndex: ann.lists[] required");
  const lists = listsIn.map((row) => {
    const centroidIndex = Number.isFinite(row?.centroidIndex) ? Math.floor(Number(row.centroidIndex)) : -1;
    if (centroidIndex < 0 || centroidIndex >= centroidCount) {
      throw new Error(`normalizeCatalogIndex: ann list centroidIndex out of range (${centroidIndex})`);
    }
    const rawIds = Array.isArray(row?.candidateIds) ? row.candidateIds : [];
    if (!rawIds.length) {
      throw new Error(`normalizeCatalogIndex: ann list candidateIds[] required (centroidIndex=${centroidIndex})`);
    }
    const seen = new Set();
    const ids = [];
    for (let i = 0; i < rawIds.length; i++) {
      const id = String(rawIds[i] || "");
      if (!id) {
        throw new Error(`normalizeCatalogIndex: ann list candidateIds[${i}] missing (centroidIndex=${centroidIndex})`);
      }
      if (seen.has(id)) {
        throw new Error(`normalizeCatalogIndex: duplicate ann list candidateId (${centroidIndex}:${id})`);
      }
      if (candidateIds.size > 0 && !candidateIds.has(id)) {
        throw new Error(`normalizeCatalogIndex: ann candidateId missing from candidates[] (${centroidIndex}:${id})`);
      }
      seen.add(id);
      ids.push(id);
    }
    ids.sort((a, b) => a.localeCompare(b));
    return { centroidIndex, candidateIds: ids };
  });
  lists.sort((a, b) => a.centroidIndex - b.centroidIndex);

  return {
    scheme,
    centroidDim,
    centroidsPackedBase64,
    probeCount,
    lists
  };
}

export function computeCatalogIndexHash(index) {
  // Hash only the stable content; do not include timestamps or the hash itself.
  // Callers should already have normalized ordering.
  const stable = {
    indexVersion: index?.indexVersion ?? 1,
    catalogId: String(index?.catalogId || ""),
    ...(typeof index?.embedModelId === "string" && index.embedModelId ? { embedModelId: index.embedModelId } : {}),
    ...(index?.embedModelHash && typeof index.embedModelHash === "object" ? { embedModelHash: index.embedModelHash } : {}),
    ...(Number.isFinite(index?.embeddingDim) ? { embeddingDim: index.embeddingDim } : {}),
    ...(typeof index?.embeddingsPackedBase64 === "string" && index.embeddingsPackedBase64 ? { embeddingsPackedBase64: index.embeddingsPackedBase64 } : {}),
    ...(index?.ann && typeof index.ann === "object" ? { ann: index.ann } : {}),
    ...(index?.retrieval && typeof index.retrieval === "object" ? { retrieval: index.retrieval } : {}),
    candidates: Array.isArray(index?.candidates) ? index.candidates : [],
    partitions: index?.partitions && typeof index.partitions === "object" ? index.partitions : {}
  };
  return { alg: "sha256", hex: sha256HexString(stableStringify(stable)) };
}

export function normalizeCatalogIndex(index) {
  const idx = (index && typeof index === "object") ? index : {};
  const out = {
    indexVersion: 1,
    catalogId: String(idx.catalogId || "dream.catalog.v0"),
    createdAt: String(idx.createdAt || new Date().toISOString()),
    ...(typeof idx.embedModelId === "string" && idx.embedModelId ? { embedModelId: String(idx.embedModelId) } : {}),
    ...(idx.embedModelHash && typeof idx.embedModelHash === "object" ? { embedModelHash: idx.embedModelHash } : {}),
    ...(Number.isFinite(idx.embeddingDim) ? { embeddingDim: Number(idx.embeddingDim) } : {}),
    ...(typeof idx.embeddingsPackedBase64 === "string" && idx.embeddingsPackedBase64 ? { embeddingsPackedBase64: String(idx.embeddingsPackedBase64) } : {}),
    candidates: Array.isArray(idx.candidates) ? idx.candidates.slice() : [],
    partitions: idx.partitions && typeof idx.partitions === "object" ? idx.partitions : {},
    ...(idx.retrieval && typeof idx.retrieval === "object" ? { retrieval: idx.retrieval } : {})
  };

  out.candidates = out.candidates
    .map((c) => ({
      candidateId: String(c?.candidateId || ""),
      componentId: String(c?.componentId || ""),
      version: String(c?.version || ""),
      candidateTextHash: c?.candidateTextHash || null,
      candidateText: String(c?.candidateText || "")
    }))
    .filter((c) => c.candidateId && c.componentId && c.version && c.candidateText);

  out.candidates.sort((a, b) => a.candidateId.localeCompare(b.candidateId));
  const candidateIds = new Set(out.candidates.map((c) => c.candidateId));

  const partsOut = {};
  const keys = Object.keys(out.partitions).sort((a, b) => a.localeCompare(b));
  for (const k of keys) {
    const p = out.partitions[k] || {};
    const ids = Array.isArray(p.candidateIds) ? p.candidateIds.map(String).filter(Boolean) : [];
    ids.sort((a, b) => a.localeCompare(b));
    partsOut[k] = {
      ...(typeof p.descriptor === "string" ? { descriptor: p.descriptor } : {}),
      candidateIds: ids
    };
  }
  out.partitions = partsOut;

  const normalizedAnn = normalizeAnnIndex(idx.ann, {
    embeddingDim: out.embeddingDim,
    candidateIds
  });
  if (normalizedAnn) out.ann = normalizedAnn;

  if ("retrieval" in out) {
    const retrievalMode = String(out?.retrieval?.mode || "").trim().toLowerCase();
    if (retrievalMode) {
      if (retrievalMode !== "bruteforce" && retrievalMode !== "ann" && retrievalMode !== "hybrid") {
        throw new Error(`normalizeCatalogIndex: unsupported retrieval.mode (${retrievalMode})`);
      }
      out.retrieval = {
        mode: retrievalMode
      };
      if (out.retrieval.mode === "hybrid") {
        const hybrid = out?.retrieval?.hybrid && typeof out.retrieval.hybrid === "object"
          ? out.retrieval.hybrid
          : idx?.retrieval?.hybrid;
        const embeddingWeight = Number(hybrid?.embeddingWeight);
        const lexicalWeight = Number(hybrid?.lexicalWeight);
        if (!Number.isFinite(embeddingWeight) || embeddingWeight < 0) {
          throw new Error("normalizeCatalogIndex: retrieval.hybrid.embeddingWeight must be >= 0");
        }
        if (!Number.isFinite(lexicalWeight) || lexicalWeight < 0) {
          throw new Error("normalizeCatalogIndex: retrieval.hybrid.lexicalWeight must be >= 0");
        }
        if ((embeddingWeight + lexicalWeight) <= 0) {
          throw new Error("normalizeCatalogIndex: retrieval.hybrid weights sum must be > 0");
        }
        out.retrieval.hybrid = { embeddingWeight, lexicalWeight };
      }
    } else {
      delete out.retrieval;
    }
  }

  if ("embeddingsPackedBase64" in out) {
    if (!("embedModelId" in out) || !("embedModelHash" in out) || !("embeddingDim" in out)) {
      throw new Error("normalizeCatalogIndex: packed embeddings require embedModelId, embedModelHash, and embeddingDim");
    }
  }

  out.indexHash = computeCatalogIndexHash(out);
  return out;
}

function float32FromBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error("float32FromBytes: expected Uint8Array");
  if ((bytes.byteLength % 4) !== 0) {
    throw new Error(`float32FromBytes: byteLength must be multiple of 4 (got ${bytes.byteLength})`);
  }
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

export function validateCatalogIndexEmbeddings(index, { requireEmbeddings = true } = {}) {
  const idx = (index && typeof index === "object") ? index : {};
  const candidates = Array.isArray(idx.candidates) ? idx.candidates : [];
  const packed = typeof idx.embeddingsPackedBase64 === "string" && idx.embeddingsPackedBase64
    ? idx.embeddingsPackedBase64
    : null;

  if (!packed) {
    if (requireEmbeddings) {
      throw new Error("catalogIndex: embeddingsPackedBase64 is required");
    }
    return { hasEmbeddings: false, candidates: candidates.length };
  }

  const embeddingDim = Number.isFinite(idx.embeddingDim) ? Math.floor(Number(idx.embeddingDim)) : 0;
  if (embeddingDim <= 0) {
    throw new Error("catalogIndex: embeddingDim must be a positive integer when embeddings are present");
  }

  const embedModelId = typeof idx.embedModelId === "string" ? idx.embedModelId.trim() : "";
  const embedModelHashHex = String(idx?.embedModelHash?.hex || "");
  if (!embedModelId || !embedModelHashHex) {
    throw new Error("catalogIndex: embedModelId and embedModelHash.hex are required when embeddings are present");
  }

  const bytes = base64ToBytes(packed);
  const values = float32FromBytes(bytes);
  const expectedValues = candidates.length * embeddingDim;
  if (values.length !== expectedValues) {
    throw new Error(
      `catalogIndex: packed embedding length mismatch (got ${values.length}, expected ${expectedValues})`
    );
  }

  let nonFiniteCount = 0;
  let firstBadIndex = -1;
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) {
      nonFiniteCount++;
      if (firstBadIndex < 0) firstBadIndex = i;
    }
  }
  if (nonFiniteCount > 0) {
    throw new Error(
      `catalogIndex: packed embeddings contain non-finite values (count=${nonFiniteCount}, firstIndex=${firstBadIndex})`
    );
  }

  return {
    hasEmbeddings: true,
    candidates: candidates.length,
    embeddingDim,
    totalValues: values.length,
    embedModelId,
    embedModelHashHex
  };
}
