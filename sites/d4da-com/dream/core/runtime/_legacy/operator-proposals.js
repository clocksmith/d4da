import { buildCandidateTextFromManifest } from "../../catalog/candidate-text.js";
import { policyEnvPartitionKey } from "../../catalog/partition.js";
import { sha256HexJSON } from "../../util/hash.js";
import { isObj, clamp01 } from "../../util/helpers.js";

const DEFAULT_TOP_K = 64;
const STRUCTURED_TOP_K = 8;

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

function candidateKey(c) {
  return String(c?.candidateId || `${String(c?.componentId || "")}@${String(c?.version || "")}`);
}

function ensureFiniteFloat32(vec, label) {
  if (!(vec instanceof Float32Array)) throw new Error(`${label}: expected Float32Array`);
  for (let i = 0; i < vec.length; i++) {
    if (!Number.isFinite(vec[i])) {
      throw new Error(`${label}: non-finite values (firstIndex=${i})`);
    }
  }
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

function softmaxProbs(scores) {
  if (!Array.isArray(scores) || !scores.length) return [];
  let maxScore = Number.NEGATIVE_INFINITY;
  for (const s of scores) {
    const v = Number(s) || 0;
    if (v > maxScore) maxScore = v;
  }
  const exps = [];
  let sum = 0;
  for (const s of scores) {
    const e = Math.exp((Number(s) || 0) - maxScore);
    exps.push(e);
    sum += e;
  }
  if (!(sum > 0)) return scores.map(() => 1 / scores.length);
  return exps.map((e) => e / sum);
}

function rankStructuredPriors({ candidates, componentRegistry }) {
  const top = candidates.slice(0, Math.min(STRUCTURED_TOP_K, candidates.length));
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
      score: Number(c.score) || 0,
      manifest
    });
  }
  if (!slotRows.length) return null;

  const probs = softmaxProbs(slotRows.map((row) => row.score));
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
        links.push({
          from: { slot: from.slot, portId: outPort.portId },
          to: { slot: to.slot, portId: inPort.portId },
          probability: Number(Math.sqrt(nodes[i].probability * nodes[j].probability).toFixed(6))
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

function scoreCapabilityFit(manifest, posterior) {
  const reqs = Array.isArray(posterior?.capabilityRequirements) ? posterior.capabilityRequirements : [];
  const envelope = new Set(Array.isArray(manifest?.effects?.envelope) ? manifest.effects.envelope.map(String) : []);
  if (!reqs.length) return 0;
  let score = 0;
  for (const req of reqs) {
    const effectType = String(req?.effectType || "");
    if (!effectType) continue;
    const weight = clamp01(req?.weight);
    const has = envelope.has(effectType);
    if (has) score += weight;
    else if (req?.required) score -= weight;
  }
  return score;
}

function scoreAtomTagFit(manifest, posterior) {
  const atoms = Array.isArray(posterior?.atoms) ? posterior.atoms : [];
  const tags = new Set(Array.isArray(manifest?.tags) ? manifest.tags.map((t) => String(t).toLowerCase()) : []);
  if (!atoms.length || !tags.size) return 0;
  let s = 0;
  for (const atom of atoms) {
    const id = String(atom?.atomId || "").toLowerCase();
    const p = clamp01(atom?.probability);
    if (!id) continue;
    const parts = id.split(/[._]/g).filter(Boolean);
    for (const part of parts) {
      if (tags.has(part)) {
        s += p * 0.1;
        break;
      }
    }
  }
  return s;
}

function manifestRowsFromRegistry(componentRegistry, { policy, envCaps }) {
  const manifests = typeof componentRegistry?.listAll === "function"
    ? componentRegistry.listAll()
    : Array.from(componentRegistry?.manifestsByKey?.values?.() || []);
  const out = [];
  for (const manifest of manifests) {
    const res = componentRegistry?.admissible?.(manifest, policy, envCaps);
    if (!res?.ok) continue;
    out.push(manifest);
  }
  out.sort((a, b) => {
    const ka = `${String(a?.componentId || "")}@${String(a?.version || "")}`;
    const kb = `${String(b?.componentId || "")}@${String(b?.version || "")}`;
    return ka.localeCompare(kb);
  });
  return out;
}

const EMBEDDING_CACHE = new Map();

function embeddingCacheKey({ embedModelId, embedModelHashHex, candidateId }) {
  return `${String(embedModelId || "")}:${String(embedModelHashHex || "")}:${String(candidateId || "")}`;
}

async function getManifestEmbedding({ manifest, candidateId, nowIso, embedProvider, embedModelId, embedModelHashHex }) {
  const cacheKey = embeddingCacheKey({ embedModelId, embedModelHashHex, candidateId });
  const cached = EMBEDDING_CACHE.get(cacheKey);
  if (cached instanceof Float32Array) return cached;

  const text = buildCandidateTextFromManifest(manifest);
  const embedRes = await embedProvider.embed({ text, nowIso });
  const vec = embedRes?.embedding;
  ensureFiniteFloat32(vec, `buildOperatorPriors: candidate embedding ${candidateId}`);

  const rowModelId = String(embedRes?.embedModelId || "");
  const rowHashHex = String(embedRes?.embedModelHash?.hex || "");
  if (rowModelId && embedModelId && rowModelId !== embedModelId) {
    throw new Error(`buildOperatorPriors: embedModelId mismatch for ${candidateId}`);
  }
  if (rowHashHex && embedModelHashHex && rowHashHex !== embedModelHashHex) {
    throw new Error(`buildOperatorPriors: embedModelHash mismatch for ${candidateId}`);
  }

  EMBEDDING_CACHE.set(cacheKey, vec);
  return vec;
}

function buildOperatorGraph(topCandidates) {
  const nodes = topCandidates.map((c, i) => ({
    nodeId: `op_${i + 1}`,
    operatorId: c.candidateId,
    componentId: c.componentId,
    version: c.version,
    score: c.score
  }));

  const links = [];
  for (let i = 0; i + 1 < nodes.length; i++) {
    links.push({
      from: { nodeId: nodes[i].nodeId, portId: "out" },
      to: { nodeId: nodes[i + 1].nodeId, portId: "in" },
      reason: "sequence"
    });
  }

  return {
    schemaVersion: 1,
    nodes,
    links
  };
}

export async function buildOperatorPriors({
  intentText,
  nowIso,
  policy,
  envCaps,
  componentRegistry,
  embedProvider,
  intentPosterior,
  topK = DEFAULT_TOP_K
} = {}) {
  const createdAt = String(nowIso || new Date().toISOString());
  const text = String(intentText || "");
  if (!text.trim()) throw new Error("buildOperatorPriors: intentText required");
  if (!policy) throw new Error("buildOperatorPriors: policy required");
  if (!componentRegistry) throw new Error("buildOperatorPriors: componentRegistry required");
  if (!embedProvider || typeof embedProvider.embed !== "function") {
    throw new Error("buildOperatorPriors: embedProvider.embed required");
  }
  if (!isObj(intentPosterior)) {
    throw new Error("buildOperatorPriors: intentPosterior required");
  }

  const queryEmbedding = intentPosterior.queryEmbedding;
  ensureFiniteFloat32(queryEmbedding, "buildOperatorPriors: intentPosterior.queryEmbedding");
  const queryNorm = l2norm(queryEmbedding);

  const embedModelId = String(intentPosterior?.embedding?.embedModelId || "");
  const embedModelHashHex = String(intentPosterior?.embedding?.embedModelHash?.hex || "");
  const rows = manifestRowsFromRegistry(componentRegistry, { policy, envCaps });
  if (!rows.length) {
    throw new Error("buildOperatorPriors: no admissible components after policy/env filtering");
  }

  const scored = [];
  for (const manifest of rows) {
    const componentId = String(manifest?.componentId || "");
    const version = String(manifest?.version || "");
    const candidateId = `${componentId}@${version}`;
    const vec = await getManifestEmbedding({
      manifest,
      candidateId,
      nowIso: createdAt,
      embedProvider,
      embedModelId,
      embedModelHashHex
    });
    if (vec.length !== queryEmbedding.length) continue;

    const semantic = cosineSim(queryEmbedding, queryNorm, vec, l2norm(vec));
    const capabilityFit = scoreCapabilityFit(manifest, intentPosterior);
    const atomTagFit = scoreAtomTagFit(manifest, intentPosterior);
    const score = Number((semantic + (0.2 * capabilityFit) + atomTagFit).toFixed(6));

    scored.push({
      candidateId,
      componentId,
      version,
      score,
      stage: "operator"
    });
  }
  if (!scored.length) {
    throw new Error("buildOperatorPriors: no candidate scores were produced");
  }

  scored.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
  const k = Math.max(1, Math.min(512, Math.floor(topK)));
  const top = scored.slice(0, k).map((row) => ({ ...row, stage: "operator" }));

  const structuredPriors = rankStructuredPriors({ candidates: top, componentRegistry });
  const operatorGraph = buildOperatorGraph(top.slice(0, STRUCTURED_TOP_K));
  const { key: partitionKey, desc: partitionDesc } = policyEnvPartitionKey({ policy, envCaps });

  return {
    priorsId: `priors_${sha256HexJSON({ text, createdAt, partitionKey, posteriorId: intentPosterior.posteriorId }).slice(0, 12)}`,
    createdAt,
    intentTextHash: intentPosterior.intentTextHash,
    intentPosteriorRef: {
      posteriorId: intentPosterior.posteriorId,
      hash: { alg: "sha256", hex: sha256HexJSON({ posteriorId: intentPosterior.posteriorId, createdAt: intentPosterior.createdAt }) }
    },
    componentIndex: {
      indexId: "runtime-operator-scan",
      indexHash: { alg: "sha256", hex: sha256HexJSON({ indexId: "runtime-operator-scan", componentCount: rows.length }) },
      partitionKey,
      partitionDesc
    },
    catalog: {
      indexId: "runtime-operator-scan",
      indexHash: { alg: "sha256", hex: sha256HexJSON({ indexId: "runtime-operator-scan", componentCount: rows.length }) },
      partitionKey,
      partitionDesc
    },
    embedding: intentPosterior.embedding,
    candidates: top,
    operatorGraph,
    ...(structuredPriors ? { priors: structuredPriors } : {}),
    provenance: {
      selectionVersion: "dream.operator-selection.v0",
      notes: `operator-scan(v0) topK=${k} structuredTopK=${Math.min(STRUCTURED_TOP_K, top.length)}`
    }
  };
}
