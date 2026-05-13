// bundle-replay-recorder.js
//
// Opt-in capture of (CG node, outcomes, rendered DOM signature) tuples
// from production renders so the ui-composer corpus accumulates organically
// alongside dogfood usage. The recorder is a pure data sink: it never
// affects render correctness, never exposes outcomes outside the running
// session, and is gated behind explicit opt-in (the renderer calls
// `setBundleReplayRecorder(recorder)` only when configured to).
//
// Storage: pluggable. The default in-process recorder buffers tuples and
// exposes `flush()` for the caller to persist. A browser-friendly
// `createOpfsBundleReplayRecorder` writes JSONL to OPFS and rotates a
// daily file. Tests use the in-process recorder directly.
//
// Pair shape (matches build-ui-composer-corpus.js output where applicable):
//
//   {
//     pairId: "replay_<hash>",
//     componentId, version, role,
//     context: { intentText, designArchetype, primaryAction, dataSchema },
//     domSignature: <DOMSignature>,        // shallow tree summary
//     uiGraph: null,                       // composer-extracted post-hoc
//     typedLayers: { conceptGraph, experienceGraph, uiGraph, placement },
//     outcomesSummary: [{ effectId, kind, ok, statusBucket }],
//     provenance: {
//       sourceKind: "live_render_replay",
//       capturedAt, sessionId, revision, bundleHash
//     }
//   }

import { isObj } from "../util/helpers.js";
import { sha256HexJSON } from "../util/hash.js";

const SCHEMA_VERSION = 1;

function nowIso() {
  return new Date().toISOString();
}

function bucketStatus(outcome) {
  const status = Number(outcome?.outcome?.status);
  if (!Number.isFinite(status)) return null;
  if (status >= 200 && status < 300) return "2xx";
  if (status >= 300 && status < 400) return "3xx";
  if (status >= 400 && status < 500) return "4xx";
  if (status >= 500) return "5xx";
  return null;
}

function summarizeOutcomes(outcomes) {
  if (!(outcomes instanceof Map)) return [];
  const out = [];
  for (const [effectId, o] of outcomes.entries()) {
    out.push({
      effectId: String(effectId),
      kind: String(o?.kind || ""),
      ok: o?.ok !== false,
      statusBucket: bucketStatus(o)
    });
  }
  return out;
}

// Captures a structural fingerprint of the rendered DOM tree without
// retaining raw text (so user-supplied content doesn't leak via the
// replay corpus). Each node records tag, child count, primary class
// hints, and whether it has text content (boolean).
export function captureDomSignature(rootEl, { maxDepth = 6, maxChildren = 16 } = {}) {
  if (!rootEl) return null;
  const tagOf = (el) => String(el?.tagName || el?._tag || "").toLowerCase();
  function walk(el, depth) {
    if (!el || depth > maxDepth) return null;
    const tag = tagOf(el);
    if (!tag) return null;
    const children = [];
    const kids = (Array.isArray(el.children) ? el.children : el.children
      ? Array.from(el.children)
      : []).slice(0, maxChildren);
    for (const c of kids) {
      const w = walk(c, depth + 1);
      if (w) children.push(w);
    }
    const className = String(el.className || "");
    const text = String(el.textContent || "");
    return {
      tag,
      classHints: className ? className.split(/\s+/).filter(Boolean).slice(0, 8) : [],
      hasText: !!text.trim(),
      childCount: children.length,
      ...(children.length ? { children } : {})
    };
  }
  return walk(rootEl, 0);
}

