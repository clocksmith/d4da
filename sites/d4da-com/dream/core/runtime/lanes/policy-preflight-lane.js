// policy-preflight lane: deterministic pruning of impossible effect types.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "policy_preflight";

export function makePolicyPreflightLane({ provider, debounceMs = 100 } = {}) {
  ensureProvider(LANE_ID, provider, ["preflight"]);
  return {
    priority: LANE_PRIORITY.HIGH,
    requires: [],
    debounceMs,
    async run({ revisionEntry, cancel }) {
      throwIfCancelled(LANE_ID, cancel);
      const out = await provider.preflight({
        policy: revisionEntry.policy,
        envCaps: revisionEntry.envCaps
      });
      throwIfCancelled(LANE_ID, cancel);
      return {
        draftPatch: {
          readiness: "preflight",
          preflight: out
        }
      };
    }
  };
}
