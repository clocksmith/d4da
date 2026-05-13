import { isObj } from "../util/helpers.js";

// SpeculativeLaneOrchestrator: revision-scoped DAG scheduler for
// typing-time work.
//
// Design:
//   - Lanes declare explicit `requires: []` dependencies. The orchestrator
//     builds a DAG, runs lanes in topological waves, and only runs a lane
//     when every required lane has completed `ok`.
//   - If any required lane failed (or was cancelled), the dependent lane is
//     *skipped* — it never runs, and its draftPatch is never applied. This
//     fails the readiness ladder closed: dependent readiness cannot advance
//     off stale inputs.
//   - Within a wave (lanes with no remaining unmet dependencies), lanes run
//     concurrently via Promise.allSettled, and patches are applied in
//     deterministic registration order after the wave completes.
//   - Every wave respects cancellation: a superseded revision aborts all
//     outstanding work, and no later waves start once the token is cancelled.
//   - Unknown lane IDs are rejected at construction so typos don't silently
//     produce orphaned dependents.

const LANE_PRIORITY = Object.freeze({
  HIGH: 0,
  MEDIUM: 1,
  LOW: 2,
  IDLE: 3
});

// Recommended lane ids (retained for telemetry/schedulers that prefer a
// stable taxonomy). Lanes not in this set are still permitted by the
// orchestrator but marked with `knownLaneId: false` in telemetry.
const LANE_ORDER = Object.freeze([
  "intent_encode",
  "personal_prior",
  "policy_preflight",
  "retrieval",
  "rerank",
  "compose",
  "project_freeze",
  "ui_draft",
  "speculative_check",
  "prefetch"
]);

