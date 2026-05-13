import { sha256HexJSON } from "../util/hash.js";

function deepCloneJSON(value) {
  return JSON.parse(JSON.stringify(value));
}

function listEffectRequests(cg) {
  const out = [];
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  for (const node of nodes) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    for (const req of reqs) {
      out.push({ node, req });
    }
  }
  return out;
}

function findEffectRequest(cg, effectId) {
  if (!effectId) return null;
  for (const { node, req } of listEffectRequests(cg)) {
    if (String(req?.effectId || "") !== effectId) continue;
    return { node, req };
  }
  return null;
}

function removeEffectRequest(cg, effectId) {
  let changed = false;
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  for (const node of nodes) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    const next = reqs.filter((r) => String(r?.effectId || "") !== effectId);
    if (next.length === reqs.length) continue;
    if (!node.params || typeof node.params !== "object") node.params = {};
    node.params.effectRequests = next;
    changed = true;
  }
  return changed;
}

function allEffectIds(cg) {
  return new Set(listEffectRequests(cg).map(({ req }) => String(req?.effectId || "")).filter(Boolean));
}

function cleanupDependsOn(cg, removedEffectIds) {
  const removed = removedEffectIds instanceof Set ? removedEffectIds : new Set();
  if (!removed.size) return;
  const alive = allEffectIds(cg);
  for (const { req } of listEffectRequests(cg)) {
    if (!Array.isArray(req?.dependsOn)) continue;
    req.dependsOn = req.dependsOn
      .map((id) => String(id || ""))
      .filter((id) => id && alive.has(id) && !removed.has(id));
  }
}

