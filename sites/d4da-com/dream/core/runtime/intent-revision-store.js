import { sha256HexJSON, sha256HexString } from "../util/hash.js";
import { isObj } from "../util/helpers.js";

// IntentRevisionStore: a per-session, monotonic log of typed IntentRevision artifacts.
// Every speculative artifact produced during typing carries a revision reference so
// downstream lanes can reuse, cancel, or invalidate work when the intent changes.
//
// Authority rules:
//   - Revisions are immutable once written.
//   - The store is the single source of truth for revision hashes consumed at
//     commit time; the dispatcher compares committed-receipt inputs against the
//     latest committed revision's hashes.
//   - Nothing here executes effects. Pure data + validation.

const REVISION_STATUS = Object.freeze({
  OPEN: "open",
  COMMITTED: "committed",
  SUPERSEDED: "superseded"
});

function toHashObject(hex) {
  if (typeof hex !== "string" || !/^[0-9a-f]{64}$/.test(hex)) {
    throw new Error("intent-revision-store: invalid sha256 hex");
  }
  return { alg: "sha256", hex };
}

function hashEnvCaps(envCaps) {
  if (envCaps == null) return toHashObject(sha256HexJSON(null));
  if (!isObj(envCaps)) throw new Error("intent-revision-store: envCaps must be an object");
  return toHashObject(sha256HexJSON(envCaps));
}

function hashPolicy(policy) {
  if (!isObj(policy)) throw new Error("intent-revision-store: policy must be an object");
  return toHashObject(sha256HexJSON(policy));
}

function hashIntentText(intentText) {
  if (typeof intentText !== "string") {
    throw new Error("intent-revision-store: intentText must be a string");
  }
  return toHashObject(sha256HexString(intentText));
}

function optionalHash(value, label) {
  if (value == null) return undefined;
  const hex = value?.hex ?? value;
  if (typeof hex !== "string" || !/^[0-9a-f]{64}$/.test(hex)) {
    throw new Error(`intent-revision-store: ${label} must be a sha256 hash`);
  }
  return { alg: "sha256", hex };
}

function validateSessionId(sessionId) {
  if (typeof sessionId !== "string" || sessionId.length < 4) {
    throw new Error("intent-revision-store: sessionId must be a string of length >= 4");
  }
}

export function createIntentRevisionStore({ nowIso } = {}) {
  const now = typeof nowIso === "function"
    ? nowIso
    : () => new Date().toISOString();

  const bySession = new Map();

  function ensureSession(sessionId) {
    validateSessionId(sessionId);
    let s = bySession.get(sessionId);
    if (!s) {
      s = { revisions: [], counter: 0 };
      bySession.set(sessionId, s);
    }
    return s;
  }

  function append({
    sessionId,
    intentText,
    policy,
    envCaps,
    userPriorHash,
    situationFrameHash,
    opportunityHash
  }) {
    const s = ensureSession(sessionId);
    const revision = s.counter;
    s.counter += 1;
    const entry = Object.freeze({
      sessionId,
      revision,
      intentText,
      intentTextHash: hashIntentText(intentText),
      policyHash: hashPolicy(policy),
      envCapsHash: hashEnvCaps(envCaps),
      userPriorHash: optionalHash(userPriorHash, "userPriorHash"),
      situationFrameHash: optionalHash(situationFrameHash, "situationFrameHash"),
      opportunityHash: optionalHash(opportunityHash, "opportunityHash"),
      createdAt: now(),
      parentRevision: revision > 0 ? revision - 1 : undefined,
      status: REVISION_STATUS.OPEN
    });
    // Supersede any prior open revisions for this session.
    for (let i = s.revisions.length - 1; i >= 0; i--) {
      const prev = s.revisions[i];
      if (prev.status === REVISION_STATUS.OPEN) {
        s.revisions[i] = { ...prev, status: REVISION_STATUS.SUPERSEDED };
      } else {
        break;
      }
    }
    s.revisions.push(entry);
    return entry;
  }

  function latest(sessionId) {
    validateSessionId(sessionId);
    const s = bySession.get(sessionId);
    if (!s || s.revisions.length === 0) return null;
    return s.revisions[s.revisions.length - 1];
  }

  function get(sessionId, revision) {
    validateSessionId(sessionId);
    const s = bySession.get(sessionId);
    if (!s) return null;
    return s.revisions[revision] || null;
  }

  function markCommitted(sessionId, revision) {
    const s = bySession.get(sessionId);
    if (!s) throw new Error("intent-revision-store: unknown session");
    const entry = s.revisions[revision];
    if (!entry) throw new Error("intent-revision-store: unknown revision");
    if (entry.status !== REVISION_STATUS.OPEN) {
      throw new Error(`intent-revision-store: cannot commit revision in status=${entry.status}`);
    }
    // Once a revision commits, every later open revision is superseded.
    for (let i = 0; i < s.revisions.length; i++) {
      if (i === revision) {
        s.revisions[i] = { ...entry, status: REVISION_STATUS.COMMITTED };
      } else if (i > revision && s.revisions[i].status === REVISION_STATUS.OPEN) {
        s.revisions[i] = { ...s.revisions[i], status: REVISION_STATUS.SUPERSEDED };
      }
    }
    return s.revisions[revision];
  }

  function revisionHash(entry) {
    if (!entry) throw new Error("intent-revision-store: revision entry required");
    const canonical = {
      sessionId: entry.sessionId,
      revision: entry.revision,
      intentTextHash: entry.intentTextHash.hex,
      policyHash: entry.policyHash.hex,
      envCapsHash: entry.envCapsHash.hex
    };
    if (entry.situationFrameHash) canonical.situationFrameHash = entry.situationFrameHash.hex;
    if (entry.opportunityHash) canonical.opportunityHash = entry.opportunityHash.hex;
    return sha256HexJSON(canonical);
  }

  function serialize(entry) {
    if (!entry) return null;
    const out = {
      sessionId: entry.sessionId,
      revision: entry.revision,
      intentText: entry.intentText,
      intentTextHash: entry.intentTextHash,
      policyHash: entry.policyHash,
      envCapsHash: entry.envCapsHash,
      createdAt: entry.createdAt
    };
    if (entry.userPriorHash) out.userPriorHash = entry.userPriorHash;
    if (entry.situationFrameHash) out.situationFrameHash = entry.situationFrameHash;
    if (entry.opportunityHash) out.opportunityHash = entry.opportunityHash;
    if (entry.parentRevision != null) out.parentRevision = entry.parentRevision;
    return out;
  }

  return Object.freeze({
    append,
    latest,
    get,
    markCommitted,
    revisionHash,
    serialize
  });
}

export { REVISION_STATUS };
