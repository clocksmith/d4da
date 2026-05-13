import { sha256HexJSON } from "../util/hash.js";
import { interactionLevelToNumber, riskStrictnessToNumber } from "./intent-controls-model.js";
import { sigmoid } from "../models/linear.js";
import { isObj, clamp01, toFinite, cloneJSON } from "../util/helpers.js";
import { intentControlsFromTaskContract } from "./task-contract-adapter.js";

export const SYNTHESIS_FEATURE_IDS = Object.freeze([
  "op_seed_mutate",
  "op_seed_merge",
  "op_seed_specialize",
  "seed_score",
  "aux_seed_score",
  "seed_rank_norm",
  "intent_density",
  "intent_latency_norm",
  "intent_interaction_norm",
  "intent_risk_norm",
  "intent_tone_assistive",
  "intent_tone_expressive",
  "intent_layout_pipeline",
  "policy_network_deny",
  "policy_network_allowlist",
  "policy_network_other",
  "env_supports_net_fetch",
  "env_supports_store_write",
  "env_supports_ui_patch",
  "seed_effect_count_norm",
  "seed_port_count_norm",
  "aux_effect_count_norm",
  "aux_port_count_norm",
  "seed_has_store_write",
  "seed_has_ui_patch",
  "seed_has_net_fetch",
  "aux_has_store_write",
  "aux_has_ui_patch",
  "aux_has_net_fetch",
  "seed_namespace_depth_norm",
  "aux_namespace_depth_norm",
  "same_namespace_merge",
  "seed_is_bridge",
  "seed_is_operator",
  "seed_is_synth",
  "aux_is_bridge",
  "aux_is_operator",
  "aux_is_synth",
  "seed_interaction_count_norm",
  "aux_interaction_count_norm"
]);

export const SYNTHESIS_DENOISER_CONDITION_FEATURE_IDS = Object.freeze([
  "cond.op_seed_mutate",
  "cond.op_seed_merge",
  "cond.op_seed_specialize",
  "cond.seed_rank_norm",
  "cond.intent_density",
  "cond.intent_latency_norm",
  "cond.intent_interaction_norm",
  "cond.intent_risk_norm",
  "cond.intent_tone_assistive",
  "cond.intent_tone_expressive",
  "cond.intent_layout_pipeline",
  "cond.policy_network_deny",
  "cond.policy_network_allowlist",
  "cond.policy_network_other",
  "cond.env_supports_net_fetch",
  "cond.env_supports_store_write",
  "cond.env_supports_ui_patch",
  "cond.seed_interaction_count_norm",
  "cond.aux_interaction_count_norm"
]);

const MODEL_TYPE_LINEAR = "synthesis-mixer-linear";
const MODEL_TYPE_DIFFUSION = "synthesis-mixer-diffusion";
const SUPPORTED_SYNTHESIS_MODEL_TYPES = new Set([
  MODEL_TYPE_LINEAR,
  MODEL_TYPE_DIFFUSION
]);

const SUPPORTED_SAMPLER_TYPES = new Set([
  "iterative_linear_x0",
  "iterative_neural_x0",
  "ddim",
  "ddpm",
  "ancestral"
]);
const SUPPORTED_SCHEDULE_TYPES = new Set(["vp", "ve", "cosine", "linear"]);
const DEFAULT_DIFFUSION_SAMPLER = Object.freeze({
  type: "iterative_neural_x0",
  timesteps: [0.85, 0.6, 0.35, 0.15],
  blend: 0.65,
  initNoiseScale: 0.12
});

function silu(x) {
  if (x >= 30) return x;
  if (x <= -30) return 0;
  const sig = 1 / (1 + Math.exp(-x));
  return x * sig;
}

