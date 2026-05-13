// Phase 2: unified prior builder. Single seam that produces SelectionPriors.
//
// Selection rule:
// 1. If the catalog index + embed provider are both available, prefer
//    embed-first index retrieval. This is the only path that knows about
//    semantic relevance ("friday night dinner" -> friday.restaurant) because
//    the catalog index ships per-component embeddings. The bridge's trained
//    energy head scores along capability/policy/tag features and does not see
//    intent semantics, so on its own it picks topologically-fine but
//    semantically-irrelevant candidates.
// 2. If retrieval can't run (no embed provider OR no catalog index) and a
//    diffusion bridge is wired, fall back to bridge-only candidates.
// 3. Otherwise fail loudly via selectPriors' own contracts.

import { selectPriors } from "./select-priors.js";

function canRunIndexRetrieval(retrievalArgs) {
  return Boolean(
    retrievalArgs
    && retrievalArgs.componentIndex
    && retrievalArgs.embedProvider
  );
}

export async function buildSelectionPriors({
  diffusionBridgeProvider = null,
  selectPriorsFn = selectPriors,
  bridgeArgs,
  retrievalArgs,
  normalizeBridgeOutput,
  priorsFromBridgeOutput
} = {}) {
  // Try index retrieval first when possible. Fall back to the bridge if
  // retrieval can't run for an environmental reason (e.g. dim mismatch when a
  // test embed provider has a different vector size than the shipped index).
  if (canRunIndexRetrieval(retrievalArgs)) {
    try {
      const priors = await selectPriorsFn(retrievalArgs);
      return { priors, bridgeState: null, retrievalMode: "index_retrieval" };
    } catch (retrievalErr) {
      const msg = String(retrievalErr?.message || retrievalErr || "");
      const dimMismatch = /dim mismatch/i.test(msg) || /dimension mismatch/i.test(msg);
      if (!dimMismatch || diffusionBridgeProvider == null) throw retrievalErr;
      // fall through to bridge path
    }
  }
  if (diffusionBridgeProvider != null) {
    if (typeof diffusionBridgeProvider.infer !== "function") {
      throw new Error("buildSelectionPriors: diffusionBridgeProvider.infer required when provider is set");
    }
    const bridgeOut = await diffusionBridgeProvider.infer(bridgeArgs);
    const bridgeState = normalizeBridgeOutput(bridgeOut);
    const priors = priorsFromBridgeOutput({
      bridge: bridgeState,
      createdAt: bridgeArgs.nowIso,
      taskContract: bridgeArgs.taskContract
    });
    return { priors, bridgeState, retrievalMode: "bridge" };
  }
  const priors = await selectPriorsFn(retrievalArgs);
  return { priors, bridgeState: null, retrievalMode: "index_retrieval" };
}
