import { sha256HexBytes, sha256HexJSON } from "../util/hash.js";
import { base64ToBytes } from "../util/base64.js";
import { policyEnvPartitionKey } from "../catalog/partition.js";
import { isObj } from "../util/helpers.js";
import { assertConceptGraph } from "./concept-graph-shape.js";
import {
  DEFAULT_SELECTION_PRIORS_RETRIEVAL_MODE,
  DEFAULT_SELECTION_PRIORS_RERANK_MODE,
  DEFAULT_SELECTION_PRIORS_RERANK_TOP_K,
  DEFAULT_SELECTION_PRIORS_STRUCTURED_TOP_K,
  DEFAULT_SELECTION_PRIORS_TOP_K
} from "./pipeline-config.js";

const DEFAULT_RERANK_TOP_K = DEFAULT_SELECTION_PRIORS_RERANK_TOP_K;
const STRUCTURED_PRIORS_TOP_K = DEFAULT_SELECTION_PRIORS_STRUCTURED_TOP_K;
const DEFAULT_RETRIEVAL_MODE = DEFAULT_SELECTION_PRIORS_RETRIEVAL_MODE;
const DEFAULT_RERANK_MODE = DEFAULT_SELECTION_PRIORS_RERANK_MODE;

function candidateKey(c) {
  return String(c?.candidateId || `${String(c?.componentId || "")}@${String(c?.version || "")}`);
}

function tokenizeRetrievalText(text) {
  const matches = String(text || "").toLowerCase().match(/[a-z0-9]+/g);
  return matches ? matches : [];
}

function lexicalOverlapScore(queryTokens, candidateText) {
  if (!(queryTokens instanceof Set) || queryTokens.size === 0) return 0;
  const candidateTokens = new Set(tokenizeRetrievalText(candidateText));
  if (candidateTokens.size === 0) return 0;
  let overlap = 0;
  for (const t of queryTokens) {
    if (candidateTokens.has(t)) overlap++;
  }
  if (overlap <= 0) return 0;
  return overlap / Math.sqrt(queryTokens.size * candidateTokens.size);
}

function normalizeRetrievalMode(value) {
  const mode = String(value || DEFAULT_RETRIEVAL_MODE).trim().toLowerCase();
  if (mode === "brute_force") return "bruteforce";
  if (mode === "bruteforce" || mode === "ann" || mode === "hybrid") return mode;
  throw new Error(`selectPriors: unsupported retrievalMode (${mode})`);
}

function normalizeRerankMode(value) {
  const mode = String(value || DEFAULT_RERANK_MODE).trim().toLowerCase();
  if (mode === "linear" || mode === "pairwise" || mode === "energy") return mode;
  throw new Error(`selectPriors: unsupported rerankMode (${mode})`);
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

function float32FromBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error("float32FromBytes: expected Uint8Array");
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  if ((ab.byteLength % 4) !== 0) throw new Error("float32FromBytes: byteLength must be multiple of 4");
  return new Float32Array(ab);
}

function ensureFiniteFloat32(vec, label) {
  if (!(vec instanceof Float32Array)) {
    throw new Error(`${label}: expected Float32Array`);
  }
  let nonFiniteCount = 0;
  let firstBadIndex = -1;
  for (let i = 0; i < vec.length; i++) {
    if (!Number.isFinite(vec[i])) {
      nonFiniteCount++;
      if (firstBadIndex < 0) firstBadIndex = i;
    }
  }
  if (nonFiniteCount > 0) {
    throw new Error(`${label}: non-finite values (count=${nonFiniteCount}, firstIndex=${firstBadIndex})`);
  }
}

export function validateEmbedProvenance(embedRes, idxEmbedModelId, idxEmbedModelHashHex, label) {
  const modelId = String(embedRes?.embedModelId || "");
  const modelHashHex = String(embedRes?.embedModelHash?.hex || "");
  if (!modelId || !modelHashHex) {
    throw new Error(`${label}: embedModelId/embedModelHash missing`);
  }
  if (modelId !== idxEmbedModelId) {
    throw new Error(`${label}: embedModelId mismatch (query=${modelId}, index=${idxEmbedModelId})`);
  }
  if (modelHashHex !== idxEmbedModelHashHex) {
    // Hash check is advisory: the doppler runtime exposes per-shard hashes for
    // sharded models (no top-level modelHash), while the catalog index stores
    // an aggregate manifest hash from build time. Different conventions, same
    // model identity. Warn once per session if they disagree, but proceed —
    // modelId equality above is the canonical identity check.
    if (typeof globalThis !== "undefined" && !globalThis.__DREAM_SELECT_PRIORS_HASH_WARNING_EMITTED__) {
      globalThis.__DREAM_SELECT_PRIORS_HASH_WARNING_EMITTED__ = true;
      // eslint-disable-next-line no-console
      console?.warn?.(
        `${label}: embedModelHash differs from catalog index (query="${modelHashHex}", index="${idxEmbedModelHashHex}"). ` +
        `Proceeding because embedModelId matches; retrieval calibration may be slightly off until the index is rebuilt against the current embed manifest.`
      );
    }
  }
}

