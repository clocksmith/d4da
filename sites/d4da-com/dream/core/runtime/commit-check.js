import { sha256HexJSON, sha256HexString } from "../util/hash.js";
import { checkWithBackend } from "../boundary/checker-backends.js";
import { isObj } from "../util/helpers.js";

// commitCheck: convert a speculative plan into a dispatchable CommittedReceipt.
//
// Contract:
//   - Re-runs the deterministic checker against the (possibly same) EG+policy.
//     The speculative decision's `receiptPreview` informs optimism but never
//     substitutes for a fresh check.
//   - Verifies the final IntentRevision's hashes match the runtime policy and
//     envCaps. Any drift (policy mutated, envCaps changed) triggers a reject.
//   - **Hard equality against the speculativeDecision (when supplied):**
//       * decision.revisionBinding.{sessionId, revision, intentTextHash,
//         policyHash, envCapsHash} MUST match the revisionEntry being committed.
//       * decision.inputs.effectGraphHash is MANDATORY and MUST match the EG
//         being committed (missing → speculative_effect_graph_hash_missing;
//         mismatched → speculative_effect_graph_hash_mismatch).
//       * decision.inputs.compositionGraphHash is MANDATORY when commitCheck
//         is called with a compositionGraph, and MUST match the CG
//         (missing → speculative_composition_graph_hash_missing;
//         mismatched → speculative_composition_graph_hash_mismatch).
//       * decision.kind === "reject" is always refused
//         (speculative_kind_reject), checked before the hash-binding checks
//         so the semantic reason surfaces.
//     This prevents a stale bestDraft from an earlier revision being stamped
//     as the current revision just because policy/env happen to hash the same.
//   - Emits a receipt with scope: "committed" and
//     inputs.{intentRevisionHash, effectGraphHash, policyHash, envCapsHash}.

function toHex(hash) {
  if (typeof hash === "string") return hash;
  if (isObj(hash) && typeof hash.hex === "string") return hash.hex;
  throw new Error("commit-check: hash must be a string or {hex}");
}

function hashEffectGraph(eg) { return sha256HexJSON(eg); }
function hashPolicy(policy) { return sha256HexJSON(policy); }
function hashEnvCaps(envCaps) { return sha256HexJSON(envCaps ?? null); }

function intentRevisionHash(revisionRef, revisionHashes) {
  const canonical = {
    sessionId: revisionRef.sessionId,
    revision: revisionRef.revision,
    intentTextHash: toHex(revisionHashes.intentTextHash),
    policyHash: toHex(revisionHashes.policyHash),
    envCapsHash: toHex(revisionHashes.envCapsHash)
  };
  if (revisionHashes.situationFrameHash) {
    canonical.situationFrameHash = toHex(revisionHashes.situationFrameHash);
  }
  if (revisionHashes.opportunityHash) {
    canonical.opportunityHash = toHex(revisionHashes.opportunityHash);
  }
  return sha256HexJSON(canonical);
}

function freezeReceipt(receiptBody) {
  return Object.freeze({ scope: "committed", ...receiptBody });
}

// Verifies the speculative decision refers to exactly this revision + EG.
// Returns null on match, or a { reason, details } record on mismatch so the
// caller can surface it as a structured commit reject.
function checkSpeculativeBinding({ speculativeDecision, revisionEntry, egHashHex, cgHashHex }) {
  if (!isObj(speculativeDecision)) return null;
  if (speculativeDecision.scope !== "speculative") {
    return { reason: "speculative_scope_invalid", details: { actual: speculativeDecision.scope } };
  }
  const binding = speculativeDecision.revisionBinding;
  if (!isObj(binding)) {
    return { reason: "speculative_binding_missing", details: null };
  }
  if (binding.sessionId !== revisionEntry.sessionId) {
    return {
      reason: "speculative_session_mismatch",
      details: { expected: revisionEntry.sessionId, actual: binding.sessionId }
    };
  }
  if (binding.revision !== revisionEntry.revision) {
    return {
      reason: "speculative_revision_mismatch",
      details: { expected: revisionEntry.revision, actual: binding.revision }
    };
  }
  if (toHex(binding.intentTextHash) !== toHex(revisionEntry.intentTextHash)) {
    return {
      reason: "speculative_intent_text_hash_mismatch",
      details: { expected: toHex(revisionEntry.intentTextHash), actual: toHex(binding.intentTextHash) }
    };
  }
  if (toHex(binding.policyHash) !== toHex(revisionEntry.policyHash)) {
    return {
      reason: "speculative_policy_hash_mismatch",
      details: { expected: toHex(revisionEntry.policyHash), actual: toHex(binding.policyHash) }
    };
  }
  if (toHex(binding.envCapsHash) !== toHex(revisionEntry.envCapsHash)) {
    return {
      reason: "speculative_env_caps_hash_mismatch",
      details: { expected: toHex(revisionEntry.envCapsHash), actual: toHex(binding.envCapsHash) }
    };
  }
  for (const hashKey of ["situationFrameHash", "opportunityHash"]) {
    const expected = revisionEntry[hashKey] || null;
    const actual = binding[hashKey] || null;
    if (!expected && !actual) continue;
    if (!expected || !actual || toHex(expected) !== toHex(actual)) {
      return {
        reason: `speculative_${hashKey.replace(/Hash$/, "").replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)}_mismatch`,
        details: {
          expected: expected ? toHex(expected) : null,
          actual: actual ? toHex(actual) : null
        }
      };
    }
  }
  // A rejected decision can never be committed, regardless of hash state. Check
  // this before the hash-binding checks so the reason is the semantic one.
  if (speculativeDecision.kind === "reject") {
    return {
      reason: "speculative_kind_reject",
      details: { speculativeDecisionId: speculativeDecision.decisionId }
    };
  }
  // EG hash MUST be present and match. A speculative decision without an EG
  // hash cannot authorize anything; without this check a stale decision could
  // ride a freshly compiled EG that just happens to share policy/env hashes.
  const inputs = speculativeDecision.inputs;
  if (!isObj(inputs) || !isObj(inputs.effectGraphHash)) {
    return { reason: "speculative_effect_graph_hash_missing", details: null };
  }
  const expectedEG = toHex(inputs.effectGraphHash);
  if (expectedEG !== egHashHex) {
    return {
      reason: "speculative_effect_graph_hash_mismatch",
      details: { expected: expectedEG, actual: egHashHex }
    };
  }
  // When a CG is being committed, the speculative decision must also bind a
  // matching CG hash so the decision can't be reused across graph variants.
  if (cgHashHex) {
    if (!isObj(inputs.compositionGraphHash)) {
      return { reason: "speculative_composition_graph_hash_missing", details: null };
    }
    const expectedCG = toHex(inputs.compositionGraphHash);
    if (expectedCG !== cgHashHex) {
      return {
        reason: "speculative_composition_graph_hash_mismatch",
        details: { expected: expectedCG, actual: cgHashHex }
      };
    }
  }
  return null;
}

