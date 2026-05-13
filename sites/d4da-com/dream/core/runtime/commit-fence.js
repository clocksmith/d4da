// core/runtime/commit-fence.js
//
// CommitFence: gate post-commit BestDraft writes so background refinement
// can keep producing alternates, but cannot alter the receipt that already
// dispatched. The renderer subscribes to the fence to decide whether a
// best-draft update is "alternate-only" (allowed) or "would-mutate-commit"
// (rejected).
//
// Production lifecycle:
//   1. Controller commits a CommittedReceipt and calls fence.seal(receipt).
//   2. The orchestrator's prefetch / refine lanes continue running for a
//      bounded window (set by the controller).
//   3. Each post-seal patch is shown via fence.acceptPatch(patch) which
//      returns { accepted: true | false, scope: "alternate" | "rejected" }.

import { isObj } from "../util/helpers.js";

const PROTECTED_KEYS = Object.freeze(new Set([
  "compositionGraph", "effectGraph", "speculativeDecision",
  "previewUIGraph", "taskContract"
]));

export function createCommitFence() {
  let sealed = null; // { receipt, sealedAt, intentRevisionHash }

  function seal(receipt) {
    if (!isObj(receipt)) throw new Error("commit-fence.seal: receipt required");
    if (sealed) throw new Error("commit-fence.seal: already sealed");
    sealed = Object.freeze({
      receipt,
      sealedAt: Date.now(),
      intentRevisionHash: receipt?.inputs?.intentRevisionHash || null
    });
    return sealed;
  }

  function isSealed() { return !!sealed; }
  function info() { return sealed; }

  function acceptPatch(patch) {
    if (!sealed) return { accepted: true, scope: "pre_commit" };
    if (!isObj(patch)) return { accepted: false, scope: "rejected", reason: "patch_not_object" };
    // Anything that would mutate dispatch-relevant state is rejected.
    for (const k of Object.keys(patch)) {
      if (PROTECTED_KEYS.has(k)) {
        return { accepted: false, scope: "rejected", reason: `mutates_protected:${k}` };
      }
    }
    // Alternates allowed: must declare themselves as alternates explicitly.
    if (patch.alternateUIGraph || patch.alternateCompositionGraph) {
      return { accepted: true, scope: "alternate" };
    }
    // Other patches (telemetry, prefetch summary, etc.) pass.
    return { accepted: true, scope: "post_commit_telemetry" };
  }

  return Object.freeze({ seal, isSealed, info, acceptPatch });
}
