// retrieval lane: embed-first retrieval over preflight-masked catalog.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "retrieval";

export function makeRetrievalLane({ provider, debounceMs = 300 } = {}) {
  ensureProvider(LANE_ID, provider, ["retrieve"]);
  return {
    priority: LANE_PRIORITY.MEDIUM,
    requires: ["intent_encode", "policy_preflight"],
    debounceMs,
    async run({ revisionEntry, cancel, upstream }) {
      throwIfCancelled(LANE_ID, cancel);
      const taskContract = upstream?.intent_encode?.draftPatch?.taskContract;
      const preflight = upstream?.policy_preflight?.draftPatch?.preflight;
      if (!taskContract) throw new Error(`${LANE_ID}: missing upstream taskContract`);
      const out = await provider.retrieve({
        taskContract,
        preflight,
        intentEmbedding: upstream?.intent_encode?.draftPatch?.intentEmbedding ?? null,
        policy: revisionEntry.policy,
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
