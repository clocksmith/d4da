// compose lane: produces a CompositionGraph from selectionPriors.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "compose";

export function makeComposeLane({ provider, debounceMs = 500 } = {}) {
  ensureProvider(LANE_ID, provider, ["compose"]);
  return {
    priority: LANE_PRIORITY.MEDIUM,
    requires: ["retrieval"],
    debounceMs,
    async run({ revisionEntry, cancel, upstream }) {
      throwIfCancelled(LANE_ID, cancel);
      const selectionPriors = upstream?.retrieval?.draftPatch?.selectionPriors;
      const taskContract = upstream?.intent_encode?.draftPatch?.taskContract;
      if (!selectionPriors) throw new Error(`${LANE_ID}: missing upstream selectionPriors`);
      const out = await provider.compose({
        selectionPriors,
        taskContract,
        policy: revisionEntry.policy,
        signal: cancel?.toAbortSignal?.() || null
      });
      throwIfCancelled(LANE_ID, cancel);
      if (!out?.compositionGraph) throw new Error(`${LANE_ID}: provider.compose() must return { compositionGraph, ... }`);
      return {
        draftPatch: {
          readiness: "composed",
          compositionGraph: out.compositionGraph,
          composeProvenance: out.provenance ?? null
        }
      };
    }
  };
}
