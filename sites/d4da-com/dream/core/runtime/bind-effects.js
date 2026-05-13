// Bind dispatched effect outcomes back into the CompositionGraph.
//
// This is not part of the verification boundary: it is a UI/runtime convenience so
// components can render from resolved effect results (Net.Fetch responses, Store.Read values, etc).

// Subscribe a renderer-side handler to live events from a streaming-effect
// outcome. The dispatcher rewrites streaming outcomes to a serializable
// `{ stream: { effectId, type, meta } }` handle and registers the live
// EffectStream in `streamRegistry`. Bundles that render long-lived data
// (chat tail, log monitor, live ticker) use this seam to hook up
// onEvent/onClose listeners; the returned `unsubscribe` should be invoked
// from the bundle's unmount lifecycle so the registry can close on tear-
// down via `streamRegistry.closeAll(reason)`.
export function subscribeToStreamOutcome({ outcome, streamRegistry, onEvent, onError, onClose } = {}) {
  if (!outcome || typeof outcome !== "object") return null;
  const handle = outcome.outcome?.stream;
  if (!handle || typeof handle.effectId !== "string") return null;
  if (!streamRegistry || typeof streamRegistry.get !== "function") return null;
  const live = streamRegistry.get(handle.effectId);
  if (!live) return null;
  const offFns = [];
  if (typeof onEvent === "function") offFns.push(live.onEvent(onEvent));
  if (typeof onError === "function") offFns.push(live.onError(onError));
  if (typeof onClose === "function") offFns.push(live.onClose(onClose));
  return () => {
    for (const off of offFns) {
      try { off(); } catch (_) { /* noop */ }
    }
  };
}

export function bindEffectOutcomesToCG({ cg, outcomes, nowIso = null } = {}) {
  if (!cg || typeof cg !== "object") throw new Error("bindEffectOutcomesToCG: cg required");
  if (!Array.isArray(outcomes)) throw new Error("bindEffectOutcomesToCG: outcomes must be array");

  const at = nowIso || new Date().toISOString();

  // Map effectId -> outcome record.
  const byEffectId = new Map();
  for (const o of outcomes) {
    if (!o || typeof o !== "object") continue;
    if (typeof o.effectId !== "string" || !o.effectId) continue;
    byEffectId.set(o.effectId, {
      effectId: o.effectId,
      type: o.type || null,
      ok: !!o.ok,
      outcome: o.outcome ?? null,
      at
    });
  }

  // Map effectId -> nodeId that requested it.
  const requestedBy = new Map();
  for (const node of cg.nodes || []) {
    const reqs = node?.params?.effectRequests;
    if (!Array.isArray(reqs)) continue;
    for (const r of reqs) {
      if (r && typeof r.effectId === "string" && r.effectId) requestedBy.set(r.effectId, node.nodeId);
    }
  }

  const nodes = (cg.nodes || []).map((node) => {
    const reqs = node?.params?.effectRequests;
    if (!Array.isArray(reqs)) return node;

    const bound = {};
    for (const r of reqs) {
      const eId = r?.effectId;
      if (!eId || requestedBy.get(eId) !== node.nodeId) continue;
      const rec = byEffectId.get(eId);
      if (rec) bound[eId] = rec;
    }

    if (!Object.keys(bound).length) return node;

    return {
      ...node,
      params: {
        ...(node.params || {}),
        runtime: {
          ...(node.params?.runtime || {}),
          effectOutcomes: {
            ...(node.params?.runtime?.effectOutcomes || {}),
            ...bound
          }
        }
      }
    };
  });

  return { ...cg, nodes };
}

