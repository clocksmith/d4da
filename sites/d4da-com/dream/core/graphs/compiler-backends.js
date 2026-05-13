import { compileCGtoEG } from "./compile-cg-to-eg.js";
import { isObj, cloneJSON } from "../util/helpers.js";

const DEFAULT_ALIASES = Object.freeze({
  deterministic: "deterministic_js",
  deterministic_js: "deterministic_js",
  alt: "canonical_alt_v0",
  canonical_alt_v0: "canonical_alt_v0"
});

function normalizeBackendId(value) {
  return String(value || "").trim().toLowerCase();
}

function sortObjKeys(value) {
  if (Array.isArray(value)) {
    return value.map((item) => sortObjKeys(item));
  }
  if (!isObj(value)) return value;
  const out = {};
  const keys = Object.keys(value).sort((a, b) => a.localeCompare(b));
  for (const key of keys) {
    out[key] = sortObjKeys(value[key]);
  }
  return out;
}

function normalizeCGForAlternateBackend(cg) {
  const next = cloneJSON(cg || {});
  const nodes = Array.isArray(next.nodes) ? next.nodes : [];
  const links = Array.isArray(next.links) ? next.links : [];

  for (const node of nodes) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    reqs.sort((a, b) => String(a?.effectId || "").localeCompare(String(b?.effectId || "")));
    for (const req of reqs) {
      if (Array.isArray(req?.dependsOn)) {
        req.dependsOn = Array.from(new Set(req.dependsOn.map(String))).sort((a, b) => a.localeCompare(b));
      }
      if (isObj(req?.args)) {
        req.args = sortObjKeys(req.args);
      }
    }
    if (isObj(node?.params)) {
      node.params = sortObjKeys(node.params);
      node.params.effectRequests = reqs;
    }
  }

  nodes.sort((a, b) => String(a?.nodeId || "").localeCompare(String(b?.nodeId || "")));
  links.sort((a, b) => {
    const ak = `${String(a?.from?.nodeId || "")}:${String(a?.from?.portId || "")}->${String(a?.to?.nodeId || "")}:${String(a?.to?.portId || "")}`;
    const bk = `${String(b?.from?.nodeId || "")}:${String(b?.from?.portId || "")}->${String(b?.to?.nodeId || "")}:${String(b?.to?.portId || "")}`;
    return ak.localeCompare(bk);
  });

  next.nodes = nodes;
  next.links = links;
  return next;
}

function normalizeEGForAlternateBackend(eg) {
  const next = cloneJSON(eg || {});
  const effects = Array.isArray(next.effects) ? next.effects : [];
  const edges = Array.isArray(next.edges) ? next.edges : [];

  effects.sort((a, b) => String(a?.effectId || "").localeCompare(String(b?.effectId || "")));
  edges.sort((a, b) => {
    const ak = `${String(a?.from || "")}->${String(a?.to || "")}`;
    const bk = `${String(b?.from || "")}->${String(b?.to || "")}`;
    return ak.localeCompare(bk);
  });

  next.effects = effects;
  next.edges = edges;
  return next;
}

function normalizeBackends(backends) {
  if (!isObj(backends)) throw new Error("createCompilerBackendRegistry: backends object required");
  const out = new Map();
  for (const [key, backend] of Object.entries(backends)) {
    const backendId = normalizeBackendId(key);
    if (!backendId) continue;
    if (!isObj(backend)) {
      throw new Error(`createCompilerBackendRegistry: backend '${backendId}' must be an object`);
    }
    if (typeof backend.compile !== "function") {
      throw new Error(`createCompilerBackendRegistry: backend '${backendId}' missing compile(ctx)`);
    }
    out.set(backendId, {
      backendId,
      label: String(backend.label || backendId),
      compile: backend.compile
    });
  }
  if (!out.size) throw new Error("createCompilerBackendRegistry: at least one backend is required");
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

export function createCompilerBackendRegistry({ backends, aliases = DEFAULT_ALIASES } = {}) {
  const backendMap = normalizeBackends(backends);
  const aliasMap = normalizeAliases({ aliases, backends: backendMap });

  function resolveBackendId(backendId) {
    const requested = normalizeBackendId(backendId);
    if (!requested) {
      if (aliasMap.has("deterministic_js")) return "deterministic_js";
      return Array.from(backendMap.keys()).sort((a, b) => a.localeCompare(b))[0];
    }
    const resolved = aliasMap.get(requested);
    if (!resolved) {
      const supported = Array.from(aliasMap.keys()).sort((a, b) => a.localeCompare(b));
      throw new Error(`compiler backend '${requested}' is not registered (supported: ${supported.join(", ")})`);
    }
    return resolved;
  }

  function listBackends() {
    return Array.from(backendMap.values())
      .map((b) => ({ backendId: b.backendId, label: b.label }))
      .sort((a, b) => a.backendId.localeCompare(b.backendId));
  }

  async function compile({ backendId, ...ctx } = {}) {
    const resolvedId = resolveBackendId(backendId);
    const backend = backendMap.get(resolvedId);
    if (!backend) {
      throw new Error(`compiler backend '${resolvedId}' missing`);
    }
    const out = await backend.compile(ctx);
    if (!isObj(out) || !Array.isArray(out.effects) || !Array.isArray(out.edges)) {
      throw new Error(`compiler backend '${resolvedId}' returned invalid EffectGraph`);
    }
    return out;
  }

  return {
    compile,
    resolveBackendId,
    listBackends
  };
}

let DEFAULT_REGISTRY = null;
function ensureDefaultRegistry() {
  if (DEFAULT_REGISTRY) return DEFAULT_REGISTRY;
  DEFAULT_REGISTRY = createCompilerBackendRegistry({
    backends: {
      deterministic_js: {
        label: "deterministic JS compiler",
        compile({ cg, manifests, nowIso }) {
          return compileCGtoEG({ cg, manifests, nowIso });
        }
      },
      canonical_alt_v0: {
        label: "canonicalized alternate compiler",
        compile({ cg, manifests, nowIso }) {
          const normalizedCg = normalizeCGForAlternateBackend(cg);
          const eg = compileCGtoEG({ cg: normalizedCg, manifests, nowIso });
          return normalizeEGForAlternateBackend(eg);
        }
      }
    }
  });
  return DEFAULT_REGISTRY;
}

export async function compileWithBackend({
  backendId = "deterministic_js",
  cg,
  manifests,
  nowIso = null,
  registry = null
} = {}) {
  const activeRegistry = registry || ensureDefaultRegistry();
  return activeRegistry.compile({
    backendId,
    cg,
    manifests,
    nowIso
  });
}

export function listCompilerBackends() {
  return ensureDefaultRegistry().listBackends();
}
