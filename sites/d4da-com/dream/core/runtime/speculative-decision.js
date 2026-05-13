import { sha256HexJSON, sha256HexString } from "../util/hash.js";
import { isObj } from "../util/helpers.js";

// Speculative decision builder. Calls the deterministic checker against a
// candidate EG+policy, but wraps its output in a strictly non-dispatchable
// envelope (scope: "speculative"). There is no import path from this module
// to the dispatcher; commitCheck is the only module that may hand a receipt
// to the dispatcher.
//
// Strict input contract: the caller must hand over a checker-shaped output
// with an explicit outcome. Missing-or-defaulted "accept" is forbidden, so a
// garbage output cannot silently advance the draft to "checked".

const ALLOWED_KINDS = new Set(["accept", "accept_with_warnings", "reject"]);

function toHashObject(hex) {
  return { alg: "sha256", hex: String(hex || "") };
}

function resolveKind(checkOutput) {
  // Preferred form: caller passes { kind } directly (the JS checker's return
  // shape). Legacy form: caller passes { status } ∈ {accept, accept_with_warnings, reject}.
  if (typeof checkOutput?.kind === "string" && ALLOWED_KINDS.has(checkOutput.kind)) {
    return checkOutput.kind;
  }
  if (typeof checkOutput?.status === "string" && ALLOWED_KINDS.has(checkOutput.status)) {
    return checkOutput.status;
  }
  return null;
}

function assertReceiptLike(checkOutput, kind) {
  // Receipt-shaped outputs must carry properties[] (matches schemas/receipt.json).
  const hasReceiptObject = isObj(checkOutput.receipt);
  const source = hasReceiptObject ? checkOutput.receipt : checkOutput;
  if (!Array.isArray(source.properties) || source.properties.length === 0) {
    throw new Error(`speculative-decision: ${kind} output must carry properties[] (receipt-shaped)`);
  }
  return source;
}

function assertTraceLike(checkOutput) {
  // Trace-shaped outputs must carry violations[] (matches schemas/trace.json).
  const hasTraceObject = isObj(checkOutput.trace);
  const source = hasTraceObject ? checkOutput.trace : checkOutput;
  if (!Array.isArray(source.violations) || source.violations.length === 0) {
    throw new Error("speculative-decision: reject output must carry trace.violations[]");
  }
  return source;
}

export function buildSpeculativeDecision({
  revisionRef,
  intentTextHash,
  policyHash,
  envCapsHash,
  situationFrameHash = null,
  opportunityHash = null,
  compositionGraph,
  effectGraph,
  checkOutput,
  checker,
  nowIso
} = {}) {
  if (!isObj(revisionRef)) {
    throw new Error("speculative-decision: revisionRef required");
  }
  if (!isObj(intentTextHash) || !isObj(policyHash) || !isObj(envCapsHash)) {
    throw new Error("speculative-decision: revision hashes required");
  }
  // The speculative decision MUST bind to the exact EG it was checked
  // against. Without that hash, commitCheck cannot verify that the final EG
  // is what the speculative check ran over, and a stale decision could be
  // accepted against a freshly-built EG that happens to share policy + env
  // hashes. See commit-check.js::checkSpeculativeBinding.
  if (!isObj(effectGraph)) {
    throw new Error("speculative-decision: effectGraph required (bind EG hash)");
  }
  if (!isObj(checkOutput)) {
    throw new Error("speculative-decision: checkOutput required");
  }
  if (!isObj(checker)) {
    throw new Error("speculative-decision: checker metadata required");
  }
  const kind = resolveKind(checkOutput);
  if (!kind) {
    throw new Error(
      `speculative-decision: checkOutput.kind must be one of ${[...ALLOWED_KINDS].join(",")}`
    );
  }

  const now = typeof nowIso === "function"
    ? nowIso()
    : (typeof nowIso === "string" ? nowIso : new Date().toISOString());

  const decisionBody = {
    scope: "speculative",
    revisionBinding: {
      sessionId: revisionRef.sessionId,
      revision: revisionRef.revision,
      intentTextHash,
      policyHash,
      envCapsHash,
      ...(isObj(situationFrameHash) ? { situationFrameHash } : {}),
      ...(isObj(opportunityHash) ? { opportunityHash } : {})
    },
    kind,
    createdAt: now,
    checker: {
      checkerId: String(checker.checkerId || "checker"),
      checkerVersion: String(checker.checkerVersion || "0"),
      implementation: checker.implementation || "js"
    }
  };

  if (kind === "reject") {
    const trace = assertTraceLike(checkOutput);
    decisionBody.tracePreview = trace;
  } else {
    const receipt = assertReceiptLike(checkOutput, kind);
    // Shape the preview to be useful for audit/UX without ever resembling a
    // dispatch-ready receipt (no intentRevisionHash, no scope=committed).
    decisionBody.receiptPreview = {
      status: kind === "accept_with_warnings" ? "accept_with_warnings" : "accept",
      properties: receipt.properties,
      ...(Array.isArray(receipt.warnings) ? { warnings: receipt.warnings } : {})
    };
  }

  // EG hash is mandatory; CG hash is included when the caller supplied the CG.
  decisionBody.inputs = {
    effectGraphHash: toHashObject(sha256HexJSON(effectGraph))
  };
  if (isObj(compositionGraph)) {
    decisionBody.inputs.compositionGraphHash = toHashObject(sha256HexJSON(compositionGraph));
  }

  const decisionId = `sd_${sha256HexString(`${revisionRef.sessionId}:${revisionRef.revision}:${now}:${kind}`).slice(0, 16)}`;
  return Object.freeze({ decisionId, ...decisionBody });
}

