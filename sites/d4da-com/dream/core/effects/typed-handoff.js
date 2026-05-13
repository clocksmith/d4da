import { sha256HexJSON } from "../util/hash.js";
import { isObj } from "../util/helpers.js";

// TypedHandoff: helper module for building and validating typed handoff
// envelopes passed through Share.Handoff. Phase 4 scaffold — the schema and
// envelope builder are stable; full compile/check/dispatch integration lands
// as Phase 4b wiring.
//
// The envelope intentionally does not carry raw payload data. The caller
// passes a typed payload separately and the envelope records a payloadHash,
// so the dispatcher adapter can transport the payload under its own rules
// (e.g. OPFS, Web Share API, Clipboard) without enlarging receipt metadata.

const ENVELOPE_VERSION = 1;

function toHashObject(hex) {
  return { alg: "sha256", hex: String(hex || "") };
}

export function buildTypedHandoffEnvelope({
  targetIntentTypeId,
  targetIntentText,
  sourceIntentTypeId,
  stateShape,
  statePayload,
  statePayloadPreview,
  nowIso
}) {
  if (typeof targetIntentTypeId !== "string" || !targetIntentTypeId) {
    throw new Error("typed-handoff: targetIntentTypeId required");
  }
  if (typeof stateShape !== "string" || !stateShape) {
    throw new Error("typed-handoff: stateShape required");
  }
  if (statePayload === undefined) {
    throw new Error("typed-handoff: statePayload required (use null for explicitly empty)");
  }
  const createdAt = typeof nowIso === "function"
    ? nowIso()
    : (typeof nowIso === "string" ? nowIso : new Date().toISOString());

  const body = {
    envelopeVersion: ENVELOPE_VERSION,
    ...(sourceIntentTypeId ? { sourceIntentTypeId } : {}),
    targetIntent: {
      intentTypeId: targetIntentTypeId,
      ...(targetIntentText ? { intentText: targetIntentText } : {})
    },
    state: {
      shape: stateShape,
      payloadHash: toHashObject(sha256HexJSON(statePayload)),
      ...(isObj(statePayloadPreview) ? { payloadPreview: statePayloadPreview } : {})
    },
    createdAt
  };
  const outputHash = toHashObject(sha256HexJSON(body));
  return Object.freeze({ ...body, outputHash });
}

export function validateTypedHandoffEnvelope(envelope) {
  const errors = [];
  if (!isObj(envelope)) return { ok: false, errors: ["envelope: must be an object"] };
  if (envelope.envelopeVersion !== ENVELOPE_VERSION) {
    errors.push(`envelopeVersion: expected ${ENVELOPE_VERSION}`);
  }
  if (!isObj(envelope.targetIntent) || typeof envelope.targetIntent.intentTypeId !== "string") {
    errors.push("targetIntent.intentTypeId: required");
  }
  if (!isObj(envelope.state) || typeof envelope.state.shape !== "string") {
    errors.push("state.shape: required");
  } else {
    if (!isObj(envelope.state.payloadHash) || typeof envelope.state.payloadHash.hex !== "string") {
      errors.push("state.payloadHash: required hash object");
    } else if (!/^[0-9a-f]{64}$/.test(envelope.state.payloadHash.hex)) {
      errors.push("state.payloadHash.hex: must be sha256 hex");
    }
  }
  if (typeof envelope.createdAt !== "string") errors.push("createdAt: required");
  if (!isObj(envelope.outputHash) || typeof envelope.outputHash.hex !== "string") {
    errors.push("outputHash: required hash object");
  }
  if (errors.length) return { ok: false, errors };
  // Verify outputHash integrity (reject tampered envelopes).
  const { outputHash: _ignored, ...body } = envelope;
  const expected = sha256HexJSON(body);
  if (envelope.outputHash.hex !== expected) {
    return { ok: false, errors: ["outputHash: does not match canonical body hash"] };
  }
  return { ok: true };
}

// Resolver: given an intent taxonomy + an envelope, verify the target intent
// exists. Phase 4b plugs this into the checker so an envelope targeting an
// unknown intentTypeId fails at check time with a clear violation.
export function resolveEnvelopeAgainstTaxonomy(envelope, taxonomy) {
  const intents = Array.isArray(taxonomy?.intents) ? taxonomy.intents : [];
  const match = intents.find((i) => i.intentTypeId === envelope?.targetIntent?.intentTypeId);
  if (!match) {
    return { ok: false, reason: "unknown_target_intent", intentTypeId: envelope?.targetIntent?.intentTypeId };
  }
  const shape = envelope?.state?.shape;
  if (shape && match.handoffShapes && !match.handoffShapes.includes(shape)) {
    return { ok: false, reason: "unsupported_handoff_shape", shape, supported: match.handoffShapes };
  }
  return { ok: true, intent: match };
}

export { ENVELOPE_VERSION };
