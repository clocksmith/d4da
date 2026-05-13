// Phase 4: Design Grammar — declarative structural rules over the primitive
// vocabulary. Used by the UI composer freeze controller as a hard filter
// (independent of the learned UI-EBRM scorer): a candidate UIGraph that
// violates a grammar rule is rejected before scoring, preventing the
// composer from emitting unrenderable or interaction-broken trees.
//
// The grammar is intentionally small and category-based. Per-primitive
// extensions are encoded in primitive manifests (params schema), not here.
// Rules cover what no learned model can be trusted to enforce: containment,
// adjacency forbids, depth limits, and slot-type compatibility.
//
// Categories are derived from the `family` prefix of primitiveId
// (e.g. "input.button" → "input", "layout.grid" → "layout").

import { isObj } from "../util/helpers.js";

const FAMILY_BY_PRIMITIVE_PREFIX = Object.freeze({
  data: "data",
  display: "display",
  feedback: "feedback",
  input: "input",
  layout: "layout",
  media: "media",
  text: "text"
});

// Maximum nesting depth. Beyond this, the tree is hard-rejected: deeper trees
// almost always indicate a broken composer pass. The cap is generous because
// real layouts (cards inside grids inside scrolls inside stacks…) routinely
// reach into the teens; we only catch runaway recursion.
const MAX_TREE_DEPTH = 32;

// Forbidden adjacencies: primitive families that must NOT appear as direct
// children of a given parent family. The grammar is intentionally narrow:
// it only encodes "no learned model can be trusted to enforce" rules, not
// general containment policy (which lives in primitive params schemas).
const FORBIDDEN_CHILDREN_BY_FAMILY = Object.freeze({
  // Feedback-like nodes (errors, spinners, status rows) can't host inputs;
  // an input under feedback is always a composer mistake.
  feedback: new Set(["input"])
});

// Slot-type compatibility intentionally left open: per-primitive containment
// is encoded in primitive manifest schemas, not here. The grammar layers on
// top of structural validation (`validateUIGraph`) and adds only the
// invariants that no learned model can enforce.
const ALLOWED_CHILD_FAMILIES_BY_PARENT = Object.freeze({});

function familyForPrimitiveId(primitiveId) {
  if (typeof primitiveId !== "string" || !primitiveId) return null;
  const prefix = primitiveId.split(".")[0];
  return FAMILY_BY_PRIMITIVE_PREFIX[prefix] || null;
}

function violation(ruleId, message, context = {}) {
  return Object.freeze({ ruleId, message, ...context });
}

// Validate a single UIGraph node tree. Returns { ok, violations[] }. Pure
// over the input — no I/O, no logging.
export function validateUIGraphAgainstGrammar(uiGraph) {
  if (!isObj(uiGraph)) {
    return { ok: false, violations: [violation("ui_graph_object_required", "uiGraph must be an object")] };
  }
  const root = uiGraph.root || uiGraph;
  const violations = [];
  walk(root, 0, null, violations);
  return { ok: violations.length === 0, violations };
}

function walk(node, depth, parentFamily, violations) {
  if (!isObj(node)) {
    violations.push(violation("node_object_required", "ui graph node must be an object"));
    return;
  }
  if (depth > MAX_TREE_DEPTH) {
    violations.push(violation("max_depth_exceeded", `tree depth exceeds ${MAX_TREE_DEPTH}`, { depth }));
    return;
  }

  const primitiveId = String(node.primitiveId || "");
  const family = familyForPrimitiveId(primitiveId);
  if (!family) {
    violations.push(violation("unknown_primitive_family", `primitive "${primitiveId}" has unknown family`, { primitiveId }));
  }

  const children = Array.isArray(node.children) ? node.children : [];

  if (parentFamily) {
    const forbidden = FORBIDDEN_CHILDREN_BY_FAMILY[parentFamily];
    if (forbidden && family && forbidden.has(family)) {
      violations.push(violation(
        "forbidden_adjacency",
        `parent family "${parentFamily}" forbids child family "${family}"`,
        { parentFamily, childFamily: family, primitiveId }
      ));
    }
    const allowed = ALLOWED_CHILD_FAMILIES_BY_PARENT[parentFamily];
    if (allowed && family && !allowed.has(family)) {
      violations.push(violation(
        "slot_type_incompatible",
        `parent family "${parentFamily}" does not accept child family "${family}"`,
        { parentFamily, childFamily: family, primitiveId }
      ));
    }
  }

  for (const child of children) {
    walk(child, depth + 1, family, violations);
  }
}

// Test/inspection seam.
export const DESIGN_GRAMMAR_RULES = Object.freeze({
  MAX_TREE_DEPTH,
  FORBIDDEN_CHILDREN_BY_FAMILY: Object.fromEntries(
    Object.entries(FORBIDDEN_CHILDREN_BY_FAMILY).map(([k, v]) => [k, Array.from(v)])
  ),
  ALLOWED_CHILD_FAMILIES_BY_PARENT: Object.fromEntries(
    Object.entries(ALLOWED_CHILD_FAMILIES_BY_PARENT).map(([k, v]) => [k, Array.from(v)])
  )
});

export { familyForPrimitiveId };