export function isSpeculativeDecision(value) {
  return isObj(value) && value.scope === "speculative" && isObj(value.revisionBinding);
}

export function decisionIsAcceptLike(decision) {
  return isSpeculativeDecision(decision)
    && (decision.kind === "accept" || decision.kind === "accept_with_warnings");
}

// Programmatic validator matching schemas/speculative-decision.json invariants.
// Schema-equivalent: enforces hash.alg === "sha256", rejects unknown fields at
// every closed-object level (root, revisionBinding, checker, inputs, hash
// refs), validates enums on kind / scope / receiptPreview.status /
// checker.implementation, and enforces the accept→receiptPreview /
// reject→tracePreview shape conditional. Used for cross-worker/imported
// decisions where trusting the builder is not sufficient.

const ROOT_ALLOWED_KEYS = new Set([
  "decisionId", "scope", "revisionBinding", "kind",
  "createdAt", "checker", "inputs", "receiptPreview", "tracePreview"
]);
const REVISION_BINDING_ALLOWED_KEYS = new Set([
  "sessionId", "revision", "intentTextHash", "policyHash", "envCapsHash",
  "situationFrameHash", "opportunityHash"
]);
const CHECKER_ALLOWED_KEYS = new Set(["checkerId", "checkerVersion", "implementation"]);
const CHECKER_IMPL_VALUES = new Set(["js", "compiled", "lean_wasm", "wgsl_compiled"]);
const INPUTS_ALLOWED_KEYS = new Set(["effectGraphHash", "compositionGraphHash"]);
const HASH_REF_ALLOWED_KEYS = new Set(["alg", "hex"]);
const RECEIPT_PREVIEW_STATUS_VALUES = new Set(["accept", "accept_with_warnings"]);
const HEX_SHA256 = /^[0-9a-f]{64}$/;
// ISO 8601 / RFC 3339 date-time. Mirrors schemas/speculative-decision.json
// `createdAt.pattern` so the validator enforces what the schema declares
// regardless of whether the caller's JSON Schema tooling treats `format` as
// an assertion.
const ISO_8601_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

function validateHashRef(value, path, errors) {
  if (!isObj(value)) { errors.push(`${path}: required sha256 hash object`); return; }
  // Closed object: only {alg, hex} allowed.
  for (const k of Object.keys(value)) {
    if (!HASH_REF_ALLOWED_KEYS.has(k)) errors.push(`${path}.${k}: unknown property (hashRef is closed)`);
  }
  if (value.alg !== "sha256") errors.push(`${path}.alg: must be "sha256"`);
  if (typeof value.hex !== "string" || !HEX_SHA256.test(value.hex)) {
    errors.push(`${path}.hex: must be 64-char sha256 hex`);
  }
}

function validateRevisionBinding(rb, errors) {
  if (!isObj(rb)) { errors.push("revisionBinding: required object"); return; }
  for (const k of Object.keys(rb)) {
    if (!REVISION_BINDING_ALLOWED_KEYS.has(k)) {
      errors.push(`revisionBinding.${k}: unknown property`);
    }
  }
  if (typeof rb.sessionId !== "string" || rb.sessionId.length < 4) {
    errors.push("revisionBinding.sessionId: required string len>=4");
  }
  if (!Number.isInteger(rb.revision) || rb.revision < 0) {
    errors.push("revisionBinding.revision: required non-negative integer");
  }
  for (const hashKey of ["intentTextHash", "policyHash", "envCapsHash"]) {
    validateHashRef(rb[hashKey], `revisionBinding.${hashKey}`, errors);
  }
  for (const hashKey of ["situationFrameHash", "opportunityHash"]) {
    if (rb[hashKey] != null) validateHashRef(rb[hashKey], `revisionBinding.${hashKey}`, errors);
  }
}

