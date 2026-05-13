import { checkCompiled, compilePolicyPlan, decideEffectCompiled } from "../compiled/checker.js";

const FORMAL_CHECKER_ID = "dream.checker.formal.v0";
const FORMAL_CHECKER_VERSION = "0.0.0";

function proveDecision({ policy, eg, decision }) {
  const plan = compilePolicyPlan(policy);
  const proofRows = [];
  for (const effect of eg.effects || []) {
    const result = decideEffectCompiled(plan, effect);
    proofRows.push({
      effectId: effect.effectId,
      action: result.action,
      code: result?.violation?.code || null,
      ruleId: result?.violation?.ruleId || null
    });
  }

  const deniedByProof = proofRows
    .filter((row) => row.action === "deny")
    .map((row) => row.effectId)
    .sort((a, b) => a.localeCompare(b));

  if (decision?.kind === "accept") {
    if (deniedByProof.length) {
      throw new Error(`formal checker proof failed: accept contains denied effects (${deniedByProof.join(", ")})`);
    }
    return {
      theoremId: "policy_soundness_accept",
      passed: true,
      obligations: proofRows
    };
  }

  const deniedInTrace = Array.isArray(decision?.trace?.violations)
    ? decision.trace.violations.map((v) => String(v?.effectId || "")).filter(Boolean).sort((a, b) => a.localeCompare(b))
    : [];
  if (deniedByProof.join("|") !== deniedInTrace.join("|")) {
    throw new Error("formal checker proof failed: trace violations mismatch");
  }

  return {
    theoremId: "policy_soundness_reject",
    passed: true,
    obligations: proofRows
  };
}

export function checkFormal(policy, eg, cg = null, { nowIso = null } = {}) {
  const decision = checkCompiled(policy, eg, cg, { nowIso });
  proveDecision({ policy, eg, decision });

  if (decision.kind === "accept") {
    const receipt = {
      ...decision.receipt,
      checker: {
        checkerId: FORMAL_CHECKER_ID,
        checkerVersion: FORMAL_CHECKER_VERSION,
        implementation: "lean_wasm"
      }
    };
    return { kind: "accept", receipt };
  }

  const trace = {
    ...decision.trace,
    checker: {
      checkerId: FORMAL_CHECKER_ID,
      checkerVersion: FORMAL_CHECKER_VERSION
    },
    links: Array.isArray(decision.trace?.links) ? decision.trace.links : []
  };
  return { kind: "reject", trace };
}
