import { isObj } from "../util/helpers.js";

// CommitBudgetController: anytime tier selector for the commit clock.
//
// Happy path: the speculation layer has already produced a checked draft. Commit
// verifies hashes still match and promotes the speculative decision into a
// committed receipt. No model work runs on the commit clock.
//
// Tier escape hatches apply only when speculation didn't finish (e.g. Run pressed
// mid-type). The controller picks the deepest tier that still fits the budget.

const TIER_DEFAULT_BUDGETS_MS = Object.freeze({
  T0: 300,
  T1: 700,
  T2: 1500,
  T3: 2000
});

const TIER_ORDER = Object.freeze(["T0", "T1", "T2", "T3"]);

function clampBudget(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return TIER_DEFAULT_BUDGETS_MS.T3;
  return Math.max(0, Math.min(10_000, Math.floor(n)));
}

function tierFromBudget(remainingMs, budgets) {
  if (remainingMs <= budgets.T0) return "T0";
  if (remainingMs <= budgets.T1) return "T1";
  if (remainingMs <= budgets.T2) return "T2";
  return "T3";
}

// Default readiness → tier policy. T0 reuses whatever the speculation layer has
// already produced; higher tiers let planner stages run to completion.
const TIER_READINESS_POLICY = Object.freeze({
  T0: {
    requireSpeculativeCheck: true,
    allowRuntimeRepair: false,
    allowRuntimeSynthesis: false,
    allowUIAlternates: false
  },
  T1: {
    requireSpeculativeCheck: false,
    allowRuntimeRepair: true,
    allowRuntimeSynthesis: false,
    allowUIAlternates: false
  },
  T2: {
    requireSpeculativeCheck: false,
    allowRuntimeRepair: true,
    allowRuntimeSynthesis: false,
    allowUIAlternates: true
  },
  T3: {
    requireSpeculativeCheck: false,
    allowRuntimeRepair: true,
    allowRuntimeSynthesis: true,
    allowUIAlternates: true
  }
});

export function createCommitBudgetController({ budgets, nowMs } = {}) {
  const b = {
    T0: clampBudget(budgets?.T0 ?? TIER_DEFAULT_BUDGETS_MS.T0),
    T1: clampBudget(budgets?.T1 ?? TIER_DEFAULT_BUDGETS_MS.T1),
    T2: clampBudget(budgets?.T2 ?? TIER_DEFAULT_BUDGETS_MS.T2),
    T3: clampBudget(budgets?.T3 ?? TIER_DEFAULT_BUDGETS_MS.T3)
  };
  // Enforce monotonic ordering so downstream code can rely on it.
  if (!(b.T0 <= b.T1 && b.T1 <= b.T2 && b.T2 <= b.T3)) {
    throw new Error("commit-budget-controller: budgets must satisfy T0 <= T1 <= T2 <= T3");
  }
  const clock = typeof nowMs === "function" ? nowMs : () => Date.now();

  function plan({ bestDraft, totalBudgetMs }) {
    const totalBudget = clampBudget(totalBudgetMs ?? b.T3);
    const readiness = bestDraft?.readiness || "empty";
    const hasSpeculativeDecision = isObj(bestDraft?.speculativeDecision);
    const canFastPath = readiness === "rendered" && hasSpeculativeDecision;

    if (canFastPath) {
      return Object.freeze({
        tier: "T0",
        mode: "speculation_reuse",
        remainingBudgetMs: totalBudget,
        policy: TIER_READINESS_POLICY.T0,
        startedAt: clock()
      });
    }

    const tier = tierFromBudget(totalBudget, b);
    return Object.freeze({
      tier,
      mode: "anytime",
      remainingBudgetMs: totalBudget,
      policy: TIER_READINESS_POLICY[tier],
      startedAt: clock()
    });
  }

  function remaining(planHandle) {
    if (!isObj(planHandle)) return 0;
    const elapsed = clock() - planHandle.startedAt;
    return Math.max(0, planHandle.remainingBudgetMs - elapsed);
  }

  return Object.freeze({ plan, remaining, budgets: Object.freeze({ ...b }) });
}

export { TIER_DEFAULT_BUDGETS_MS, TIER_ORDER, TIER_READINESS_POLICY };
