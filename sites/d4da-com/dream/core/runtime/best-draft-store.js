import { isObj } from "../util/helpers.js";

// BestDraftStore: the live, revision-scoped speculation state.
// Maintains one "best so far" record per session; mutations are monotonic per
// (revision, readiness). Stale revision writes are silently ignored so lane
// races can't corrupt the draft.

const READINESS_ORDER = Object.freeze([
  "empty",
  "encoding",
  "encoded",
  "contract",
  "preflight",
  "priors",
  "composed",
  "ui_drafted",
  "checked",
  "rendered"
]);

const READINESS_INDEX = new Map(READINESS_ORDER.map((k, i) => [k, i]));

function readinessRank(readiness) {
  if (!READINESS_INDEX.has(readiness)) {
    throw new Error(`best-draft-store: unknown readiness=${readiness}`);
  }
  return READINESS_INDEX.get(readiness);
}

function emptyDraft(revisionRef, nowIso) {
  return Object.freeze({
    revisionRef: Object.freeze({ ...revisionRef }),
    readiness: "empty",
    updatedAt: nowIso()
  });
}

export function createBestDraftStore({ nowIso } = {}) {
  const now = typeof nowIso === "function"
    ? nowIso
    : () => new Date().toISOString();

  const bySession = new Map();

  function getSession(sessionId) {
    if (typeof sessionId !== "string" || sessionId.length < 4) {
      throw new Error("best-draft-store: sessionId required");
    }
    let s = bySession.get(sessionId);
    if (!s) {
      s = { draft: null };
      bySession.set(sessionId, s);
    }
    return s;
  }

  function current(sessionId) {
    const s = bySession.get(sessionId);
    return s?.draft || null;
  }

  function reset(revisionRef) {
    if (!isObj(revisionRef) || typeof revisionRef.sessionId !== "string") {
      throw new Error("best-draft-store: revisionRef.sessionId required");
    }
    if (!Number.isInteger(revisionRef.revision) || revisionRef.revision < 0) {
      throw new Error("best-draft-store: revisionRef.revision must be a non-negative integer");
    }
    const s = getSession(revisionRef.sessionId);
    s.draft = emptyDraft(revisionRef, now);
    return s.draft;
  }

  function update(revisionRef, patch) {
    if (!isObj(patch)) throw new Error("best-draft-store: patch must be an object");
    const s = getSession(revisionRef.sessionId);
    const existing = s.draft;
    // If a newer revision has started, refuse stale writes.
    if (existing && existing.revisionRef.revision > revisionRef.revision) {
      return null;
    }
    // If the current draft is for a different (older) revision, roll to the new one.
    if (!existing || existing.revisionRef.revision < revisionRef.revision) {
      s.draft = emptyDraft(revisionRef, now);
    }
    const base = s.draft;
    const nextReadiness = patch.readiness ?? base.readiness;
    // Readiness is monotonic within a revision: never regress.
    if (readinessRank(nextReadiness) < readinessRank(base.readiness)) {
      return base;
    }
    const merged = Object.freeze({
      ...base,
      ...patch,
      revisionRef: base.revisionRef,
      readiness: nextReadiness,
      updatedAt: now()
    });
    s.draft = merged;
    return merged;
  }

  function recordError(revisionRef, { stage, message }) {
    return update(revisionRef, {
      lastError: { stage, message, at: now() }
    });
  }

  return Object.freeze({
    current,
    reset,
    update,
    recordError
  });
}

export { READINESS_ORDER, readinessRank };
