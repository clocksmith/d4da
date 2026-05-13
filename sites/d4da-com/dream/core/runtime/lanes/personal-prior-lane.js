// personal-prior lane: optional. Fuses a per-user embedding/tag prior
// into the TaskContract produced by intent_encode.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "personal_prior";

export function makePersonalPriorLane({ provider, debounceMs = 200 } = {}) {
  ensureProvider(LANE_ID, provider, ["fuse"]);
  return {
    priority: LANE_PRIORITY.HIGH,
    requires: ["intent_encode"],
    debounceMs,
    async run({ revisionRef, revisionEntry, cancel, upstream }) {
      throwIfCancelled(LANE_ID, cancel);
      const upstreamPatch = upstream?.intent_encode?.draftPatch;
      const taskContract = upstreamPatch?.taskContract;
      if (!taskContract) throw new Error(`${LANE_ID}: missing upstream taskContract`);
      const out = await provider.fuse({
        taskContract,
        revisionEntry,
        revisionRef,
        intentEmbedding: upstreamPatch?.intentEmbedding ?? null
      });
      throwIfCancelled(LANE_ID, cancel);
      return {
        draftPatch: {
          readiness: "contract",
          taskContract: out?.taskContract ?? taskContract,
          personalPriorProvenance: out?.provenance ?? null
        }
      };
    }
  };
}
