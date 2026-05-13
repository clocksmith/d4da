import { isObj } from "../util/helpers.js";

export const PLACEMENT_ANCHORS = Object.freeze([
  "top",
  "bottom",
  "left",
  "right",
  "center",
  "primary",
  "secondary",
  "footer"
]);

export const PLACEMENT_SYMMETRIES = Object.freeze([
  "none",
  "mirror-x",
  "mirror-y",
  "radial"
]);

export const PLACEMENT_LAYERS = Object.freeze(["fg", "mg", "bg"]);

const ANCHORS = new Set(PLACEMENT_ANCHORS);
const SYMMETRIES = new Set(PLACEMENT_SYMMETRIES);
const LAYERS = new Set(PLACEMENT_LAYERS);
const AXES = new Set(["x", "y"]);

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function validatePlacementShape(placement, label = "placement") {
  const errors = [];
  if (!isObj(placement)) {
    return [`${label} must be an object`];
  }
  if (!ANCHORS.has(String(placement.anchor || ""))) {
    errors.push(`${label}.anchor must be one of ${PLACEMENT_ANCHORS.join(", ")}`);
  }
  if (!isObj(placement.rhythm)) {
    errors.push(`${label}.rhythm must be an object`);
  } else {
    const period = Number(placement.rhythm.period);
    if (!Number.isFinite(period) || period < 0) {
      errors.push(`${label}.rhythm.period must be a finite number >= 0`);
    }
    if (!AXES.has(String(placement.rhythm.axis || ""))) {
      errors.push(`${label}.rhythm.axis must be x or y`);
    }
  }
  if (!SYMMETRIES.has(String(placement.symmetry || ""))) {
    errors.push(`${label}.symmetry must be one of ${PLACEMENT_SYMMETRIES.join(", ")}`);
  }
  if (!LAYERS.has(String(placement.layer || ""))) {
    errors.push(`${label}.layer must be one of ${PLACEMENT_LAYERS.join(", ")}`);
  }
  if (
    placement.revealsWhen != null
    && !isNonEmptyString(placement.revealsWhen)
    && !isObj(placement.revealsWhen)
  ) {
    errors.push(`${label}.revealsWhen must be null, a string, or an object trigger`);
  }
  if (!Array.isArray(placement.clustersWith)) {
    errors.push(`${label}.clustersWith must be an array`);
  } else {
    const seen = new Set();
    for (let i = 0; i < placement.clustersWith.length; i++) {
      const nodeId = placement.clustersWith[i];
      if (!isNonEmptyString(nodeId)) {
        errors.push(`${label}.clustersWith[${i}] must be a non-empty string`);
        continue;
      }
      if (seen.has(nodeId)) errors.push(`${label}.clustersWith[${i}] duplicates '${nodeId}'`);
      seen.add(nodeId);
    }
  }
  return errors;
}

export function assertPlacementShape(placement, label = "placement") {
  const errors = validatePlacementShape(placement, label);
  if (errors.length) throw new Error(`${label}: ${errors.join("; ")}`);
  return placement;
}

export function defaultPlacementForPrimitive({ primitiveId = "", role = "content", depth = 0 } = {}) {
  const id = String(primitiveId || "");
  const isAction = id === "input.button" || role === "action";
  const isStatus = id.startsWith("feedback.");
  const isMedia = id.startsWith("media.");
  const anchor = isAction ? "bottom" : (isStatus ? "top" : (depth === 0 ? "center" : "secondary"));
  const layerDepth = isMedia && depth === 0 ? "bg" : (isAction || isStatus ? "fg" : "mg");
  return {
    anchor,
    rhythm: { period: depth, axis: depth % 2 === 0 ? "y" : "x" },
    symmetry: "none",
    layer: layerDepth,
    revealsWhen: null,
    clustersWith: []
  };
}
