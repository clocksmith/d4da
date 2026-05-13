// project-freeze lane: deterministic projection + freeze controller.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "project_freeze";

export function makeProjectFreezeLane({ provider, debounceMs = 500 } = {}) {
  ensureProvider(LANE_ID, provider, ["freeze"]);
  return {
    priority: LANE_PRIORITY.MEDIUM,
    requires: ["compose"],
    debounceMs,
    async run({ revisionEntry, cancel, upstream }) {
      throwIfCancelled(LANE_ID, cancel);
      const compositionGraph = upstream?.compose?.draftPatch?.compositionGraph;
      if (!compositionGraph) throw new Error(`${LANE_ID}: missing upstream compositionGraph`);
      const out = await provider.freeze({
        compositionGraph,
        policy: revisionEntry.policy
      });
      throwIfCancelled(LANE_ID, cancel);
      return {
        draftPatch: {
          readiness: "composed",
          compositionGraph: out?.compositionGraph ?? compositionGraph,
          effectGraph: out?.effectGraph ?? null,
          freezeProvenance: out?.provenance ?? null
        }
      };
    }
  };
}