function sortedUniqueStrings(values) {
  const set = new Set();
  for (const v of values || []) {
    const s = String(v || "").trim();
    if (s) set.add(s);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function policyFirstStorageNamespace(policy) {
  const namespaces = sortedUniqueStrings(policy?.allowlists?.storageNamespaces || []);
  return namespaces[0] || "";
}

function policyMaxWriteBytes(policy) {
  const v = Number(policy?.limits?.maxWriteBytes);
  return Number.isFinite(v) && v > 0 ? v : null;
}

function clampNumber(value, max) {
  const v = Number(value);
  if (!Number.isFinite(v) || !Number.isFinite(max)) return null;
  return Math.max(0, Math.min(max, v));
}

function approximateJsonBytes(value) {
  try {
    return JSON.stringify(value).length;
  } catch {
    return null;
  }
}

function rewriteNamespace(req, namespace) {
  if (!namespace || !req || typeof req !== "object") return false;
  if (!req.args || typeof req.args !== "object") req.args = {};
  let changed = false;

  if (req.type === "Store.Read" || req.type === "Store.Write") {
    if (req.args.namespace !== namespace) {
      req.args.namespace = namespace;
      changed = true;
    }
    return changed;
  }

  if (req.type === "Pack.Build") {
    if (!req.args.outputs || typeof req.args.outputs !== "object") req.args.outputs = {};
    const outs = req.args.outputs;
    if (outs.manifest && typeof outs.manifest === "object" && outs.manifest.namespace !== namespace) {
      outs.manifest.namespace = namespace;
      changed = true;
    }
    if (outs.export && typeof outs.export === "object" && outs.export.namespace !== namespace) {
      outs.export.namespace = namespace;
      changed = true;
    }
    return changed;
  }

  if (req.type === "Pack.Import") {
    if (!req.args.outputs || typeof req.args.outputs !== "object") req.args.outputs = {};
    if (!req.args.outputs.manifest || typeof req.args.outputs.manifest !== "object") {
      req.args.outputs.manifest = {};
      changed = true;
    }
    if (req.args.outputs.manifest.namespace !== namespace) {
      req.args.outputs.manifest.namespace = namespace;
      changed = true;
    }
    return changed;
  }

  if (req.type === "Compute.Run") {
    if (!req.args.plan || typeof req.args.plan !== "object") return false;
    const writes = Array.isArray(req.args.plan.writes) ? req.args.plan.writes : [];
    for (const w of writes) {
      if (!w || typeof w !== "object") continue;
      if (w.namespace !== namespace) {
        w.namespace = namespace;
        changed = true;
      }
    }
    return changed;
  }

  return false;
}

function clampMaxWrite(req, maxWriteBytes) {
  if (!req || typeof req !== "object" || !Number.isFinite(maxWriteBytes)) return false;
  if (!req.args || typeof req.args !== "object") req.args = {};
  let changed = false;

  if (req.type === "Store.Write") {
    let bytes = clampNumber(req.args.bytes, maxWriteBytes);
    if (!Number.isFinite(bytes)) bytes = clampNumber(approximateJsonBytes(req.args.value), maxWriteBytes);
    if (Number.isFinite(bytes) && req.args.bytes !== bytes) {
      req.args.bytes = bytes;
      changed = true;
    }
    return changed;
  }

  if (req.type === "Pack.Build" || req.type === "Pack.Import") {
    if (!req.args.budget || typeof req.args.budget !== "object") req.args.budget = {};
    const budget = req.args.budget;
    const total = clampNumber(budget.totalMaxBytes, maxWriteBytes);
    const perItem = clampNumber(budget.perItemMaxBytes, maxWriteBytes);
    if (Number.isFinite(total) && budget.totalMaxBytes !== total) {
      budget.totalMaxBytes = total;
      changed = true;
    }
    if (Number.isFinite(perItem) && budget.perItemMaxBytes !== perItem) {
      budget.perItemMaxBytes = perItem;
      changed = true;
    }
  }

  if (req.type === "Pack.Build") {
    const outs = req.args.outputs && typeof req.args.outputs === "object" ? req.args.outputs : null;
    if (outs?.manifest && typeof outs.manifest === "object") {
      const b = clampNumber(outs.manifest.maxBytes, maxWriteBytes);
      if (Number.isFinite(b) && outs.manifest.maxBytes !== b) {
        outs.manifest.maxBytes = b;
        changed = true;
      }
    }
    if (outs?.export && typeof outs.export === "object") {
      const b = clampNumber(outs.export.maxBytes, maxWriteBytes);
      if (Number.isFinite(b) && outs.export.maxBytes !== b) {
        outs.export.maxBytes = b;
        changed = true;
      }
    }
    return changed;
  }

  if (req.type === "Pack.Import") {
    const manifest = req.args.outputs?.manifest;
    if (manifest && typeof manifest === "object") {
      const b = clampNumber(manifest.maxBytes, maxWriteBytes);
      if (Number.isFinite(b) && manifest.maxBytes !== b) {
        manifest.maxBytes = b;
        changed = true;
      }
    }
    return changed;
  }

  if (req.type === "Compute.Run") {
    const plan = req.args.plan && typeof req.args.plan === "object" ? req.args.plan : null;
    if (!plan) return changed;
    if (plan.budget && typeof plan.budget === "object") {
      const total = clampNumber(plan.budget.totalMaxBytes, maxWriteBytes);
      const perItem = clampNumber(plan.budget.perItemMaxBytes, maxWriteBytes);
      if (Number.isFinite(total) && plan.budget.totalMaxBytes !== total) {
        plan.budget.totalMaxBytes = total;
        changed = true;
      }
      if (Number.isFinite(perItem) && plan.budget.perItemMaxBytes !== perItem) {
        plan.budget.perItemMaxBytes = perItem;
        changed = true;
      }
    }
    if (Array.isArray(plan.writes)) {
      for (const w of plan.writes) {
        if (!w || typeof w !== "object") continue;
        const b = clampNumber(w.maxBytes, maxWriteBytes);
        if (Number.isFinite(b) && w.maxBytes !== b) {
          w.maxBytes = b;
          changed = true;
        }
      }
    }
    return changed;
  }

  return changed;
}

function ensurePackBudget(req, maxWriteBytes) {
  if (!req || typeof req !== "object") return false;
  if (req.type !== "Pack.Build" && req.type !== "Pack.Import") return false;
  if (!req.args || typeof req.args !== "object") req.args = {};
  if (!req.args.budget || typeof req.args.budget !== "object") req.args.budget = {};
  const budget = req.args.budget;
  const defaultTotal = Number.isFinite(maxWriteBytes) ? maxWriteBytes : 256 * 1024;
  let changed = false;
  if (!Number.isFinite(budget.totalMaxBytes)) {
    budget.totalMaxBytes = defaultTotal;
    changed = true;
  }
  if (!Number.isFinite(budget.perItemMaxBytes)) {
    budget.perItemMaxBytes = defaultTotal;
    changed = true;
  }
  return changed;
}

function ensurePackImportOutputs(req, { namespace, maxWriteBytes }) {
  if (!req || req.type !== "Pack.Import") return false;
  if (!req.args || typeof req.args !== "object") req.args = {};
  if (!req.args.outputs || typeof req.args.outputs !== "object") req.args.outputs = {};
  if (!req.args.outputs.manifest || typeof req.args.outputs.manifest !== "object") {
    req.args.outputs.manifest = {};
  }
  const m = req.args.outputs.manifest;
  const defaultNs = namespace || "packs";
  const defaultMax = Number.isFinite(maxWriteBytes) ? maxWriteBytes : 256 * 1024;
  let changed = false;
  if (!m.namespace || String(m.namespace) !== defaultNs) {
    m.namespace = defaultNs;
    changed = true;
  }
  if (!m.key) {
    m.key = `pack:imported:${String(req.effectId || "unknown")}`;
    changed = true;
  }
  if (!Number.isFinite(m.maxBytes)) {
    m.maxBytes = defaultMax;
    changed = true;
  }
  return changed;
}

function sortedViolations(trace) {
  const violations = Array.isArray(trace?.violations) ? trace.violations.slice() : [];
  violations.sort((a, b) => {
    const aKey = `${String(a?.effectId || "")}|${String(a?.code || "")}`;
    const bKey = `${String(b?.effectId || "")}|${String(b?.code || "")}`;
    return aKey.localeCompare(bKey);
  });
  return violations;
}

export function repairCGFromTrace({ cg, trace, policy } = {}) {
  if (!cg || typeof cg !== "object") {
    throw new Error("repairCGFromTrace: cg required");
  }
  const violations = sortedViolations(trace);
  if (!violations.length) {
    return {
      changed: false,
      cg,
      repairs: [],
      beforeCgHash: sha256HexJSON(cg),
      afterCgHash: sha256HexJSON(cg)
    };
  }

  const next = deepCloneJSON(cg);
  const beforeCgHash = sha256HexJSON(cg);
  const namespace = policyFirstStorageNamespace(policy);
  const maxWriteBytes = policyMaxWriteBytes(policy);
  const removedEffectIds = new Set();
  const repairs = [];

  for (const violation of violations) {
    const effectId = String(violation?.effectId || "");
    const code = String(violation?.code || "");
    if (!effectId || !code) continue;
    const found = findEffectRequest(next, effectId);
    if (!found) continue;

    let changed = false;
    let action = "none";
    let allowRemoveFallback = false;

    if (code === "storage.max_write_bytes") {
      changed = clampMaxWrite(found.req, maxWriteBytes);
      action = changed ? "clamp_max_write" : "none";
      allowRemoveFallback = true;
    } else if (code === "storage.namespace") {
      changed = rewriteNamespace(found.req, namespace);
      action = changed ? "rewrite_namespace" : "none";
      allowRemoveFallback = true;
    } else if (code === "pack.budget_missing") {
      changed = ensurePackBudget(found.req, maxWriteBytes);
      action = changed ? "add_budget" : "none";
      allowRemoveFallback = true;
    } else if (code === "pack.import.outputs") {
      changed = ensurePackImportOutputs(found.req, { namespace, maxWriteBytes });
      action = changed ? "add_pack_outputs" : "none";
      allowRemoveFallback = true;
    } else if (code.startsWith("network.") || code === "mode.draft_only") {
      changed = removeEffectRequest(next, effectId);
      if (changed) removedEffectIds.add(effectId);
      action = changed ? "remove_effect" : "none";
    }

    if (!changed && allowRemoveFallback) {
      const removed = removeEffectRequest(next, effectId);
      if (removed) {
        removedEffectIds.add(effectId);
        changed = true;
        action = "remove_effect";
      }
    }

    if (changed) repairs.push({ effectId, code, action });
  }

  cleanupDependsOn(next, removedEffectIds);
  const afterCgHash = sha256HexJSON(next);
  return {
    changed: beforeCgHash !== afterCgHash,
    cg: next,
    repairs,
    beforeCgHash,
    afterCgHash
  };
}
