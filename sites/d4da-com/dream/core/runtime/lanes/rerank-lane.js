// rerank lane: refines selectionPriors via a structured reranker.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "rerank";

export function makeRerankLane({ provider, debounceMs = 350 } = {}) {
  ensureProvider(LANE_ID, provider, ["rerank"]);
  return {
    priority: LANE_PRIORITY.MEDIUM,
    requires: ["retrieval"],
    debounceMs,
    async run({ revisionEntry, cancel, upstream }) {
      throwIfCancelled(LANE_ID, cancel);
      const selectionPriors = upstream?.retrieval?.draftPatch?.selectionPriors;
      if (!selectionPriors) throw new Error(`${LANE_ID}: missing upstream selectionPriors`);
      const out = await provider.rerank({
        selectionPriors,
        taskContract: upstream?.intent_encode?.draftPatch?.taskContract,
        signal: cancel?.toAbortSignal?.() || null
      });
      throwIfCancelled(LANE_ID, cancel);
      return {
        draftPatch: {
          readiness: "priors",
          selectionPriors: out?.selectionPriors ?? out
        }
      };
    }
  };
}
