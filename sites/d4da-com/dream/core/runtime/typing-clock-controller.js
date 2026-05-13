// core/runtime/typing-clock-controller.js
//
// TypingClockController: the seam that makes the speculative runtime the
// default. Owns the trio (IntentRevisionStore + SpeculativeLaneOrchestrator
// + BestDraftStore), debounces input, snapshots policy + envCaps at each
// revision, and on commit() routes through commitCheck so the dispatcher
// runs against a `scope: "committed"` receipt with `expectedIntentRevisionHash`.
//
// Production wiring constructs one controller per session at app boot;
// app/app.js calls `controller.onInput(text, { policy, envCaps })` on every
// input change and `controller.commit({ totalBudgetMs })` from the Run button.
//
// The controller does NOT execute effects; it produces a CommittedReceipt
// (or a structured commit-rejection) which the caller dispatches through
// EffectDispatcher with `expectedIntentRevisionHash`. That keeps the
// verification boundary unchanged: speculation is strictly upstream of it.

import { isObj } from "../util/helpers.js";
import { createIntentRevisionStore } from "./intent-revision-store.js";
import { createBestDraftStore } from "./best-draft-store.js";
import { createSpeculativeLaneOrchestrator } from "./speculative-lane-orchestrator.js";
import { createCommitBudgetController } from "./commit-budget-controller.js";
import { commitCheck } from "./commit-check.js";

const DEFAULT_INPUT_DEBOUNCE_MS = 80;

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const k of Object.keys(value)) deepFreeze(value[k]);
    Object.freeze(value);
  }
  return value;
}

function snapshotPolicy(policy) {
  if (!isObj(policy)) throw new Error("typing-clock-controller: policy must be an object");
  return deepFreeze(JSON.parse(JSON.stringify(policy)));
}
function snapshotEnvCaps(envCaps) {
  if (envCaps == null) return null;
  if (!isObj(envCaps)) throw new Error("typing-clock-controller: envCaps must be an object or null");
  return deepFreeze(JSON.parse(JSON.stringify(envCaps)));
}

