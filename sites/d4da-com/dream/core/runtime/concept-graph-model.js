import { sha256HexJSON } from "../util/hash.js";
import { cloneJSON, isObj } from "../util/helpers.js";
import { assertConceptGraph } from "./concept-graph-shape.js";

const MODEL_SCHEMA_VERSION = "dream.concept_graph_decomposer.v0";

function terms(value) {
  const raw = Array.isArray(value) ? value : [value];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    for (const token of String(item || "").toLowerCase().split(/[^a-z0-9]+/g)) {
      const t = token.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

function countAll(candidateTerms, inputSet) {
  if (!candidateTerms.length) return 0;
  let count = 0;
  for (const term of candidateTerms) {
    if (inputSet.has(term)) count += 1;
  }
  return count === candidateTerms.length ? count : 0;
}

function validateModel(model) {
  if (!isObj(model)) throw new Error("ConceptGraphDecomposerModel: model object required");
  if (model.schemaVersion !== MODEL_SCHEMA_VERSION) {
    throw new Error(`ConceptGraphDecomposerModel: schemaVersion must be '${MODEL_SCHEMA_VERSION}'`);
  }
  if (!Array.isArray(model.entries) || model.entries.length < 1) {
    throw new Error("ConceptGraphDecomposerModel: entries[] required");
  }
  if (!/^[0-9a-f]{64}$/.test(String(model?.modelHash?.hex || ""))) {
    throw new Error("ConceptGraphDecomposerModel: modelHash.hex must be sha256 hex");
  }
  return model;
}

function decodeGraphTokens(entry) {
  const chunks = Array.isArray(entry?.conceptGraphTokens) ? entry.conceptGraphTokens : [];
  if (!chunks.length) return null;
  const text = chunks.map((chunk) => String(chunk || "")).join("");
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function scoreEntry(entry, taskTerms, intentTerms, weights) {
  const verbMatches = countAll(terms(entry.matchVerbTerms), taskTerms.goalVerbs);
  const objectMatches = countAll(terms(entry.matchObjectTerms), taskTerms.objectTypes);
  const intentTermSet = new Set(terms(entry.intentTerms));
  let intentMatches = 0;
  for (const term of intentTerms) {
    if (intentTermSet.has(term)) intentMatches += 1;
  }
  if (!verbMatches && !objectMatches && intentMatches < Math.max(1, Number(weights.minIntentMatches) || 1)) {
    return null;
  }
  return {
    entry,
    score:
      verbMatches * Number(weights.verbMatch || 0) +
      objectMatches * Number(weights.objectMatch || 0) +
      intentMatches * Number(weights.intentTermMatch || 0),
    verbMatches,
    objectMatches,
    intentMatches
  };
}

function modelRulesetHash(model) {
  return String(model?.training?.rulesetHash?.hex || model?.modelHash?.hex || "").padEnd(64, "0").slice(0, 64);
}

export function inferConceptGraphFromModel(taskContract, model, { intentText = "" } = {}) {
  validateModel(model);
  if (!isObj(taskContract)) {
    throw new Error("inferConceptGraphFromModel: taskContract object required");
  }
  const taskTerms = {
    goalVerbs: new Set(terms(taskContract.goalVerbs)),
    objectTypes: new Set(terms(taskContract.objectTypes))
  };
  const intentTermList = terms([intentText, taskContract.goal, taskContract.workflowArchetype]);
  const weights = isObj(model.selectionWeights)
    ? model.selectionWeights
    : { verbMatch: 2, objectMatch: 3, intentTermMatch: 1, minIntentMatches: 1 };

  const scored = [];
  for (let i = 0; i < model.entries.length; i += 1) {
    const row = scoreEntry(model.entries[i], taskTerms, intentTermList, weights);
    if (row && row.score > 0) scored.push({ ...row, index: i });
  }
  if (!scored.length) return null;
  scored.sort((a, b) =>
    (b.score - a.score) ||
    (b.objectMatches - a.objectMatches) ||
    (b.verbMatches - a.verbMatches) ||
    (b.intentMatches - a.intentMatches) ||
    String(a.entry.entryId || "").localeCompare(String(b.entry.entryId || "")) ||
    (a.index - b.index));

  const graph = decodeGraphTokens(scored[0].entry);
  if (!graph) return null;
  const modelHash = String(model.modelHash.hex);
  const normalized = cloneJSON(graph);
  normalized.provenance = {
    sources: Array.from(new Set([
      ...(Array.isArray(normalized.provenance?.sources) ? normalized.provenance.sources : []),
      `concept-model:${String(model.modelId || "concept-graph-decomposer-v0")}`,
      `concept-model-hash:${modelHash}`,
      `concept-model-entry:${String(scored[0].entry.entryId || scored[0].index)}`
    ])).sort((a, b) => a.localeCompare(b)),
    rulesetHash: {
      alg: "sha256",
      hex: modelRulesetHash(model)
    }
  };
  return assertConceptGraph(normalized, "inferConceptGraphFromModel");
}

export function conceptGraphModelContentHash(model) {
  const clone = cloneJSON(model);
  delete clone.modelHash;
  return sha256HexJSON(clone);
}

export { MODEL_SCHEMA_VERSION as CONCEPT_GRAPH_DECOMPOSER_SCHEMA_VERSION };
