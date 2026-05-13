import { buildIntentPosteriorFromTaskContract } from "../task-contract-adapter.js";

// Legacy compatibility wrapper for callers that still need an IntentPosterior
// shape while the canonical runtime carries TaskContract as the primary artifact.
export function buildLegacyIntentPosteriorFromTaskContract(input) {
  return buildIntentPosteriorFromTaskContract(input);
}
