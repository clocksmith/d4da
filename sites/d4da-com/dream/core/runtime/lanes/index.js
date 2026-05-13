// core/runtime/lanes/index.js
//
// Provider-injected lane factories for the TypingClockController. Each
// factory returns a lane object shaped { run, requires, priority } as
// expected by `core/runtime/speculative-lane-orchestrator.js`.
//
// Cancellation contract: every lane checks `cancel.cancelled` before
// publishing a draftPatch, and re-throws as `LaneCancelledError` so the
// orchestrator records the cancel cleanly without applying stale state.
// Hard-aborting model inference mid-flight requires abort-signal support
// inside Doppler, which is a separate plumbing concern; soft cancel is the
// contract honoured here.

import { LANE_PRIORITY } from "./constants.js";
import { makeIntentEncodeLane } from "./intent-encode-lane.js";
import { makePersonalPriorLane } from "./personal-prior-lane.js";
import { makePolicyPreflightLane } from "./policy-preflight-lane.js";
import { makeRetrievalLane } from "./retrieval-lane.js";
import { makeRerankLane } from "./rerank-lane.js";
import { makeComposeLane } from "./compose-lane.js";
import { makeProjectFreezeLane } from "./project-freeze-lane.js";
import { makeUIDraftLane } from "./ui-draft-lane.js";
import { makeSpeculativeCheckLane } from "./speculative-check-lane.js";
import { makePrefetchLane } from "./prefetch-lane.js";

export {
  makeIntentEncodeLane,
  makePersonalPriorLane,
  makePolicyPreflightLane,
  makeRetrievalLane,
  makeRerankLane,
  makeComposeLane,
  makeProjectFreezeLane,
  makeUIDraftLane,
  makeSpeculativeCheckLane,
  makePrefetchLane,
  LANE_PRIORITY
};

// Default lane registry: assembles the full table with sensible
// dependencies. Caller provides each provider; missing providers cause the
// corresponding lane to fail-fast at lane construction so production
// wiring surfaces gaps immediately.
export function createDefaultLaneRegistry({
  intentEncodeProvider,
  personalPriorProvider = null,
  policyPreflightProvider,
  retrievalProvider,
  rerankProvider = null,
  composeProvider,
  projectFreezeProvider,
  uiDraftProvider = null,
  speculativeCheckProvider,
  prefetchProvider = null,
  // Per-lane debounceMs overrides. Each lane factory has a tier-appropriate
  // default; this lets callers (tests, alternate runtime profiles) override
  // any subset. Unspecified entries inherit each factory's default.
  debounceMs = null
}) {
  const d = debounceMs && typeof debounceMs === "object" ? debounceMs : {};
  const opt = (key) => (d[key] !== undefined ? { debounceMs: d[key] } : {});
  const lanes = {
    intent_encode: makeIntentEncodeLane({ provider: intentEncodeProvider, ...opt("intent_encode") }),
    policy_preflight: makePolicyPreflightLane({ provider: policyPreflightProvider, ...opt("policy_preflight") }),
    retrieval: makeRetrievalLane({ provider: retrievalProvider, ...opt("retrieval") }),
    compose: makeComposeLane({ provider: composeProvider, ...opt("compose") }),
    project_freeze: makeProjectFreezeLane({ provider: projectFreezeProvider, ...opt("project_freeze") }),
    speculative_check: makeSpeculativeCheckLane({ provider: speculativeCheckProvider, ...opt("speculative_check") })
  };
  if (personalPriorProvider) lanes.personal_prior = makePersonalPriorLane({ provider: personalPriorProvider, ...opt("personal_prior") });
  if (rerankProvider) lanes.rerank = makeRerankLane({ provider: rerankProvider, ...opt("rerank") });
  if (uiDraftProvider) lanes.ui_draft = makeUIDraftLane({ provider: uiDraftProvider, ...opt("ui_draft") });
  if (prefetchProvider) lanes.prefetch = makePrefetchLane({ provider: prefetchProvider, ...opt("prefetch") });
  return lanes;
}

// Test convenience: zero out every lane's debounceMs so existing
// integration tests run without waiting for the production-tuned tiers.
// Production callers should never pass this; it explicitly accepts the
// "every keystroke kicks every lane" tradeoff that real users would
// notice as wasted compute.
export const ZERO_DEBOUNCE_OVERRIDES = Object.freeze({
  intent_encode: 0, personal_prior: 0, policy_preflight: 0,
  retrieval: 0, rerank: 0, compose: 0, project_freeze: 0,
  ui_draft: 0, speculative_check: 0, prefetch: 0
});
