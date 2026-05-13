import { cloneJSON, isObj } from "../util/helpers.js";

export const CONCEPT_GRAPH_SCHEMA_VERSION = "dream.concept_graph.v0";

export const CONCEPT_GRAPH_TYPES = Object.freeze([
  "place",
  "object",
  "creature",
  "interior",
  "event",
  "abstract",
  "action",
  "relationship"
]);

export const CONCEPT_GRAPH_RELATIONS = Object.freeze([
  "composedOf",
  "adjacentTo",
  "behindOf",
  "partOf",
  "targetOf",
  "whenOf",
  "inviteeOf",
  "constraintOn"
]);

const TYPE_SET = new Set(CONCEPT_GRAPH_TYPES);
const RELATION_SET = new Set(CONCEPT_GRAPH_RELATIONS);

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validateStringArray(value, label, errors, { minItems = 0 } = {}) {
  if (!Array.isArray(value)) {
    errors.push(`${label} must be an array`);
    return [];
  }
  if (value.length < minItems) {
    errors.push(`${label} must contain at least ${minItems} item(s)`);
  }
  const out = [];
  const seen = new Set();
  for (let i = 0; i < value.length; i++) {
    const raw = value[i];
    if (!isNonEmptyString(raw)) {
      errors.push(`${label}[${i}] must be a non-empty string`);
      continue;
    }
    const text = raw.trim();
    if (seen.has(text)) {
      errors.push(`${label}[${i}] duplicates '${text}'`);
      continue;
    }
    seen.add(text);
    out.push(text);
  }
  return out;
}

function validateProvenance(provenance, errors) {
  if (!isObj(provenance)) {
    errors.push("provenance must be an object");
    return;
  }
  validateStringArray(provenance.sources, "provenance.sources", errors);
  const rulesetHash = provenance.rulesetHash;
  if (!isObj(rulesetHash)) {
    errors.push("provenance.rulesetHash must be an object");
    return;
  }
  if (rulesetHash.alg !== "sha256") {
    errors.push("provenance.rulesetHash.alg must be 'sha256'");
  }
  if (!/^[0-9a-f]{64}$/.test(String(rulesetHash.hex || ""))) {
    errors.push("provenance.rulesetHash.hex must be a sha256 hex string");
  }
}

export function validateConceptGraph(graph) {
  const errors = [];
  if (!isObj(graph)) {
    return { ok: false, errors: ["ConceptGraph must be an object"] };
  }
  if (graph.schemaVersion !== CONCEPT_GRAPH_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be '${CONCEPT_GRAPH_SCHEMA_VERSION}'`);
  }
  if (!Array.isArray(graph.nodes) || graph.nodes.length < 1) {
    errors.push("nodes must be a non-empty array");
  }
  if (!Array.isArray(graph.edges)) {
    errors.push("edges must be an array");
  }
  if (!isNonEmptyString(graph.rootConceptId)) {
    errors.push("rootConceptId must be a non-empty string");
  }

  const nodeIds = new Set();
  if (Array.isArray(graph.nodes)) {
    for (let i = 0; i < graph.nodes.length; i++) {
      const node = graph.nodes[i];
      const prefix = `nodes[${i}]`;
      if (!isObj(node)) {
        errors.push(`${prefix} must be an object`);
        continue;
      }
      if (!isNonEmptyString(node.conceptId)) {
        errors.push(`${prefix}.conceptId must be a non-empty string`);
      } else if (nodeIds.has(node.conceptId)) {
        errors.push(`${prefix}.conceptId duplicates '${node.conceptId}'`);
      } else {
        nodeIds.add(node.conceptId);
      }
      if (!TYPE_SET.has(String(node.type || ""))) {
        errors.push(`${prefix}.type must be one of ${CONCEPT_GRAPH_TYPES.join(", ")}`);
      }
      const parts = validateStringArray(node.parts, `${prefix}.parts`, errors);
      const partSet = new Set(parts);
      for (const partId of validateStringArray(node.requiredParts, `${prefix}.requiredParts`, errors)) {
        if (!partSet.has(partId)) errors.push(`${prefix}.requiredParts contains '${partId}' not present in parts`);
      }
      for (const partId of validateStringArray(node.varyingParts, `${prefix}.varyingParts`, errors)) {
        if (!partSet.has(partId)) errors.push(`${prefix}.varyingParts contains '${partId}' not present in parts`);
      }
      validateStringArray(node.reducers, `${prefix}.reducers`, errors);
    }
  }

  if (isNonEmptyString(graph.rootConceptId) && nodeIds.size && !nodeIds.has(graph.rootConceptId)) {
    errors.push("rootConceptId must reference a node conceptId");
  }

  if (Array.isArray(graph.edges)) {
    for (let i = 0; i < graph.edges.length; i++) {
      const edge = graph.edges[i];
      const prefix = `edges[${i}]`;
      if (!isObj(edge)) {
        errors.push(`${prefix} must be an object`);
        continue;
      }
      if (!isNonEmptyString(edge.from)) {
        errors.push(`${prefix}.from must be a non-empty string`);
      } else if (nodeIds.size && !nodeIds.has(edge.from)) {
        errors.push(`${prefix}.from references unknown conceptId '${edge.from}'`);
      }
      if (!isNonEmptyString(edge.to)) {
        errors.push(`${prefix}.to must be a non-empty string`);
      } else if (nodeIds.size && !nodeIds.has(edge.to)) {
        errors.push(`${prefix}.to references unknown conceptId '${edge.to}'`);
      }
      if (!RELATION_SET.has(String(edge.relation || ""))) {
        errors.push(`${prefix}.relation must be one of ${CONCEPT_GRAPH_RELATIONS.join(", ")}`);
      }
    }
  }

  validateProvenance(graph.provenance, errors);
  return { ok: errors.length === 0, errors };
}

export function assertConceptGraph(graph, label = "ConceptGraph") {
  const result = validateConceptGraph(graph);
  if (!result.ok) {
    throw new Error(`${label}: ${result.errors.join("; ")}`);
  }
  return graph;
}

export function cloneConceptGraph(graph) {
  return assertConceptGraph(cloneJSON(graph), "cloneConceptGraph");
}