export async function commitCheck({
  revisionEntry,
  compositionGraph,
  effectGraph,
  policy,
  envCaps,
  checkBackendId,
  speculativeDecision,
  nowIso
}) {
  if (!isObj(revisionEntry)) throw new Error("commit-check: revisionEntry required");
  if (!isObj(effectGraph)) throw new Error("commit-check: effectGraph required");
  if (!isObj(policy)) throw new Error("commit-check: policy required");

  // Hash equality: runtime values at commit must match the values bound to
  // the revision. Any drift forces a re-encode rather than silent relaxation.
  const policyHashHex = hashPolicy(policy);
  if (policyHashHex !== toHex(revisionEntry.policyHash)) {
    return {
      status: "reject",
      reason: "policy_hash_mismatch",
      details: { expected: toHex(revisionEntry.policyHash), actual: policyHashHex }
    };
  }
  const envCapsHashHex = hashEnvCaps(envCaps);
  if (envCapsHashHex !== toHex(revisionEntry.envCapsHash)) {
    return {
      status: "reject",
      reason: "env_caps_hash_mismatch",
      details: { expected: toHex(revisionEntry.envCapsHash), actual: envCapsHashHex }
    };
  }

  // Hard equality against the speculative decision (if one was supplied).
  // This is what prevents a stale bestDraft from a prior revision being
  // stamped with the current revision's intentRevisionHash just because
  // policy/env happened to match.
  const egHashHex = hashEffectGraph(effectGraph);
  const cgHashHex = isObj(compositionGraph) ? sha256HexJSON(compositionGraph) : undefined;
  const bindingError = checkSpeculativeBinding({
    speculativeDecision,
    revisionEntry,
    egHashHex,
    cgHashHex
  });
  if (bindingError) {
    return { status: "reject", ...bindingError };
  }

  // Re-run the deterministic checker. The speculative decision informs audit
  // but does not short-circuit the re-check.
  const decision = await checkWithBackend({
    backendId: checkBackendId || "js",
    policy,
    eg: effectGraph,
    cg: compositionGraph || null,
    nowIso: typeof nowIso === "string" ? nowIso : null
  });
  if (!decision || decision.kind !== "accept" || !decision.receipt) {
    return {
      status: "reject",
      reason: "checker_rejected",
      trace: decision?.trace || null
    };
  }

  const inner = decision.receipt;
  const revisionRef = {
    sessionId: revisionEntry.sessionId,
    revision: revisionEntry.revision
  };
  const intentRevisionHashHex = intentRevisionHash(revisionRef, {
    intentTextHash: revisionEntry.intentTextHash,
    policyHash: revisionEntry.policyHash,
    envCapsHash: revisionEntry.envCapsHash,
    ...(revisionEntry.situationFrameHash ? { situationFrameHash: revisionEntry.situationFrameHash } : {}),
    ...(revisionEntry.opportunityHash ? { opportunityHash: revisionEntry.opportunityHash } : {})
  });

  const now = typeof nowIso === "function"
    ? nowIso()
    : (typeof nowIso === "string" ? nowIso : new Date().toISOString());

  const receiptId = `cr_${sha256HexString(`${revisionRef.sessionId}:${revisionRef.revision}:${egHashHex}`).slice(0, 16)}`;

  const committed = freezeReceipt({
    receiptId,
    createdAt: now,
    status: inner.status,
    checker: inner.checker,
    policy: {
      policyId: inner.policy?.policyId || policy?.policyId || "policy",
      version: inner.policy?.version || policy?.version || "0",
      policyHash: policyHashHex
    },
    inputs: {
      intentRevisionHash: intentRevisionHashHex,
      ...(cgHashHex ? { compositionGraphHash: cgHashHex } : {}),
      effectGraphHash: egHashHex,
      policyHash: policyHashHex,
      envCapsHash: envCapsHashHex,
      ...(revisionEntry.situationFrameHash ? { situationFrameHash: toHex(revisionEntry.situationFrameHash) } : {}),
      ...(revisionEntry.opportunityHash ? { opportunityHash: toHex(revisionEntry.opportunityHash) } : {})
    },
    properties: Array.isArray(inner.properties) ? inner.properties : [],
    ...(Array.isArray(inner.warnings) ? { warnings: inner.warnings } : {}),
    ...(speculativeDecision?.decisionId
      ? { speculativeDecisionRef: { decisionId: speculativeDecision.decisionId } }
      : {})
  });

  return { status: "accept", receipt: committed };
}

export { intentRevisionHash, checkSpeculativeBinding };
