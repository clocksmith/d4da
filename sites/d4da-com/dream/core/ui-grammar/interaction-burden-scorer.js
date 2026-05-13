import { isObj } from "../util/helpers.js";

// InteractionBurdenScorer (Phase 4): deterministic UX quality heuristic over a
// PreviewUIGraph or UIGraph tree. Penalizes patterns that degrade user trust
// or task completion:
//
//   - Too many required user actions (raises interactionCount).
//   - Unclear primary action (no primary_action affordance at depth 1).
//   - Dead-end states (nodes with no children AND no affordance).
//   - Missing confirmation for risky effects (caller-provided risk list).
//   - Excessive permissions (caller-provided permissions count > budget).
//   - Awkward data entry (deeply nested input primitives).
//
// Scoring is linear; weights are config, not learned. The output is a
// non-negative number; lower is better. 0 means no burden detected. The
// scorer is stateless and deterministic so its output can be hashed and
// logged.

const DEFAULT_WEIGHTS = Object.freeze({
  primary_action_missing: 1.0,
  dead_end: 0.35,
  too_many_actions: 0.15,             // per action over budget
  data_entry_depth: 0.10,              // per level beyond 3
  missing_confirmation: 1.25,          // per risky effect w/o confirmation
  excessive_permissions: 0.5,          // per permission over budget
  interaction_count_over_budget: 0.05  // per interaction over budget
});

const DEFAULT_BUDGETS = Object.freeze({
  actionBudget: 3,
  interactionBudget: 6,
  permissionBudget: 5,
  dataEntryDepthBudget: 3
});

function walk(node, visitor, depth = 0) {
  if (!isObj(node)) return;
  visitor(node, depth);
  for (const child of node.children || []) walk(child, visitor, depth + 1);
}

function isInputPrimitive(primitiveId) {
  return typeof primitiveId === "string" && primitiveId.startsWith("input.");
}

function hasPrimaryActionAtDepthOne(root) {
  let found = false;
  walk(root, (n, depth) => {
    if (depth === 1 && (
      n.affordance === "primary_action"
      || n.primitiveId === "input.button"
      || n.role === "primary_action"
    )) {
      found = true;
    }
  });
  return found;
}

export function scoreInteractionBurden({
  uiGraphRoot,
  riskyEffectsRequiringConfirmation,
  confirmedEffectTypes,
  permissionsCount,
  weights,
  budgets
} = {}) {
  if (!isObj(uiGraphRoot)) {
    throw new Error("interaction-burden-scorer: uiGraphRoot required");
  }
  const w = Object.freeze({ ...DEFAULT_WEIGHTS, ...(weights || {}) });
  const b = Object.freeze({ ...DEFAULT_BUDGETS, ...(budgets || {}) });

  let actionCount = 0;
  let interactionCount = 0;
  let deadEndCount = 0;
  let maxDataEntryDepth = 0;

  walk(uiGraphRoot, (n, depth) => {
    if (n.affordance === "primary_action" || n.affordance === "secondary_action") actionCount += 1;
    if (isInputPrimitive(n.primitiveId)) {
      interactionCount += 1;
      if (depth > maxDataEntryDepth) maxDataEntryDepth = depth;
    }
    if ((n.children == null || n.children.length === 0) && !n.affordance && !n.primitiveId) {
      deadEndCount += 1;
    }
  });

  const riskyEffects = Array.isArray(riskyEffectsRequiringConfirmation) ? riskyEffectsRequiringConfirmation : [];
  const confirmed = new Set(Array.isArray(confirmedEffectTypes) ? confirmedEffectTypes : []);
  const missingConfirmations = riskyEffects.filter((t) => !confirmed.has(t)).length;
  const permissions = Number.isFinite(permissionsCount) ? Math.max(0, Math.floor(permissionsCount)) : 0;

  let score = 0;
  if (!hasPrimaryActionAtDepthOne(uiGraphRoot)) score += w.primary_action_missing;
  if (deadEndCount > 0) score += w.dead_end * deadEndCount;
  if (actionCount > b.actionBudget) score += w.too_many_actions * (actionCount - b.actionBudget);
  if (interactionCount > b.interactionBudget) score += w.interaction_count_over_budget * (interactionCount - b.interactionBudget);
  if (maxDataEntryDepth > b.dataEntryDepthBudget) score += w.data_entry_depth * (maxDataEntryDepth - b.dataEntryDepthBudget);
  if (missingConfirmations > 0) score += w.missing_confirmation * missingConfirmations;
  if (permissions > b.permissionBudget) score += w.excessive_permissions * (permissions - b.permissionBudget);

  return {
    score,
    features: Object.freeze({
      actionCount,
      interactionCount,
      deadEndCount,
      maxDataEntryDepth,
      missingConfirmations,
      permissionsCount: permissions,
      hasPrimaryAction: hasPrimaryActionAtDepthOne(uiGraphRoot)
    }),
    weights: w,
    budgets: b
  };
}

export { DEFAULT_WEIGHTS, DEFAULT_BUDGETS };
