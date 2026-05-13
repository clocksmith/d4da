import { sha256HexJSON } from "../util/hash.js";
import { EBRM_FEATURE_IDS, buildEbrmFeatureVector } from "./feature-space.js";
import { isObj, toFinite, clamp01 } from "../util/helpers.js";

const SUPPORTED_EBRM_MODEL_TYPES = new Set(["ebrm-linear", "ebrm-diffusion"]);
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

export const EBRM_DENOISER_CONDITION_FEATURE_IDS = Object.freeze([
  "cond.label",
  "cond.polarity_pos",
  "cond.polarity_neg"
]);

function dot(weights, x) {
  let s = 0;
  for (let i = 0; i < weights.length; i++) s += weights[i] * x[i];
  return s;
}

function isFiniteArray(a) {
  return Array.isArray(a) && a.every((x) => Number.isFinite(x));
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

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

function validateAuxHead(head, label) {
  if (head == null) return null;
  if (!isObj(head)) throw new Error(`validateLinearEbrmModel: ${label} must be an object`);
  const featureIds = Array.isArray(head.featureIds) ? head.featureIds.map(String) : [];
  if (!featureIds.length) {
    throw new Error(`validateLinearEbrmModel: ${label}.featureIds[] required`);
  }
  const weights = Array.isArray(head.weights) ? head.weights.map(Number) : [];
  if (weights.length !== featureIds.length) {
    throw new Error(`validateLinearEbrmModel: ${label}.weights length must match ${label}.featureIds length`);
  }
  if (!isFiniteArray(weights)) {
    throw new Error(`validateLinearEbrmModel: ${label}.weights contains non-finite values`);
  }
  const bias = Number.isFinite(head.bias) ? Number(head.bias) : 0;
  const scale = Number.isFinite(head.scale) ? Number(head.scale) : 1;
  return {
    featureIds,
    weights,
    bias,
    scale: Math.max(0, Math.min(10, scale))
  };
}

function validateDenoiserHead(head, featureIds) {
  if (!isObj(head)) {
    throw new Error("validateLinearEbrmModel: diffusionHeads.eGlobalDenoiserX0 object required");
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
      throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0.weights length mismatch");
    }
    for (const row of weights) {
      if (row.length !== inputDim) {
        throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0.weight row dimension mismatch");
      }
      for (const v of row) {
        if (!Number.isFinite(v)) {
          throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0 non-finite weight");
        }
      }
    }
  } else if (denoiserKind === "mlp_v0") {
    const rawLayers = safeArray(head.layers);
    if (rawLayers.length < 2) {
      throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0 mlp_v0 requires >=2 layers");
    }
    layers = rawLayers.map((layer, idx) => {
      const w = safeArray(layer?.weight).map((row) => (Array.isArray(row) ? row.map(Number) : []));
      const b = safeArray(layer?.bias).map((v) => toFinite(v, 0));
      if (!w.length || w.length !== b.length) {
        throw new Error(`validateLinearEbrmModel: eGlobalDenoiserX0.layers[${idx}] weight/bias mismatch`);
      }
      const inDim = w[0].length;
      for (const row of w) {
        if (row.length !== inDim) {
          throw new Error(`validateLinearEbrmModel: eGlobalDenoiserX0.layers[${idx}] row dimension mismatch`);
        }
        for (const v of row) {
          if (!Number.isFinite(v)) {
            throw new Error(`validateLinearEbrmModel: eGlobalDenoiserX0.layers[${idx}] non-finite weight`);
          }
        }
      }
      return { weight: w, bias: b, inDim, outDim: b.length };
    });
    if (layers[0].inDim !== inputDim) {
      throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0 mlp input dim mismatch");
    }
    if (layers[layers.length - 1].outDim !== outputDim) {
      throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0 mlp output dim mismatch");
    }
  } else {
    throw new Error(`validateLinearEbrmModel: unsupported eGlobalDenoiserX0 denoiserKind '${denoiserKind}'`);
  }

  for (const v of bias) {
    if (!Number.isFinite(v)) {
      throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0 non-finite bias");
    }
  }

  const inputSchema = isObj(head.inputSchema) ? head.inputSchema : {};
  const conditionFeatureIdsRaw = safeArray(inputSchema.conditionFeatureIds).map(String);
  const conditionFeatureIds = conditionFeatureIdsRaw.length
    ? conditionFeatureIdsRaw
    : EBRM_DENOISER_CONDITION_FEATURE_IDS.slice();
  const targetFeatureIds = safeArray(inputSchema.targetFeatureIds).map(String);

  if (targetFeatureIds.length) {
    if (targetFeatureIds.length !== outputDim) {
      throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0.targetFeatureIds length mismatch");
    }
    for (let i = 0; i < targetFeatureIds.length; i++) {
      if (targetFeatureIds[i] !== featureIds[i]) {
        throw new Error(
          "validateLinearEbrmModel: eGlobalDenoiserX0.targetFeatureIds must match featureIds order"
        );
      }
    }
  }

  const expectedInputDim = outputDim + 1 + conditionFeatureIds.length;
  if (inputDim !== expectedInputDim) {
    throw new Error(
      "validateLinearEbrmModel: eGlobalDenoiserX0.inputDim must equal outputDim + 1 + conditionFeatureIds.length"
    );
  }

  const samplerCfg = isObj(head.sampler) ? head.sampler : {};
  const timesteps = safeArray(samplerCfg.timesteps)
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 1)
    .map((v) => Number(v.toFixed(6)));
  const samplerType = String(samplerCfg.type || DEFAULT_DIFFUSION_SAMPLER.type);
  if (!SUPPORTED_SAMPLER_TYPES.has(samplerType)) {
    throw new Error(`validateLinearEbrmModel: unsupported eGlobalDenoiserX0.sampler.type '${samplerType}'`);
  }
  const sampler = {
    type: samplerType,
    timesteps: timesteps.length ? timesteps : DEFAULT_DIFFUSION_SAMPLER.timesteps.slice(),
    blend: clamp01(toFinite(samplerCfg.blend, DEFAULT_DIFFUSION_SAMPLER.blend)),
    initNoiseScale: Math.max(0, Math.min(1, toFinite(samplerCfg.initNoiseScale, DEFAULT_DIFFUSION_SAMPLER.initNoiseScale)))
  };

  const artifactContractSrc = isObj(head.artifactContract) ? head.artifactContract : null;
  if (!artifactContractSrc) {
    throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0.artifactContract required");
  }
  const artifactSamplerType = String(artifactContractSrc.samplerType || "").trim();
  const artifactScheduleType = String(artifactContractSrc.scheduleType || "").trim();
  if (!artifactSamplerType) {
    throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0.artifactContract.samplerType required");
  }
  if (!artifactScheduleType) {
    throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0.artifactContract.scheduleType required");
  }
  if (!SUPPORTED_SCHEDULE_TYPES.has(artifactScheduleType)) {
    throw new Error(
      `validateLinearEbrmModel: unsupported eGlobalDenoiserX0.artifactContract.scheduleType '${artifactScheduleType}'`
    );
  }
  if (artifactSamplerType !== sampler.type) {
    throw new Error(
      "validateLinearEbrmModel: eGlobalDenoiserX0.sampler.type must match artifactContract.samplerType"
    );
  }

  const targetSchemaHash = normalizeHash(
    artifactContractSrc.targetSchemaHash,
    "validateLinearEbrmModel: eGlobalDenoiserX0.targetSchemaHash"
  );
  const conditionSchemaHash = normalizeHash(
    artifactContractSrc.conditionSchemaHash,
    "validateLinearEbrmModel: eGlobalDenoiserX0.conditionSchemaHash"
  );
  const expectedTargetSchemaHash = sha256HexJSON(featureIds);
  const expectedConditionSchemaHash = sha256HexJSON(EBRM_DENOISER_CONDITION_FEATURE_IDS);
  if (targetSchemaHash.hex !== expectedTargetSchemaHash) {
    throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0 target schema hash mismatch");
  }
  if (conditionSchemaHash.hex !== expectedConditionSchemaHash) {
    throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0 condition schema hash mismatch");
  }

  const artifactModelHash = artifactContractSrc.modelHash != null
    ? normalizeHash(
      artifactContractSrc.modelHash,
      "validateLinearEbrmModel: eGlobalDenoiserX0.modelHash"
    )
    : null;

  return {
    objective: String(head.objective || "predict_x0"),
    stage: String(head.stage || "e_global"),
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

export function validateLinearEbrmModel(model, { allowMissingDiffusionHead = false } = {}) {
  if (!model || typeof model !== "object") {
    throw new Error("validateLinearEbrmModel: model object required");
  }
  const modelType = String(model.modelType || "ebrm-linear");
  if (!SUPPORTED_EBRM_MODEL_TYPES.has(modelType)) {
    throw new Error(`validateLinearEbrmModel: unsupported modelType '${modelType}'`);
  }
  const featureIds = Array.isArray(model.featureIds) ? model.featureIds.map(String) : [];
  if (!featureIds.length) throw new Error("validateLinearEbrmModel: featureIds[] required");

  const weights = Array.isArray(model.weights) ? model.weights.map(Number) : [];
  if (!weights.length) throw new Error("validateLinearEbrmModel: weights[] required");
  if (weights.length !== featureIds.length) {
    throw new Error("validateLinearEbrmModel: weights length must match featureIds length");
  }
  if (!isFiniteArray(weights)) throw new Error("validateLinearEbrmModel: non-finite weights");

  const modelHash = model.modelHash != null
    ? normalizeHash(model.modelHash, "validateLinearEbrmModel: modelHash")
    : null;
  const rawDiffusionHead = model?.diffusionHeads?.eGlobalDenoiserX0;
  const hasDiffusionHead = isObj(rawDiffusionHead);
  const diffusionHead = hasDiffusionHead ? validateDenoiserHead(rawDiffusionHead, featureIds) : null;

  if (modelType === "ebrm-diffusion" && !diffusionHead && !allowMissingDiffusionHead) {
    throw new Error(
      "validateLinearEbrmModel: ebrm-diffusion requires diffusionHeads.eGlobalDenoiserX0 in local linearized mode"
    );
  }
  if (modelType === "ebrm-diffusion" && diffusionHead) {
    if (!modelHash) {
      throw new Error("validateLinearEbrmModel: ebrm-diffusion requires top-level modelHash");
    }
    if (featureIds.length !== EBRM_FEATURE_IDS.length) {
      throw new Error("validateLinearEbrmModel: ebrm-diffusion featureIds length mismatch");
    }
    for (let i = 0; i < featureIds.length; i++) {
      if (featureIds[i] !== EBRM_FEATURE_IDS[i]) {
        throw new Error("validateLinearEbrmModel: ebrm-diffusion featureIds must match canonical schema order");
      }
    }
    if (
      diffusionHead.artifactContract.modelHash &&
      diffusionHead.artifactContract.modelHash.hex !== modelHash.hex
    ) {
      throw new Error("validateLinearEbrmModel: eGlobalDenoiserX0.modelHash must match top-level modelHash");
    }
    diffusionHead.artifactContract.modelHash = modelHash;
  }

  return {
    modelType,
    modelId: String(model.modelId || ""),
    modelHash,
    featureIds,
    weights,
    bias: Number.isFinite(model.bias) ? Number(model.bias) : 0,
    localHead: validateAuxHead(model.localHead, "localHead"),
    treeHead: validateAuxHead(model.treeHead, "treeHead"),
    consistencyHead: validateAuxHead(model.consistencyHead, "consistencyHead"),
    diffusionHead
  };
}

export function scoreLinearEbrmEnergy({ model, featureVector }) {
  const v = validateLinearEbrmModel(model, { allowMissingDiffusionHead: true });
  if (!Array.isArray(featureVector) || featureVector.length !== v.weights.length) {
    throw new Error("scoreLinearEbrmEnergy: featureVector length mismatch");
  }
  for (const x of featureVector) {
    if (!Number.isFinite(x)) throw new Error("scoreLinearEbrmEnergy: featureVector contains non-finite values");
  }
  return dot(v.weights, featureVector) + v.bias;
}

export function scoreLinearEbrmEnergyForCG({
  model,
  cg,
  policy,
  eg = null,
  decision = null,
  compileErrorMessage = ""
} = {}) {
  const featureVector = buildEbrmFeatureVector({ cg, policy, eg, decision, compileErrorMessage });
  const modelInfo = validateLinearEbrmModel(model, { allowMissingDiffusionHead: true });
  const featureMap = new Map(EBRM_FEATURE_IDS.map((id, i) => [id, featureVector[i]]));

  // Allow strict model->feature alignment while still supporting the current canonical feature set.
  if (modelInfo.featureIds.join("\n") === EBRM_FEATURE_IDS.join("\n")) {
    return {
      energy: scoreLinearEbrmEnergy({ model: modelInfo, featureVector }),
      featureVector,
      featureMap
    };
  }

  // Fallback path: align by feature name if model feature ordering differs.
  const idxById = new Map(EBRM_FEATURE_IDS.map((id, i) => [id, i]));
  const aligned = modelInfo.featureIds.map((id) => {
    const idx = idxById.get(id);
    if (!Number.isInteger(idx)) {
      throw new Error(`scoreLinearEbrmEnergyForCG: unknown feature in model: ${id}`);
    }
    return featureVector[idx];
  });

  return {
    energy: scoreLinearEbrmEnergy({ model: modelInfo, featureVector: aligned }),
    featureVector: aligned,
    featureMap
  };
}

export function scoreLinearHeadByFeatureMap({ head, featureMap } = {}) {
  if (!head) return 0;
  if (!(featureMap instanceof Map)) {
    throw new Error("scoreLinearHeadByFeatureMap: featureMap (Map) required");
  }
  let s = Number(head.bias || 0);
  for (let i = 0; i < head.featureIds.length; i++) {
    s += head.weights[i] * Number(featureMap.get(head.featureIds[i]) || 0);
  }
  return Number(head.scale || 1) * s;
}

function runLinearDenoiser({ head, x, timestep, conditionVec }) {
  const input = [...x, Number(timestep), ...conditionVec];
  if (input.length !== head.inputDim) {
    throw new Error(
      `sampleEbrmDiffusionFeatureVector: inputDim mismatch (expected=${head.inputDim} actual=${input.length})`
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
      `sampleEbrmDiffusionFeatureVector: inputDim mismatch (expected=${head.inputDim} actual=${input.length})`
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

export function buildEbrmDenoiserConditionVector({
  decision = null,
  compileErrorMessage = "",
  conditionFeatureIds = EBRM_DENOISER_CONDITION_FEATURE_IDS
} = {}) {
  const hasCompileError = !!String(compileErrorMessage || "").trim();
  const label = (decision?.kind === "accept" && !hasCompileError) ? 1 : 0;
  const featureMap = new Map([
    ["cond.label", label],
    ["cond.polarity_pos", label ? 1 : 0],
    ["cond.polarity_neg", label ? 0 : 1]
  ]);
  return safeArray(conditionFeatureIds).map((id) => clamp01(toFinite(featureMap.get(String(id)), 0)));
}

export function sampleEbrmDiffusionFeatureVector({
  head,
  featureVector,
  conditionVec,
  seedMaterial
} = {}) {
  if (!head || typeof head !== "object") {
    throw new Error("sampleEbrmDiffusionFeatureVector: validated energy refinement head required");
  }
  if (!Array.isArray(featureVector) || featureVector.length !== head.outputDim) {
    throw new Error("sampleEbrmDiffusionFeatureVector: feature vector length mismatch");
  }
  if (!Array.isArray(conditionVec) || conditionVec.length !== head.inputSchema.conditionFeatureIds.length) {
    throw new Error("sampleEbrmDiffusionFeatureVector: condition vector length mismatch");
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
