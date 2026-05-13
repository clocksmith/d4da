export const PLASMA_CORE_PROFILE_ID = "plasma-core.v0";
export const DREAM_PROFILE_ID = "dream.v0";
export const GRID_PROFILE_ID = "grid.v0";

export const PLASMA_CORE_PROFILE = Object.freeze({
  profileId: PLASMA_CORE_PROFILE_ID,
  version: "0.0.1",
  description: "Bootstrap conformance profile for Plasma meshes.",
  requiredCapabilities: [
    "intent.map",
    "logic.validate",
    "transformation.state_to_state",
    "evaluation.score",
    "memory.read_write",
    "optimizer.update",
    "portal.nested_mesh"
  ],
  optionalCapabilities: []
});

export const DREAM_PROFILE = Object.freeze({
  profileId: DREAM_PROFILE_ID,
  version: "0.0.1",
  extends: { profileId: PLASMA_CORE_PROFILE_ID, version: "0.0.1" },
  description: "Dream deployment profile for deterministic UI composition, materialization, and execution gating.",
  requiredCapabilities: [
    "materializer.canonical_to_artifact",
    "compiler.cg_to_eg",
    "checker.eg_to_decision",
    "dispatcher.receipt_bound_effects",
    "hydrator.mount_runtime_ui"
  ],
  optionalCapabilities: ["memory.pack_import_export"]
});

export const GRID_PROFILE = Object.freeze({
  profileId: GRID_PROFILE_ID,
  version: "0.0.1",
  extends: { profileId: PLASMA_CORE_PROFILE_ID, version: "0.0.1" },
  description: "Grid deployment profile for semantic scene composition and WebGPU render materialization.",
  requiredCapabilities: [
    "scene.intent_project",
    "scene.semantic_decompose",
    "scene.primitive_select",
    "scene.graph_compose",
    "scene.style_condition",
    "scene.spec_validate",
    "scene.webgpu_render"
  ],
  optionalCapabilities: ["distributed.compute"]
});

export const DEFAULT_PROFILE_REGISTRY = Object.freeze({
  [PLASMA_CORE_PROFILE_ID]: PLASMA_CORE_PROFILE,
  [DREAM_PROFILE_ID]: DREAM_PROFILE,
  [GRID_PROFILE_ID]: GRID_PROFILE
});

export function resolvePlasmaProfile(profile = DREAM_PROFILE_ID, registry = DEFAULT_PROFILE_REGISTRY) {
  const raw = typeof profile === "object" && profile ? profile : registry[normalizeProfileId(profile)];
  if (!raw || typeof raw !== "object") {
    throw new Error(`unsupported profileId "${String(profile)}"`);
  }
  const parent = raw.extends ? registry[raw.extends.profileId] : null;
  if (raw.extends && (!parent || parent.version !== raw.extends.version)) {
    throw new Error(`profile ${raw.profileId} extends unresolved ${raw.extends.profileId}@${raw.extends.version}`);
  }
  const parentRequired = Array.isArray(parent?.requiredCapabilities) ? parent.requiredCapabilities : [];
  const parentOptional = Array.isArray(parent?.optionalCapabilities) ? parent.optionalCapabilities : [];
  const ownRequired = normalizeCapabilityList(raw.requiredCapabilities);
  const requiredCapabilities = unique([...parentRequired, ...ownRequired]);
  const optionalCapabilities = unique([
    ...parentOptional,
    ...normalizeCapabilityList(raw.optionalCapabilities)
  ]).filter((capabilityId) => !requiredCapabilities.includes(capabilityId));
  return {
    ...raw,
    requiredCapabilities,
    optionalCapabilities,
    extends: raw.extends || null
  };
}

export function normalizeProfileId(raw) {
  if (raw == null) return DREAM_PROFILE_ID;
  if (typeof raw === "object" && String(raw.profileId || "").trim()) raw = raw.profileId;
  const lower = String(raw).trim().toLowerCase();
  if (!lower || lower === "dream") return DREAM_PROFILE_ID;
  if (lower === "grid") return GRID_PROFILE_ID;
  if (lower === "plasma-core" || lower === "plasma_core") return PLASMA_CORE_PROFILE_ID;
  return String(raw).trim();
}

function normalizeCapabilityList(value) {
  if (!Array.isArray(value)) return [];
  return unique(value.map((item) => String(item)).filter(Boolean));
}

function unique(values) {
  return Array.from(new Set(values));
}