function makeCancellationToken() {
  let cancelled = false;
  const reasons = [];
  const listeners = new Set();
  // Lazy AbortController for downstream APIs that accept `signal`
  // (Doppler inference primitives, fetch, etc).
  let abortController = null;
  function abortControllerInstance() {
    if (!abortController) {
      const C = typeof globalThis.AbortController === "function" ? globalThis.AbortController : null;
      if (!C) return null;
      abortController = new C();
      if (cancelled) {
        try { abortController.abort(reasons[0] || "lane-cancelled"); } catch { /* ignore */ }
      }
    }
    return abortController;
  }
  return {
    get cancelled() { return cancelled; },
    get reasons() { return reasons.slice(); },
    onCancel(fn) {
      if (cancelled) {
        try { fn(reasons.slice()); } catch { /* ignore listener errors */ }
        return () => {};
      }
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    cancel(reason) {
      if (cancelled) return;
      cancelled = true;
      if (reason !== undefined) reasons.push(reason);
      if (abortController) {
        try { abortController.abort(reason || "lane-cancelled"); } catch { /* ignore */ }
      }
      for (const fn of listeners) {
        try { fn(reasons.slice()); } catch { /* ignore listener errors */ }
      }
      listeners.clear();
    },
    throwIfCancelled() {
      if (cancelled) {
        const err = new Error(`lane-cancelled: ${reasons.join("; ") || "unknown"}`);
        err.name = "LaneCancelledError";
        throw err;
      }
    },
    toAbortSignal() {
      const ac = abortControllerInstance();
      return ac ? ac.signal : null;
    }
  };
}

function validatePriority(p) {
  return p === LANE_PRIORITY.HIGH
    || p === LANE_PRIORITY.MEDIUM
    || p === LANE_PRIORITY.LOW
    || p === LANE_PRIORITY.IDLE;
}

function topoWaves(laneIds, laneDefs) {
  // Kahn's algorithm, grouping into waves of "all lanes with no remaining deps".
  const remaining = new Map();
  for (const id of laneIds) {
    const requires = Array.isArray(laneDefs.get(id).requires) ? laneDefs.get(id).requires : [];
    for (const r of requires) {
      if (!laneDefs.has(r)) {
        throw new Error(`speculative-lane-orchestrator: lane ${id} requires unknown lane ${r}`);
      }
    }
    remaining.set(id, new Set(requires));
  }
  const waves = [];
  const done = new Set();
  while (remaining.size > 0) {
    const ready = [];
    for (const [id, deps] of remaining) {
      if (deps.size === 0) ready.push(id);
    }
    if (ready.length === 0) {
      const stuck = [...remaining.keys()].join(",");
      throw new Error(`speculative-lane-orchestrator: dependency cycle among lanes [${stuck}]`);
    }
    // Stable ordering within a wave: by priority, then registration order.
    ready.sort((a, b) => {
      const pa = laneDefs.get(a).priority;
      const pb = laneDefs.get(b).priority;
      if (pa !== pb) return pa - pb;
      return laneDefs.get(a)._registrationOrder - laneDefs.get(b)._registrationOrder;
    });
    waves.push(ready);
    for (const id of ready) {
      remaining.delete(id);
      done.add(id);
      for (const [_, deps] of remaining) deps.delete(id);
    }
  }
  return waves;
}

export function createSpeculativeLaneOrchestrator({
  lanes,
  bestDraftStore,
  telemetrySink,
  nowIso
} = {}) {
  if (!isObj(lanes)) throw new Error("speculative-lane-orchestrator: lanes map required");
  if (!isObj(bestDraftStore)) throw new Error("speculative-lane-orchestrator: bestDraftStore required");
  const now = typeof nowIso === "function" ? nowIso : () => new Date().toISOString();
  const emit = typeof telemetrySink === "function" ? telemetrySink : null;

  // Validate lane definitions and capture registration order for stable tie-break.
  const laneDefs = new Map();
  let registrationIndex = 0;
  for (const [id, def] of Object.entries(lanes)) {
    if (!isObj(def)) {
      throw new Error(`speculative-lane-orchestrator: lane ${id} must be an object`);
    }
    if (typeof def.run !== "function") {
      throw new Error(`speculative-lane-orchestrator: lane ${id} missing run()`);
    }
    if (!validatePriority(def.priority)) {
      throw new Error(`speculative-lane-orchestrator: lane ${id} invalid priority`);
    }
    if (def.requires != null && !Array.isArray(def.requires)) {
      throw new Error(`speculative-lane-orchestrator: lane ${id} requires must be an array`);
    }
    if (def.debounceMs != null) {
      const d = Number(def.debounceMs);
      if (!Number.isFinite(d) || d < 0) {
        throw new Error(`speculative-lane-orchestrator: lane ${id} debounceMs must be a non-negative number`);
      }
    }
    laneDefs.set(id, { ...def, _registrationOrder: registrationIndex++ });
  }
  // Validate that every `requires` entry points at a known lane (catches typos).
  for (const [id, def] of laneDefs) {
    for (const r of def.requires || []) {
      if (!laneDefs.has(r)) {
        throw new Error(`speculative-lane-orchestrator: lane ${id} requires unknown lane ${r}`);
      }
    }
  }

  const waves = topoWaves([...laneDefs.keys()], laneDefs);

  // Active revisions map sessionId -> { revision, token }.
  const active = new Map();

  function telemetry(evt) {
    if (!emit) return;
    try { emit({ at: now(), ...evt }); } catch { /* ignore telemetry errors */ }
  }

  function cancelRevision(sessionId, nextRevision) {
    const prev = active.get(sessionId);
    if (!prev) return;
    if (prev.revision >= nextRevision) return;
    prev.token.cancel(`superseded_by_revision_${nextRevision}`);
    active.delete(sessionId);
    telemetry({ kind: "revision_cancelled", sessionId, revision: prev.revision, nextRevision });
  }

  function waitOrCancel(ms, token) {
    if (!Number.isFinite(ms) || ms <= 0) return Promise.resolve(false);
    if (token.cancelled) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        unsub();
        resolve(false);
      }, ms);
      const unsub = token.onCancel(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(true);
      });
    });
  }

  async function runLanes(revisionRef, initialContext) {
    if (!isObj(revisionRef)) throw new Error("speculative-lane-orchestrator: revisionRef required");
    const { sessionId, revision } = revisionRef;
    cancelRevision(sessionId, revision);
    const token = makeCancellationToken();
    active.set(sessionId, { revision, token });
    bestDraftStore.reset(revisionRef);
    const startedMs = Date.now();

    const context = { ...(initialContext || {}), revisionRef };
    const status = new Map();      // laneId -> "ok" | "error" | "skipped" | "cancelled"
    const results = {};
    const errors = [];
    const skips = [];

    for (const wave of waves) {
      if (token.cancelled) break;
      // Resolve per-lane runnable vs skip based on dependency statuses.
      const runnable = [];
      for (const id of wave) {
        const def = laneDefs.get(id);
        const unmet = (def.requires || []).filter((r) => status.get(r) !== "ok");
        if (unmet.length > 0) {
          status.set(id, "skipped");
          skips.push({ lane: id, reason: "dependency_failed", dependencies: unmet });
          telemetry({
            kind: "lane_skipped",
            sessionId, revision, lane: id, dependencies: unmet
          });
          continue;
        }
        runnable.push(id);
      }
      if (!runnable.length) continue;
      telemetry({ kind: "wave_begin", sessionId, revision, lanes: runnable });
      // Deterministic per-wave execution in registration order (see topoWaves sort).
      const tasks = runnable.map((id) => {
        const def = laneDefs.get(id);
        return (async () => {
          if (token.cancelled) throw new Error(`lane-cancelled-before-start: ${id}`);
          // Per-lane debounce: gate the lane behind a timer measured from the
          // revision's start so cheap lanes (preflight) fire fast and heavy
          // lanes (compose, ui_draft) only fire when the user has actually
          // settled. Cancellation during the debounce wait is honoured.
          const debounceMs = Number(def.debounceMs) || 0;
          if (debounceMs > 0) {
            const elapsed = Date.now() - startedMs;
            const waitFor = Math.max(0, debounceMs - elapsed);
            if (waitFor > 0) {
              telemetry({ kind: "lane_debounce_wait", sessionId, revision, lane: id, waitFor });
              const cancelledDuringWait = await waitOrCancel(waitFor, token);
              if (cancelledDuringWait || token.cancelled) {
                throw Object.assign(new Error(`lane-cancelled-during-debounce: ${id}`), { lane: id, cancelled: true });
              }
            }
          }
          telemetry({ kind: "lane_begin", sessionId, revision, lane: id });
          const upstream = {};
          for (const r of def.requires || []) upstream[r] = results[r];
          try {
            const out = await def.run({
              ...context, laneId: id, revisionRef, cancel: token, upstream
            });
            if (token.cancelled) throw new Error(`lane-cancelled-after-run: ${id}`);
            telemetry({ kind: "lane_end", sessionId, revision, lane: id, status: "ok" });
            return { id, out };
          } catch (err) {
            telemetry({
              kind: "lane_end",
              sessionId, revision, lane: id,
              status: token.cancelled ? "cancelled" : "error",
              message: String(err?.message || err)
            });
            throw Object.assign(err || new Error("lane error"), { lane: id, cancelled: token.cancelled });
          }
        })();
      });
      const settled = await Promise.allSettled(tasks);
      // Apply patches + statuses in registration order so readiness advances deterministically.
      const byId = new Map();
      for (const r of settled) {
        if (r.status === "fulfilled") byId.set(r.value.id, r);
        else byId.set(r.reason?.lane || "?", r);
      }
      for (const id of runnable) {
        const r = byId.get(id);
        if (!r) continue;
        if (r.status === "fulfilled") {
          status.set(id, "ok");
          results[id] = r.value.out;
          if (isObj(r.value.out?.draftPatch)) {
            bestDraftStore.update(revisionRef, r.value.out.draftPatch);
          }
        } else {
          const cancelled = !!r.reason?.cancelled;
          status.set(id, cancelled ? "cancelled" : "error");
          const err = { lane: id, message: String(r.reason?.message || r.reason), cancelled };
          errors.push(err);
          if (!cancelled) {
            bestDraftStore.recordError(revisionRef, { stage: id, message: err.message });
          }
        }
      }
      telemetry({ kind: "wave_end", sessionId, revision, lanes: runnable });
    }

    if (active.get(sessionId)?.token === token) {
      active.delete(sessionId);
    }

    return {
      revisionRef,
      cancelled: token.cancelled,
      results,
      errors,
      skips,
      statuses: Object.fromEntries(status),
      bestDraft: bestDraftStore.current(sessionId)
    };
  }

  function isActive(sessionId, revision) {
    const a = active.get(sessionId);
    if (!a) return false;
    return a.revision === revision && !a.token.cancelled;
  }

  function cancelSession(sessionId) {
    const a = active.get(sessionId);
    if (!a) return;
    a.token.cancel("session_cancel");
    active.delete(sessionId);
  }

  // Exposed for tests: the computed wave schedule.
  function describeSchedule() {
    return waves.map((w) => w.slice());
  }

  return Object.freeze({
    runLanes,
    cancelSession,
    isActive,
    describeSchedule
  });
}

export { LANE_PRIORITY, LANE_ORDER };
