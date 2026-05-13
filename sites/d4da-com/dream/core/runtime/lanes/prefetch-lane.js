// prefetch lane: idle-priority allowlist DNS/TLS warm + bundle prefetch.
// Side-effect-free; does not advance readiness.

import { LANE_PRIORITY, throwIfCancelled, ensureProvider } from "./constants.js";

const LANE_ID = "prefetch";

export function makePrefetchLane({ provider, debounceMs = 1000 } = {}) {
  ensureProvider(LANE_ID, provider, ["prefetch"]);
  return {
    priority: LANE_PRIORITY.IDLE,
    requires: ["policy_preflight"],
    debounceMs,
    async run({ revisionEntry, cancel, upstream }) {
      throwIfCancelled(LANE_ID, cancel);
      const out = await provider.prefetch({
        policy: revisionEntry.policy,
        preflight: upstream?.policy_preflight?.draftPatch?.preflight
      });
      throwIfCancelled(LANE_ID, cancel);
      return {
        draftPatch: {
          prefetch: out ?? null
        }
      };
    }
  };
}
