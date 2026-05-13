import { sha256HexJSON, sha256HexString } from "../util/hash.js";
import { buildHashedTextFeatures, validateTextFeatureSpec } from "../models/text-features.js";
import { predictCategorical, predictLinear } from "../models/linear.js";
import { isObj, toFinite, clamp01 } from "../util/helpers.js";

const INTERACTION_LEVELS = Object.freeze(["low", "medium", "high"]);
const LAYOUT_BIASES = Object.freeze(["focus", "balanced", "pipeline"]);
const TONES = Object.freeze(["neutral", "assistive", "expressive"]);
const RISK_LEVELS = Object.freeze(["relaxed", "balanced", "strict"]);
const MODEL_TYPE_LINEAR = "intent-controls-linear";
const MODEL_TYPE_DIFFUSION = "intent-controls-diffusion";
const IPH_DIFFUSION_TARGET_FEATURE_IDS = Object.freeze([
  "control_density",
  "control_latency_norm",
  "control_layout_focus",
  "control_layout_balanced",
  "control_layout_pipeline",
  "control_tone_neutral",
  "control_tone_assistive",
  "control_tone_expressive",
  "control_interaction_low",
  "control_interaction_medium",
  "control_interaction_high",
  "control_risk_relaxed",
  "control_risk_balanced",
  "control_risk_strict",
  "posterior_atom_count_norm",
  "posterior_capability_req_count_norm",
  "posterior_uncertainty_entropy_norm"
]);
const IPH_DENOISER_CONDITION_FEATURE_IDS = Object.freeze([
  "cond.intent_char_len_norm",
  "cond.has_context_text",
  "cond.policy_network_deny",
  "cond.policy_network_allowlist",
  "cond.policy_network_allow",
  "cond.policy_execution_browser",
  "cond.policy_execution_hybrid",
  "cond.env_supported_effect_count_norm",
  "cond.posterior_atom_count_norm",
  "cond.posterior_capability_req_count_norm",
  "cond.posterior_uncertainty_entropy_norm"
]);
const DEFAULT_DIFFUSION_SAMPLER = Object.freeze({
  type: "iterative_linear_x0",
  timesteps: [0.85, 0.6, 0.35, 0.15],
  blend: 0.65,
  initNoiseScale: 0.12
});
const SUPPORTED_INTENT_CONTROLS_MODEL_TYPES = new Set([
  MODEL_TYPE_LINEAR,
  MODEL_TYPE_DIFFUSION
]);

function normalizeHash(value, label) {
  if (typeof value === "string" && value) {
    return { alg: "sha256", hex: String(value) };
  }
  if (isObj(value) && typeof value.hex === "string" && value.hex) {
    return { alg: "sha256", hex: String(value.hex) };
  }
  throw new Error(`${label}: expected sha256 hash string/object`);
}

function safeArray(x) {
  return Array.isArray(x) ? x : [];
}

