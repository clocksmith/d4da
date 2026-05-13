import { isObj } from "../util/helpers.js";

export const EXPERIENCE_GRAPH_SCHEMA_VERSION = "dream.experience_graph.v0";
export const EXPERIENCE_TRANSITIONS = Object.freeze(["instant", "fade", "slide", "expand", "parallax"]);
export const EXPERIENCE_BEAT_KINDS = Object.freeze(["settle", "pulse", "reveal", "emphasis", "idle"]);
export const EXPERIENCE_AFFORDANCE_KINDS = Object.freeze(["primary_action", "secondary_action", "status", "navigation", "input", "content"]);

const TRANSITIONS = new Set(EXPERIENCE_TRANSITIONS);
const BEATS = new Set(EXPERIENCE_BEAT_KINDS);
const AFFORDANCES = new Set(EXPERIENCE_AFFORDANCE_KINDS);

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validateNodeIdArray(value, label, errors) {
  if (!Array.isArray(value)) {
    errors.push(`${label} must be an array`);
    return [];
  }
  const out = [];
  for (let i = 0; i < value.length; i++) {
    if (!isNonEmptyString(value[i])) errors.push(`${label}[${i}] must be a non-empty string`);
    else out.push(value[i]);
  }
  return out;
}

export function validateExperienceGraph(graph) {
  const errors = [];
  if (!isObj(graph)) return { ok: false, errors: ["ExperienceGraph must be an object"] };
  if (graph.schemaVersion !== EXPERIENCE_GRAPH_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be '${EXPERIENCE_GRAPH_SCHEMA_VERSION}'`);
  }
  if (!isNonEmptyString(graph.firstLandmarkNodeId)) errors.push("firstLandmarkNodeId must be a non-empty string");
  const discovery = validateNodeIdArray(graph.discoveryPath, "discoveryPath", errors);
  const nodeIds = new Set(discovery);
  if (isNonEmptyString(graph.firstLandmarkNodeId) && discovery.length && !nodeIds.has(graph.firstLandmarkNodeId)) {
    errors.push("firstLandmarkNodeId must appear in discoveryPath");
  }
  if (!Array.isArray(graph.revealOnAction)) errors.push("revealOnAction must be an array");
  else {
    for (let i = 0; i < graph.revealOnAction.length; i++) {
      const row = graph.revealOnAction[i];
      if (!isObj(row)) {
        errors.push(`revealOnAction[${i}] must be an object`);
        continue;
      }
      if (!isNonEmptyString(row.triggerNodeId)) errors.push(`revealOnAction[${i}].triggerNodeId must be a non-empty string`);
      if (!isNonEmptyString(row.revealedNodeId)) errors.push(`revealOnAction[${i}].revealedNodeId must be a non-empty string`);
      if (!TRANSITIONS.has(String(row.transition || ""))) errors.push(`revealOnAction[${i}].transition must be one of ${EXPERIENCE_TRANSITIONS.join(", ")}`);
    }
  }
  if (!isObj(graph.viewport) || !isObj(graph.viewport.layer)) errors.push("viewport.layer must be an object");
  else {
    validateNodeIdArray(graph.viewport.layer.fg, "viewport.layer.fg", errors);
    validateNodeIdArray(graph.viewport.layer.mg, "viewport.layer.mg", errors);
    validateNodeIdArray(graph.viewport.layer.bg, "viewport.layer.bg", errors);
  }
  if (!Array.isArray(graph.motionBeats)) errors.push("motionBeats must be an array");
  else {
    for (let i = 0; i < graph.motionBeats.length; i++) {
      const beat = graph.motionBeats[i];
      if (!isObj(beat)) {
        errors.push(`motionBeats[${i}] must be an object`);
        continue;
      }
      if (!isNonEmptyString(beat.atState)) errors.push(`motionBeats[${i}].atState must be a non-empty string`);
      validateNodeIdArray(beat.nodeIds, `motionBeats[${i}].nodeIds`, errors);
      if (!BEATS.has(String(beat.beatKind || ""))) errors.push(`motionBeats[${i}].beatKind must be one of ${EXPERIENCE_BEAT_KINDS.join(", ")}`);
    }
  }
  if (!Array.isArray(graph.affordances)) errors.push("affordances must be an array");
  else {
    for (let i = 0; i < graph.affordances.length; i++) {
      const affordance = graph.affordances[i];
      if (!isObj(affordance)) {
        errors.push(`affordances[${i}] must be an object`);
        continue;
      }
      if (!isNonEmptyString(affordance.nodeId)) errors.push(`affordances[${i}].nodeId must be a non-empty string`);
      if (!AFFORDANCES.has(String(affordance.kind || ""))) errors.push(`affordances[${i}].kind must be one of ${EXPERIENCE_AFFORDANCE_KINDS.join(", ")}`);
      if (typeof affordance.primary !== "boolean") errors.push(`affordances[${i}].primary must be boolean`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export function assertExperienceGraph(graph, label = "ExperienceGraph") {
  const result = validateExperienceGraph(graph);
  if (!result.ok) throw new Error(`${label}: ${result.errors.join("; ")}`);
  return graph;
}