function validateChecker(checker, errors) {
  if (!isObj(checker)) { errors.push("checker: required object"); return; }
  for (const k of Object.keys(checker)) {
    if (!CHECKER_ALLOWED_KEYS.has(k)) errors.push(`checker.${k}: unknown property`);
  }
  if (typeof checker.checkerId !== "string" || !checker.checkerId) {
    errors.push("checker.checkerId: required string");
  }
  if (typeof checker.checkerVersion !== "string" || !checker.checkerVersion) {
    errors.push("checker.checkerVersion: required string");
  }
  if (checker.implementation != null && !CHECKER_IMPL_VALUES.has(checker.implementation)) {
    errors.push(`checker.implementation: must be one of ${[...CHECKER_IMPL_VALUES].join(",")}`);
  }
}

function validateInputs(inputs, errors) {
  if (!isObj(inputs)) { errors.push("inputs: required object"); return; }
  for (const k of Object.keys(inputs)) {
    if (!INPUTS_ALLOWED_KEYS.has(k)) errors.push(`inputs.${k}: unknown property`);
  }
  validateHashRef(inputs.effectGraphHash, "inputs.effectGraphHash", errors);
  if (inputs.compositionGraphHash != null) {
    validateHashRef(inputs.compositionGraphHash, "inputs.compositionGraphHash", errors);
  }
}

function validateReceiptPreview(rp, errors) {
  if (!isObj(rp)) { errors.push("receiptPreview: required object"); return; }
  // Schema: receiptPreview has additionalProperties: true — opaque preview
  // is allowed. But `status` is a closed enum, `properties` must be a
  // non-empty array of objects, and `warnings` (if present) must be an array.
  if (!RECEIPT_PREVIEW_STATUS_VALUES.has(rp.status)) {
    errors.push(`receiptPreview.status: must be one of ${[...RECEIPT_PREVIEW_STATUS_VALUES].join(",")}`);
  }
  if (!Array.isArray(rp.properties) || rp.properties.length === 0) {
    errors.push("receiptPreview.properties: required non-empty array");
  } else {
    for (let i = 0; i < rp.properties.length; i++) {
      if (!isObj(rp.properties[i])) {
        errors.push(`receiptPreview.properties[${i}]: must be an object`);
      }
    }
  }
  if (rp.warnings != null) {
    if (!Array.isArray(rp.warnings)) {
      errors.push("receiptPreview.warnings: must be an array when present");
    } else {
      for (let i = 0; i < rp.warnings.length; i++) {
        if (!isObj(rp.warnings[i])) {
          errors.push(`receiptPreview.warnings[${i}]: must be an object`);
        }
      }
    }
  }
}

function validateTracePreview(tp, errors) {
  if (!isObj(tp)) { errors.push("tracePreview: required object"); return; }
  if (!Array.isArray(tp.violations) || tp.violations.length === 0) {
    errors.push("tracePreview.violations: required non-empty array");
  } else {
    for (let i = 0; i < tp.violations.length; i++) {
      if (!isObj(tp.violations[i])) {
        errors.push(`tracePreview.violations[${i}]: must be an object`);
      }
    }
  }
}

export function validateSpeculativeDecision(value) {
  const errors = [];
  if (!isObj(value)) return { ok: false, errors: ["root: must be an object"] };

  for (const k of Object.keys(value)) {
    if (!ROOT_ALLOWED_KEYS.has(k)) errors.push(`root.${k}: unknown property`);
  }
  if (value.scope !== "speculative") errors.push('scope: must be "speculative"');
  if (typeof value.decisionId !== "string" || value.decisionId.length < 8) {
    errors.push("decisionId: must be a string of length >= 8");
  }
  if (typeof value.createdAt !== "string" || !value.createdAt) {
    errors.push("createdAt: required string");
  } else if (!ISO_8601_DATE_TIME.test(value.createdAt)) {
    errors.push("createdAt: must be ISO 8601 / RFC 3339 date-time");
  }
  if (!ALLOWED_KINDS.has(value.kind)) {
    errors.push(`kind: must be one of ${[...ALLOWED_KINDS].join(",")}`);
  }

  validateRevisionBinding(value.revisionBinding, errors);
  validateChecker(value.checker, errors);
  validateInputs(value.inputs, errors);

  // Shape conditional (schema allOf/if/then):
  //   kind ∈ {accept, accept_with_warnings} ⇒ receiptPreview required
  //   kind === "reject"                    ⇒ tracePreview required
  // The schema does not forbid the other preview from being present, so the
  // validator does not either. When a preview is present, its internal
  // shape is still validated.
  if (value.kind === "accept" || value.kind === "accept_with_warnings") {
    validateReceiptPreview(value.receiptPreview, errors);
  } else if (value.receiptPreview != null) {
    validateReceiptPreview(value.receiptPreview, errors);
  }
  if (value.kind === "reject") {
    validateTracePreview(value.tracePreview, errors);
  } else if (value.tracePreview != null) {
    validateTracePreview(value.tracePreview, errors);
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true };
}

export { ALLOWED_KINDS };
