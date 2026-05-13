import { isObj } from "../util/helpers.js";

function norm(value, scale) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  if (!Number.isFinite(scale) || scale <= 0) return n;
  return n / scale;
}

function safeCount(arr) {
  return Array.isArray(arr) ? arr.length : 0;
}

function collectEffectRequests(cg) {
  const reqs = [];
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  for (const node of nodes) {
    const effectRequests = node?.params?.effectRequests;
    if (!Array.isArray(effectRequests)) continue;
    for (const req of effectRequests) {
      if (!isObj(req)) continue;
      if (typeof req.effectId !== "string" || !req.effectId) continue;
      if (typeof req.type !== "string" || !req.type) continue;
      reqs.push(req);
    }
  }
  return reqs;
}

function countDuplicates(values) {
  const seen = new Set();
  let dup = 0;
  for (const v of values) {
    if (seen.has(v)) dup++;
    else seen.add(v);
  }
  return dup;
}

function writeBytesFromRequest(req) {
  if (!isObj(req?.args)) return 0;
  const b = Number(req.args.bytes);
  return Number.isFinite(b) && b > 0 ? b : 0;
}

function countPolicyViolationsFromRequests(reqs, policy) {
  const out = {
    networkOrigin: 0,
    storageNamespace: 0,
    writeBytesOverLimit: 0,
    totalWriteBytes: 0
  };

  const networkMode = String(policy?.modes?.network || "deny");
  const allowOrigins = Array.isArray(policy?.allowlists?.origins)
    ? new Set(policy.allowlists.origins.map(String))
    : new Set();
  const allowNamespaces = Array.isArray(policy?.allowlists?.storageNamespaces)
    ? new Set(policy.allowlists.storageNamespaces.map(String))
    : new Set();
  const maxWriteBytes = Number(policy?.limits?.maxWriteBytes);

  for (const req of reqs) {
    const t = req.type;
    const args = isObj(req.args) ? req.args : {};

    if (t === "Net.Fetch") {
      const origin = String(args.origin || "");
      if (networkMode === "deny") out.networkOrigin++;
      else if (networkMode === "allowlist" && (!origin || !allowOrigins.has(origin))) out.networkOrigin++;
    }

    if (t === "Store.Read" || t === "Store.Write") {
      const ns = String(args.namespace || "");
      if (allowNamespaces.size > 0 && (!ns || !allowNamespaces.has(ns))) out.storageNamespace++;

      if (t === "Store.Write") {
        const b = writeBytesFromRequest(req);
        out.totalWriteBytes += b;
        if (Number.isFinite(maxWriteBytes) && b > maxWriteBytes) out.writeBytesOverLimit++;
      }
    }

    if (t === "Pack.Build" || t === "Pack.Import") {
      const srcNs = String(args?.source?.namespace || "");
      const manifestNs = String(args?.outputs?.manifest?.namespace || "");
      const exportNs = String(args?.outputs?.export?.namespace || "");
      for (const ns of [srcNs, manifestNs, exportNs]) {
        if (!ns) continue;
        if (allowNamespaces.size > 0 && !allowNamespaces.has(ns)) out.storageNamespace++;
      }
    }

    if (t === "Compute.Run") {
      const writes = Array.isArray(args?.plan?.writes) ? args.plan.writes : [];
      for (const w of writes) {
        const ns = String(w?.namespace || "");
        if (allowNamespaces.size > 0 && (!ns || !allowNamespaces.has(ns))) out.storageNamespace++;
        const b = Number(w?.maxBytes);
        if (Number.isFinite(maxWriteBytes) && Number.isFinite(b) && b > maxWriteBytes) out.writeBytesOverLimit++;
      }
    }
  }

  return out;
}

function computeEffectTypeCounts(reqs) {
  const counts = {
    netFetch: 0,
    storeRead: 0,
    storeWrite: 0,
    notify: 0,
    uiPatch: 0,
    computeRun: 0,
    shareHandoff: 0,
    packBuild: 0,
    packImport: 0
  };

  for (const req of reqs) {
    if (req.type === "Net.Fetch") counts.netFetch++;
    else if (req.type === "Store.Read") counts.storeRead++;
    else if (req.type === "Store.Write") counts.storeWrite++;
    else if (req.type === "Notify") counts.notify++;
    else if (req.type === "UI.Patch") counts.uiPatch++;
    else if (req.type === "Compute.Run") counts.computeRun++;
    else if (req.type === "Share.Handoff") counts.shareHandoff++;
    else if (req.type === "Pack.Build") counts.packBuild++;
    else if (req.type === "Pack.Import") counts.packImport++;
  }

  return counts;
}

