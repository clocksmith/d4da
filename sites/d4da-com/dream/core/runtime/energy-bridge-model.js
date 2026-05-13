import { sha256HexJSON, sha256HexString } from "../util/hash.js";
import { sigmoid } from "../models/linear.js";
import { riskStrictnessToNumber } from "./intent-controls-model.js";
import { isObj, clamp01, toFinite } from "../util/helpers.js";

export const DIFFUSION_BRIDGE_FEATURE_IDS = Object.freeze([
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
  "env_supports_compute_run",
  "candidate_effect_count_norm",
  "candidate_in_port_count_norm",
  "candidate_out_port_count_norm",
  "candidate_tag_count_norm",
  "candidate_token_count_norm",
  "capability_required_match_ratio",
  "capability_required_missing_ratio",
  "required_capability_count_norm",
  "atom_tag_overlap",
  "atom_count_norm",
  "dataset_tag_match",
  "candidate_id_token_overlap",
  "candidate_has_net_fetch",
  "candidate_has_store_read",
  "candidate_has_store_write",
  "candidate_has_ui_patch",
  "candidate_has_compute_run",
  "candidate_has_notify"
]);

export const BRIDGE_DENOISER_CONDITION_FEATURE_IDS = Object.freeze([
  "cond.control_density",
  "cond.control_latency_norm",
  "cond.control_interaction_norm",
  "cond.control_risk_norm",
  "cond.control_tone_assistive",
  "cond.control_tone_expressive",
  "cond.control_layout_pipeline",
  "cond.label_is_gold_seed",
  "cond.label_is_hard_negative"
]);

const MODEL_TYPE_LINEAR = "d1-to2-bridge-linear";
const MODEL_TYPE_DIFFUSION = "d1-to2-bridge-diffusion";
const SUPPORTED_ENERGY_BRIDGE_MODEL_TYPES = new Set([
  MODEL_TYPE_LINEAR,
  MODEL_TYPE_DIFFUSION
]);

const SUPPORTED_SAMPLER_TYPES = new Set([
  "iterative_linear_x0",
  "iterative_neural_x0",
  "ddim",
  "ddpm",
  "ancestral",
  // Phase 3: 1-step consistency sampler. Distilled denoiser that produces an
  // x_0 estimate from a single forward pass. Replaces the iterative loop with
  // a single denoiser call at the highest scheduled timestep.
  "consistency_step"
]);
const SUPPORTED_SCHEDULE_TYPES = new Set(["vp", "ve", "cosine", "linear"]);

const DEFAULT_ENERGY_SAMPLER = Object.freeze({
  type: "iterative_neural_x0",
  timesteps: [0.85, 0.6, 0.35, 0.15],
  blend: 0.65,
  initNoiseScale: 0.12
});

