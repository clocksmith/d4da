// ui-draft lane: produces a PreviewUIGraph (draft: true) for live render.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "ui_draft";

export function makeUIDraftLane({ provider, debounceMs = 700 } = {}) {
  ensureProvider(LANE_ID, provider, ["draft"]);
  return {
    priority: LANE_PRIORITY.LOW,
    requires: ["project_freeze"],
    debounceMs,
    async run({ revisionEntry, cancel, upstream }) {
      throwIfCancelled(LANE_ID, cancel);
      const compositionGraph = upstream?.project_freeze?.draftPatch?.compositionGraph;
      if (!compositionGraph) throw new Error(`${LANE_ID}: missing upstream compositionGraph`);
      const out = await provider.draft({
        compositionGraph,
        signal: cancel?.toAbortSignal?.() || null
      });
      throwIfCancelled(LANE_ID, cancel);
      return {
        draftPatch: {
          readiness: "ui_drafted",
          previewUIGraph: out?.previewUIGraph ?? null
        }
      };
    }
  };
}
