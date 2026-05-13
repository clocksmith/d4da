// UIGraph commit/freeze controller.
// Phase 2: single candidate, auto-commit after validation.
// Phase 3+: N candidates -> score -> threshold -> repair -> trace on exhaustion.
// Phase 4+: UI-EBRM energy scoring integrated into scored selection path.

import { sha256HexJSON } from "../util/hash.js";
import { isObj } from "../util/helpers.js";
import { validateBindMap } from "./bind-expr.js";
import { scoreUIGraphEnergy } from "../ui-ebrm/scoring.js";
import { validateUIGraphAgainstGrammar } from "../ui-ebrm/design-grammar.js";

export function defaultUIGraphFreezePolicy() {
  return {
    policyId: "dream.ui-freeze.v0",
    maxCandidates: 1,       // Phase 2: single candidate
    minScore: 0.0,          // Phase 3+: energy threshold
    maxRepairAttempts: 2,   // Phase 3+: repair budget
    autoCommit: true        // Phase 2: auto-commit (no scoring)
  };
}

// Validate a UIGraph: check structure, bind expressions, and primitiveId registry presence.
export function validateUIGraph(uiGraph, primitiveRegistry) {
  const errors = [];

  function walkNode(node, path) {
    if (!isObj(node)) {
      errors.push(`${path}: not an object`);
      return;
    }
    if (!node.primitiveId || typeof node.primitiveId !== "string") {
      errors.push(`${path}: missing primitiveId`);
      return;
    }
    if (primitiveRegistry && !primitiveRegistry.getManifest(node.primitiveId, "0.1.0")) {
      errors.push(`${path}: unknown primitiveId '${node.primitiveId}'`);
    }
    if (node.bind && typeof node.bind === "object") {
      const bindResult = validateBindMap(node.bind);
      if (!bindResult.ok) {
        for (const e of bindResult.errors) {
          errors.push(`${path}.bind: ${e}`);
        }
      }
    }
    if (Array.isArray(node.children)) {
      for (let i = 0; i < node.children.length; i++) {
        walkNode(node.children[i], `${path}.children[${i}]`);
      }
    }
    if (node.itemTemplate) {
      walkNode(node.itemTemplate, `${path}.itemTemplate`);
    }
  }

  if (!isObj(uiGraph)) return { ok: false, errors: ["uiGraph must be an object"] };
  if (!uiGraph.uiGraphId) errors.push("missing uiGraphId");
  if (!uiGraph.cgNodeId) errors.push("missing cgNodeId");
  if (!isObj(uiGraph.root)) {
    errors.push("missing root");
  } else {
    walkNode(uiGraph.root, "root");
  }
  if (!isObj(uiGraph.provenance)) errors.push("missing provenance");

  // Phase 4: hard structural filter from the design grammar runs after
  // primitive-registry validation. Grammar violations are bundled into the
  // same errors list so existing freeze-trace consumers keep working.
  if (errors.length === 0 && isObj(uiGraph.root)) {
    const grammarResult = validateUIGraphAgainstGrammar(uiGraph);
    if (!grammarResult.ok) {
      for (const v of grammarResult.violations) {
        errors.push(`grammar: ${v.ruleId} — ${v.message}`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

// Freeze controller for UIGraph candidates.
export function createUIGraphFreezeController(policy = defaultUIGraphFreezePolicy()) {
  const state = {
    policy,
    committed: null,
    reason: null,
    candidates: [],
    repairAttempts: 0,
    trace: null
  };

  function submit({ candidates, scorer, primitiveRegistry } = {}) {
    if (state.committed) return { committed: state.committed, reason: state.reason };

    if (!Array.isArray(candidates) || candidates.length === 0) {
      state.trace = { reason: "no_candidates", errors: ["no UIGraph candidates provided"] };
      return { committed: null, reason: null, trace: state.trace };
    }

    state.candidates = candidates;

    // Phase 2: auto-commit mode (single candidate, no scoring).
    if (state.policy.autoCommit) {
      const candidate = candidates[0];
      const validation = validateUIGraph(candidate, primitiveRegistry);
      if (validation.ok) {
        state.committed = candidate;
        state.reason = "auto_commit";
        return { committed: state.committed, reason: state.reason };
      }
      // Validation failed — emit trace.
      state.trace = { reason: "validation_failed", errors: validation.errors };
      return { committed: null, reason: null, trace: state.trace };
    }

    // Phase 3+: scored selection.
    // When no explicit scorer is provided but a uiEbrmModel is available,
    // use the UI-EBRM energy scorer as the default scoring function.
    const resolvedScorer = typeof scorer === "function"
      ? scorer
      : (isObj(state.policy.uiEbrmModel)
        ? (c) => scoreUIGraphEnergy({ model: state.policy.uiEbrmModel, uiGraph: c })
        : null);

    const scored = candidates.map(c => {
      const validation = validateUIGraph(c, primitiveRegistry);
      const score = (validation.ok && resolvedScorer) ? resolvedScorer(c) : -Infinity;
      return { candidate: c, score, validation };
    });

    scored.sort((a, b) => b.score - a.score);

    // Find best above threshold.
    const best = scored.find(s => s.score >= state.policy.minScore && s.validation.ok);
    if (best) {
      state.committed = best.candidate;
      state.reason = "scored_commit";
      return { committed: state.committed, reason: state.reason };
    }

    // No candidate above threshold — try repair if budget allows.
    if (state.repairAttempts < state.policy.maxRepairAttempts) {
      state.repairAttempts++;
      state.trace = {
        reason: "below_threshold",
        bestScore: scored[0]?.score ?? null,
        threshold: state.policy.minScore,
        repairAttempt: state.repairAttempts,
        errors: scored[0]?.validation?.errors || []
      };
      return { committed: null, reason: null, trace: state.trace, repairAllowed: true };
    }

    // Exhausted — emit final trace.
    state.trace = {
      reason: "exhausted",
      bestScore: scored[0]?.score ?? null,
      threshold: state.policy.minScore,
      repairAttempts: state.repairAttempts,
      errors: scored[0]?.validation?.errors || []
    };
    return { committed: null, reason: null, trace: state.trace };
  }

  return { state, submit };
}
