// intent-encode lane: produces TaskContract from intent text via the
// shipped encode + projector path.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "intent_encode";

export function makeIntentEncodeLane({ provider, debounceMs = 150 } = {}) {
  ensureProvider(LANE_ID, provider, ["encode"]);
  return {
    priority: LANE_PRIORITY.HIGH,
    requires: [],
    debounceMs,
    async run({ revisionRef, revisionEntry, cancel }) {
      throwIfCancelled(LANE_ID, cancel);
      const out = await provider.encode({
        intentText: revisionEntry.intentText,
        policy: revisionEntry.policy,
        envCaps: revisionEntry.envCaps,
        revisionRef,
        signal: cancel?.toAbortSignal?.() || null
      });
      throwIfCancelled(LANE_ID, cancel);
      if (!out || typeof out !== "object" || !out.taskContract) {
        throw new Error(`${LANE_ID}: provider.encode() must return { taskContract, ... }`);
      }
      return {
        draftPatch: {
          readiness: "contract",
          taskContract: out.taskContract,
          intentEmbedding: out.intentEmbedding ?? null,
          encodeProvenance: out.provenance ?? null
        }
      };
    }
  };
}