export function createBundleReplayRecorder({
  enabled = true,
  capacity = 4096,
  sessionId = null,
  onFlush = null
} = {}) {
  let on = !!enabled;
  const buffer = [];
  let captured = 0;
  let dropped = 0;

  function record({
    componentId,
    componentVersion,
    role,
    intentText,
    designArchetype = null,
    primaryAction = null,
    dataSchema = null,
    cgNodeId,
    cgNodeParams,
    conceptGraph = null,
    experienceGraph = null,
    uiGraph = null,
    placement = null,
    outcomesByEffectId,
    rootEl,
    bundleHash = null,
    revision = null
  }) {
    if (!on) return null;
    if (typeof componentId !== "string" || !componentId) return null;
    const domSignature = captureDomSignature(rootEl);
    if (!domSignature) {
      dropped += 1;
      return null;
    }
    const outcomesSummary = summarizeOutcomes(outcomesByEffectId);
    const pair = {
      schemaVersion: SCHEMA_VERSION,
      pairId: `replay_${sha256HexJSON({
        componentId,
        cgNodeId,
        outcomesSummary,
        sessionId,
        capturedAt: nowIso()
      }).slice(0, 16)}`,
      componentId,
      version: String(componentVersion || ""),
      role: String(role || ""),
      context: {
        intentText: intentText ? truncate(intentText, 240) : null,
        designArchetype: designArchetype ? String(designArchetype) : null,
        primaryAction: primaryAction ? String(primaryAction) : null,
        dataSchema: isObj(dataSchema) ? { ports: Array.isArray(dataSchema.ports) ? dataSchema.ports : [] } : null
      },
      domSignature,
      uiGraph: null,
      typedLayers: {
        conceptGraph: cloneLayer(conceptGraph),
        experienceGraph: cloneLayer(experienceGraph),
        uiGraph: cloneLayer(uiGraph),
        placement: cloneLayer(placement)
      },
      outcomesSummary,
      provenance: {
        sourceKind: "live_render_replay",
        capturedAt: nowIso(),
        sessionId: sessionId ? String(sessionId) : null,
        revision: revision != null ? Number(revision) : null,
        bundleHash: bundleHash || null
      }
    };
    buffer.push(pair);
    captured += 1;
    while (buffer.length > capacity) {
      buffer.shift();
      dropped += 1;
    }
    return pair;
  }

  async function flush() {
    if (!buffer.length) return { flushed: 0 };
    const batch = buffer.splice(0, buffer.length);
    if (typeof onFlush === "function") {
      try {
        await onFlush(batch);
      } catch {
        // Re-buffer on flush failure so the operator can retry next time.
        for (const item of batch) buffer.push(item);
        throw new Error("bundle-replay-recorder.flush: onFlush rejected; entries re-buffered");
      }
    }
    return { flushed: batch.length };
  }

  function setEnabled(next) { on = !!next; }
  function size() { return buffer.length; }
  function snapshot() { return buffer.slice(); }
  function stats() { return { captured, dropped, buffered: buffer.length, capacity, enabled: on }; }
  function clear() { buffer.length = 0; }

  return Object.freeze({
    record,
    flush,
    setEnabled,
    size,
    snapshot,
    stats,
    clear,
    isEnabled: () => on
  });
}

function truncate(s, n) {
  const t = String(s || "");
  if (t.length <= n) return t;
  return t.slice(0, n) + "…";
}

function cloneLayer(value) {
  if (value == null) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

// Browser-only: writes flushed batches to OPFS as `bundle-replay-<date>.jsonl`.
// Each call appends; one file per UTC day rotates automatically.
export function createOpfsBundleReplayRecorder(options = {}) {
  const opts = { ...options };
  if (!opts.onFlush) {
    opts.onFlush = async (batch) => {
      if (typeof navigator === "undefined" || !navigator?.storage?.getDirectory) {
        throw new Error("OPFS not available in this environment");
      }
      const dir = await navigator.storage.getDirectory();
      const dayKey = new Date().toISOString().slice(0, 10);
      const fileName = `bundle-replay-${dayKey}.jsonl`;
      const handle = await dir.getFileHandle(fileName, { create: true });
      const existing = await handle.getFile();
      const writable = await handle.createWritable({ keepExistingData: true });
      await writable.seek(existing.size);
      const encoder = new TextEncoder();
      for (const row of batch) {
        await writable.write(encoder.encode(JSON.stringify(row) + "\n"));
      }
      await writable.close();
    };
  }
  return createBundleReplayRecorder(opts);
}

export { SCHEMA_VERSION };