function createMulberry32(seed) {
  let t = seed >>> 0;
  return function next() {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeHash(value, label) {
  if (typeof value === "string" && value) {
    return { alg: "sha256", hex: String(value) };
  }
  if (isObj(value) && typeof value.hex === "string" && value.hex) {
    return { alg: "sha256", hex: String(value.hex) };
  }
  throw new Error(`${label}: expected sha256 hash string/object`);
}

function componentNamespace(componentId) {
  const id = String(componentId || "");
  const i = id.indexOf(".");
  return i >= 0 ? id.slice(0, i) : id;
}

function sanitizeId(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}

function safeArray(x) {
  return Array.isArray(x) ? x : [];
}

function safeObject(x) {
  return isObj(x) ? x : {};
}

function uniqueStrings(values) {
  const set = new Set();
  for (const v of values) {
    const s = String(v || "");
    if (!s) continue;
    set.add(s);
  }
  return Array.from(set);
}

function manifestEffectCount(manifest) {
  return safeArray(manifest?.effects?.envelope).length;
}

function manifestPortCount(manifest) {
  return safeArray(manifest?.ports).length;
}

function manifestInteractionCount(manifest) {
  return safeArray(manifest?.effects?.interactions).length;
}

function isSynthSeed(seed) {
  return String(seed?.stage || "").toLowerCase() === "synth";
}

function seedScore(seed) {
  const n = Number(seed?.score);
  return Number.isFinite(n) ? n : 0;
}

function supportsNetFetch(envCaps) {
  const arr = safeArray(envCaps?.supportedEffectTypes).map(String);
  return arr.includes("Net.Fetch");
}

function supportsEffect(envCaps, effectType) {
  const arr = safeArray(envCaps?.supportedEffectTypes).map(String);
  return arr.includes(String(effectType || ""));
}

function manifestHasEffect(manifest, effectType) {
  return safeArray(manifest?.effects?.envelope).map(String).includes(String(effectType || ""));
}

function seedStageEquals(seed, stage) {
  return String(seed?.stage || "").toLowerCase() === String(stage || "").toLowerCase();
}

function namespaceDepth(componentId) {
  const id = String(componentId || "");
  if (!id) return 0;
  return id.split(".").filter(Boolean).length;
}

function buildProposalComponentId({ operator, seedA, seedB, salt }) {
  const a = sanitizeId(seedA?.componentId || "seed");
  const b = seedB ? sanitizeId(seedB?.componentId || "seed") : "";
  const suffix = sha256HexJSON({
    operator,
    seedA: seedA?.candidateId || null,
    seedB: seedB?.candidateId || null,
    salt: String(salt || "")
  }).slice(0, 10);

  if (operator === "seed_merge" && b) {
    return `synth.${a}__${b}.${suffix}`;
  }
  return `synth.${a}.${suffix}`;
}

function mergePorts(aPorts, bPorts) {
  const out = [];
  const seen = new Set();
  for (const p of safeArray(aPorts)) {
    const row = {
      portId: `a_${String(p?.portId || "port")}`,
      direction: String(p?.direction || "out"),
      type: String(p?.type || "state.v0")
    };
    const key = `${row.portId}:${row.direction}:${row.type}`;
    if (!seen.has(key)) {
      out.push(row);
      seen.add(key);
    }
  }
  for (const p of safeArray(bPorts)) {
    const row = {
      portId: `b_${String(p?.portId || "port")}`,
      direction: String(p?.direction || "out"),
      type: String(p?.type || "state.v0")
    };
    const key = `${row.portId}:${row.direction}:${row.type}`;
    if (!seen.has(key)) {
      out.push(row);
      seen.add(key);
    }
  }
  if (!out.length) {
    out.push({ portId: "out_default", direction: "out", type: "state.v0" });
  }
  return out;
}

/**
 * Generate effects.interactions for synthesized manifests.
 * If the base manifest already has interactions, filter to those whose effectType
 * is in the resulting envelope. If no base interactions exist, generate default
 * interactions from the envelope (one per effect type with a standard event name
 * and argsPath).
 */
function buildSynthesizedInteractions(envelope, baseInteractions) {
  const envSet = new Set(safeArray(envelope));
  if (!envSet.size) return [];

  // If base interactions exist, filter to the current envelope.
  const base = safeArray(baseInteractions).filter(
    (ix) => ix && typeof ix === "object" && typeof ix.event === "string" && ix.event
  );
  if (base.length) {
    const filtered = base.filter((ix) => envSet.has(String(ix.effectType || "")));
    // Deduplicate by event name (first wins).
    const seen = new Set();
    const deduped = [];
    for (const ix of filtered) {
      const key = String(ix.event);
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push({
        event: String(ix.event),
        effectType: String(ix.effectType),
        argsPath: String(ix.argsPath || "$.params")
      });
    }
    return deduped;
  }

  // No base interactions: generate defaults from the envelope.
  // Map each effect type to a standard interaction event name.
  const EFFECT_TO_EVENT = {
    "Store.Write": "action.save",
    "Store.Read": "action.load",
    "Net.Fetch": "action.fetch",
    "UI.Patch": "action.patch",
    "Auth.Token.Resolve": "action.auth",
    "Provider.Read": "action.provider",
    "Vault.Read": "action.vault-read",
    "Vault.Write": "action.vault-write",
    "Share.Handoff": "action.share",
    "Notify": "action.notify",
    "Pack.Build": "action.pack-build",
    "Pack.Import": "action.pack-import",
    "Compute.Run": "action.compute"
  };
  const interactions = [];
  for (const effectType of envelope) {
    const event = EFFECT_TO_EVENT[effectType];
    if (!event) continue;
    interactions.push({
      event,
      effectType,
      argsPath: "$.params"
    });
  }
  return interactions;
}

function filteredEnvelope(envelope, { policy, envCaps }) {
  let out = safeArray(envelope).map(String);
  const networkMode = String(policy?.modes?.network || "");
  if (networkMode === "deny") {
    out = out.filter((t) => t !== "Net.Fetch");
  }
  const supported = safeArray(envCaps?.supportedEffectTypes).map(String);
  if (supported.length) {
    const allow = new Set(supported);
    out = out.filter((t) => allow.has(t));
  }
  return uniqueStrings(out);
}

function buildMutateManifest({ baseManifest, seed, intentControls, operator, salt }) {
  const manifest = cloneJSON(baseManifest);
  const componentId = buildProposalComponentId({ operator, seedA: seed, salt });
  manifest.componentId = componentId;
  manifest.version = `${String(baseManifest?.version || "0.0.1")}-synth`;
  manifest.bundle = {
    bundleHash: { alg: "sha256", hex: sha256HexJSON({ kind: "synth_bundle", componentId, operator, salt }) },
    entry: String(baseManifest?.bundle?.entry || "index.js"),
    assets: []
  };
  manifest.synthLineage = {
    operator,
    base: {
      componentId: String(baseManifest?.componentId || ""),
      version: String(baseManifest?.version || "")
    }
  };
  const baseDefaults = safeObject(baseManifest?.params?.defaults);
  manifest.params = {
    schema: safeObject(baseManifest?.params?.schema),
    defaults: {
      ...baseDefaults,
      synth: {
        operator,
        densityHint: clamp01(intentControls?.controls?.density),
        interactionHint: String(intentControls?.controls?.interactionLevel || "medium")
      }
    }
  };
  manifest.effects = {
    envelope: uniqueStrings(safeArray(baseManifest?.effects?.envelope)),
    interactions: buildSynthesizedInteractions(
      uniqueStrings(safeArray(baseManifest?.effects?.envelope)),
      baseManifest?.effects?.interactions
    )
  };
  if (!safeArray(manifest.ports).length) {
    manifest.ports = [{ portId: "out_default", direction: "out", type: "state.v0" }];
  }
  return manifest;
}

function buildSpecializeManifest({ baseManifest, seed, intentControls, policy, envCaps, salt }) {
  const manifest = buildMutateManifest({
    baseManifest,
    seed,
    intentControls,
    operator: "seed_specialize",
    salt
  });
  const specializedEnvelope = filteredEnvelope(baseManifest?.effects?.envelope, { policy, envCaps });
  manifest.effects = {
    envelope: specializedEnvelope,
    interactions: buildSynthesizedInteractions(
      specializedEnvelope,
      baseManifest?.effects?.interactions
    )
  };
  return manifest;
}

function buildMergeManifest({ leftManifest, rightManifest, leftSeed, rightSeed, intentControls, salt }) {
  const componentId = buildProposalComponentId({
    operator: "seed_merge",
    seedA: leftSeed,
    seedB: rightSeed,
    salt
  });
  const version = "0.0.1-synth";
  const envelope = uniqueStrings([
    ...safeArray(leftManifest?.effects?.envelope),
    ...safeArray(rightManifest?.effects?.envelope)
  ]);

  return {
    componentId,
    version,
    bundle: {
      bundleHash: {
        alg: "sha256",
        hex: sha256HexJSON({
          kind: "synth_bundle_merge",
          componentId,
          left: leftSeed?.candidateId || null,
          right: rightSeed?.candidateId || null,
          salt
        })
      },
      entry: "index.js",
      assets: []
    },
    synthLineage: {
      operator: "seed_merge",
      base: {
        componentId: String(leftManifest?.componentId || ""),
        version: String(leftManifest?.version || "")
      },
      auxBase: {
        componentId: String(rightManifest?.componentId || ""),
        version: String(rightManifest?.version || "")
      }
    },
    ports: mergePorts(leftManifest?.ports, rightManifest?.ports),
    params: {
      schema: { type: "object", additionalProperties: true },
      defaults: {
        left: safeObject(leftManifest?.params?.defaults),
        right: safeObject(rightManifest?.params?.defaults),
        synth: {
          operator: "seed_merge",
          densityHint: clamp01(intentControls?.controls?.density),
          interactionHint: String(intentControls?.controls?.interactionLevel || "medium")
        }
      }
    },
    effects: {
      envelope,
      interactions: buildSynthesizedInteractions(
        envelope,
        [
          ...safeArray(leftManifest?.effects?.interactions),
          ...safeArray(rightManifest?.effects?.interactions)
        ]
      )
    }
  };
}

function dot(weights, features) {
  let s = 0;
  for (let i = 0; i < weights.length; i++) s += weights[i] * features[i];
  return s;
}

function alignFeaturesByModelOrder({ model, featureMap }) {
  const ids = Array.isArray(model.featureIds) ? model.featureIds.map(String) : SYNTHESIS_FEATURE_IDS.slice();
  return ids.map((id) => Number(featureMap.get(id) || 0));
}

export function alignSynthesisFeaturesByModelOrder({ model, featureMap } = {}) {
  if (!(featureMap instanceof Map)) {
    throw new Error("alignSynthesisFeaturesByModelOrder: featureMap (Map) required");
  }
  return alignFeaturesByModelOrder({ model, featureMap });
}

export function buildSynthesisFeatureVector({
  operator,
  seed,
  auxSeed = null,
  intentControls,
  policy,
  envCaps,
  seedRank = 1,
  seedCount = 1,
  seedManifest = null,
  auxSeedManifest = null
} = {}) {
  const controls = safeObject(intentControls?.controls);
  const seedRankNorm = seedCount > 0 ? Math.max(0, Math.min(1, (Number(seedRank || 1) - 1) / Math.max(1, seedCount - 1))) : 0;
  const sameNamespace = operator === "seed_merge"
    ? Number(componentNamespace(seed?.componentId) === componentNamespace(auxSeed?.componentId))
    : 0;
  const tone = String(controls.tone || "");
  const layoutBias = String(controls.layoutBias || "");
  const featureMap = new Map([
    ["op_seed_mutate", operator === "seed_mutate" ? 1 : 0],
    ["op_seed_merge", operator === "seed_merge" ? 1 : 0],
    ["op_seed_specialize", operator === "seed_specialize" ? 1 : 0],
    ["seed_score", seedScore(seed)],
    ["aux_seed_score", seedScore(auxSeed)],
    ["seed_rank_norm", seedRankNorm],
    ["intent_density", clamp01(controls.density)],
    ["intent_latency_norm", clamp01(Number(controls.latencyBudgetMs || 0) / 3000)],
    ["intent_interaction_norm", interactionLevelToNumber(controls.interactionLevel)],
    ["intent_risk_norm", riskStrictnessToNumber(controls.riskStrictness)],
    ["intent_tone_assistive", tone === "assistive" ? 1 : 0],
    ["intent_tone_expressive", tone === "expressive" ? 1 : 0],
    ["intent_layout_pipeline", layoutBias === "pipeline" ? 1 : 0],
    ["policy_network_deny", String(policy?.modes?.network || "") === "deny" ? 1 : 0],
    ["policy_network_allowlist", String(policy?.modes?.network || "") === "allowlist" ? 1 : 0],
    ["policy_network_other", (() => {
      const mode = String(policy?.modes?.network || "");
      return mode && mode !== "deny" && mode !== "allowlist" ? 1 : 0;
    })()],
    ["env_supports_net_fetch", supportsNetFetch(envCaps) ? 1 : 0],
    ["env_supports_store_write", supportsEffect(envCaps, "Store.Write") ? 1 : 0],
    ["env_supports_ui_patch", supportsEffect(envCaps, "UI.Patch") ? 1 : 0],
    ["seed_effect_count_norm", Math.min(1, manifestEffectCount(seedManifest) / 8)],
    ["seed_port_count_norm", Math.min(1, manifestPortCount(seedManifest) / 12)],
    ["aux_effect_count_norm", Math.min(1, manifestEffectCount(auxSeedManifest) / 8)],
    ["aux_port_count_norm", Math.min(1, manifestPortCount(auxSeedManifest) / 12)],
    ["seed_has_store_write", manifestHasEffect(seedManifest, "Store.Write") ? 1 : 0],
    ["seed_has_ui_patch", manifestHasEffect(seedManifest, "UI.Patch") ? 1 : 0],
    ["seed_has_net_fetch", manifestHasEffect(seedManifest, "Net.Fetch") ? 1 : 0],
    ["aux_has_store_write", manifestHasEffect(auxSeedManifest, "Store.Write") ? 1 : 0],
    ["aux_has_ui_patch", manifestHasEffect(auxSeedManifest, "UI.Patch") ? 1 : 0],
    ["aux_has_net_fetch", manifestHasEffect(auxSeedManifest, "Net.Fetch") ? 1 : 0],
    ["seed_namespace_depth_norm", Math.min(1, namespaceDepth(seed?.componentId) / 6)],
    ["aux_namespace_depth_norm", Math.min(1, namespaceDepth(auxSeed?.componentId) / 6)],
    ["same_namespace_merge", sameNamespace],
    ["seed_is_bridge", seedStageEquals(seed, "bridge") ? 1 : 0],
    ["seed_is_operator", seedStageEquals(seed, "operator") ? 1 : 0],
    ["seed_is_synth", isSynthSeed(seed) ? 1 : 0],
    ["aux_is_bridge", seedStageEquals(auxSeed, "bridge") ? 1 : 0],
    ["aux_is_operator", seedStageEquals(auxSeed, "operator") ? 1 : 0],
    ["aux_is_synth", isSynthSeed(auxSeed) ? 1 : 0],
    ["seed_interaction_count_norm", clamp01(manifestInteractionCount(seedManifest) / 5)],
    ["aux_interaction_count_norm", clamp01(manifestInteractionCount(auxSeedManifest) / 5)]
  ]);
  return featureMap;
}

function conditionFeatureNameToBase(name) {
  const raw = String(name || "");
  if (raw.startsWith("cond.")) return raw.slice("cond.".length);
  return raw;
}

export function buildSynthesisDenoiserConditionVector({
  featureMap,
  conditionFeatureIds = SYNTHESIS_DENOISER_CONDITION_FEATURE_IDS
} = {}) {
  if (!(featureMap instanceof Map)) {
    throw new Error("buildSynthesisDenoiserConditionVector: featureMap (Map) required");
  }
  return safeArray(conditionFeatureIds).map((id) => {
    const baseId = conditionFeatureNameToBase(id);
    return clamp01(toFinite(featureMap.get(baseId), 0));
  });
}

function validateDenoiserHead(head, featureIds) {
  if (!isObj(head)) {
    throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: head object required");
  }

  const outputDim = safeArray(featureIds).length;
  const inputDim = Math.max(1, Math.floor(toFinite(head.inputDim, 0)));
  const denoiserKind = String(head?.denoiserKind || (Array.isArray(head?.layers) ? "mlp_v0" : "linear"));

  const weights = safeArray(head.weights).map((row) => (Array.isArray(row) ? row.map(Number) : []));
  const bias = safeArray(head.bias).length === outputDim
    ? head.bias.map((v) => toFinite(v, 0))
    : Array.from({ length: outputDim }, () => 0);

  let layers = null;
  if (denoiserKind === "linear") {
    if (weights.length !== outputDim) {
      throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: weights length mismatch");
    }
    for (const row of weights) {
      if (row.length !== inputDim) {
        throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: weight row dimension mismatch");
      }
      for (const v of row) {
        if (!Number.isFinite(v)) {
          throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: non-finite weight");
        }
      }
    }
  } else if (denoiserKind === "mlp_v0") {
    const rawLayers = safeArray(head.layers);
    if (rawLayers.length < 2) {
      throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: mlp_v0 requires >=2 layers");
    }
    layers = rawLayers.map((layer, idx) => {
      const w = safeArray(layer?.weight).map((row) => (Array.isArray(row) ? row.map(Number) : []));
      const b = safeArray(layer?.bias).map((v) => toFinite(v, 0));
      if (!w.length || w.length !== b.length) {
        throw new Error(`SynthesisMixerModel.diffusionHeads.denoiserX0: layers[${idx}] weight/bias mismatch`);
      }
      const inDim = w[0].length;
      for (const row of w) {
        if (row.length !== inDim) {
          throw new Error(`SynthesisMixerModel.diffusionHeads.denoiserX0: layers[${idx}] row dimension mismatch`);
        }
        for (const v of row) {
          if (!Number.isFinite(v)) {
            throw new Error(`SynthesisMixerModel.diffusionHeads.denoiserX0: layers[${idx}] non-finite weight`);
          }
        }
      }
      return { weight: w, bias: b, inDim, outDim: b.length };
    });
    if (layers[0].inDim !== inputDim) {
      throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: mlp input dim mismatch");
    }
    if (layers[layers.length - 1].outDim !== outputDim) {
      throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: mlp output dim mismatch");
    }
  } else {
    throw new Error(`SynthesisMixerModel.diffusionHeads.denoiserX0: unsupported denoiserKind '${denoiserKind}'`);
  }

  for (const v of bias) {
    if (!Number.isFinite(v)) {
      throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: non-finite bias");
    }
  }

  const inputSchema = isObj(head.inputSchema) ? head.inputSchema : {};
  const conditionFeatureIdsRaw = safeArray(inputSchema.conditionFeatureIds).map(String);
  const conditionFeatureIds = conditionFeatureIdsRaw.length
    ? conditionFeatureIdsRaw
    : SYNTHESIS_DENOISER_CONDITION_FEATURE_IDS.slice();
  const targetFeatureIds = safeArray(inputSchema.targetFeatureIds).map(String);

  if (targetFeatureIds.length) {
    if (targetFeatureIds.length !== outputDim) {
      throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: targetFeatureIds length mismatch");
    }
    for (let i = 0; i < targetFeatureIds.length; i++) {
      if (targetFeatureIds[i] !== featureIds[i]) {
        throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: targetFeatureIds must match featureIds order");
      }
    }
  }

  const expectedInputDim = outputDim + 1 + conditionFeatureIds.length;
  if (inputDim !== expectedInputDim) {
    throw new Error(
      "SynthesisMixerModel.diffusionHeads.denoiserX0: inputDim must equal outputDim + 1 + conditionFeatureIds.length"
    );
  }

  const samplerCfg = isObj(head.sampler) ? head.sampler : {};
  const timesteps = safeArray(samplerCfg.timesteps)
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 1)
    .map((v) => Number(v.toFixed(6)));
  const samplerType = String(samplerCfg.type || DEFAULT_DIFFUSION_SAMPLER.type);
  if (!SUPPORTED_SAMPLER_TYPES.has(samplerType)) {
    throw new Error(`SynthesisMixerModel.diffusionHeads.denoiserX0: unsupported sampler.type '${samplerType}'`);
  }
  const sampler = {
    type: samplerType,
    timesteps: timesteps.length ? timesteps : DEFAULT_DIFFUSION_SAMPLER.timesteps.slice(),
    blend: clamp01(toFinite(samplerCfg.blend, DEFAULT_DIFFUSION_SAMPLER.blend)),
    initNoiseScale: Math.max(0, Math.min(1, toFinite(samplerCfg.initNoiseScale, DEFAULT_DIFFUSION_SAMPLER.initNoiseScale)))
  };

  const artifactContractSrc = isObj(head.artifactContract) ? head.artifactContract : null;
  if (!artifactContractSrc) {
    throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: artifactContract required");
  }
  const artifactSamplerType = String(artifactContractSrc.samplerType || "").trim();
  const artifactScheduleType = String(artifactContractSrc.scheduleType || "").trim();
  if (!artifactSamplerType) {
    throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: artifactContract.samplerType required");
  }
  if (!artifactScheduleType) {
    throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: artifactContract.scheduleType required");
  }
  if (!SUPPORTED_SCHEDULE_TYPES.has(artifactScheduleType)) {
    throw new Error(
      `SynthesisMixerModel.diffusionHeads.denoiserX0: unsupported artifactContract.scheduleType '${artifactScheduleType}'`
    );
  }
  if (artifactSamplerType !== sampler.type) {
    throw new Error(
      "SynthesisMixerModel.diffusionHeads.denoiserX0: sampler.type must match artifactContract.samplerType"
    );
  }

  const targetSchemaHash = normalizeHash(
    artifactContractSrc.targetSchemaHash,
    "SynthesisMixerModel.diffusionHeads.denoiserX0.targetSchemaHash"
  );
  const conditionSchemaHash = normalizeHash(
    artifactContractSrc.conditionSchemaHash,
    "SynthesisMixerModel.diffusionHeads.denoiserX0.conditionSchemaHash"
  );

  const expectedTargetSchemaHash = sha256HexJSON(featureIds);
  const expectedConditionSchemaHash = sha256HexJSON(SYNTHESIS_DENOISER_CONDITION_FEATURE_IDS);
  if (targetSchemaHash.hex !== expectedTargetSchemaHash) {
    throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: target schema hash mismatch");
  }
  if (conditionSchemaHash.hex !== expectedConditionSchemaHash) {
    throw new Error("SynthesisMixerModel.diffusionHeads.denoiserX0: condition schema hash mismatch");
  }

  const artifactModelHash = artifactContractSrc.modelHash != null
    ? normalizeHash(
      artifactContractSrc.modelHash,
      "SynthesisMixerModel.diffusionHeads.denoiserX0.modelHash"
    )
    : null;

  return {
    objective: String(head.objective || "predict_x0"),
    stage: String(head.stage || "synthesis"),
    denoiserKind,
    inputDim,
    outputDim,
    ...(denoiserKind === "linear" ? { weights, bias } : {}),
    ...(denoiserKind === "mlp_v0"
      ? {
        architecture: isObj(head.architecture) ? head.architecture : { kind: "mlp_v0", activation: "silu" },
        layers
      }
      : {}),
    inputSchema: {
      conditionFeatureIds,
      targetFeatureIds: targetFeatureIds.length ? targetFeatureIds : featureIds.slice()
    },
    artifactContract: {
      ...artifactContractSrc,
      samplerType: artifactSamplerType,
      scheduleType: artifactScheduleType,
      targetSchemaHash,
      conditionSchemaHash,
      modelHash: artifactModelHash
    },
    sampler
  };
}

function runLinearDenoiser({ head, x, timestep, conditionVec }) {
  const input = [...x, Number(timestep), ...conditionVec];
  if (input.length !== head.inputDim) {
    throw new Error(
      `SynthesisMixerModel.energySampler: inputDim mismatch (expected=${head.inputDim} actual=${input.length})`
    );
  }
  const out = [];
  for (let i = 0; i < head.outputDim; i++) {
    const value = dot(head.weights[i], input) + head.bias[i];
    out.push(clamp01(value));
  }
  return out;
}

function runNeuralDenoiser({ head, x, timestep, conditionVec }) {
  const input = [...x, Number(timestep), ...conditionVec];
  if (input.length !== head.inputDim) {
    throw new Error(
      `SynthesisMixerModel.energySampler: inputDim mismatch (expected=${head.inputDim} actual=${input.length})`
    );
  }
  let cur = input;
  for (let li = 0; li < head.layers.length; li++) {
    const layer = head.layers[li];
    const isLast = li === head.layers.length - 1;
    const next = new Array(layer.bias.length);
    for (let i = 0; i < layer.bias.length; i++) {
      const z = dot(layer.weight[i], cur) + layer.bias[i];
      next[i] = isLast ? clamp01(z) : silu(z);
    }
    cur = next;
  }
  return cur.map((v) => clamp01(v));
}

function runDenoiser({ head, x, timestep, conditionVec }) {
  if (head.denoiserKind === "mlp_v0") {
    return runNeuralDenoiser({ head, x, timestep, conditionVec });
  }
  return runLinearDenoiser({ head, x, timestep, conditionVec });
}

export function sampleSynthesisFeatureVector({
  head,
  featureVector,
  conditionVec,
  seedMaterial
} = {}) {
  if (!Array.isArray(featureVector) || featureVector.length !== head.outputDim) {
    throw new Error("SynthesisMixerModel.energySampler: feature vector length mismatch");
  }
  if (!Array.isArray(conditionVec) || conditionVec.length !== head.inputSchema.conditionFeatureIds.length) {
    throw new Error("SynthesisMixerModel.energySampler: condition vector length mismatch");
  }
  const rngSeed = parseInt(sha256HexJSON(seedMaterial).slice(0, 8), 16) >>> 0;
  const rng = createMulberry32(rngSeed);
  let x = featureVector.map((v) => clamp01(v + (((rng() * 2) - 1) * head.sampler.initNoiseScale)));
  const timesteps = head.sampler.timesteps.slice().sort((a, b) => b - a);
  for (const timestep of timesteps) {
    const pred = runDenoiser({ head, x, timestep, conditionVec });
    const blend = head.sampler.blend;
    x = x.map((value, idx) => clamp01((value * (1 - blend)) + (pred[idx] * blend)));
  }
  const sampledVector = x.map((v) => Number(v.toFixed(9)));
  const outputHash = {
    alg: "sha256",
    hex: sha256HexJSON({
      seed: rngSeed,
      timesteps,
      sampledVector
    })
  };
  return {
    vector: sampledVector,
    diffusionInference: {
      mode: head.denoiserKind === "mlp_v0" ? "neural_diffusion_sampler" : "linearized_diffusion_sampler",
      samplerType: head.sampler.type,
      scheduleType: String(head?.artifactContract?.scheduleType || "vp"),
      timesteps: timesteps.slice(),
      steps: timesteps.length,
      seed: rngSeed,
      outputHash,
      targetSchemaHash: head.artifactContract.targetSchemaHash,
      conditionSchemaHash: head.artifactContract.conditionSchemaHash,
      ...(head.artifactContract.modelHash ? { modelHash: head.artifactContract.modelHash } : {})
    }
  };
}

export function validateSynthesisMixerModel(model, { allowLinearizedDiffusion = false } = {}) {
  if (!isObj(model)) throw new Error("validateSynthesisMixerModel: model object required");
  const modelType = String(model.modelType || MODEL_TYPE_DIFFUSION);
  if (!SUPPORTED_SYNTHESIS_MODEL_TYPES.has(modelType)) {
    throw new Error(`validateSynthesisMixerModel: unsupported modelType '${modelType}'`);
  }
  if (modelType === MODEL_TYPE_DIFFUSION && !allowLinearizedDiffusion) {
    throw new Error(
      "validateSynthesisMixerModel: modelType 'synthesis-mixer-diffusion' requires Doppler stage providers; " +
      "local linearized fallback is disabled"
    );
  }
  const featureIds = Array.isArray(model.featureIds) && model.featureIds.length
    ? model.featureIds.map(String)
    : SYNTHESIS_FEATURE_IDS.slice();
  const weights = Array.isArray(model.weights) ? model.weights.map(Number) : [];
  if (weights.length !== featureIds.length) {
    throw new Error("validateSynthesisMixerModel: weights length must match featureIds");
  }
  for (const v of weights) {
    if (!Number.isFinite(v)) throw new Error("validateSynthesisMixerModel: non-finite weights");
  }

  const modelHash = model.modelHash != null
    ? normalizeHash(model.modelHash, "validateSynthesisMixerModel: modelHash")
    : null;
  const rawDiffusionHead = model?.diffusionHeads?.denoiserX0;
  const hasDiffusionHead = isObj(rawDiffusionHead);
  const diffusionHead = hasDiffusionHead ? validateDenoiserHead(rawDiffusionHead, featureIds) : null;

  if (modelType === MODEL_TYPE_DIFFUSION && !diffusionHead) {
    throw new Error(
      "validateSynthesisMixerModel: energy refinement model requires diffusionHeads.denoiserX0 in local linearized mode"
    );
  }
  if (modelType === MODEL_TYPE_DIFFUSION && diffusionHead) {
    if (!modelHash) {
      throw new Error("validateSynthesisMixerModel: energy refinement models require top-level modelHash");
    }
    if (
      diffusionHead.artifactContract.modelHash &&
      diffusionHead.artifactContract.modelHash.hex !== modelHash.hex
    ) {
      throw new Error("validateSynthesisMixerModel: energy refinement artifact modelHash must match top-level modelHash");
    }
    diffusionHead.artifactContract.modelHash = modelHash;
  }

  return {
    version: Number.isFinite(model.version) ? Number(model.version) : 1,
    modelType,
    modelId: String(
      model.modelId ||
      (
        modelType === MODEL_TYPE_LINEAR
          ? "dream-synthesis-mixer-linear-v0"
          : "dream-synthesis-mixer-diffusion-v0"
      )
    ),
    modelHash,
    featureIds,
    weights,
    bias: Number.isFinite(model.bias) ? Number(model.bias) : 0,
    minScore: Number.isFinite(model.minScore) ? Number(model.minScore) : 0.5,
    maxCandidates: Number.isFinite(model.maxCandidates) ? Math.max(1, Math.floor(model.maxCandidates)) : 8,
    diffusionHead
  };
}

function scoreProposal({ model, featureMap, seedMaterial = null }) {
  const baseVec = alignFeaturesByModelOrder({ model, featureMap });
  let scoreVec = baseVec;
  let diffusionInference = null;

  if (model.modelType === MODEL_TYPE_DIFFUSION) {
    const head = model.diffusionHead;
    if (!head) {
      throw new Error("SynthesisMixerModel.infer: energy refinement model missing validated denoiser head");
    }
    const conditionVec = buildSynthesisDenoiserConditionVector({
      featureMap,
      conditionFeatureIds: head.inputSchema.conditionFeatureIds
    });
    const effectiveSeedMaterial = seedMaterial || {
      stage: "synthesis",
      modelId: model.modelId,
      featureHash: sha256HexJSON(baseVec)
    };
    const sampled = sampleSynthesisFeatureVector({
      head,
      featureVector: baseVec,
      conditionVec,
      seedMaterial: effectiveSeedMaterial
    });
    const replay = sampleSynthesisFeatureVector({
      head,
      featureVector: baseVec,
      conditionVec,
      seedMaterial: effectiveSeedMaterial
    });
    if (sampled?.diffusionInference?.outputHash?.hex !== replay?.diffusionInference?.outputHash?.hex) {
      throw new Error("SynthesisMixerModel.infer: deterministic replay failed for synthesis energy refinement sampler");
    }
    scoreVec = sampled.vector;
    diffusionInference = sampled.diffusionInference;
  }

  const logit = dot(model.weights, scoreVec) + model.bias;
  const score = sigmoid(logit);
  return {
    score,
    ...(diffusionInference ? { diffusionInference } : {})
  };
}

function seedManifest({ componentRegistry, seed }) {
  return componentRegistry?.getManifest?.(seed.componentId, seed.version) || null;
}

function proposalFromManifest({
  manifest,
  operator,
  seed,
  auxSeed = null,
  score,
  featureMap,
  diffusionInference = null
} = {}) {
  const candidateId = `${String(manifest.componentId)}@${String(manifest.version)}`;
  const lineage = {
    operator,
    seedCandidateIds: auxSeed
      ? [String(seed.candidateId), String(auxSeed.candidateId)]
      : [String(seed.candidateId)]
  };
  const proposalHash = {
    alg: "sha256",
    hex: sha256HexJSON({
      candidateId,
      operator,
      lineage,
      featureVector: Array.from(featureMap.entries()),
      diffusionOutputHash: diffusionInference?.outputHash?.hex || null
    })
  };
  return {
    candidateId,
    componentId: String(manifest.componentId),
    version: String(manifest.version),
    score: Number(score.toFixed(9)),
    manifest,
    lineage,
    ...(diffusionInference ? { diffusionInference } : {}),
    provenance: {
      manifestHash: { alg: "sha256", hex: sha256HexJSON(manifest) },
      bundleHash: manifest?.bundle?.bundleHash || null,
      proposalHash
    }
  };
}

export function proposalFromScoredSynthesisRow({ row, score, diffusionInference = null } = {}) {
  if (!isObj(row)) throw new Error("proposalFromScoredSynthesisRow: row object required");
  if (!(row.featureMap instanceof Map)) {
    throw new Error("proposalFromScoredSynthesisRow: row.featureMap (Map) required");
  }
  return proposalFromManifest({
    manifest: row.manifest,
    operator: row.operator,
    seed: row.seed,
    auxSeed: row.auxSeed || null,
    score,
    featureMap: row.featureMap,
    diffusionInference
  });
}

export function buildSeededSynthesisProposalRows({
  seeds,
  intentControls,
  policy,
  envCaps,
  componentRegistry,
  model,
  maxSeedsForMerge = 4,
  salt = ""
} = {}) {
  const out = [];
  const seedRows = safeArray(seeds).map((seed, i) => ({ seed, rank: i + 1 })).filter((x) => !!x.seed);
  if (!seedRows.length) return out;

  for (const row of seedRows) {
    const base = seedManifest({ componentRegistry, seed: row.seed });
    if (!base) continue;

    const mutateFeatureMap = buildSynthesisFeatureVector({
      operator: "seed_mutate",
      seed: row.seed,
      intentControls,
      policy,
      envCaps,
      seedRank: row.rank,
      seedCount: seedRows.length,
      seedManifest: base
    });
    const mutateSeedMaterial = {
        stage: "synthesis",
        operator: "seed_mutate",
        modelId: model?.modelId || null,
        seedCandidateIds: [String(row.seed?.candidateId || "")],
        salt: String(salt || "")
      };
    const mutateManifest = buildMutateManifest({
      baseManifest: base,
      seed: row.seed,
      intentControls,
      operator: "seed_mutate",
      salt
    });
    out.push({
      operator: "seed_mutate",
      manifest: mutateManifest,
      seed: row.seed,
      featureMap: mutateFeatureMap,
      seedMaterial: mutateSeedMaterial
    });

    const specializeFeatureMap = buildSynthesisFeatureVector({
      operator: "seed_specialize",
      seed: row.seed,
      intentControls,
      policy,
      envCaps,
      seedRank: row.rank,
      seedCount: seedRows.length,
      seedManifest: base
    });
    const specializeSeedMaterial = {
        stage: "synthesis",
        operator: "seed_specialize",
        modelId: model?.modelId || null,
        seedCandidateIds: [String(row.seed?.candidateId || "")],
        salt: String(salt || "")
      };
    const specializeManifest = buildSpecializeManifest({
      baseManifest: base,
      seed: row.seed,
      intentControls,
      policy,
      envCaps,
      salt
    });
    out.push({
      operator: "seed_specialize",
      manifest: specializeManifest,
      seed: row.seed,
      featureMap: specializeFeatureMap,
      seedMaterial: specializeSeedMaterial
    });
  }

  const mergeSeeds = seedRows.slice(0, Math.max(2, Math.min(seedRows.length, maxSeedsForMerge)));
  for (let i = 0; i < mergeSeeds.length; i++) {
    for (let j = i + 1; j < mergeSeeds.length; j++) {
      const left = mergeSeeds[i];
      const right = mergeSeeds[j];
      const leftManifest = seedManifest({ componentRegistry, seed: left.seed });
      const rightManifest = seedManifest({ componentRegistry, seed: right.seed });
      if (!leftManifest || !rightManifest) continue;

      const featureMap = buildSynthesisFeatureVector({
        operator: "seed_merge",
        seed: left.seed,
        auxSeed: right.seed,
        intentControls,
        policy,
        envCaps,
        seedRank: Math.min(left.rank, right.rank),
        seedCount: seedRows.length,
        seedManifest: leftManifest,
        auxSeedManifest: rightManifest
      });
      const mergeSeedMaterial = {
          stage: "synthesis",
          operator: "seed_merge",
          modelId: model?.modelId || null,
          seedCandidateIds: [String(left.seed?.candidateId || ""), String(right.seed?.candidateId || "")],
          salt: String(salt || "")
        };
      const mergeManifest = buildMergeManifest({
        leftManifest,
        rightManifest,
        leftSeed: left.seed,
        rightSeed: right.seed,
        intentControls,
        salt
      });
      out.push({
        operator: "seed_merge",
        manifest: mergeManifest,
        seed: left.seed,
        auxSeed: right.seed,
        featureMap,
        seedMaterial: mergeSeedMaterial
      });
    }
  }

  out.sort((a, b) => {
    const aId = `${String(a?.manifest?.componentId || "")}@${String(a?.manifest?.version || "")}`;
    const bId = `${String(b?.manifest?.componentId || "")}@${String(b?.manifest?.version || "")}`;
    return aId.localeCompare(bId);
  });
  return out;
}

export function buildSeededSynthesisProposals({
  seeds,
  intentControls,
  policy,
  envCaps,
  componentRegistry,
  model,
  maxSeedsForMerge = 4,
  salt = ""
} = {}) {
  const rows = buildSeededSynthesisProposalRows({
    seeds,
    intentControls,
    policy,
    envCaps,
    componentRegistry,
    model,
    maxSeedsForMerge,
    salt
  });
  const out = rows.map((row) => {
    const scored = scoreProposal({
      model,
      featureMap: row.featureMap,
      seedMaterial: row.seedMaterial
    });
    return proposalFromScoredSynthesisRow({
      row,
      score: scored.score,
      diffusionInference: scored.diffusionInference || null
    });
  });

  out.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
  return out;
}

export function createSynthesisProvider({
  model,
  componentRegistry,
  maxCandidates = null,
  allowLinearizedDiffusion = false
} = {}) {
  const validated = validateSynthesisMixerModel(model, { allowLinearizedDiffusion });
  if (!componentRegistry || typeof componentRegistry.getManifest !== "function") {
    throw new Error("createSynthesisProvider: componentRegistry.getManifest required");
  }

  const cap = Number.isFinite(maxCandidates)
    ? Math.max(1, Math.floor(maxCandidates))
    : validated.maxCandidates;

  return {
    async synthesize({
      selectionPriors,
      taskContract,
      intentControls,
      policy,
      envCaps,
      seeds,
      seedSetHash,
      seedPolicyHash
    } = {}) {
      const resolvedControls = taskContract
        ? intentControlsFromTaskContract(taskContract)
        : (intentControls || null);
      const proposals = buildSeededSynthesisProposals({
        seeds,
        intentControls: resolvedControls,
        policy,
        envCaps,
        componentRegistry,
        model: validated,
        salt: sha256HexJSON({
          priorsId: selectionPriors?.priorsId || null,
          seedSetHash: seedSetHash?.hex || null,
          seedPolicyHash: seedPolicyHash?.hex || null
        })
      });

      const selected = [];
      for (const p of proposals) {
        if (selected.length >= cap) break;
        if (p.score < validated.minScore) continue;
        selected.push(p);
      }

      return {
        schemaVersion: 1,
        candidates: selected,
        provenance: {
          mixerModelId: validated.modelId,
          ...(validated.modelHash ? { mixerModelHash: validated.modelHash } : {}),
          mixerConfigHash: {
            alg: "sha256",
            hex: sha256HexJSON({
              featureIds: validated.featureIds,
              minScore: validated.minScore,
              maxCandidates: cap
            })
          }
        }
      };
    }
  };
}
