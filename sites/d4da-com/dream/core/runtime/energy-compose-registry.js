import { isObj } from "../util/helpers.js";

const DEFAULT_ALIASES = Object.freeze({
  heuristic: "heuristic",
  trained_linear: "energy_linear",
  energy_linear: "energy_linear",
  diffusion: "energy_refinement",
  trained_diffusion: "energy_refinement",
  energy_diffusion: "energy_refinement",
  energy_refinement: "energy_refinement"
});

function normalizeEngineId(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeBackends(backends) {
  if (!isObj(backends)) throw new Error("createEnergyComposeRegistry: backends object required");
  const out = new Map();
  for (const [key, backend] of Object.entries(backends)) {
    const engineId = normalizeEngineId(key);
    if (!engineId) continue;
    if (!isObj(backend)) {
      throw new Error(`createEnergyComposeRegistry: backend '${engineId}' must be an object`);
    }
    if (typeof backend.compose !== "function") {
      throw new Error(`createEnergyComposeRegistry: backend '${engineId}' missing compose(ctx)`);
    }
    out.set(engineId, {
      engineId,
      label: String(backend.label || engineId),
      compose: backend.compose
    });
  }
  if (!out.size) throw new Error("createEnergyComposeRegistry: at least one backend is required");
  return out;
}

function normalizeAliases({ aliases, backends }) {
  const out = new Map();
  const input = isObj(aliases) ? aliases : DEFAULT_ALIASES;
  for (const [aliasRaw, targetRaw] of Object.entries(input)) {
    const alias = normalizeEngineId(aliasRaw);
    const target = normalizeEngineId(targetRaw);
    if (!alias || !target) continue;
    if (!backends.has(target)) continue;
    out.set(alias, target);
  }
  for (const engineId of backends.keys()) {
    if (!out.has(engineId)) out.set(engineId, engineId);
  }
  return out;
}

export function createEnergyComposeRegistry({ backends, aliases = DEFAULT_ALIASES } = {}) {
  const backendMap = normalizeBackends(backends);
  const aliasMap = normalizeAliases({ aliases, backends: backendMap });

  function resolveEngineId(engineId) {
    const requested = normalizeEngineId(engineId);
    if (!requested) {
      if (aliasMap.has("heuristic")) return "heuristic";
      return Array.from(backendMap.keys()).sort((a, b) => a.localeCompare(b))[0];
    }
    const resolved = aliasMap.get(requested);
    if (!resolved) {
      const supported = Array.from(aliasMap.keys()).sort((a, b) => a.localeCompare(b));
      throw new Error(`energy compose backend '${requested}' is not registered (supported: ${supported.join(", ")})`);
    }
    return resolved;
  }

  async function compose({ engineId, ...ctx } = {}) {
    const resolvedId = resolveEngineId(engineId);
    const backend = backendMap.get(resolvedId);
    if (!backend) throw new Error(`energy compose backend '${resolvedId}' missing`);
    const out = await backend.compose(ctx);
    if (!out || typeof out !== "object") {
      throw new Error(`energy compose backend '${resolvedId}' returned invalid result`);
    }
    return out;
  }

  function listBackends() {
    return Array.from(backendMap.values())
      .map((b) => ({ engineId: b.engineId, label: b.label }))
      .sort((a, b) => a.engineId.localeCompare(b.engineId));
  }

  return {
    compose,
    resolveEngineId,
    listBackends
  };
}