function oneHotArgmax(values) {
  let bestIdx = 0;
  let bestVal = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i++) {
    const n = Number(values[i]);
    if (n > bestVal) {
      bestVal = n;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function dot(weights, features) {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += Number(weights[i] || 0) * Number(features[i] || 0);
  return sum;
}

function silu(x) {
  if (x >= 30) return x;
  if (x <= -30) return 0;
  const sig = 1 / (1 + Math.exp(-x));
  return x * sig;
}

function createMulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function validateScalarHead(head, dim, fieldName) {
  if (!isObj(head)) throw new Error(`IntentControlsModel.${fieldName}: head object required`);
  const weights = Array.isArray(head.weights) ? head.weights.map(Number) : null;
  if (!weights || weights.length !== dim) {
    throw new Error(`IntentControlsModel.${fieldName}: weights length mismatch`);
  }
  return {
    kind: "scalar",
    min: Number.isFinite(head.min) ? Number(head.min) : null,
    max: Number.isFinite(head.max) ? Number(head.max) : null,
    round: Number.isFinite(head.round) ? Math.max(0, Math.floor(Number(head.round))) : null,
    weights,
    bias: toFinite(head.bias, 0)
  };
}

function validateCategoricalHead(head, dim, fieldName, defaultClasses) {
  if (!isObj(head)) throw new Error(`IntentControlsModel.${fieldName}: head object required`);
  const classes = Array.isArray(head.classes) && head.classes.length
    ? head.classes.map(String)
    : defaultClasses.slice();
  const weights = Array.isArray(head.weights)
    ? head.weights.map((row) => Array.isArray(row) ? row.map(Number) : [])
    : null;
  if (!weights || weights.length !== classes.length) {
    throw new Error(`IntentControlsModel.${fieldName}: classes/weights length mismatch`);
  }
  for (const row of weights) {
    if (row.length !== dim) throw new Error(`IntentControlsModel.${fieldName}: row dimension mismatch`);
  }
  const bias = Array.isArray(head.bias) && head.bias.length === classes.length
    ? head.bias.map((v) => toFinite(v, 0))
    : classes.map(() => 0);
  return {
    kind: "categorical",
    classes,
    weights,
    bias
  };
}

function validateDiffusionHead(head) {
  if (!isObj(head)) {
    throw new Error("IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: head object required");
  }
  const inputDim = Math.max(1, Math.floor(toFinite(head.inputDim, 0)));
  const outputDim = Math.max(1, Math.floor(toFinite(head.outputDim, 0)));
  const denoiserKind = String(head?.denoiserKind || (Array.isArray(head?.layers) ? "mlp_v0" : "linear"));
  const weights = safeArray(head.weights).map((row) => (Array.isArray(row) ? row.map(Number) : []));
  const bias = safeArray(head.bias).length === outputDim
    ? head.bias.map((v) => toFinite(v, 0))
    : Array.from({ length: outputDim }, () => 0);
  let layers = null;
  if (denoiserKind === "linear") {
    if (weights.length !== outputDim) {
      throw new Error("IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: weights length mismatch");
    }
    for (const row of weights) {
      if (row.length !== inputDim) {
        throw new Error("IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: weight row dimension mismatch");
      }
    }
  } else if (denoiserKind === "mlp_v0") {
    const rawLayers = safeArray(head.layers);
    if (rawLayers.length < 2) {
      throw new Error("IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: mlp_v0 requires >=2 layers");
    }
    layers = rawLayers.map((layer, idx) => {
      const w = safeArray(layer?.weight).map((row) => (Array.isArray(row) ? row.map(Number) : []));
      const b = safeArray(layer?.bias).map((v) => toFinite(v, 0));
      if (!w.length || w.length !== b.length) {
        throw new Error(
          `IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: layers[${idx}] weight/bias mismatch`
        );
      }
      const inDim = w[0].length;
      for (const row of w) {
        if (row.length !== inDim) {
          throw new Error(
            `IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: layers[${idx}] row dimension mismatch`
          );
        }
      }
      return { weight: w, bias: b, inDim, outDim: b.length };
    });
    if (layers[0].inDim !== inputDim) {
      throw new Error(
        "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: mlp input dim mismatch"
      );
    }
    if (layers[layers.length - 1].outDim !== outputDim) {
      throw new Error(
        "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: mlp output dim mismatch"
      );
    }
  } else {
    throw new Error(
      `IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: unsupported denoiserKind '${denoiserKind}'`
    );
  }
  const inputSchema = isObj(head.inputSchema) ? head.inputSchema : {};
  const conditionFeatureIdsRaw = safeArray(inputSchema.conditionFeatureIds).map(String);
  const conditionFeatureIds = conditionFeatureIdsRaw.length
    ? conditionFeatureIdsRaw
    : IPH_DENOISER_CONDITION_FEATURE_IDS.slice();
  const targetFeatureIds = safeArray(inputSchema.targetFeatureIds).map(String);
  if (targetFeatureIds.length && targetFeatureIds.length !== outputDim) {
    throw new Error("IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: targetFeatureIds length mismatch");
  }
  const expectedInputDim = outputDim + 1 + conditionFeatureIds.length;
  if (inputDim !== expectedInputDim) {
    throw new Error(
      "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: inputDim must equal outputDim + 1 + conditionFeatureIds.length"
    );
  }
  const samplerCfg = isObj(head.sampler) ? head.sampler : {};
  const timesteps = safeArray(samplerCfg.timesteps)
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 1)
    .map((v) => Number(v.toFixed(6)));
  const sampler = {
    type: String(samplerCfg.type || DEFAULT_DIFFUSION_SAMPLER.type),
    timesteps: timesteps.length ? timesteps : DEFAULT_DIFFUSION_SAMPLER.timesteps.slice(),
    blend: clamp01(toFinite(samplerCfg.blend, DEFAULT_DIFFUSION_SAMPLER.blend)),
    initNoiseScale: Math.max(0, Math.min(1, toFinite(samplerCfg.initNoiseScale, DEFAULT_DIFFUSION_SAMPLER.initNoiseScale)))
  };
  const artifactContractSrc = isObj(head.artifactContract) ? head.artifactContract : null;
  if (!artifactContractSrc) {
    throw new Error(
      "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: artifactContract required"
    );
  }
  const artifactSamplerType = String(artifactContractSrc.samplerType || "").trim();
  const artifactScheduleType = String(artifactContractSrc.scheduleType || "").trim();
  if (!artifactSamplerType) {
    throw new Error(
      "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: artifactContract.samplerType required"
    );
  }
  if (!artifactScheduleType) {
    throw new Error(
      "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: artifactContract.scheduleType required"
    );
  }
  if (artifactSamplerType !== sampler.type) {
    throw new Error(
      "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: sampler.type must match artifactContract.samplerType"
    );
  }
  const targetSchemaHash = normalizeHash(
    artifactContractSrc.targetSchemaHash,
    "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0.targetSchemaHash"
  );
  const conditionSchemaHash = normalizeHash(
    artifactContractSrc.conditionSchemaHash,
    "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0.conditionSchemaHash"
  );
  const expectedTargetSchemaHash = sha256HexJSON(IPH_DIFFUSION_TARGET_FEATURE_IDS);
  const expectedConditionSchemaHash = sha256HexJSON(IPH_DENOISER_CONDITION_FEATURE_IDS);
  if (targetSchemaHash.hex !== expectedTargetSchemaHash) {
    throw new Error(
      "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: target schema hash mismatch"
    );
  }
  if (conditionSchemaHash.hex !== expectedConditionSchemaHash) {
    throw new Error(
      "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0: condition schema hash mismatch"
    );
  }
  const artifactModelHash = artifactContractSrc.modelHash != null
    ? normalizeHash(
      artifactContractSrc.modelHash,
      "IntentControlsModel.diffusionHeads.intentPosteriorDenoiserX0.modelHash"
    )
    : null;
  return {
    objective: String(head.objective || "predict_x0"),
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
      targetFeatureIds: targetFeatureIds.length ? targetFeatureIds : IPH_DIFFUSION_TARGET_FEATURE_IDS.slice()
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

function capabilityRequirementFromText(text) {
  const t = String(text || "").toLowerCase();
  const out = [];
  const push = (effectType, required, weight) => {
    out.push({ effectType, required: !!required, weight: clamp01(weight) });
  };
  if (/\b(fetch|web|online|rss|news|api|sync)\b/.test(t)) push("Net.Fetch", true, 0.95);
  if (/\b(save|store|persist|remember|cache|write)\b/.test(t)) push("Store.Write", true, 0.9);
  if (/\b(read|load|import|history|open)\b/.test(t)) push("Store.Read", true, 0.75);
  if (/\b(rank|score|analy[sz]e|summari[sz]e|compute|classify|extract)\b/.test(t)) push("Compute.Run", true, 0.9);
  if (/\b(share|send|export|handoff|publish)\b/.test(t)) push("Share.Handoff", true, 0.85);
  if (/\b(alert|notify|remind)\b/.test(t)) push("Notify", true, 0.8);
  if (/\b(chart|table|dashboard|view|ui|layout)\b/.test(t)) push("UI.Patch", false, 0.55);
  out.sort((a, b) => a.effectType.localeCompare(b.effectType));
  return out;
}

function uncertaintyNormFromControls(controls) {
  const density = clamp01(controls?.density);
  const interaction = interactionLevelToNumber(controls?.interactionLevel);
  const risk = riskStrictnessToNumber(controls?.riskStrictness);
  const centerDistance = Math.abs(density - 0.5) + Math.abs(interaction - 0.5) + Math.abs(risk - 0.5);
  const confidence = clamp01(centerDistance / 1.5);
  return Number((1 - confidence).toFixed(6));
}

function controlsToDiffusionTargetSeed({ controls, text }) {
  const capReqCountNorm = clamp01(capabilityRequirementFromText(text).length / 10);
  return [
    clamp01(controls.density),
    clamp01((toFinite(controls.latencyBudgetMs, 1200) - 250) / 2750),
    ...(LAYOUT_BIASES.map((label) => (String(controls.layoutBias || "") === label ? 1 : 0))),
    ...(TONES.map((label) => (String(controls.tone || "") === label ? 1 : 0))),
    ...(INTERACTION_LEVELS.map((label) => (String(controls.interactionLevel || "") === label ? 1 : 0))),
    ...(RISK_LEVELS.map((label) => (String(controls.riskStrictness || "") === label ? 1 : 0))),
    clamp01((2 + clamp01(controls.density) * 3 + interactionLevelToNumber(controls.interactionLevel) * 3) / 12),
    capReqCountNorm,
    uncertaintyNormFromControls(controls)
  ].map((v) => Number(v.toFixed(9)));
}

function conditionVectorFromContext({
  text,
  envContext = null,
  policyContext = null,
  bootstrapTarget = null
} = {}) {
  const policyModes = isObj(policyContext?.modes) ? policyContext.modes : {};
  const networkMode = String(policyModes.network || "").toLowerCase();
  const executionMode = String(policyModes.execution || "").toLowerCase();
  const supportedEffectCountNorm = clamp01(safeArray(envContext?.supportedEffectTypes).length / 16);
  const atomCountNorm = clamp01(bootstrapTarget?.[14] ?? 0);
  const capReqCountNorm = clamp01(bootstrapTarget?.[15] ?? 0);
  const uncertaintyNorm = clamp01(bootstrapTarget?.[16] ?? 0);

  return [
    clamp01(String(text || "").length / 280),
    0,
    networkMode === "deny" ? 1 : 0,
    networkMode === "allowlist" ? 1 : 0,
    networkMode === "allow" ? 1 : 0,
    executionMode === "browser" ? 1 : 0,
    executionMode === "hybrid" ? 1 : 0,
    supportedEffectCountNorm,
    atomCountNorm,
    capReqCountNorm,
    uncertaintyNorm
  ].map((v) => Number(v.toFixed(9)));
}

function runLinearDenoiser({ head, x, timestep, conditionVec }) {
  const input = [...x, Number(timestep), ...conditionVec];
  if (input.length !== head.inputDim) {
    throw new Error(
      `IntentControlsModel.energySampler: inputDim mismatch (expected=${head.inputDim} actual=${input.length})`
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
      `IntentControlsModel.energySampler: inputDim mismatch (expected=${head.inputDim} actual=${input.length})`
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

function decodeControlsFromDiffusionVector(vec) {
  const v = safeArray(vec).map((x) => clamp01(x));
  const layoutIdx = oneHotArgmax(v.slice(2, 5));
  const toneIdx = oneHotArgmax(v.slice(5, 8));
  const interactionIdx = oneHotArgmax(v.slice(8, 11));
  const riskIdx = oneHotArgmax(v.slice(11, 14));
  return {
    density: Number(v[0].toFixed(4)),
    layoutBias: LAYOUT_BIASES[Math.max(0, Math.min(layoutIdx, LAYOUT_BIASES.length - 1))],
    tone: TONES[Math.max(0, Math.min(toneIdx, TONES.length - 1))],
    interactionLevel: INTERACTION_LEVELS[Math.max(0, Math.min(interactionIdx, INTERACTION_LEVELS.length - 1))],
    latencyBudgetMs: Math.round(250 + (v[1] * 2750)),
    riskStrictness: RISK_LEVELS[Math.max(0, Math.min(riskIdx, RISK_LEVELS.length - 1))]
  };
}

function atomsFromControls(controls) {
  const latencyNorm = clamp01((toFinite(controls?.latencyBudgetMs, 1200) - 250) / 2750);
  return [
    { atomId: "ui.dense", probability: clamp01(controls?.density) },
    { atomId: "interaction.high", probability: interactionLevelToNumber(controls?.interactionLevel) },
    { atomId: "risk.strict", probability: riskStrictnessToNumber(controls?.riskStrictness) },
    { atomId: "latency.fast", probability: clamp01(1 - latencyNorm) },
    { atomId: `layout.${String(controls?.layoutBias || "balanced")}`, probability: 0.9 },
    { atomId: `tone.${String(controls?.tone || "neutral")}`, probability: 0.9 }
  ];
}

function hashIphOutput({ controls, atoms, capabilityRequirements, uncertainty }) {
  const canonicalControls = {
    density: clamp01(controls?.density),
    layoutBias: String(controls?.layoutBias || "balanced"),
    tone: String(controls?.tone || "neutral"),
    interactionLevel: String(controls?.interactionLevel || "medium"),
    latencyBudgetMs: Math.max(100, Math.min(30000, Math.floor(Number(controls?.latencyBudgetMs) || 1200))),
    riskStrictness: String(controls?.riskStrictness || "balanced")
  };
  const canonicalAtoms = safeArray(atoms)
    .map((atom) => ({
      atomId: String(atom?.atomId || "").trim(),
      probability: clamp01(atom?.probability)
    }))
    .filter((atom) => atom.atomId.length > 0)
    .sort((a, b) => (b.probability - a.probability) || a.atomId.localeCompare(b.atomId));
  const canonicalCapabilityRequirements = (() => {
    const rows = [];
    const seen = new Set();
    for (const row of safeArray(capabilityRequirements)) {
      const effectType = String(row?.effectType || "").trim();
      if (!effectType || seen.has(effectType)) continue;
      seen.add(effectType);
      rows.push({
        effectType,
        required: !!row?.required,
        weight: clamp01(row?.weight)
      });
    }
    rows.sort((a, b) => a.effectType.localeCompare(b.effectType));
    return rows;
  })();
  const canonicalUncertainty = {
    intent: clamp01(uncertainty?.intent),
    capability: clamp01(uncertainty?.capability),
    overall: clamp01(uncertainty?.overall)
  };
  return {
    alg: "sha256",
    hex: sha256HexJSON({
      controls: canonicalControls,
      atoms: canonicalAtoms,
      capabilityRequirements: canonicalCapabilityRequirements,
      uncertainty: canonicalUncertainty
    })
  };
}

function inferControlsFromLinearHeads(outputs, features) {
  return {
    density: inferScalar(outputs.density, features),
    layoutBias: inferCategorical(outputs.layoutBias, features),
    tone: inferCategorical(outputs.tone, features),
    interactionLevel: inferCategorical(outputs.interactionLevel, features),
    latencyBudgetMs: Math.round(inferScalar(outputs.latencyBudgetMs, features)),
    riskStrictness: inferCategorical(outputs.riskStrictness, features)
  };
}

function sampleDiffusionControls({
  head,
  text,
  envContext = null,
  policyContext = null,
  bootstrapControls = null,
  samplingSeed = null
} = {}) {
  const seedMaterial = Number.isFinite(samplingSeed)
    ? { samplingSeed: Math.floor(Number(samplingSeed)) }
    : {
      text: String(text || ""),
      policy: {
        network: String(policyContext?.modes?.network || ""),
        execution: String(policyContext?.modes?.execution || "")
      },
      envSupportedEffectTypes: safeArray(envContext?.supportedEffectTypes).map(String).sort()
    };
  const rngSeed = parseInt(sha256HexJSON(seedMaterial).slice(0, 8), 16) >>> 0;
  const rng = createMulberry32(rngSeed);
  const bootstrapTarget = controlsToDiffusionTargetSeed({
    controls: bootstrapControls || {
      density: 0.5,
      layoutBias: "balanced",
      tone: "neutral",
      interactionLevel: "medium",
      latencyBudgetMs: 1200,
      riskStrictness: "balanced"
    },
    text
  });
  const conditionVec = conditionVectorFromContext({
    text,
    envContext,
    policyContext,
    bootstrapTarget
  });
  if (conditionVec.length !== head.inputSchema.conditionFeatureIds.length) {
    throw new Error(
      "IntentControlsModel.energySampler: condition vector length incompatible with trained schema"
    );
  }

  let x = bootstrapTarget.map((v) => clamp01(v + (((rng() * 2) - 1) * head.sampler.initNoiseScale)));
  const timesteps = head.sampler.timesteps.slice().sort((a, b) => b - a);
  for (const timestep of timesteps) {
    const pred = runDenoiser({
      head,
      x,
      timestep,
      conditionVec
    });
    const blend = head.sampler.blend;
    x = x.map((value, idx) => clamp01((value * (1 - blend)) + (pred[idx] * blend)));
  }

  const controls = decodeControlsFromDiffusionVector(x);
  const uncertaintyNorm = clamp01(x[16] ?? uncertaintyNormFromControls(controls));
  const atoms = atomsFromControls(controls);
  const capabilityRequirements = capabilityRequirementFromText(text);
  const uncertainty = {
    intent: uncertaintyNorm,
    capability: uncertaintyNorm,
    overall: uncertaintyNorm
  };
  const outputHash = hashIphOutput({
    controls,
    atoms,
    capabilityRequirements,
    uncertainty
  });
  return {
    controls,
    atoms,
    capabilityRequirements,
    uncertainty,
    diffusionInference: {
      mode: head.denoiserKind === "mlp_v0" ? "neural_diffusion_sampler" : "linearized_diffusion_sampler",
      samplerType: head.sampler.type,
      timesteps: timesteps.slice(),
      steps: timesteps.length,
      scheduleType: String(head?.artifactContract?.scheduleType || "vp"),
      seed: rngSeed,
      outputHash
    }
  };
}

export function validateIntentControlsModel(
  model,
  { allowLinearizedDiffusion = false, allowEmergencyLinearFallback = false } = {}
) {
  if (!isObj(model)) throw new Error("validateIntentControlsModel: model object required");
  const modelType = String(model.modelType || MODEL_TYPE_DIFFUSION);
  if (!SUPPORTED_INTENT_CONTROLS_MODEL_TYPES.has(modelType)) {
    throw new Error(`validateIntentControlsModel: unsupported modelType '${modelType}'`);
  }
  if (modelType === MODEL_TYPE_DIFFUSION && !allowLinearizedDiffusion) {
    throw new Error(
      "validateIntentControlsModel: modelType 'intent-controls-diffusion' requires Doppler stage providers; " +
      "local linearized fallback is disabled"
    );
  }

  const featureSpec = validateTextFeatureSpec(model.featureSpec);
  const dim = featureSpec.dim;
  const outputs = isObj(model.outputs) ? model.outputs : {};
  const rawDiffusionHead = model?.diffusionHeads?.intentPosteriorDenoiserX0;
  const hasDiffusionHead = isObj(rawDiffusionHead);
  const diffusionHead = hasDiffusionHead ? validateDiffusionHead(rawDiffusionHead) : null;
  if (
    modelType === MODEL_TYPE_DIFFUSION &&
    allowLinearizedDiffusion &&
    !diffusionHead &&
    !allowEmergencyLinearFallback
  ) {
    throw new Error(
      "validateIntentControlsModel: energy refinement model missing diffusionHeads.intentPosteriorDenoiserX0; " +
      "enable explicit emergency fallback to use linear heads"
    );
  }
  if (modelType === MODEL_TYPE_DIFFUSION && diffusionHead) {
    const modelHash = normalizeHash(
      model.modelHash,
      "validateIntentControlsModel: energy refinement models require top-level modelHash"
    );
    if (
      diffusionHead.artifactContract.modelHash &&
      diffusionHead.artifactContract.modelHash.hex !== modelHash.hex
    ) {
      throw new Error("validateIntentControlsModel: energy refinement artifact modelHash must match top-level modelHash");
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
          ? "dream-intent-controls-linear-v0"
          : "dream-intent-controls-diffusion-v0"
      )
    ),
    modelHash: isObj(model.modelHash) ? model.modelHash : null,
    schemaVersion: Number.isFinite(model.schemaVersion) ? Number(model.schemaVersion) : 1,
    featureSpec,
    diffusionHead,
    allowEmergencyLinearFallback: !!allowEmergencyLinearFallback,
    outputs: {
      density: validateScalarHead(outputs.density, dim, "density"),
      latencyBudgetMs: validateScalarHead(outputs.latencyBudgetMs, dim, "latencyBudgetMs"),
      layoutBias: validateCategoricalHead(outputs.layoutBias, dim, "layoutBias", LAYOUT_BIASES),
      tone: validateCategoricalHead(outputs.tone, dim, "tone", TONES),
      interactionLevel: validateCategoricalHead(outputs.interactionLevel, dim, "interactionLevel", INTERACTION_LEVELS),
      riskStrictness: validateCategoricalHead(outputs.riskStrictness, dim, "riskStrictness", RISK_LEVELS)
    }
  };
}

function inferScalar(head, features) {
  let value = predictLinear({
    weights: head.weights,
    bias: head.bias,
    features,
    min: head.min,
    max: head.max
  });
  if (Number.isFinite(head.round)) {
    const pow = 10 ** head.round;
    value = Math.round(value * pow) / pow;
  }
  return value;
}

function inferCategorical(head, features) {
  return predictCategorical({
    classes: head.classes,
    weights: head.weights,
    bias: head.bias,
    features
  }).label;
}

export function inferIntentControlsFromModel({
  model,
  text,
  allowLinearizedDiffusion = false,
  allowEmergencyLinearFallback = false,
  envContext = null,
  policyContext = null,
  samplingSeed = null
} = {}) {
  const m = validateIntentControlsModel(model, {
    allowLinearizedDiffusion,
    allowEmergencyLinearFallback
  });
  const intentText = String(text || "");
  const features = buildHashedTextFeatures(intentText, m.featureSpec);
  const promptHash = { alg: "sha256", hex: sha256HexString(intentText) };
  const linearControls = inferControlsFromLinearHeads(m.outputs, features);

  if (m.modelType === MODEL_TYPE_DIFFUSION) {
    if (m.diffusionHead) {
      const sampled = sampleDiffusionControls({
        head: m.diffusionHead,
        text: intentText,
        envContext,
        policyContext,
        bootstrapControls: linearControls,
        samplingSeed
      });
      const replay = sampleDiffusionControls({
        head: m.diffusionHead,
        text: intentText,
        envContext,
        policyContext,
        bootstrapControls: linearControls,
        samplingSeed: Number.isFinite(samplingSeed) ? Math.floor(Number(samplingSeed)) : null
      });
      if (sampled?.diffusionInference?.outputHash?.hex !== replay?.diffusionInference?.outputHash?.hex) {
        throw new Error("inferIntentControlsFromModel: deterministic replay failed for IPH energy refinement sampler");
      }
      return {
        schemaVersion: m.schemaVersion,
        controls: sampled.controls,
        atoms: sampled.atoms,
        capabilityRequirements: sampled.capabilityRequirements,
        uncertainty: sampled.uncertainty,
        diffusionInference: {
          ...sampled.diffusionInference,
          targetSchemaHash: { alg: "sha256", hex: sha256HexJSON(IPH_DIFFUSION_TARGET_FEATURE_IDS) },
          conditionSchemaHash: { alg: "sha256", hex: sha256HexJSON(IPH_DENOISER_CONDITION_FEATURE_IDS) },
          ...(m.modelHash ? { modelHash: m.modelHash } : {})
        },
        iphModelId: m.modelId,
        ...(m.modelHash ? { iphModelHash: m.modelHash } : {}),
        promptHash
      };
    }
    if (!m.allowEmergencyLinearFallback) {
      throw new Error(
        "inferIntentControlsFromModel: energy refinement model inference unavailable without denoiser head; " +
        "set explicit emergency fallback mode to use linear heads"
      );
    }
  }

  const linearAtoms = atomsFromControls(linearControls);
  const linearCapabilityRequirements = capabilityRequirementFromText(intentText);
  const linearUncertaintyNorm = uncertaintyNormFromControls(linearControls);
  const linearUncertainty = {
    intent: linearUncertaintyNorm,
    capability: linearUncertaintyNorm,
    overall: linearUncertaintyNorm
  };
  const linearOutputHash = hashIphOutput({
    controls: linearControls,
    atoms: linearAtoms,
    capabilityRequirements: linearCapabilityRequirements,
    uncertainty: linearUncertainty
  });

  return {
    schemaVersion: m.schemaVersion,
    controls: linearControls,
    atoms: linearAtoms,
    capabilityRequirements: linearCapabilityRequirements,
    uncertainty: linearUncertainty,
    diffusionInference: {
      mode: m.modelType === MODEL_TYPE_DIFFUSION ? "emergency_linear_fallback" : "linear_single_pass",
      samplerType: "none",
      scheduleType: "none",
      steps: 1,
      outputHash: linearOutputHash
    },
    iphModelId: m.modelId,
    ...(m.modelHash ? { iphModelHash: m.modelHash } : {}),
    promptHash
  };
}

export function createIntentPosteriorHeadProvider({
  model,
  allowLinearizedDiffusion = false,
  allowEmergencyLinearFallback = false
} = {}) {
  validateIntentControlsModel(model, {
    allowLinearizedDiffusion,
    allowEmergencyLinearFallback
  });
  return {
    async infer({
      text,
      envContext = null,
      policyContext = null,
      samplingSeed = null
    } = {}) {
      return inferIntentControlsFromModel({
        model,
        allowLinearizedDiffusion,
        allowEmergencyLinearFallback,
        text,
        envContext,
        policyContext,
        samplingSeed
      });
    }
  };
}

export function interactionLevelToNumber(level) {
  const v = String(level || "").toLowerCase();
  if (v === "low") return 0.2;
  if (v === "high") return 0.8;
  return 0.5;
}

export function riskStrictnessToNumber(level) {
  const v = String(level || "").toLowerCase();
  if (v === "relaxed") return 0.2;
  if (v === "strict") return 0.8;
  return 0.5;
}
