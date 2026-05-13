import { sha256HexJSON } from "../util/hash.js";
import { cloneJSON, isObj } from "../util/helpers.js";
import {
  CONCEPT_GRAPH_SCHEMA_VERSION,
  assertConceptGraph
} from "./concept-graph-shape.js";
import { inferConceptGraphFromModel } from "./concept-graph-model.js";

function asTerms(value) {
  const raw = Array.isArray(value) ? value : [value];
  const terms = [];
  const seen = new Set();
  for (const item of raw) {
    const chunks = String(item || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/g)
      .map((x) => x.trim())
      .filter(Boolean);
    for (const chunk of chunks) {
      if (seen.has(chunk)) continue;
      seen.add(chunk);
      terms.push(chunk);
    }
  }
  return terms;
}

function sortedStrings(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((x) => String(x || "").trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b));
}

function normalizeRules(ruleset) {
  if (!isObj(ruleset)) throw new Error("decomposeTaskContract: ruleset object required");
  const rules = Array.isArray(ruleset.rules) ? ruleset.rules : null;
  if (!rules) throw new Error("decomposeTaskContract: ruleset.rules[] required");
  return rules;
}

function countMatches(ruleTerms, inputTerms) {
  if (!ruleTerms.length) return 0;
  let count = 0;
  for (const term of ruleTerms) {
    if (inputTerms.has(term)) count++;
  }
  return count === ruleTerms.length ? count : 0;
}

function matchRule(rule, taskTerms, mode) {
  const verbTerms = asTerms(rule.matchVerb ?? rule.matchVerbs);
  const objectTerms = asTerms(rule.matchObject ?? rule.matchObjects);
  const verbMatches = countMatches(verbTerms, taskTerms.goalVerbs);
  const objectMatches = countMatches(objectTerms, taskTerms.objectTypes);

  if (mode === "verb_object") {
    if (!verbMatches || !objectMatches) return null;
    return {
      rule,
      score: verbMatches + objectMatches,
      objectMatches,
      verbMatches,
      matchKind: "verb_object"
    };
  }

  if (mode === "object_only") {
    if (!objectMatches) return null;
    return {
      rule,
      score: objectMatches,
      objectMatches,
      verbMatches: 0,
      matchKind: "object_only"
    };
  }

  return null;
}

function selectRule(taskContract, rules) {
  const taskTerms = {
    goalVerbs: new Set(asTerms(taskContract?.goalVerbs)),
    objectTypes: new Set(asTerms(taskContract?.objectTypes))
  };
  for (const mode of ["verb_object", "object_only"]) {
    const matches = [];
    for (let i = 0; i < rules.length; i++) {
      const match = matchRule(rules[i], taskTerms, mode);
      if (match) matches.push({ ...match, index: i });
    }
    if (!matches.length) continue;
    matches.sort((a, b) =>
      (b.score - a.score)
      || (b.objectMatches - a.objectMatches)
      || (b.verbMatches - a.verbMatches)
      || String(a.rule.ruleId || "").localeCompare(String(b.rule.ruleId || ""))
      || (a.index - b.index));
    return matches[0];
  }
  return null;
}

function buildGenericGraph(taskContract, rulesetHash) {
  const conceptId = "concept:generic";
  return {
    schemaVersion: CONCEPT_GRAPH_SCHEMA_VERSION,
    nodes: [
      {
        conceptId,
        type: "abstract",
        parts: [],
        requiredParts: [],
        varyingParts: [],
        reducers: []
      }
    ],
    edges: [],
    rootConceptId: conceptId,
    provenance: {
      sources: [
        "taskContract",
        "concept-rule:fallback:generic"
      ],
      rulesetHash: { alg: "sha256", hex: rulesetHash }
    }
  };
}

function normalizeRuleGraph({ rule, match, taskContract, rulesetHash }) {
  if (!isObj(rule?.conceptGraph)) {
    throw new Error(`decomposeTaskContract: rule ${String(rule?.ruleId || "?")} missing conceptGraph`);
  }
  const graph = cloneJSON(rule.conceptGraph);
  graph.schemaVersion = CONCEPT_GRAPH_SCHEMA_VERSION;
  graph.provenance = {
    sources: sortedStrings([
      ...(Array.isArray(graph.provenance?.sources) ? graph.provenance.sources : []),
      `taskContract:${String(taskContract?.contractId || taskContract?.taskContractId || "inline")}`,
      `concept-rule:${String(rule.ruleId || match.index)}:${match.matchKind}`
    ]),
    rulesetHash: { alg: "sha256", hex: rulesetHash }
  };
  return graph;
}

export function decomposeTaskContract(taskContract, ruleset, { model = null, intentText = "" } = {}) {
  if (!isObj(taskContract)) {
    throw new Error("decomposeTaskContract: taskContract object required");
  }
  if (model) {
    const modeled = inferConceptGraphFromModel(taskContract, model, { intentText });
    if (modeled) return modeled;
  }
  const rules = normalizeRules(ruleset);
  const rulesetHash = sha256HexJSON(ruleset);
  const match = selectRule(taskContract, rules);
  const graph = match
    ? normalizeRuleGraph({ rule: match.rule, match, taskContract, rulesetHash })
    : buildGenericGraph(taskContract, rulesetHash);
  return assertConceptGraph(graph, "decomposeTaskContract");
}
