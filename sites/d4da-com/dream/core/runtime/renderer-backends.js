import { sha256HexJSON } from "../util/hash.js";
import { mountCompositionGraph } from "../../adapters/web/ui-graph-renderer.js";
import { isObj } from "../util/helpers.js";

const DEFAULT_ALIASES = Object.freeze({
  browser: "browser_bundle",
  browser_bundle: "browser_bundle",
  snapshot: "snapshot_json_v0",
  snapshot_json_v0: "snapshot_json_v0"
});

function normalizeBackendId(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeBackends(backends) {
  if (!isObj(backends)) throw new Error("createRendererBackendRegistry: backends object required");
  const out = new Map();
  for (const [key, backend] of Object.entries(backends)) {
    const backendId = normalizeBackendId(key);
    if (!backendId) continue;
    if (!isObj(backend) || typeof backend.render !== "function") {
      throw new Error(`createRendererBackendRegistry: backend '${backendId}' missing render(ctx)`);
    }
    out.set(backendId, {
      backendId,
      label: String(backend.label || backendId),
      render: backend.render
    });
  }
  if (!out.size) throw new Error("createRendererBackendRegistry: at least one backend is required");
  return out;
}

function normalizeAliases({ aliases, backends }) {
  const out = new Map();
  const input = isObj(aliases) ? aliases : DEFAULT_ALIASES;
  for (const [aliasRaw, targetRaw] of Object.entries(input)) {
    const alias = normalizeBackendId(aliasRaw);
    const target = normalizeBackendId(targetRaw);
    if (!alias || !target || !backends.has(target)) continue;
    out.set(alias, target);
  }
  for (const backendId of backends.keys()) {
    if (!out.has(backendId)) out.set(backendId, backendId);
  }
  return out;
}

function summarizeNode(node) {
  return {
    nodeId: String(node?.nodeId || ""),
    componentId: String(node?.componentId || ""),
    componentVersion: String(node?.componentVersion || ""),
    paramsHash: { alg: "sha256", hex: sha256HexJSON(node?.params || {}) }
  };
}

function summarizeLink(link) {
  return {
    from: {
      nodeId: String(link?.from?.nodeId || ""),
      portId: String(link?.from?.portId || "")
    },
    to: {
      nodeId: String(link?.to?.nodeId || ""),
      portId: String(link?.to?.portId || "")
    }
  };
}

function summarizeOutcome(outcome) {
  return {
    effectId: String(outcome?.effectId || ""),
    type: String(outcome?.type || ""),
    ok: !!outcome?.ok,
    outcomeHash: { alg: "sha256", hex: sha256HexJSON(outcome?.outcome ?? null) }
  };
}

function manifestCount(manifests) {
  if (manifests instanceof Map) return manifests.size;
  if (isObj(manifests)) return Object.keys(manifests).length;
  return 0;
}

function buildSnapshot({ cg, outcomes = null, manifests = null, nowIso = null, uiGraphs = null } = {}) {
  const nodes = (Array.isArray(cg?.nodes) ? cg.nodes : [])
    .map(summarizeNode)
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  const links = (Array.isArray(cg?.links) ? cg.links : [])
    .map(summarizeLink)
    .sort((a, b) => {
      const ak = `${a.from.nodeId}:${a.from.portId}->${a.to.nodeId}:${a.to.portId}`;
      const bk = `${b.from.nodeId}:${b.from.portId}->${b.to.nodeId}:${b.to.portId}`;
      return ak.localeCompare(bk);
    });
  const outcomeRows = (Array.isArray(outcomes) ? outcomes : [])
    .map(summarizeOutcome)
    .sort((a, b) => a.effectId.localeCompare(b.effectId));
  const createdAt = String(nowIso || new Date().toISOString());

  const material = {
    schemaVersion: 1,
    backendId: "snapshot_json_v0",
    createdAt,
    graphId: String(cg?.graphId || ""),
    compositionGraphHash: { alg: "sha256", hex: sha256HexJSON(cg || {}) },
    manifestCount: manifestCount(manifests),
    uiGraphSummary: isObj(uiGraphs) || uiGraphs instanceof Map
      ? { count: uiGraphs.size || 0 }
      : null,
    nodes,
    links,
    outcomes: outcomeRows
  };
  return {
    ...material,
    outputHash: { alg: "sha256", hex: sha256HexJSON(material) }
  };
}

function normalizeRendererInstance(instance, backendId) {
  if (!isObj(instance)) {
    throw new Error(`renderer backend '${backendId}' returned invalid instance`);
  }
  if (typeof instance.update !== "function") {
    throw new Error(`renderer backend '${backendId}' must return update({ ... })`);
  }
  if (typeof instance.destroy !== "function") {
    throw new Error(`renderer backend '${backendId}' must return destroy()`);
  }
  return instance;
}

export function createRendererBackendRegistry({ backends, aliases = DEFAULT_ALIASES } = {}) {
  const backendMap = normalizeBackends(backends);
  const aliasMap = normalizeAliases({ aliases, backends: backendMap });

  function resolveBackendId(backendId) {
    const requested = normalizeBackendId(backendId);
    if (!requested) {
      if (aliasMap.has("browser_bundle")) return "browser_bundle";
      return Array.from(backendMap.keys()).sort((a, b) => a.localeCompare(b))[0];
    }
    const resolved = aliasMap.get(requested);
    if (!resolved) {
      const supported = Array.from(aliasMap.keys()).sort((a, b) => a.localeCompare(b));
      throw new Error(`renderer backend '${requested}' is not registered (supported: ${supported.join(", ")})`);
    }
    return resolved;
  }

  async function render({ backendId, ...ctx } = {}) {
    const resolvedId = resolveBackendId(backendId);
    const backend = backendMap.get(resolvedId);
    if (!backend) throw new Error(`renderer backend '${resolvedId}' missing`);
    const instance = await backend.render(ctx);
    return normalizeRendererInstance(instance, resolvedId);
  }

  function listBackends() {
    return Array.from(backendMap.values())
      .map((b) => ({ backendId: b.backendId, label: b.label }))
      .sort((a, b) => a.backendId.localeCompare(b.backendId));
  }

  return {
    render,
    resolveBackendId,
    listBackends
  };
}

let DEFAULT_REGISTRY = null;
function ensureDefaultRegistry() {
  if (DEFAULT_REGISTRY) return DEFAULT_REGISTRY;
  DEFAULT_REGISTRY = createRendererBackendRegistry({
    backends: {
      browser_bundle: {
        label: "browser bundle renderer",
        render(ctx) {
          return mountCompositionGraph(ctx);
        }
      },
      snapshot_json_v0: {
        label: "deterministic JSON snapshot renderer",
        async render({ cg, outcomes = null, manifests = null, nowIso = null, uiGraphs = null } = {}) {
          if (!cg || typeof cg !== "object") {
            throw new Error("snapshot renderer: cg is required");
          }
          let snapshot = buildSnapshot({ cg, outcomes, manifests, nowIso, uiGraphs });
          return {
            snapshot,
            async update({ cg: nextCg, outcomes: nextOutcomes = null, nowIso: nextNowIso = null, uiGraphs: nextUiGraphs = null } = {}) {
              if (!nextCg || typeof nextCg !== "object") return snapshot;
              snapshot = buildSnapshot({
                cg: nextCg,
                outcomes: nextOutcomes,
                manifests,
                nowIso: nextNowIso || nowIso,
                uiGraphs: nextUiGraphs || uiGraphs
              });
              return snapshot;
            },
            destroy() {
              snapshot = null;
            }
          };
        }
      }
    }
  });
  return DEFAULT_REGISTRY;
}

export async function renderWithBackend({
  backendId = "browser_bundle",
  registry = null,
  ...ctx
} = {}) {
  const activeRegistry = registry || ensureDefaultRegistry();
  return activeRegistry.render({ backendId, ...ctx });
}

export function listRendererBackends() {
  return ensureDefaultRegistry().listBackends();
}