function computeDependencyStats(reqs) {
  const ids = new Set();
  const allIds = [];
  let depCount = 0;
  let danglingDeps = 0;

  for (const req of reqs) {
    ids.add(req.effectId);
    allIds.push(req.effectId);
  }

  for (const req of reqs) {
    const deps = Array.isArray(req.dependsOn) ? req.dependsOn : [];
    depCount += deps.length;
    for (const d of deps) {
      if (!ids.has(d)) danglingDeps++;
    }
  }

  return {
    depCount,
    danglingDeps,
    duplicateEffectIds: countDuplicates(allIds)
  };
}

function parseCompileErrorFlags(compileErrorMessage) {
  const msg = String(compileErrorMessage || "");
  if (!msg) {
    return { failed: 0, missingManifest: 0, envelopeViolation: 0 };
  }
  return {
    failed: 1,
    missingManifest: msg.includes("missing manifest") ? 1 : 0,
    envelopeViolation: msg.includes("outside declared envelope") ? 1 : 0
  };
}

export const EBRM_FEATURE_IDS = Object.freeze([
  "node_count",
  "link_count",
  "requested_effect_count",
  "requested_dep_count",
  "duplicate_effect_id_count",
  "dangling_dep_count",
  "net_fetch_count",
  "store_read_count",
  "store_write_count",
  "notify_count",
  "ui_patch_count",
  "compute_run_count",
  "share_handoff_count",
  "pack_build_count",
  "pack_import_count",
  "policy_network_allowlist",
  "policy_network_deny",
  "policy_storage_allowlist_size",
  "policy_max_write_bytes_norm",
  "write_bytes_total_norm",
  "policy_network_origin_violation_count",
  "policy_storage_namespace_violation_count",
  "policy_write_bytes_over_limit_count",
  "compile_failed",
  "compile_missing_manifest",
  "compile_envelope_violation",
  "eg_effect_count",
  "eg_edge_count"
]);

export function buildEbrmFeatureVector({
  cg,
  policy,
  eg = null,
  compileErrorMessage = ""
} = {}) {
  const reqs = collectEffectRequests(cg);
  const typeCounts = computeEffectTypeCounts(reqs);
  const depStats = computeDependencyStats(reqs);
  const policyViolations = countPolicyViolationsFromRequests(reqs, policy || {});

  const policyNetworkMode = String(policy?.modes?.network || "deny");
  const policyStorageAllowlistSize = safeCount(policy?.allowlists?.storageNamespaces);
  const policyMaxWriteBytes = Number(policy?.limits?.maxWriteBytes);

  const compileFlags = parseCompileErrorFlags(compileErrorMessage);

  const vector = [
    norm(safeCount(cg?.nodes), 16),
    norm(safeCount(cg?.links), 32),
    norm(reqs.length, 64),
    norm(depStats.depCount, 128),
    norm(depStats.duplicateEffectIds, 16),
    norm(depStats.danglingDeps, 32),
    norm(typeCounts.netFetch, 16),
    norm(typeCounts.storeRead, 16),
    norm(typeCounts.storeWrite, 16),
    norm(typeCounts.notify, 16),
    norm(typeCounts.uiPatch, 16),
    norm(typeCounts.computeRun, 16),
    norm(typeCounts.shareHandoff, 16),
    norm(typeCounts.packBuild, 16),
    norm(typeCounts.packImport, 16),
    policyNetworkMode === "allowlist" ? 1 : 0,
    policyNetworkMode === "deny" ? 1 : 0,
    norm(policyStorageAllowlistSize, 16),
    Number.isFinite(policyMaxWriteBytes) ? norm(policyMaxWriteBytes, 65536) : 0,
    norm(policyViolations.totalWriteBytes, 65536),
    norm(policyViolations.networkOrigin, 16),
    norm(policyViolations.storageNamespace, 16),
    norm(policyViolations.writeBytesOverLimit, 16),
    compileFlags.failed,
    compileFlags.missingManifest,
    compileFlags.envelopeViolation,
    norm(safeCount(eg?.effects), 64),
    norm(safeCount(eg?.edges), 128)
  ];

  if (vector.length !== EBRM_FEATURE_IDS.length) {
    throw new Error(
      `buildEbrmFeatureVector: feature length mismatch (${vector.length} != ${EBRM_FEATURE_IDS.length})`
    );
  }

  for (let i = 0; i < vector.length; i++) {
    if (!Number.isFinite(vector[i])) {
      throw new Error(`buildEbrmFeatureVector: non-finite feature '${EBRM_FEATURE_IDS[i]}'`);
    }
  }

  return vector;
}