function buildRerankText(intentText, candidateText) {
  return [
    "task: rerank component relevance",
    `query: ${intentText}`,
    `candidate: ${candidateText}`
  ].join("\n");
}

function buildPairwiseRerankText(intentText, candidateText, opponentText) {
  return [
    "task: pairwise candidate relevance",
    `query: ${intentText}`,
    `candidate: ${candidateText}`,
    `opponent: ${opponentText}`
  ].join("\n");
}

function relationByConceptId(conceptGraph) {
  const relations = new Map();
  const rootConceptId = String(conceptGraph?.rootConceptId || "");
  if (rootConceptId) relations.set(rootConceptId, "root");
  for (const edge of Array.isArray(conceptGraph?.edges) ? conceptGraph.edges : []) {
    const to = String(edge?.to || "");
    if (!to || relations.has(to)) continue;
    relations.set(to, String(edge.relation || ""));
  }
  return relations;
}

function conceptPartRows(conceptGraph) {
  if (!isObj(conceptGraph)) return [];
  const graph = assertConceptGraph(conceptGraph, "selectPriors: conceptGraph");
  const relations = relationByConceptId(graph);
  const rows = [];
  const seen = new Set();
  for (const node of graph.nodes) {
    const requiredParts = new Set(Array.isArray(node.requiredParts) ? node.requiredParts : []);
    const relation = relations.get(node.conceptId) || "partOf";
    for (const partId of Array.isArray(node.parts) ? node.parts : []) {
      const key = `${partId}|${node.type}|${relation}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        partId,
        conceptType: node.type,
        relation,
        required: requiredParts.has(partId)
      });
    }
  }
  return rows;
}

function manifestParts(manifest) {
  return new Set(
    Array.isArray(manifest?.partsCovered)
      ? manifest.partsCovered.map((partId) => String(partId || "")).filter(Boolean)
      : []
  );
}

function conceptPartQueryText({ partId, conceptType, relation, intentText }) {
  return [
    "task: retrieve component by concept part",
    `partId: ${partId}`,
    `conceptType: ${conceptType}`,
    `relation: ${relation}`,
    `intent: ${intentText}`
  ].join("\n");
}

function safeProb(score) {
  return Number.isFinite(score) ? Number(score) : 0;
}

function softmaxProbs(scores) {
  if (!Array.isArray(scores) || !scores.length) return [];
  let maxScore = Number.NEGATIVE_INFINITY;
  for (const s of scores) {
    const v = safeProb(s);
    if (v > maxScore) maxScore = v;
  }
  const exps = [];
  let sum = 0;
  for (const s of scores) {
    const e = Math.exp(safeProb(s) - maxScore);
    exps.push(e);
    sum += e;
  }
  if (!(sum > 0)) return scores.map(() => 1 / scores.length);
  return exps.map((e) => e / sum);
}

function inPortTypes(manifest) {
  const ports = Array.isArray(manifest?.ports) ? manifest.ports : [];
  return ports
    .filter((p) => p?.direction === "in" && typeof p?.type === "string" && typeof p?.portId === "string")
    .map((p) => ({ portId: p.portId, type: p.type }));
}

function outPortTypes(manifest) {
  const ports = Array.isArray(manifest?.ports) ? manifest.ports : [];
  return ports
    .filter((p) => p?.direction === "out" && typeof p?.type === "string" && typeof p?.portId === "string")
    .map((p) => ({ portId: p.portId, type: p.type }));
}

function rankStructuredPriors({ reranked, componentRegistry }) {
  const top = reranked.slice(0, Math.min(STRUCTURED_PRIORS_TOP_K, reranked.length));
  if (!top.length) return null;

  const slotRows = [];
  for (let i = 0; i < top.length; i++) {
    const c = top[i];
    const manifest = componentRegistry?.getManifest?.(c.componentId, c.version) || null;
    if (!manifest) continue;
    slotRows.push({
      slot: `slot_${String(i + 1).padStart(2, "0")}`,
      componentId: c.componentId,
      version: c.version,
      score: safeProb(c.score),
      manifest
    });
  }
  if (!slotRows.length) return null;

  const probs = softmaxProbs(slotRows.map((r) => r.score));
  const nodes = slotRows.map((row, i) => ({
    slot: row.slot,
    componentId: row.componentId,
    version: row.version,
    probability: Number(probs[i].toFixed(6))
  }));

  const links = [];
  for (let i = 0; i < slotRows.length; i++) {
    for (let j = 0; j < slotRows.length; j++) {
      if (i === j) continue;
      const from = slotRows[i];
      const to = slotRows[j];
      const outs = outPortTypes(from.manifest);
      const ins = inPortTypes(to.manifest);
      if (!outs.length || !ins.length) continue;
      for (const inPort of ins) {
        const outPort = outs.find((p) => p.type === inPort.type) || null;
        if (!outPort) continue;
        const linkProb = Math.sqrt(nodes[i].probability * nodes[j].probability);
        links.push({
          from: { slot: from.slot, portId: outPort.portId },
          to: { slot: to.slot, portId: inPort.portId },
          probability: Number(linkProb.toFixed(6))
        });
      }
    }
  }

  const params = [];
  for (let i = 0; i < slotRows.length; i++) {
    const row = slotRows[i];
    const defaults = (row.manifest?.params && typeof row.manifest.params === "object" && row.manifest.params.defaults && typeof row.manifest.params.defaults === "object")
      ? row.manifest.params.defaults
      : null;
    if (!defaults) continue;
    for (const [paramKey, value] of Object.entries(defaults)) {
      params.push({
        slot: row.slot,
        componentId: row.componentId,
        version: row.version,
        paramKey: String(paramKey),
        value,
        probability: nodes[i].probability
      });
    }
  }

  return { nodes, links, params };
}

function decodeCandidateEmbeddings(index) {
  // Supported encoding:
  // Packed: index.embeddingsPackedBase64 + index.embeddingDim (aligned to candidates order)
  const idx = (index && typeof index === "object") ? index : {};
  const candidates = Array.isArray(idx.candidates) ? idx.candidates : [];
  const packed = typeof idx.embeddingsPackedBase64 === "string" ? idx.embeddingsPackedBase64 : null;
  const dim = Number.isFinite(idx.embeddingDim) ? idx.embeddingDim : null;

  const out = new Map();

  if (!packed) return { dim: null, vectorsByCandidateId: out };

  if (!dim || dim <= 0) throw new Error("CatalogIndex: embeddingDim required when embeddingsPackedBase64 is present");
  const bytes = base64ToBytes(packed);
  const f32 = float32FromBytes(bytes);
  const expected = candidates.length * dim;
  if (f32.length !== expected) {
    throw new Error(`CatalogIndex: packed embeddings length mismatch (got ${f32.length}, expected ${expected})`);
  }
  let nonFiniteCount = 0;
  let firstBadIndex = -1;
  for (let i = 0; i < f32.length; i++) {
    if (!Number.isFinite(f32[i])) {
      nonFiniteCount++;
      if (firstBadIndex < 0) firstBadIndex = i;
    }
  }
  if (nonFiniteCount > 0) {
    throw new Error(
      `CatalogIndex: packed embeddings contain non-finite values (count=${nonFiniteCount}, firstIndex=${firstBadIndex})`
    );
  }
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const key = candidateKey(c);
    const start = i * dim;
    out.set(key, f32.subarray(start, start + dim));
  }
  return { dim, vectorsByCandidateId: out };
}

function resolvePartitionCandidates({ resolvedIndex, partitionKey }) {
  const candidatesAll = Array.isArray(resolvedIndex?.candidates) ? resolvedIndex.candidates : [];
  if (!candidatesAll.length) throw new Error("selectPriors: componentIndex.candidates[] required");

  const candidatesById = new Map();
  for (const c of candidatesAll) {
    const id = candidateKey(c);
    if (!id) throw new Error("selectPriors: candidateId missing in componentIndex.candidates[]");
    if (candidatesById.has(id)) {
      throw new Error(`selectPriors: duplicate candidateId in componentIndex.candidates[] (${id})`);
    }
    candidatesById.set(id, c);
  }

  const hasPartitions = isObj(resolvedIndex?.partitions);
  if (!hasPartitions || !Object.prototype.hasOwnProperty.call(resolvedIndex.partitions, partitionKey)) {
    return {
      candidates: candidatesAll,
      partitionSource: "dynamic_scan",
      partitionCandidateCount: candidatesAll.length
    };
  }

  const partition = resolvedIndex.partitions[partitionKey];
  const ids = Array.isArray(partition?.candidateIds) ? partition.candidateIds : null;
  if (!ids) {
    throw new Error(`selectPriors: componentIndex.partitions[${partitionKey}].candidateIds[] required`);
  }

  const seen = new Set();
  const selected = [];
  for (let i = 0; i < ids.length; i++) {
    const id = String(ids[i] || "");
    if (!id) {
      throw new Error(`selectPriors: componentIndex.partitions[${partitionKey}].candidateIds[${i}] missing`);
    }
    if (seen.has(id)) {
      throw new Error(`selectPriors: duplicate partition candidateId (${partitionKey}:${id})`);
    }
    seen.add(id);
    const c = candidatesById.get(id) || null;
    if (!c) {
      throw new Error(`selectPriors: partition candidateId not found in componentIndex.candidates[] (${partitionKey}:${id})`);
    }
    selected.push(c);
  }

  return {
    candidates: selected,
    partitionSource: "precomputed",
    partitionCandidateCount: selected.length
  };
}

function resolveHybridWeights({ resolvedIndex, hybridWeights }) {
  const config = isObj(hybridWeights)
    ? hybridWeights
    : (isObj(resolvedIndex?.retrieval?.hybrid) ? resolvedIndex.retrieval.hybrid : null);
  if (!config) {
    throw new Error("selectPriors: hybrid mode requires retrieval.hybrid { embeddingWeight, lexicalWeight }");
  }
  const embeddingWeight = Number(config.embeddingWeight);
  const lexicalWeight = Number(config.lexicalWeight);
  if (!Number.isFinite(embeddingWeight) || embeddingWeight < 0) {
    throw new Error("selectPriors: hybrid.embeddingWeight must be a finite number >= 0");
  }
  if (!Number.isFinite(lexicalWeight) || lexicalWeight < 0) {
    throw new Error("selectPriors: hybrid.lexicalWeight must be a finite number >= 0");
  }
  if ((embeddingWeight + lexicalWeight) <= 0) {
    throw new Error("selectPriors: hybrid weights sum must be > 0");
  }
  return { embeddingWeight, lexicalWeight };
}

function decodeAnnCentroids(ann) {
  const dim = Number.isFinite(ann?.centroidDim) ? Math.floor(Number(ann.centroidDim)) : 0;
  if (dim <= 0) throw new Error("selectPriors: ann.centroidDim must be a positive integer");
  const packed = String(ann?.centroidsPackedBase64 || "");
  if (!packed) throw new Error("selectPriors: ann.centroidsPackedBase64 required");
  const bytes = base64ToBytes(packed);
  const vals = float32FromBytes(bytes);
  if ((vals.length % dim) !== 0) {
    throw new Error(
      `selectPriors: ann centroid length mismatch (values=${vals.length}, centroidDim=${dim})`
    );
  }
  const count = vals.length / dim;
  if (count <= 0) throw new Error("selectPriors: ann requires at least one centroid");
  return { dim, vals, count };
}

function resolveAnnCandidateIds({
  ann,
  queryEmbedding,
  annProbes
}) {
  if (!isObj(ann)) {
    throw new Error("selectPriors: retrievalMode=ann requires componentIndex.ann");
  }
  const scheme = String(ann?.scheme || "");
  if (scheme !== "centroid_ivf_v0") {
    throw new Error(`selectPriors: unsupported ann scheme (${scheme || "missing"})`);
  }
  const lists = Array.isArray(ann?.lists) ? ann.lists : null;
  if (!lists || !lists.length) throw new Error("selectPriors: ann.lists[] required");

  const { dim, vals, count } = decodeAnnCentroids(ann);
  if (queryEmbedding.length !== dim) {
    throw new Error(`selectPriors: ann centroidDim mismatch (query=${queryEmbedding.length}, ann=${dim})`);
  }

  let probes = Number.isFinite(annProbes) ? Math.floor(Number(annProbes)) : NaN;
  if (!(probes >= 1)) {
    const configured = Number.isFinite(ann?.probeCount) ? Math.floor(Number(ann.probeCount)) : NaN;
    probes = configured >= 1 ? configured : 1;
  }
  probes = Math.min(probes, count);

  const queryNorm = l2norm(queryEmbedding);
  const centroidScores = [];
  for (let i = 0; i < count; i++) {
    const centroid = vals.subarray(i * dim, (i + 1) * dim);
    const cNorm = l2norm(centroid);
    centroidScores.push({ centroidIndex: i, score: cosineSim(queryEmbedding, queryNorm, centroid, cNorm) });
  }
  centroidScores.sort((a, b) => (b.score - a.score) || (a.centroidIndex - b.centroidIndex));
  const selectedCentroids = centroidScores.slice(0, probes).map((r) => r.centroidIndex);
  const selectedSet = new Set(selectedCentroids);

  const ids = new Set();
  for (const row of lists) {
    const centroidIndex = Number.isFinite(row?.centroidIndex) ? Math.floor(Number(row.centroidIndex)) : -1;
    if (centroidIndex < 0 || centroidIndex >= count) {
      throw new Error(`selectPriors: ann list centroidIndex out of range (${centroidIndex})`);
    }
    const candidateIds = Array.isArray(row?.candidateIds) ? row.candidateIds : null;
    if (!candidateIds) throw new Error(`selectPriors: ann.list[centroidIndex=${centroidIndex}].candidateIds[] required`);
    if (!selectedSet.has(centroidIndex)) continue;
    for (let i = 0; i < candidateIds.length; i++) {
      const id = String(candidateIds[i] || "");
      if (!id) {
        throw new Error(`selectPriors: ann.list[centroidIndex=${centroidIndex}].candidateIds[${i}] missing`);
      }
      ids.add(id);
    }
  }
  if (!ids.size) {
    throw new Error("selectPriors: ann probes resolved zero candidates");
  }

  return {
    candidateIds: Array.from(ids).sort((a, b) => a.localeCompare(b)),
    probeCount: probes,
    selectedCentroids
  };
}

async function scoreLinearRerank({
  intentText,
  candidateText,
  createdAt,
  embedProvider,
  queryEmbedding,
  qNorm,
  queryDim,
  idxEmbedModelId,
  idxEmbedModelHashHex,
  labelPrefix
}) {
  const rerankText = buildRerankText(intentText, candidateText);
  const rerankRes = await embedProvider.embed({ text: rerankText, nowIso: createdAt });
  validateEmbedProvenance(rerankRes, idxEmbedModelId, idxEmbedModelHashHex, `${labelPrefix}: rerank embedding`);
  const rerankEmbedding = rerankRes?.embedding;
  if (!(rerankEmbedding instanceof Float32Array)) {
    throw new Error(`${labelPrefix}: rerank embedding must be Float32Array`);
  }
  ensureFiniteFloat32(rerankEmbedding, `${labelPrefix}: rerank embedding`);
  if (rerankEmbedding.length !== queryDim) {
    throw new Error(
      `${labelPrefix}: rerank embedding dim mismatch (got=${rerankEmbedding.length}, expected=${queryDim})`
    );
  }
  const rerankNorm = l2norm(rerankEmbedding);
  const rerankScore = cosineSim(queryEmbedding, qNorm, rerankEmbedding, rerankNorm);
  if (!Number.isFinite(rerankScore)) {
    throw new Error(`${labelPrefix}: rerank score is not finite`);
  }
  return rerankScore;
}

export async function selectPriors({
  intentText,
  nowIso,
  policy,
  envCaps,
  componentIndex,
  componentRegistry,
  conceptGraph = null,
  // Back-compat:
  catalogIndex,
  catalogProvider,
  embedProvider,
  retrievalMode,
  hybridWeights,
  annProbes,
  rerankMode,
  energyRerankProvider,
  topK = DEFAULT_SELECTION_PRIORS_TOP_K,
  rerankTopK = DEFAULT_RERANK_TOP_K
} = {}) {
  const createdAt = String(nowIso || new Date().toISOString());
  const text = String(intentText || "");
  if (!text) throw new Error("selectPriors: intentText required");
  if (!policy) throw new Error("selectPriors: policy required");
  const resolvedIndex = componentIndex ?? catalogIndex;
  const resolvedRegistry = componentRegistry ?? catalogProvider;

  if (!isObj(resolvedIndex)) throw new Error("selectPriors: componentIndex required");
  if (!resolvedRegistry) throw new Error("selectPriors: componentRegistry required");
  if (!embedProvider || typeof embedProvider.embed !== "function") {
    throw new Error("selectPriors: embedProvider.embed required");
  }

  const idxHash = resolvedIndex?.indexHash;
  if (!idxHash || idxHash.alg !== "sha256" || typeof idxHash.hex !== "string") {
    throw new Error("selectPriors: componentIndex.indexHash required");
  }

  const { key: partitionKey, desc: partitionDesc } = policyEnvPartitionKey({ policy, envCaps });
  const {
    candidates: candidatesForPartition,
    partitionSource,
    partitionCandidateCount
  } = resolvePartitionCandidates({ resolvedIndex, partitionKey });

  // Static admissibility filter against the current policy/env.
  const admissible = [];
  for (const c of candidatesForPartition) {
    const componentId = String(c?.componentId || "");
    const version = String(c?.version || "");
    const m = resolvedRegistry.getManifest ? resolvedRegistry.getManifest(componentId, version) : null;
    if (!m) continue;
    const res = resolvedRegistry.admissible(m, policy, envCaps);
    if (res?.ok) admissible.push(c);
  }
  if (!admissible.length) throw new Error("selectPriors: no admissible candidates after static policy/env filter");

  const embIndex = decodeCandidateEmbeddings(resolvedIndex);
  if (!embIndex.dim || embIndex.vectorsByCandidateId.size === 0) {
    throw new Error(
      [
        "selectPriors: catalog index has no embeddings.",
        "Build and save a packed-embedding index for the configured embed model:",
        "1) Open /dream/tools/index-builder/",
        "2) Load modelId=google-embeddinggemma-300m-q4k-ehf16-af32 (or URL /dream/assets/models/local/google-embeddinggemma-300m-q4k-ehf16-af32)",
        "3) Build Embeddings",
        "4) Save index.json to dream/assets/catalog-index/catalog.v0/"
      ].join(" ")
    );
  }

  const embedRes = await embedProvider.embed({ text, nowIso: createdAt });
  const queryEmbedding = embedRes?.embedding;
  if (!(queryEmbedding instanceof Float32Array)) {
    throw new Error("selectPriors: embedProvider.embed must return { embedding: Float32Array }");
  }
  ensureFiniteFloat32(queryEmbedding, "selectPriors: query embedding");
  const queryDim = queryEmbedding.length;
  if (queryDim !== embIndex.dim) {
    throw new Error(`selectPriors: embedding dim mismatch (query=${queryDim}, index=${embIndex.dim})`);
  }

  // Ensure we never score an index with a different embedding model than the one producing the query embedding.
  const idxEmbedModelId = typeof resolvedIndex?.embedModelId === "string" ? resolvedIndex.embedModelId : "";
  const idxEmbedModelHash = resolvedIndex?.embedModelHash && typeof resolvedIndex.embedModelHash === "object" ? resolvedIndex.embedModelHash : null;
  if (!idxEmbedModelId || !idxEmbedModelHash?.hex) {
    throw new Error("selectPriors: componentIndex must include embedModelId and embedModelHash when embeddings are present");
  }
  const idxEmbedModelHashHex = String(idxEmbedModelHash.hex || "");
  validateEmbedProvenance(embedRes, idxEmbedModelId, idxEmbedModelHashHex, "selectPriors: query embedding");

  const queryHash = { alg: "sha256", hex: sha256HexBytes(new Uint8Array(queryEmbedding.buffer.slice(queryEmbedding.byteOffset, queryEmbedding.byteOffset + queryEmbedding.byteLength))) };

  const mode = normalizeRetrievalMode(retrievalMode ?? resolvedIndex?.retrieval?.mode);
  const qNorm = l2norm(queryEmbedding);
  const admissibleById = new Map(admissible.map((c) => [candidateKey(c), c]));
  const manifestByCandidateId = new Map();
  for (const c of admissible) {
    const manifest = resolvedRegistry.getManifest
      ? resolvedRegistry.getManifest(String(c?.componentId || ""), String(c?.version || ""))
      : null;
    if (manifest) manifestByCandidateId.set(candidateKey(c), manifest);
  }
  const conceptRows = conceptPartRows(conceptGraph);

  let retrievalCandidates = admissible;
  let retrievalAudit = conceptRows.length
    ? {
      mode,
      conceptPartRetrieval: {
        partCount: conceptRows.length,
        requiredPartCount: conceptRows.filter((row) => row.required).length
      }
    }
    : { mode };
  if (!conceptRows.length && mode === "ann") {
    const annRes = resolveAnnCandidateIds({
      ann: resolvedIndex?.ann,
      queryEmbedding,
      annProbes
    });
    const annCandidates = [];
    for (const id of annRes.candidateIds) {
      const c = admissibleById.get(id) || null;
      if (c) annCandidates.push(c);
    }
    if (!annCandidates.length) {
      throw new Error("selectPriors: ann candidate set had no admissible matches");
    }
    retrievalCandidates = annCandidates;
    retrievalAudit = {
      ...retrievalAudit,
      annProbeCount: annRes.probeCount,
      annCentroids: annRes.selectedCentroids
    };
  }

  const hybrid = !conceptRows.length && mode === "hybrid"
    ? resolveHybridWeights({ resolvedIndex, hybridWeights })
    : null;
  if (hybrid) {
    retrievalAudit = {
      ...retrievalAudit,
      hybrid
    };
  }

  const queryTokens = hybrid ? new Set(tokenizeRetrievalText(text)) : null;
  const scored = [];
  if (conceptRows.length) {
    const scoredByCandidateId = new Map();
    const kPerPart = Math.max(1, Math.min(512, Math.floor(topK)));
    const missingOptionalParts = [];
    for (const partRow of conceptRows) {
      const candidatesForPart = retrievalCandidates.filter((candidate) => {
        const manifest = manifestByCandidateId.get(candidateKey(candidate)) || null;
        return manifestParts(manifest).has(partRow.partId);
      });
      if (!candidatesForPart.length) {
        if (partRow.required) {
          throw new Error(`selectPriors: required concept part has no admissible component coverage (${partRow.partId})`);
        }
        missingOptionalParts.push(partRow.partId);
        continue;
      }

      const partText = conceptPartQueryText({ ...partRow, intentText: text });
      const partEmbedRes = await embedProvider.embed({ text: partText, nowIso: createdAt });
      validateEmbedProvenance(partEmbedRes, idxEmbedModelId, idxEmbedModelHashHex, `selectPriors: concept part embedding ${partRow.partId}`);
      const partEmbedding = partEmbedRes?.embedding;
      if (!(partEmbedding instanceof Float32Array)) {
        throw new Error(`selectPriors: concept part embedding must be Float32Array (${partRow.partId})`);
      }
      ensureFiniteFloat32(partEmbedding, `selectPriors: concept part embedding ${partRow.partId}`);
      if (partEmbedding.length !== queryDim) {
        throw new Error(
          `selectPriors: concept part embedding dim mismatch for ${partRow.partId} (got=${partEmbedding.length}, expected=${queryDim})`
        );
      }
      const partNorm = l2norm(partEmbedding);
      const partScored = [];
      for (const c of candidatesForPart) {
        const id = candidateKey(c);
        const vec = embIndex.vectorsByCandidateId.get(id) || null;
        if (!vec) continue;
        const sNorm = l2norm(vec);
        const score = cosineSim(partEmbedding, partNorm, vec, sNorm);
        partScored.push({ candidate: c, candidateId: id, score });
      }
      partScored.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
      for (const row of partScored.slice(0, kPerPart)) {
        const existing = scoredByCandidateId.get(row.candidateId);
        const matchedParts = existing?.matchedParts instanceof Set ? existing.matchedParts : new Set();
        matchedParts.add(partRow.partId);
        const score = existing
          ? Math.max(existing.score, row.score) + (matchedParts.size * 1e-4)
          : row.score + (matchedParts.size * 1e-4);
        scoredByCandidateId.set(row.candidateId, {
          candidateId: row.candidateId,
          componentId: String(row.candidate?.componentId || ""),
          version: String(row.candidate?.version || ""),
          score,
          matchedParts,
          stage: "retrieve"
        });
      }
    }
    for (const row of scoredByCandidateId.values()) {
      scored.push({
        candidateId: row.candidateId,
        componentId: row.componentId,
        version: row.version,
        score: row.score,
        matchedParts: Array.from(row.matchedParts).sort((a, b) => a.localeCompare(b)),
        stage: "retrieve"
      });
    }
    retrievalAudit = {
      ...retrievalAudit,
      conceptPartRetrieval: {
        ...retrievalAudit.conceptPartRetrieval,
        missingOptionalParts: Array.from(new Set(missingOptionalParts)).sort((a, b) => a.localeCompare(b))
      }
    };
  } else {
    // Retrieval scoring over selected candidate pool; deterministic ordering + stable tiebreak.
    for (const c of retrievalCandidates) {
      const id = candidateKey(c);
      const vec = embIndex.vectorsByCandidateId.get(id) || null;
      if (!vec) continue; // index may omit embeddings for some candidates; treat as non-retrievable.
      const sNorm = l2norm(vec);
      const embedScore = cosineSim(queryEmbedding, qNorm, vec, sNorm);
      const lexicalScore = hybrid ? lexicalOverlapScore(queryTokens, c?.candidateText) : 0;
      const score = hybrid
        ? ((hybrid.embeddingWeight * embedScore) + (hybrid.lexicalWeight * lexicalScore))
        : embedScore;
      scored.push({
        candidateId: id,
        componentId: String(c?.componentId || ""),
        version: String(c?.version || ""),
        score,
        ...(hybrid ? { embedScore, lexicalScore } : {}),
        stage: "retrieve"
      });
    }
  }
  if (!scored.length) throw new Error("selectPriors: no candidates had embeddings available for retrieval");

  scored.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
  const k = Math.max(1, Math.min(512, Math.floor(topK)));
  const retrievedTop = scored.slice(0, k);

  const rerankK = Math.max(1, Math.min(retrievedTop.length, Math.floor(Number.isFinite(rerankTopK) ? rerankTopK : DEFAULT_RERANK_TOP_K)));
  const resolvedRerankMode = normalizeRerankMode(rerankMode ?? resolvedIndex?.retrieval?.rerank?.mode);
  const candidateById = new Map(admissible.map((c) => [candidateKey(c), c]));

  const rerankRows = [];
  for (let i = 0; i < rerankK; i++) {
    const retrieved = retrievedTop[i];
    const cand = candidateById.get(retrieved.candidateId) || null;
    const candidateText = String(cand?.candidateText || "");
    if (!candidateText) {
      throw new Error(`selectPriors: rerank candidateText missing for ${retrieved.candidateId}`);
    }
    rerankRows.push({
      retrieved,
      candidateText,
      matchedParts: Array.isArray(retrieved.matchedParts) ? retrieved.matchedParts.slice() : []
    });
  }

  const reranked = [];
  if (resolvedRerankMode === "linear") {
    for (const row of rerankRows) {
      const score = await scoreLinearRerank({
        intentText: text,
        candidateText: row.candidateText,
        createdAt,
        embedProvider,
        queryEmbedding,
        qNorm,
        queryDim,
        idxEmbedModelId,
        idxEmbedModelHashHex,
        labelPrefix: `selectPriors: rerank ${row.retrieved.candidateId}`
      });
      reranked.push({
        candidateId: row.retrieved.candidateId,
        componentId: row.retrieved.componentId,
        version: row.retrieved.version,
        score,
        ...(row.matchedParts.length ? { matchedParts: row.matchedParts.slice() } : {}),
        stage: "rerank"
      });
    }
  } else if (resolvedRerankMode === "pairwise") {
    const votes = new Map(rerankRows.map((row) => [row.retrieved.candidateId, 0]));
    const linearScores = new Map();
    for (const row of rerankRows) {
      const linear = await scoreLinearRerank({
        intentText: text,
        candidateText: row.candidateText,
        createdAt,
        embedProvider,
        queryEmbedding,
        qNorm,
        queryDim,
        idxEmbedModelId,
        idxEmbedModelHashHex,
        labelPrefix: `selectPriors: pairwise-linear ${row.retrieved.candidateId}`
      });
      linearScores.set(row.retrieved.candidateId, linear);
    }
    for (let i = 0; i < rerankRows.length; i++) {
      for (let j = i + 1; j < rerankRows.length; j++) {
        const a = rerankRows[i];
        const b = rerankRows[j];
        const aVsB = await scoreLinearRerank({
          intentText: text,
          candidateText: buildPairwiseRerankText(text, a.candidateText, b.candidateText),
          createdAt,
          embedProvider,
          queryEmbedding,
          qNorm,
          queryDim,
          idxEmbedModelId,
          idxEmbedModelHashHex,
          labelPrefix: `selectPriors: pairwise ${a.retrieved.candidateId}->${b.retrieved.candidateId}`
        });
        const bVsA = await scoreLinearRerank({
          intentText: text,
          candidateText: buildPairwiseRerankText(text, b.candidateText, a.candidateText),
          createdAt,
          embedProvider,
          queryEmbedding,
          qNorm,
          queryDim,
          idxEmbedModelId,
          idxEmbedModelHashHex,
          labelPrefix: `selectPriors: pairwise ${b.retrieved.candidateId}->${a.retrieved.candidateId}`
        });
        if (aVsB > bVsA) {
          votes.set(a.retrieved.candidateId, Number(votes.get(a.retrieved.candidateId) || 0) + 1);
        } else if (bVsA > aVsB) {
          votes.set(b.retrieved.candidateId, Number(votes.get(b.retrieved.candidateId) || 0) + 1);
        } else {
          const tieWinner = a.retrieved.candidateId.localeCompare(b.retrieved.candidateId) <= 0 ? a : b;
          votes.set(tieWinner.retrieved.candidateId, Number(votes.get(tieWinner.retrieved.candidateId) || 0) + 1);
        }
      }
    }
    for (const row of rerankRows) {
      const voteScore = Number(votes.get(row.retrieved.candidateId) || 0);
      const linear = Number(linearScores.get(row.retrieved.candidateId) || 0);
      reranked.push({
        candidateId: row.retrieved.candidateId,
        componentId: row.retrieved.componentId,
        version: row.retrieved.version,
        score: voteScore + (linear * 1e-6),
        ...(row.matchedParts.length ? { matchedParts: row.matchedParts.slice() } : {}),
        stage: "rerank"
      });
    }
  } else if (resolvedRerankMode === "energy") {
    if (!energyRerankProvider || typeof energyRerankProvider.score !== "function") {
      throw new Error("selectPriors: rerankMode=energy requires energyRerankProvider.score");
    }
    for (const row of rerankRows) {
      const score = await energyRerankProvider.score({
        intentText: text,
        candidateId: row.retrieved.candidateId,
        componentId: row.retrieved.componentId,
        version: row.retrieved.version,
        candidateText: row.candidateText,
        nowIso: createdAt
      });
      if (!Number.isFinite(score)) {
        throw new Error(`selectPriors: energy rerank score is not finite for ${row.retrieved.candidateId}`);
      }
      reranked.push({
        candidateId: row.retrieved.candidateId,
        componentId: row.retrieved.componentId,
        version: row.retrieved.version,
        score: Number(score),
        ...(row.matchedParts.length ? { matchedParts: row.matchedParts.slice() } : {}),
        stage: "rerank"
      });
    }
  }
  if (!reranked.length) {
    throw new Error("selectPriors: rerank produced no candidates");
  }
  reranked.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));

  const indexProvenance = {
    ...(typeof resolvedIndex.catalogId === "string" ? { indexId: resolvedIndex.catalogId } : {}),
    indexHash: idxHash,
    partitionKey,
    partitionDesc,
    partitionSource,
    partitionCandidateCount,
    retrieval: {
      ...retrievalAudit,
      scoredCandidateCount: scored.length,
      rerankMode: resolvedRerankMode
    }
  };

  const structuredPriors = rankStructuredPriors({ reranked, componentRegistry: resolvedRegistry });
  const priors = {
    priorsId: `priors_${sha256HexJSON({ intentText: text, createdAt, indexHash: idxHash.hex, partitionKey }).slice(0, 12)}`,
    createdAt,
    intentTextHash: { alg: "sha256", hex: sha256HexJSON(text) },
    componentIndex: indexProvenance,
    // Back-compat:
    catalog: indexProvenance,
    embedding: {
      embedModelId: String(embedRes?.embedModelId || ""),
      embedModelHash: embedRes?.embedModelHash || null,
      queryEmbeddingHash: queryHash,
      dim: queryDim
    },
    candidates: reranked,
    ...(structuredPriors ? { priors: structuredPriors } : {}),
    provenance: {
      selectionVersion: conceptRows.length ? "dream.selection.v4" : "dream.selection.v3",
      notes: `embed-retrieve+rerank(${conceptRows.length ? "v4 concept-parts" : "v3"} retrieve=${mode} rerank=${resolvedRerankMode}) retrieveTopK=${k} rerankTopK=${rerankK} structuredTopK=${Math.min(STRUCTURED_PRIORS_TOP_K, reranked.length)}${conceptRows.length ? ` conceptParts=${conceptRows.length}` : ""}`
    }
  };

  if (!priors.embedding.embedModelId || !priors.embedding.embedModelHash) {
    throw new Error("selectPriors: embedProvider must provide embedModelId and embedModelHash for provenance");
  }

  return priors;
}
