// speculative-check lane: runs CG -> EG compile + boundary checker against
// the live policy, producing a SpeculativeDecision tagged with revisionBinding.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "speculative_check";

export function makeSpeculativeCheckLane({ provider, debounceMs = 700 } = {}) {
  ensureProvider(LANE_ID, provider, ["check"]);
  return {
    priority: LANE_PRIORITY.LOW,
    requires: ["project_freeze"],
    debounceMs,
    async run({ revisionEntry, revisionRef, cancel, upstream }) {
      throwIfCancelled(LANE_ID, cancel);
      const compositionGraph = upstream?.project_freeze?.draftPatch?.compositionGraph;
      const upstreamEg = upstream?.project_freeze?.draftPatch?.effectGraph;
      if (!compositionGraph) throw new Error(`${LANE_ID}: missing upstream compositionGraph`);
      const out = await provider.check({
        compositionGraph,
        effectGraph: upstreamEg,
        policy: revisionEntry.policy,
        envCaps: revisionEntry.envCaps,
        revisionEntry,
        revisionRef,
        signal: cancel?.toAbortSignal?.() || null
      });
      throwIfCancelled(LANE_ID, cancel);
      if (!out?.speculativeDecision) throw new Error(`${LANE_ID}: provider.check() must return { speculativeDecision, effectGraph }`);
      return {
        draftPatch: {
          readiness: out.speculativeDecision.kind === "accept" ? "rendered" : "checked",
          effectGraph: out.effectGraph ?? upstreamEg ?? null,
          speculativeDecision: out.speculativeDecision
        }
      };
    }
  };
}