function safeArray(x) {
  return Array.isArray(x) ? x : [];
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

function normalizeCandidateId(candidate) {
  const raw = String(
    candidate?.candidateId ||
    `${String(candidate?.componentId || "")}@${String(candidate?.version || "")}`
  ).trim();
  return raw;
}

function uxModeToInteractionNumber(uxMode) {
  switch (String(uxMode || "")) {
    case "one_shot": return 0.2;
    case "guided_task": return 0.55;
    case "interactive_edit": return 0.7;
    case "streaming_view": return 0.85;
    case "decision_board": return 0.9;
    default: return 0.5;
  }
}

function portArraysFromCandidate(candidate) {
  const inPorts = safeArray(candidate?.inPorts);
  const outPorts = safeArray(candidate?.outPorts);
  if (inPorts.length || outPorts.length) return { inPorts, outPorts };

  const ports = safeArray(candidate?.ports);
  const ins = ports.filter((p) => String(p?.direction || "").toLowerCase() === "in");
  const outs = ports.filter((p) => String(p?.direction || "").toLowerCase() === "out");
  return { inPorts: ins, outPorts: outs };
}

function envelopeFromCandidate(candidate) {
  if (Array.isArray(candidate?.effectsEnvelope)) {
    return candidate.effectsEnvelope.map(String);
  }
  if (Array.isArray(candidate?.effects?.envelope)) {
    return candidate.effects.envelope.map(String);
  }
  return [];
}

function tokenize(value) {
  return String(value || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/g)
    .filter(Boolean);
}

function candidateTokenSet(candidate) {
  const tokens = new Set();
  const cid = normalizeCandidateId(candidate);
  for (const t of tokenize(cid)) tokens.add(t);
  for (const t of tokenize(candidate?.componentId)) tokens.add(t);
  for (const t of safeArray(candidate?.tags)) {
    for (const p of tokenize(t)) tokens.add(p);
  }
  return tokens;
}

function taskAtomRows(taskContract) {
  const confidence = clamp01(taskContract?.confidence ?? 0.5);
  const rows = [];
  const seen = new Set();
  const push = (atomId, probability = confidence) => {
    const id = String(atomId || "").trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    rows.push({ atomId: id, probability: clamp01(probability) });
  };

  for (const value of safeArray(taskContract?.goalVerbs)) push(`verb.${value}`, confidence);
  for (const value of safeArray(taskContract?.objectTypes)) push(`object.${value}`, confidence);
  for (const value of safeArray(taskContract?.domainTags)) push(`domain.${value}`, confidence);
  for (const slot of [...safeArray(taskContract?.stateSlots), ...safeArray(taskContract?.actionSlots)]) {
    push(slot?.slotId, confidence);
  }
  for (const readout of safeArray(taskContract?.readouts)) {
    if (String(readout?.kind || "") === "atom") {
      const values = Array.isArray(readout?.value) ? readout.value : [readout?.value];
      for (const value of values) push(value, readout?.confidence ?? confidence);
    }
  }
  return rows;
}

function taskCapabilityRows(taskContract) {
  const rows = [];
  const push = ({ effectType, required, weight }) => {
    const type = String(effectType || "");
    if (!type) return;
    rows.push({ effectType: type, required: required === true, weight: clamp01(weight ?? 1) });
  };

  for (const cap of safeArray(taskContract?.requiredCaps)) {
    const effectTypes = safeArray(cap?.effectTypes);
    if (!effectTypes.length) push({ effectType: cap?.family, required: true, weight: cap?.weight });
    for (const effectType of effectTypes) push({ effectType, required: true, weight: cap?.weight });
  }
  for (const cap of safeArray(taskContract?.optionalCaps)) {
    const effectTypes = safeArray(cap?.effectTypes);
    if (!effectTypes.length) push({ effectType: cap?.family, required: false, weight: cap?.weight });
    for (const effectType of effectTypes) push({ effectType, required: false, weight: cap?.weight });
  }
  for (const cap of safeArray(taskContract?.capabilityRefs)) {
    push({ effectType: cap?.effectType, required: cap?.required, weight: cap?.weight });
  }
  for (const ref of safeArray(taskContract?.manifestEnvelopeRefs)) {
    push({ effectType: ref?.effectType, required: true, weight: ref?.score ?? 1 });
  }

  const bestByType = new Map();
  for (const row of rows) {
    const prev = bestByType.get(row.effectType);
    if (!prev || row.required || row.weight > prev.weight) {
      bestByType.set(row.effectType, {
        effectType: row.effectType,
        required: row.required || prev?.required === true,
        weight: Math.max(row.weight, prev?.weight || 0)
      });
    }
  }
  return [...bestByType.values()];
}

function capabilityRatios({ taskContract, envelope }) {
  const reqs = taskCapabilityRows(taskContract);
  if (!reqs.length) return { matchRatio: 0, missingRatio: 0 };
  const env = new Set(envelope.map(String));

  let totalWeight = 0;
  let matchWeight = 0;
  let requiredTotalWeight = 0;
  let requiredMissingWeight = 0;

  for (const req of reqs) {
    const effectType = String(req?.effectType || "");
    if (!effectType) continue;
    const weight = clamp01(req?.weight);
    totalWeight += weight;
    const has = env.has(effectType);
    if (has) matchWeight += weight;
    if (req?.required) {
      requiredTotalWeight += weight;
      if (!has) requiredMissingWeight += weight;
    }
  }
  if (!(totalWeight > 0)) return { matchRatio: 0, missingRatio: 0 };
  return {
    matchRatio: clamp01(matchWeight / totalWeight),
    missingRatio: requiredTotalWeight > 0
      ? clamp01(requiredMissingWeight / requiredTotalWeight)
      : 0
  };
}

function requiredCapabilityCount(taskContract) {
  const reqs = taskCapabilityRows(taskContract);
  let count = 0;
  for (const req of reqs) {
    if (req?.required) count += 1;
  }
  return count;
}

function atomOverlapScores({ taskContract, candidate }) {
  const atoms = taskAtomRows(taskContract);
  if (!atoms.length) {
    return { atomTagOverlap: 0, candidateIdTokenOverlap: 0 };
  }
  const candidateTokens = candidateTokenSet(candidate);
  if (!candidateTokens.size) {
    return { atomTagOverlap: 0, candidateIdTokenOverlap: 0 };
  }

  let atomHit = 0;
  let atomTotal = 0;
  let tokenHit = 0;
  let tokenTotal = 0;

  for (const atom of atoms) {
    atomTotal += atom.probability;
    const atomTokens = tokenize(atom.atomId);
    if (!atomTokens.length) continue;
    let matched = false;
    for (const tok of atomTokens) {
      tokenTotal += atom.probability;
      if (candidateTokens.has(tok)) {
        tokenHit += atom.probability;
        matched = true;
      }
    }
    if (matched) atomHit += atom.probability;
  }

  return {
    atomTagOverlap: atomTotal > 0 ? clamp01(atomHit / atomTotal) : 0,
    candidateIdTokenOverlap: tokenTotal > 0 ? clamp01(tokenHit / tokenTotal) : 0
  };
}

function normalizeBridgeCandidate(candidate, datasetId = "") {
  const candidateId = normalizeCandidateId(candidate);
  const componentId = String(candidate?.componentId || "");
  const version = String(candidate?.version || "");
  const tags = safeArray(candidate?.tags).map(String);
  const envelope = envelopeFromCandidate(candidate);
  const ports = portArraysFromCandidate(candidate);
  return {
    candidateId,
    componentId,
    version,
    displayName: String(candidate?.displayName || componentId),
    tags,
    effectsEnvelope: envelope,
    inPorts: ports.inPorts.map((p) => ({ portId: String(p?.portId || ""), type: String(p?.type || "") })),
    outPorts: ports.outPorts.map((p) => ({ portId: String(p?.portId || ""), type: String(p?.type || "") })),
    datasetId: String(datasetId || "")
  };
}

export function buildDiffusionBridgeFeatureVector({
  taskContract,
  policy,
  envCaps,
  candidate,
  datasetId = ""
} = {}) {
  const designIntent = isObj(taskContract?.designIntent) ? taskContract.designIntent : {};
  const row = normalizeBridgeCandidate(candidate, datasetId);
  const envelope = row.effectsEnvelope;
  const cap = capabilityRatios({ taskContract, envelope });
  const atom = atomOverlapScores({ taskContract, candidate: row });
  const tagsLower = new Set(row.tags.map((t) => String(t).toLowerCase()));
  const dsTag = String(datasetId || "").toLowerCase();
  const netMode = String(policy?.modes?.network || "");
  const supportedEffects = new Set(safeArray(envCaps?.supportedEffectTypes).map(String));
  const tokenCount = candidateTokenSet(row).size;
  const atomCount = taskAtomRows(taskContract).length;
  const requiredCapCount = requiredCapabilityCount(taskContract);
  const tone = String(designIntent.tone || "");
  const layoutBias = String(designIntent.layoutBias || "");
  const latencyBudgetMs = toFinite(taskContract?.seedConstraints?.latencyBudgetMs, 0);

  const featureMap = new Map([
    ["intent_density", clamp01(designIntent.density)],
    ["intent_latency_norm", clamp01(latencyBudgetMs / 3000)],
    ["intent_interaction_norm", uxModeToInteractionNumber(taskContract?.uxMode)],
    ["intent_risk_norm", riskStrictnessToNumber(taskContract?.riskLevel)],
    ["intent_tone_assistive", tone === "assistive" ? 1 : 0],
    ["intent_tone_expressive", tone === "expressive" ? 1 : 0],
    ["intent_layout_pipeline", layoutBias === "pipeline" ? 1 : 0],
    ["policy_network_deny", netMode === "deny" ? 1 : 0],
    ["policy_network_allowlist", netMode === "allowlist" ? 1 : 0],
    ["policy_network_other", netMode && netMode !== "deny" && netMode !== "allowlist" ? 1 : 0],
    ["env_supports_net_fetch", supportedEffects.has("Net.Fetch") ? 1 : 0],
    ["env_supports_store_write", supportedEffects.has("Store.Write") ? 1 : 0],
    ["env_supports_ui_patch", supportedEffects.has("UI.Patch") ? 1 : 0],
    ["env_supports_compute_run", supportedEffects.has("Compute.Run") ? 1 : 0],
    ["candidate_effect_count_norm", Math.min(1, envelope.length / 8)],
    ["candidate_in_port_count_norm", Math.min(1, row.inPorts.length / 8)],
    ["candidate_out_port_count_norm", Math.min(1, row.outPorts.length / 8)],
    ["candidate_tag_count_norm", Math.min(1, row.tags.length / 12)],
    ["candidate_token_count_norm", Math.min(1, tokenCount / 48)],
    ["capability_required_match_ratio", cap.matchRatio],
    ["capability_required_missing_ratio", cap.missingRatio],
    ["required_capability_count_norm", Math.min(1, requiredCapCount / 12)],
    ["atom_tag_overlap", atom.atomTagOverlap],
    ["atom_count_norm", Math.min(1, atomCount / 24)],
    ["dataset_tag_match", dsTag && tagsLower.has(dsTag) ? 1 : 0],
    ["candidate_id_token_overlap", atom.candidateIdTokenOverlap],
    ["candidate_has_net_fetch", envelope.includes("Net.Fetch") ? 1 : 0],
    ["candidate_has_store_read", envelope.includes("Store.Read") ? 1 : 0],
    ["candidate_has_store_write", envelope.includes("Store.Write") ? 1 : 0],
    ["candidate_has_ui_patch", envelope.includes("UI.Patch") ? 1 : 0],
    ["candidate_has_compute_run", envelope.includes("Compute.Run") ? 1 : 0],
    ["candidate_has_notify", envelope.includes("Notify") ? 1 : 0]
  ]);

  return featureMap;
}

function dot(weights, features) {
  let s = 0;
  for (let i = 0; i < weights.length; i++) s += weights[i] * features[i];
  return s;
}

function alignFeatureVector(model, featureMap) {
  const ids = Array.isArray(model.featureIds) && model.featureIds.length
    ? model.featureIds
    : DIFFUSION_BRIDGE_FEATURE_IDS;
  return ids.map((id) => toFinite(featureMap.get(id), 0));
}

function validateDenoiserHead(head) {
  if (!isObj(head)) {
    throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: head object required");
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
      throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: weights length mismatch");
    }
    for (const row of weights) {
      if (row.length !== inputDim) {
        throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: weight row dimension mismatch");
      }
      for (const v of row) {
        if (!Number.isFinite(v)) {
          throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: non-finite weight");
        }
      }
    }
  } else if (denoiserKind === "mlp_v0") {
    const rawLayers = safeArray(head.layers);
    if (rawLayers.length < 2) {
      throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: mlp_v0 requires >=2 layers");
    }
    layers = rawLayers.map((layer, idx) => {
      const w = safeArray(layer?.weight).map((row) => (Array.isArray(row) ? row.map(Number) : []));
      const b = safeArray(layer?.bias).map((v) => toFinite(v, 0));
      if (!w.length || w.length !== b.length) {
        throw new Error(`EnergyBridgeModel.diffusionHeads.denoiserX0: layers[${idx}] weight/bias mismatch`);
      }
      const inDim = w[0].length;
      for (const row of w) {
        if (row.length !== inDim) {
          throw new Error(`EnergyBridgeModel.diffusionHeads.denoiserX0: layers[${idx}] row dimension mismatch`);
        }
        for (const v of row) {
          if (!Number.isFinite(v)) {
            throw new Error(`EnergyBridgeModel.diffusionHeads.denoiserX0: layers[${idx}] non-finite weight`);
          }
        }
      }
      return { weight: w, bias: b, inDim, outDim: b.length };
    });
    if (layers[0].inDim !== inputDim) {
      throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: mlp input dim mismatch");
    }
    if (layers[layers.length - 1].outDim !== outputDim) {
      throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: mlp output dim mismatch");
    }
  } else {
    throw new Error(`EnergyBridgeModel.diffusionHeads.denoiserX0: unsupported denoiserKind '${denoiserKind}'`);
  }

  for (const v of bias) {
    if (!Number.isFinite(v)) {
      throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: non-finite bias");
    }
  }

  const inputSchema = isObj(head.inputSchema) ? head.inputSchema : {};
  const conditionFeatureIdsRaw = safeArray(inputSchema.conditionFeatureIds).map(String);
  const conditionFeatureIds = conditionFeatureIdsRaw.length
    ? conditionFeatureIdsRaw
    : BRIDGE_DENOISER_CONDITION_FEATURE_IDS.slice();

  const targetFeatureIds = safeArray(inputSchema.targetFeatureIds).map(String);
  if (targetFeatureIds.length && targetFeatureIds.length !== outputDim) {
    throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: targetFeatureIds length mismatch");
  }

  const expectedInputDim = outputDim + 1 + conditionFeatureIds.length;
  if (inputDim !== expectedInputDim) {
    throw new Error(
      "EnergyBridgeModel.diffusionHeads.denoiserX0: inputDim must equal outputDim + 1 + conditionFeatureIds.length"
    );
  }

  const samplerCfg = isObj(head.sampler) ? head.sampler : {};
  const timesteps = safeArray(samplerCfg.timesteps)
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 1)
    .map((v) => Number(v.toFixed(6)));

  const samplerType = String(samplerCfg.type || DEFAULT_ENERGY_SAMPLER.type);
  if (!SUPPORTED_SAMPLER_TYPES.has(samplerType)) {
    throw new Error(`EnergyBridgeModel.diffusionHeads.denoiserX0: unsupported sampler.type '${samplerType}'`);
  }

  const sampler = {
    type: samplerType,
    timesteps: timesteps.length ? timesteps : DEFAULT_ENERGY_SAMPLER.timesteps.slice(),
    blend: clamp01(toFinite(samplerCfg.blend, DEFAULT_ENERGY_SAMPLER.blend)),
    initNoiseScale: Math.max(0, Math.min(1, toFinite(samplerCfg.initNoiseScale, DEFAULT_ENERGY_SAMPLER.initNoiseScale)))
  };

  const artifactContractSrc = isObj(head.artifactContract) ? head.artifactContract : null;
  if (!artifactContractSrc) {
    throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: artifactContract required");
  }

  const artifactSamplerType = String(artifactContractSrc.samplerType || "").trim();
  const artifactScheduleType = String(artifactContractSrc.scheduleType || "").trim();
  if (!artifactSamplerType) {
    throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: artifactContract.samplerType required");
  }
  if (!artifactScheduleType) {
    throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: artifactContract.scheduleType required");
  }
  if (!SUPPORTED_SCHEDULE_TYPES.has(artifactScheduleType)) {
    throw new Error(
      `EnergyBridgeModel.diffusionHeads.denoiserX0: unsupported artifactContract.scheduleType '${artifactScheduleType}'`
    );
  }
  if (artifactSamplerType !== sampler.type) {
    throw new Error(
      "EnergyBridgeModel.diffusionHeads.denoiserX0: sampler.type must match artifactContract.samplerType"
    );
  }

  const targetSchemaHash = normalizeHash(
    artifactContractSrc.targetSchemaHash,
    "EnergyBridgeModel.diffusionHeads.denoiserX0.targetSchemaHash"
  );
  const conditionSchemaHash = normalizeHash(
    artifactContractSrc.conditionSchemaHash,
    "EnergyBridgeModel.diffusionHeads.denoiserX0.conditionSchemaHash"
  );

  const expectedTargetSchemaHash = sha256HexJSON(DIFFUSION_BRIDGE_FEATURE_IDS);
  const expectedConditionSchemaHash = sha256HexJSON(BRIDGE_DENOISER_CONDITION_FEATURE_IDS);
  if (targetSchemaHash.hex !== expectedTargetSchemaHash) {
    throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: target schema hash mismatch");
  }
  if (conditionSchemaHash.hex !== expectedConditionSchemaHash) {
    throw new Error("EnergyBridgeModel.diffusionHeads.denoiserX0: condition schema hash mismatch");
  }

  const artifactModelHash = artifactContractSrc.modelHash != null
    ? normalizeHash(
      artifactContractSrc.modelHash,
      "EnergyBridgeModel.diffusionHeads.denoiserX0.modelHash"
    )
    : null;

  return {
    objective: String(head.objective || "predict_x0"),
    stage: String(head.stage || "d1_to2_bridge"),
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
      targetFeatureIds: targetFeatureIds.length ? targetFeatureIds : DIFFUSION_BRIDGE_FEATURE_IDS.slice()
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

export function buildBridgeDenoiserConditionVector({
  taskContract,
  conditionFeatureIds = BRIDGE_DENOISER_CONDITION_FEATURE_IDS,
  labels = null
} = {}) {
  const designIntent = isObj(taskContract?.designIntent) ? taskContract.designIntent : {};
  const tone = String(designIntent.tone || "");
  const layout = String(designIntent.layoutBias || "");
  const labelsObj = isObj(labels) ? labels : {};
  const latencyBudgetMs = toFinite(taskContract?.seedConstraints?.latencyBudgetMs, 0);

  const featureMap = new Map([
    ["cond.control_density", clamp01(designIntent.density)],
    ["cond.control_latency_norm", clamp01(latencyBudgetMs / 3000)],
    ["cond.control_interaction_norm", uxModeToInteractionNumber(taskContract?.uxMode)],
    ["cond.control_risk_norm", riskStrictnessToNumber(taskContract?.riskLevel)],
    ["cond.control_tone_assistive", tone === "assistive" ? 1 : 0],
    ["cond.control_tone_expressive", tone === "expressive" ? 1 : 0],
    ["cond.control_layout_pipeline", layout === "pipeline" ? 1 : 0],
    ["cond.label_is_gold_seed", labelsObj.isGoldSeed ? 1 : 0],
    ["cond.label_is_hard_negative", labelsObj.isHardNegative ? 1 : 0]
  ]);

  return safeArray(conditionFeatureIds).map((id) => clamp01(toFinite(featureMap.get(String(id)), 0)));
}

function runLinearDenoiser({ head, x, timestep, conditionVec }) {
  const input = [...x, Number(timestep), ...conditionVec];
  if (input.length !== head.inputDim) {
    throw new Error(
      `EnergyBridgeModel.energySampler: inputDim mismatch (expected=${head.inputDim} actual=${input.length})`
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
      `EnergyBridgeModel.energySampler: inputDim mismatch (expected=${head.inputDim} actual=${input.length})`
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

export function sampleBridgeFeatureVector({
  head,
  featureVector,
  conditionVec,
  seedMaterial
} = {}) {
  if (!Array.isArray(featureVector) || featureVector.length !== head.outputDim) {
    throw new Error("EnergyBridgeModel.energySampler: feature vector length mismatch");
  }
  if (!Array.isArray(conditionVec) || conditionVec.length !== head.inputSchema.conditionFeatureIds.length) {
    throw new Error("EnergyBridgeModel.energySampler: condition vector length mismatch");
  }

  const rngSeed = parseInt(sha256HexJSON(seedMaterial).slice(0, 8), 16) >>> 0;
  const rng = createMulberry32(rngSeed);

  let x = featureVector.map((v) => clamp01(v + (((rng() * 2) - 1) * head.sampler.initNoiseScale)));
  const timesteps = head.sampler.timesteps.slice().sort((a, b) => b - a);

  // Phase 3: 1-step consistency sampler short-circuits the iterative loop.
  // The distilled denoiser returns an x_0 estimate directly from the highest
  // scheduled timestep — no blending, no iteration. Provenance still records
  // the full timestep set so replay hashes remain comparable across sampler
  // types when the model is identical.
  if (head.sampler.type === "consistency_step") {
    const tHi = timesteps.length > 0 ? timesteps[0] : 1;
    const pred = runDenoiser({
      head,
      x,
      timestep: tHi,
      conditionVec
    });
    x = pred.map((v) => clamp01(v));
  } else {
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

  const inferenceMode = head.sampler.type === "consistency_step"
    ? "consistency_step_sampler"
    : (head.denoiserKind === "mlp_v0" ? "neural_diffusion_sampler" : "linearized_diffusion_sampler");
  return {
    vector: sampledVector,
    diffusionInference: {
      mode: inferenceMode,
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

export function validateDiffusionBridgeModel(model, { allowLinearizedDiffusion = false } = {}) {
  if (!isObj(model)) throw new Error("validateDiffusionBridgeModel: model object required");

  const modelType = String(model.modelType || MODEL_TYPE_DIFFUSION);
  if (!SUPPORTED_ENERGY_BRIDGE_MODEL_TYPES.has(modelType)) {
    throw new Error(`validateDiffusionBridgeModel: unsupported modelType '${modelType}'`);
  }

  if (modelType === MODEL_TYPE_DIFFUSION && !allowLinearizedDiffusion) {
    throw new Error(
      "validateDiffusionBridgeModel: modelType 'd1-to2-bridge-diffusion' requires Doppler stage providers; " +
      "local linearized energy refinement fallback is disabled"
    );
  }

  const featureIds = Array.isArray(model.featureIds) && model.featureIds.length
    ? model.featureIds.map(String)
    : DIFFUSION_BRIDGE_FEATURE_IDS.slice();
  const weights = safeArray(model.weights).map(Number);

  if (weights.length !== featureIds.length) {
    throw new Error("validateDiffusionBridgeModel: weights length must match featureIds");
  }
  for (const w of weights) {
    if (!Number.isFinite(w)) throw new Error("validateDiffusionBridgeModel: non-finite weight");
  }

  const modelHash = model.modelHash != null
    ? normalizeHash(model.modelHash, "validateDiffusionBridgeModel: modelHash")
    : null;

  const rawDiffusionHead = model?.diffusionHeads?.denoiserX0;
  const hasDiffusionHead = isObj(rawDiffusionHead);
  const diffusionHead = hasDiffusionHead ? validateDenoiserHead(rawDiffusionHead) : null;

  if (modelType === MODEL_TYPE_DIFFUSION && !diffusionHead) {
    throw new Error(
      "validateDiffusionBridgeModel: energy refinement model requires diffusionHeads.denoiserX0 in local linearized mode"
    );
  }

  if (modelType === MODEL_TYPE_DIFFUSION && diffusionHead) {
    if (!modelHash) {
      throw new Error(
        "validateDiffusionBridgeModel: energy refinement models require top-level modelHash"
      );
    }
    if (featureIds.length !== DIFFUSION_BRIDGE_FEATURE_IDS.length) {
      throw new Error("validateDiffusionBridgeModel: energy refinement model featureIds length mismatch");
    }
    for (let i = 0; i < featureIds.length; i++) {
      if (featureIds[i] !== DIFFUSION_BRIDGE_FEATURE_IDS[i]) {
        throw new Error("validateDiffusionBridgeModel: energy refinement model featureIds must match canonical schema order");
      }
    }
    if (diffusionHead.outputDim !== featureIds.length) {
      throw new Error("validateDiffusionBridgeModel: denoiserX0 outputDim must match featureIds length");
    }
    if (
      diffusionHead.artifactContract.modelHash &&
      diffusionHead.artifactContract.modelHash.hex !== modelHash.hex
    ) {
      throw new Error("validateDiffusionBridgeModel: energy refinement artifact modelHash must match top-level modelHash");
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
          ? "dream-d1-to2-bridge-linear-v0"
          : "dream-d1-to2-bridge-diffusion-v0"
      )
    ),
    modelHash,
    featureIds,
    weights,
    bias: toFinite(model.bias, 0),
    minScore: clamp01(model.minScore),
    maxPool: Math.max(1, Math.min(512, Math.floor(toFinite(model.maxPool, 64)))),
    defaultTopK: Math.max(1, Math.min(64, Math.floor(toFinite(model.defaultTopK, 8)))),
    diffusionHead
  };
}

function manifestsToCandidatePool({ componentRegistry, policy, envCaps }) {
  if (!componentRegistry || typeof componentRegistry.listAdmissible !== "function") {
    throw new Error("energy bridge provider: componentRegistry.listAdmissible required");
  }
  const { manifests } = componentRegistry.listAdmissible({ policy, envCaps });
  const out = [];
  for (const manifest of safeArray(manifests)) {
    if (!manifest) continue;
    const ports = safeArray(manifest?.ports);
    const inPorts = ports
      .filter((p) => String(p?.direction || "").toLowerCase() === "in")
      .map((p) => ({ portId: String(p?.portId || ""), type: String(p?.type || "") }));
    const outPorts = ports
      .filter((p) => String(p?.direction || "").toLowerCase() === "out")
      .map((p) => ({ portId: String(p?.portId || ""), type: String(p?.type || "") }));
    out.push({
      candidateId: `${String(manifest?.componentId || "")}@${String(manifest?.version || "")}`,
      componentId: String(manifest?.componentId || ""),
      version: String(manifest?.version || ""),
      displayName: String(manifest?.displayName || manifest?.componentId || ""),
      tags: safeArray(manifest?.tags).map(String),
      effectsEnvelope: safeArray(manifest?.effects?.envelope).map(String),
      inPorts,
      outPorts
    });
  }
  return out;
}

function scoreCandidate({
  model,
  intentText,
  taskContract,
  policy,
  envCaps,
  datasetId,
  candidate
}) {
  const featureMap = buildDiffusionBridgeFeatureVector({
    taskContract,
    policy,
    envCaps,
    candidate,
    datasetId
  });

  const baseVec = alignFeatureVector(model, featureMap);
  let scoreVec = baseVec;
  let diffusionInference = null;

  if (model.modelType === MODEL_TYPE_DIFFUSION) {
    const head = model.diffusionHead;
    if (!head) {
      throw new Error("EnergyBridgeModel.infer: energy refinement model missing validated denoiser head");
    }

    const conditionVec = buildBridgeDenoiserConditionVector({
      taskContract,
      conditionFeatureIds: head.inputSchema.conditionFeatureIds,
      labels: {
        isGoldSeed: false,
        isHardNegative: false
      }
    });

    const seedMaterial = {
      stage: "d1_to2_bridge",
      modelId: model.modelId,
      candidateId: normalizeCandidateId(candidate),
      intentText: String(intentText || ""),
      policy: {
        network: String(policy?.modes?.network || ""),
        execution: String(policy?.modes?.execution || "")
      },
      envSupportedEffectTypes: safeArray(envCaps?.supportedEffectTypes).map(String).sort()
    };

    const sampled = sampleBridgeFeatureVector({
      head,
      featureVector: baseVec,
      conditionVec,
      seedMaterial
    });
    const replay = sampleBridgeFeatureVector({
      head,
      featureVector: baseVec,
      conditionVec,
      seedMaterial
    });

    if (sampled?.diffusionInference?.outputHash?.hex !== replay?.diffusionInference?.outputHash?.hex) {
      throw new Error("EnergyBridgeModel.infer: deterministic replay failed for bridge energy refinement sampler");
    }

    scoreVec = sampled.vector;
    diffusionInference = sampled.diffusionInference;
  }

  const logit = dot(model.weights, scoreVec) + model.bias;
  const score = sigmoid(logit);

  return {
    candidate: normalizeBridgeCandidate(candidate, datasetId),
    score: Number(score.toFixed(9)),
    featureMap,
    ...(diffusionInference ? { diffusionInference } : {})
  };
}

export function inferDiffusionBridgeSeedsFromModel({
  model,
  intentText,
  nowIso,
  policy,
  envCaps,
  taskContract,
  candidatePool,
  datasetId = "",
  allowLinearizedDiffusion = false
} = {}) {
  const validated = validateDiffusionBridgeModel(model, { allowLinearizedDiffusion });
  if (!isObj(taskContract)) {
    throw new Error("inferDiffusionBridgeSeedsFromModel: taskContract object required");
  }
  if (!isObj(policy)) throw new Error("inferDiffusionBridgeSeedsFromModel: policy object required");
  if (!isObj(envCaps)) throw new Error("inferDiffusionBridgeSeedsFromModel: envCaps object required");
  const pool = safeArray(candidatePool);
  if (!pool.length) {
    throw new Error("inferDiffusionBridgeSeedsFromModel: candidatePool must not be empty");
  }

  const scored = [];
  for (const candidate of pool) {
    const cid = normalizeCandidateId(candidate);
    const componentId = String(candidate?.componentId || "");
    const version = String(candidate?.version || "");
    if (!cid || !componentId || !version) continue;
    scored.push(
      scoreCandidate({
        model: validated,
        intentText,
        taskContract,
        policy,
        envCaps,
        datasetId,
        candidate
      })
    );
  }
  scored.sort((a, b) => (b.score - a.score) || a.candidate.candidateId.localeCompare(b.candidate.candidateId));

  const admissiblePrimitivePool = scored.slice(0, validated.maxPool).map((row) => ({
    ...row.candidate,
    score: row.score,
    stage: "bridge",
    ...(row.diffusionInference ? { diffusionInference: row.diffusionInference } : {})
  }));

  const density = clamp01(taskContract?.designIntent?.density);
  const dynamicTopK = Math.max(
    1,
    Math.min(
      validated.defaultTopK,
      Math.round(2 + (density * Math.max(0, validated.defaultTopK - 2)))
    )
  );
  const seedConstraints = {
    schemaVersion: 1,
    strategy: "topk_min_score",
    topK: dynamicTopK,
    minScore: validated.minScore,
    stages: ["bridge"]
  };

  const goldSeedSet = [];
  for (const row of admissiblePrimitivePool) {
    if (goldSeedSet.length >= seedConstraints.topK) break;
    if (row.score < seedConstraints.minScore) continue;
    goldSeedSet.push(row.candidateId);
  }
  if (!goldSeedSet.length && admissiblePrimitivePool.length) {
    goldSeedSet.push(admissiblePrimitivePool[0].candidateId);
  }

  const hardNegativeSeedSet = admissiblePrimitivePool
    .filter((row) => !goldSeedSet.includes(row.candidateId))
    .slice(0, Math.max(0, seedConstraints.topK - goldSeedSet.length))
    .map((row) => row.candidateId);

  const createdAt = String(nowIso || new Date().toISOString());
  const textHash = { alg: "sha256", hex: sha256HexString(String(taskContract?.goal || intentText || "")) };

  return {
    schemaVersion: 1,
    bridgeModelId: validated.modelId,
    ...(validated.modelHash ? { bridgeModelHash: validated.modelHash } : {}),
    createdAt,
    intentTextHash: textHash,
    admissiblePrimitivePool,
    goldSeedSet,
    hardNegativeSeedSet,
    seedConstraints,
    constraints: seedConstraints,
    provenance: {
      bridgeType: "d1_to2_seed_selector",
      modelId: validated.modelId,
      sampling: validated.diffusionHead
        ? {
          mode: validated.diffusionHead.sampler.type === "consistency_step"
            ? "consistency_step_sampler"
            : (validated.diffusionHead.denoiserKind === "mlp_v0"
              ? "neural_diffusion_sampler"
              : "linearized_diffusion_sampler"),
          samplerType: validated.diffusionHead.sampler.type,
          scheduleType: validated.diffusionHead.artifactContract.scheduleType,
          targetSchemaHash: validated.diffusionHead.artifactContract.targetSchemaHash,
          conditionSchemaHash: validated.diffusionHead.artifactContract.conditionSchemaHash
        }
        : { mode: "linear_single_pass" },
      outputHash: {
        alg: "sha256",
        hex: sha256HexJSON({
          pool: admissiblePrimitivePool,
          goldSeedSet,
          seedConstraints
        })
      }
    }
  };
}

export function createDiffusionBridgeProvider({
  model,
  allowLinearizedDiffusion = false
} = {}) {
  validateDiffusionBridgeModel(model, { allowLinearizedDiffusion });
  return {
    async infer({
      intentText,
      nowIso,
      policy,
      envCaps,
      taskContract,
      componentRegistry,
      candidatePool = null,
      datasetId = ""
    } = {}) {
      const pool = Array.isArray(candidatePool) && candidatePool.length
        ? candidatePool
        : manifestsToCandidatePool({ componentRegistry, policy, envCaps });
      return inferDiffusionBridgeSeedsFromModel({
        model,
        intentText,
        nowIso,
        policy,
        envCaps,
        taskContract,
        candidatePool: pool,
        datasetId,
        allowLinearizedDiffusion
      });
    }
  };
}
