import { check as checkJs } from "./js/checker.js";
import { checkCompiled } from "./compiled/checker.js";
import { checkFormal } from "./formal/checker.js";
import { isObj } from "../util/helpers.js";

const DEFAULT_ALIASES = Object.freeze({
  js: "js",
  deterministic: "js",
  compiled: "compiled_js",
  compiled_js: "compiled_js",
  formal: "formal_v0",
  lean_wasm: "formal_v0",
  formal_v0: "formal_v0"
});

function normalizeBackendId(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeBackends(backends) {
  if (!isObj(backends)) throw new Error("createCheckerBackendRegistry: backends object required");
  const out = new Map();
  for (const [key, backend] of Object.entries(backends)) {
    const backendId = normalizeBackendId(key);
    if (!backendId) continue;
    if (!isObj(backend)) {
      throw new Error(`createCheckerBackendRegistry: backend '${backendId}' must be an object`);
    }
    if (typeof backend.check !== "function") {
      throw new Error(`createCheckerBackendRegistry: backend '${backendId}' missing check(ctx)`);
    }
    out.set(backendId, {
      backendId,
      label: String(backend.label || backendId),
      check: backend.check
    });
  }
  if (!out.size) throw new Error("createCheckerBackendRegistry: at least one backend is required");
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

function isDecision(value) {
  return isObj(value) &&
    (value.kind === "accept" || value.kind === "reject") &&
    ((value.kind === "accept" && isObj(value.receipt)) || (value.kind === "reject" && isObj(value.trace)));
}

export function createCheckerBackendRegistry({ backends, aliases = DEFAULT_ALIASES } = {}) {
  const backendMap = normalizeBackends(backends);
  const aliasMap = normalizeAliases({ aliases, backends: backendMap });

  function resolveBackendId(backendId) {
    const requested = normalizeBackendId(backendId);
    if (!requested) {
      if (aliasMap.has("js")) return "js";
      return Array.from(backendMap.keys()).sort((a, b) => a.localeCompare(b))[0];
    }
    const resolved = aliasMap.get(requested);
    if (!resolved) {
      const supported = Array.from(aliasMap.keys()).sort((a, b) => a.localeCompare(b));
      throw new Error(`checker backend '${requested}' is not registered (supported: ${supported.join(", ")})`);
    }
    return resolved;
  }

  async function check({ backendId, ...ctx } = {}) {
    const resolvedId = resolveBackendId(backendId);
    const backend = backendMap.get(resolvedId);
    if (!backend) throw new Error(`checker backend '${resolvedId}' missing`);
    const out = await backend.check(ctx);
    if (!isDecision(out)) {
      throw new Error(`checker backend '${resolvedId}' returned invalid decision`);
    }
    return out;
  }

  function listBackends() {
    return Array.from(backendMap.values())
      .map((b) => ({ backendId: b.backendId, label: b.label }))
      .sort((a, b) => a.backendId.localeCompare(b.backendId));
  }

  return {
    check,
    resolveBackendId,
    listBackends
  };
}

let DEFAULT_REGISTRY = null;
function ensureDefaultRegistry() {
  if (DEFAULT_REGISTRY) return DEFAULT_REGISTRY;
  DEFAULT_REGISTRY = createCheckerBackendRegistry({
    backends: {
      js: {
        label: "deterministic JS checker",
        check({ policy, eg, cg, nowIso }) {
          return checkJs(policy, eg, cg, { nowIso });
        }
      },
      compiled_js: {
        label: "compiled-policy JS checker",
        check({ policy, eg, cg, nowIso }) {
          return checkCompiled(policy, eg, cg, { nowIso });
        }
      },
      formal_v0: {
        label: "formal-contract checker (lean_wasm contract)",
        check({ policy, eg, cg, nowIso }) {
          return checkFormal(policy, eg, cg, { nowIso });
        }
      }
    }
  });
  return DEFAULT_REGISTRY;
}

export async function checkWithBackend({
  backendId = "js",
  policy,
  eg,
  cg = null,
  nowIso = null,
  registry = null
} = {}) {
  const activeRegistry = registry || ensureDefaultRegistry();
  return activeRegistry.check({
    backendId,
    policy,
    eg,
    cg,
    nowIso
  });
}

export function listCheckerBackends() {
  return ensureDefaultRegistry().listBackends();
}
