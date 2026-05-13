import { sha256HexJSON } from "../util/hash.js";
import { isObj } from "../util/helpers.js";

const DEFAULT_MAX_SEEDS = 8;
const MAX_SEEDS_LIMIT = 64;

function toFiniteNumber(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeStages(stages) {
  if (!Array.isArray(stages)) return ["rerank"];
  const unique = new Set();
  for (const stage of stages) {
    const s = String(stage || "").trim();
    if (!s) continue;
    unique.add(s);
  }
  const out = Array.from(unique);
  out.sort((a, b) => a.localeCompare(b));
  return out.length ? out : ["rerank"];
}

function normalizeSeedPolicy(seedPolicy) {
  const inPolicy = isObj(seedPolicy) ? seedPolicy : {};
  const topK = Math.max(
    1,
    Math.min(
      MAX_SEEDS_LIMIT,
      Math.floor(toFiniteNumber(inPolicy.topK, DEFAULT_MAX_SEEDS))
    )
  );
  const minScore = toFiniteNumber(inPolicy.minScore, -Infinity);
  const stages = normalizeStages(inPolicy.stages);

  return {
    schemaVersion: 1,
    strategy: "topk_min_score",
    topK,
    minScore,
    stages
  };
}

function candidateKey(candidate) {
  return String(
    candidate?.candidateId ||
      `${String(candidate?.componentId || "")}@${String(candidate?.version || "")}`
  );
}

function normalizeCandidates(priors) {
  const inCandidates = Array.isArray(priors?.candidates) ? priors.candidates : [];
  const out = [];
  for (const candidate of inCandidates) {
    const componentId = String(candidate?.componentId || "");
    const version = String(candidate?.version || "");
    const candidateId = candidateKey(candidate);
    const stage = String(candidate?.stage || "rerank");
    const score = toFiniteNumber(candidate?.score, 0);
    if (!componentId || !version || !candidateId) continue;
    out.push({ candidateId, componentId, version, stage, score });
  }
  out.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
  return out;
}

function stageAcceptedByPolicy(candidateStage, allowedStages) {
  const s = String(candidateStage || "");
  if (allowedStages.has(s)) return true;
  // Back-compat: retrieval/rerank candidates satisfy historical "operator" seed filters.
  if ((s === "rerank" || s === "retrieve") && allowedStages.has("operator")) return true;
  return false;
}

export function deriveSynthesisSeeds({ priors, seedPolicy } = {}) {
  if (!isObj(priors)) throw new Error("deriveSynthesisSeeds: priors object required");

  const policy = normalizeSeedPolicy(seedPolicy);
  const allowedStages = new Set(policy.stages);
  const candidates = normalizeCandidates(priors);
  const seen = new Set();
  const seeds = [];

  for (const candidate of candidates) {
    if (seeds.length >= policy.topK) break;
    if (!stageAcceptedByPolicy(candidate.stage, allowedStages)) continue;
    if (candidate.score < policy.minScore) continue;
    if (seen.has(candidate.candidateId)) continue;
    seen.add(candidate.candidateId);
    seeds.push({
      rank: seeds.length + 1,
      candidateId: candidate.candidateId,
      componentId: candidate.componentId,
      version: candidate.version,
      score: candidate.score,
      stage: candidate.stage
    });
  }

  const seedSetHash = {
    alg: "sha256",
    hex: sha256HexJSON({
      priorsId: String(priors?.priorsId || ""),
      policy,
      seeds: seeds.map((s) => ({
        candidateId: s.candidateId,
        componentId: s.componentId,
        version: s.version,
        score: s.score,
        stage: s.stage
      }))
    })
  };

  const seedPolicyHash = {
    alg: "sha256",
    hex: sha256HexJSON(policy)
  };

  return {
    policy,
    seedPolicyHash,
    seedSetHash,
    seeds
  };
}