export function createTypingClockController({
  sessionId,
  lanes,
  budgets,
  inputDebounceMs = DEFAULT_INPUT_DEBOUNCE_MS,
  telemetrySink,
  nowIso,
  nowMs,
  // Optional pre-existing stores. When supplied, the controller adopts the
  // caller's singletons so app-level code that already manages them (see
  // app/app.js) can flip to the speculative default without spinning up a
  // second copy. Otherwise the controller creates its own.
  revisionStore: externalRevisionStore = null,
  bestDraftStore: externalBestDraftStore = null,
  budgetController: externalBudgetController = null,
  // Optional: when supplied, commit() runs commitCheck against the latest
  // BestDraft using this checker backend identity.
  checkBackendId = "js",
  // Optional gate: a function (revisionEntry) -> boolean to suppress lane
  // runs (e.g. when the input is empty). Defaults to "run unless empty".
  shouldRun = (entry) => typeof entry?.intentText === "string" && entry.intentText.trim().length > 0
} = {}) {
  if (typeof sessionId !== "string" || sessionId.length < 4) {
    throw new Error("typing-clock-controller: sessionId required (length >= 4)");
  }
  if (!isObj(lanes)) throw new Error("typing-clock-controller: lanes map required");

  const revisionStore = externalRevisionStore || createIntentRevisionStore({ nowIso });
  const bestDraftStore = externalBestDraftStore || createBestDraftStore({ nowIso });
  const orchestrator = createSpeculativeLaneOrchestrator({
    lanes, bestDraftStore, telemetrySink, nowIso
  });
  const budgetController = externalBudgetController || createCommitBudgetController({ budgets, nowMs });

  let lastInput = null;       // { text, policy, envCaps }
  let pendingTimer = null;
  let inFlightRun = null;     // Promise of the latest orchestrator run (for commit-side awaiting)

  function clearPendingTimer() {
    if (pendingTimer != null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  }

  function appendRevision({ text, policy, envCaps, runtimeContext = null }) {
    return revisionStore.append({
      sessionId,
      intentText: String(text || ""),
      policy: snapshotPolicy(policy),
      envCaps: snapshotEnvCaps(envCaps),
      ...(runtimeContext?.situationFrameHash ? { situationFrameHash: runtimeContext.situationFrameHash } : {}),
      ...(runtimeContext?.opportunityHash ? { opportunityHash: runtimeContext.opportunityHash } : {})
    });
  }

  async function runLanesForRevision(entry, runtimeContext) {
    const promise = orchestrator.runLanes(
      { sessionId: entry.sessionId, revision: entry.revision },
      { ...(runtimeContext || {}), revisionEntry: entry }
    );
    inFlightRun = promise;
    try {
      await promise;
    } catch {
      // The orchestrator already records lane errors via bestDraftStore;
      // surfacing here would just duplicate. Cancellation is normal.
    } finally {
      if (inFlightRun === promise) inFlightRun = null;
    }
  }

  function onInput(text, { policy, envCaps, runtimeContext = null, debounceMs = inputDebounceMs } = {}) {
    if (!isObj(policy)) throw new Error("typing-clock-controller.onInput: policy required");
    lastInput = { text: String(text || ""), policy, envCaps: envCaps || null, runtimeContext };
    clearPendingTimer();
    const fire = () => {
      pendingTimer = null;
      if (!lastInput) return;
      const entry = appendRevision(lastInput);
      if (!shouldRun(entry)) {
        bestDraftStore.reset({ sessionId: entry.sessionId, revision: entry.revision });
        return;
      }
      void runLanesForRevision(entry, lastInput.runtimeContext);
    };
    if (debounceMs > 0) {
      pendingTimer = setTimeout(fire, debounceMs);
    } else {
      fire();
    }
  }

  // Force the latest input to flush immediately. Returns the revision
  // produced (or the most recent existing revision if no pending input).
  function flush() {
    clearPendingTimer();
    if (!lastInput) return revisionStore.latest(sessionId);
    const entry = appendRevision(lastInput);
    if (shouldRun(entry)) void runLanesForRevision(entry, lastInput.runtimeContext);
    return entry;
  }

  // Commit: produces a CommittedReceipt (or commit-rejection) bound to the
  // latest revision. Picks tier via the budget controller and either
  // (T0) reuses BestDraft's speculative decision, or (T1+) re-runs the
  // missing pipeline stages synchronously to produce one. Returns
  // { receipt, expectedIntentRevisionHash, plan, source } on success
  // or { rejection, plan } on hash drift.
  async function commit({
    totalBudgetMs,
    runtimeContext = null,
    runAnytimeTier = null
  } = {}) {
    flush();
    if (inFlightRun) await inFlightRun;
    const entry = revisionStore.latest(sessionId);
    if (!entry) throw new Error("typing-clock-controller.commit: no revision to commit");
    const draft = bestDraftStore.current(sessionId);
    const plan = budgetController.plan({ bestDraft: draft, totalBudgetMs });

    if (plan.mode === "speculation_reuse") {
      const committed = await commitCheck({
        revisionEntry: entry,
        compositionGraph: draft.compositionGraph,
        effectGraph: draft.effectGraph,
        policy: entry.policy ?? lastInput?.policy,
        envCaps: entry.envCaps ?? lastInput?.envCaps ?? null,
        speculativeDecision: draft.speculativeDecision,
        checkBackendId,
        nowIso: typeof nowIso === "function" ? nowIso() : new Date().toISOString()
      });
      if (committed.status === "accept") {
        revisionStore.markCommitted(entry.sessionId, entry.revision);
        return Object.freeze({
          source: "speculation_reuse",
          plan,
          receipt: committed.receipt,
          expectedIntentRevisionHash: committed.receipt.inputs.intentRevisionHash,
          revisionEntry: entry
        });
      }
      return Object.freeze({ source: "speculation_reuse", plan, rejection: committed, revisionEntry: entry });
    }

    // Anytime tiers (T1/T2/T3): caller supplies a runner that produces
    // (compositionGraph, effectGraph, speculativeDecision?) within the budget.
    // The controller invokes it, then funnels through commitCheck.
    if (typeof runAnytimeTier !== "function") {
      throw new Error(`typing-clock-controller.commit: ${plan.tier} requires a runAnytimeTier callback`);
    }
    const tierOut = await runAnytimeTier({
      tier: plan.tier,
      remainingBudgetMs: budgetController.remaining(plan),
      revisionEntry: entry,
      bestDraft: draft,
      policy: lastInput?.policy,
      envCaps: lastInput?.envCaps ?? null,
      runtimeContext
    });
    if (!isObj(tierOut?.compositionGraph) || !isObj(tierOut?.effectGraph)) {
      throw new Error("typing-clock-controller.commit: runAnytimeTier must return { compositionGraph, effectGraph }");
    }
    const committed = await commitCheck({
      revisionEntry: entry,
      compositionGraph: tierOut.compositionGraph,
      effectGraph: tierOut.effectGraph,
      policy: lastInput?.policy ?? entry.policy,
      envCaps: lastInput?.envCaps ?? entry.envCaps ?? null,
      speculativeDecision: tierOut.speculativeDecision || null,
      checkBackendId,
      nowIso: typeof nowIso === "function" ? nowIso() : new Date().toISOString()
    });
    if (committed.status === "accept") {
      revisionStore.markCommitted(entry.sessionId, entry.revision);
      return Object.freeze({
        source: `tier_${plan.tier.toLowerCase()}`,
        plan,
        receipt: committed.receipt,
        expectedIntentRevisionHash: committed.receipt.inputs.intentRevisionHash,
        revisionEntry: entry
      });
    }
    return Object.freeze({ source: `tier_${plan.tier.toLowerCase()}`, plan, rejection: committed, revisionEntry: entry });
  }

  function snapshot() {
    return {
      latestRevision: revisionStore.latest(sessionId),
      bestDraft: bestDraftStore.current(sessionId)
    };
  }

  return Object.freeze({
    onInput,
    flush,
    commit,
    snapshot,
    // Hooks that callers (tests, debugging) can use to subscribe directly.
    revisionStore,
    bestDraftStore,
    budgetController
  });
}
