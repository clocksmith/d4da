import { sha256HexBytes, sha256HexJSON, sha256HexString } from "../util/hash.js";
import { isObj, clamp01 } from "../util/helpers.js";

function ensureFiniteFloat32(vec, label) {
  if (!(vec instanceof Float32Array)) {
    throw new Error(`${label}: expected Float32Array`);
  }
  for (let i = 0; i < vec.length; i++) {
    if (!Number.isFinite(vec[i])) {
      throw new Error(`${label}: non-finite values (firstIndex=${i})`);
    }
  }
}

function toFloat32(vec, label) {
  if (vec instanceof Float32Array) {
    ensureFiniteFloat32(vec, label);
    return vec;
  }
  if (!Array.isArray(vec)) {
    throw new Error(`${label}: expected Float32Array or number[]`);
  }
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    const n = Number(vec[i]);
    if (!Number.isFinite(n)) {
      throw new Error(`${label}: non-finite values (firstIndex=${i})`);
    }
    out[i] = n;
  }
  ensureFiniteFloat32(out, label);
  return out;
}

function normalizeHashObject(value, label) {
  if (typeof value === "string") {
    const hex = String(value || "");
    if (!hex) throw new Error(`${label}: hash hex required`);
    return { alg: "sha256", hex };
  }
  if (isObj(value) && typeof value.hex === "string") {
    const hex = String(value.hex || "");
    if (!hex) throw new Error(`${label}: hash hex required`);
    return { alg: "sha256", hex };
  }
  throw new Error(`${label}: expected sha256 hash object/string`);
}

const IPH_REQUIRED_CONTROL_FIELDS = Object.freeze([
  "density",
  "layoutBias",
  "tone",
  "interactionLevel",
  "latencyBudgetMs",
  "riskStrictness"
]);
const IPH_TARGET_FEATURE_IDS = Object.freeze([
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
const IPH_CONDITION_FEATURE_IDS = Object.freeze([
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
const IPH_TARGET_SCHEMA_HASH_HEX = sha256HexJSON(IPH_TARGET_FEATURE_IDS);
const IPH_CONDITION_SCHEMA_HASH_HEX = sha256HexJSON(IPH_CONDITION_FEATURE_IDS);
const IPH_ALLOWED_SAMPLER_TYPES = new Set(["iterative_linear_x0", "iterative_neural_x0", "ddim", "ddpm", "ancestral", "none"]);
const IPH_ALLOWED_SCHEDULE_TYPES = new Set(["vp", "ve", "cosine", "linear", "none"]);

function hashIphOutputPayload({ controls, atoms, capabilityRequirements, uncertainty }) {
  return {
    alg: "sha256",
    hex: sha256HexJSON({
      controls,
      atoms,
      capabilityRequirements,
      uncertainty
    })
  };
}

function normalizeQueryEmbeddingInput(input) {
  if (!isObj(input)) {
    throw new Error("buildIntentPosterior: queryEmbeddingInput must be an object");
  }
  const queryEmbedding = toFloat32(
    input.queryEmbedding ?? input.embedding ?? input.vector,
    "buildIntentPosterior: query embedding input"
  );
  const embedModelId = String(input.embedModelId || input.modelId || "");
  if (!embedModelId) {
    throw new Error("buildIntentPosterior: queryEmbeddingInput.embedModelId required");
  }
  const embedModelHash = normalizeHashObject(
    input.embedModelHash ?? input.modelHash,
    "buildIntentPosterior: queryEmbeddingInput.embedModelHash"
  );
  const promptHash = (input.promptHash != null)
    ? normalizeHashObject(input.promptHash, "buildIntentPosterior: queryEmbeddingInput.promptHash")
    : null;
  return {
    queryEmbedding,
    embedModelId,
    embedModelHash,
    ...(promptHash ? { promptHash } : {})
  };
}

function interactionLevelToNumber(level) {
  const s = String(level || "").toLowerCase();
  if (s === "low") return 0.2;
  if (s === "high") return 0.8;
  return 0.5;
}

function riskStrictnessToNumber(level) {
  const s = String(level || "").toLowerCase();
  if (s === "relaxed") return 0.2;
  if (s === "strict") return 0.8;
  return 0.5;
}

function normalizeControls(rawControls) {
  const c = isObj(rawControls) ? rawControls : {};
  return {
    density: clamp01(c.density),
    layoutBias: String(c.layoutBias || "balanced"),
    tone: String(c.tone || "neutral"),
    interactionLevel: String(c.interactionLevel || "medium"),
    latencyBudgetMs: Math.max(100, Math.min(30000, Math.floor(Number(c.latencyBudgetMs) || 1200))),
    riskStrictness: String(c.riskStrictness || "balanced")
  };
}

function normalizeIphDiffusionInference(rawInference, {
  iphModelHash = null
} = {}) {
  if (!isObj(rawInference)) {
    throw new Error("buildIntentPosterior: iph output requires diffusionInference object");
  }
  const mode = String(rawInference.mode || "").trim();
  if (!mode) {
    throw new Error("buildIntentPosterior: iph diffusionInference.mode required");
  }
  const samplerType = String(rawInference.samplerType || "").trim() || "none";
  if (!IPH_ALLOWED_SAMPLER_TYPES.has(samplerType)) {
    throw new Error(`buildIntentPosterior: unsupported iph samplerType '${samplerType}'`);
  }
  const scheduleType = String(rawInference.scheduleType || "").trim() || "none";
  if (!IPH_ALLOWED_SCHEDULE_TYPES.has(scheduleType)) {
    throw new Error(`buildIntentPosterior: unsupported iph scheduleType '${scheduleType}'`);
  }
  const needsStrictCompatibility =
    mode !== "emergency_linear_fallback" &&
    mode !== "linear_single_pass";

  const out = {
    mode,
    samplerType,
    scheduleType,
    ...(Number.isFinite(rawInference.steps) ? { steps: Math.max(0, Math.floor(Number(rawInference.steps))) } : {}),
    ...(Number.isFinite(rawInference.seed) ? { seed: Number(rawInference.seed) } : {})
  };

  if (rawInference.outputHash != null) {
    out.outputHash = normalizeHashObject(
      rawInference.outputHash,
      "buildIntentPosterior: iph diffusionInference.outputHash"
    );
  }

  if (needsStrictCompatibility) {
    out.targetSchemaHash = normalizeHashObject(
      rawInference.targetSchemaHash,
      "buildIntentPosterior: iph diffusionInference.targetSchemaHash"
    );
    out.conditionSchemaHash = normalizeHashObject(
      rawInference.conditionSchemaHash,
      "buildIntentPosterior: iph diffusionInference.conditionSchemaHash"
    );
    out.modelHash = normalizeHashObject(
      rawInference.modelHash ?? iphModelHash,
      "buildIntentPosterior: iph diffusionInference.modelHash"
    );
    if (out.targetSchemaHash.hex !== IPH_TARGET_SCHEMA_HASH_HEX) {
      throw new Error("buildIntentPosterior: iph targetSchemaHash mismatch");
    }
    if (out.conditionSchemaHash.hex !== IPH_CONDITION_SCHEMA_HASH_HEX) {
      throw new Error("buildIntentPosterior: iph conditionSchemaHash mismatch");
    }
    if (iphModelHash && out.modelHash.hex !== String(iphModelHash.hex || iphModelHash)) {
      throw new Error("buildIntentPosterior: iph energy refinement modelHash mismatch");
    }
  }

  return out;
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

  return out;
}

function defaultAtomsFromControls(controls) {
  const density = clamp01(controls?.density);
  const interaction = interactionLevelToNumber(controls?.interactionLevel);
  const risk = riskStrictnessToNumber(controls?.riskStrictness);
  const latencyNorm = clamp01(Number(controls?.latencyBudgetMs || 1200) / 4000);
  const fastIntent = 1 - latencyNorm;

  return [
    { atomId: "ui.dense", probability: density },
    { atomId: "interaction.high", probability: interaction },
    { atomId: "risk.strict", probability: risk },
    { atomId: "latency.fast", probability: fastIntent },
    { atomId: `layout.${String(controls?.layoutBias || "balanced")}`, probability: 0.9 },
    { atomId: `tone.${String(controls?.tone || "neutral")}`, probability: 0.9 }
  ];
}

function normalizeAtoms(atoms, controls) {
  if (!Array.isArray(atoms) || !atoms.length) return defaultAtomsFromControls(controls);
  const rows = [];
  for (const atom of atoms) {
    const atomId = String(atom?.atomId || "").trim();
    if (!atomId) continue;
    rows.push({ atomId, probability: clamp01(atom?.probability) });
  }
  rows.sort((a, b) => (b.probability - a.probability) || a.atomId.localeCompare(b.atomId));
  return rows.length ? rows : defaultAtomsFromControls(controls);
}

function normalizeCapabilityRequirements(requirements, text) {
  const rows = Array.isArray(requirements) ? requirements : capabilityRequirementFromText(text);
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const effectType = String(row?.effectType || "").trim();
    if (!effectType) continue;
    if (seen.has(effectType)) continue;
    seen.add(effectType);
    out.push({
      effectType,
      required: !!row?.required,
      weight: clamp01(row?.weight)
    });
  }
  out.sort((a, b) => a.effectType.localeCompare(b.effectType));
  return out;
}

function normalizeUncertainty(uncertainty, controls) {
  if (isObj(uncertainty)) {
    return {
      intent: clamp01(uncertainty.intent),
      capability: clamp01(uncertainty.capability),
      overall: clamp01(uncertainty.overall)
    };
  }

  const density = clamp01(controls?.density);
  const interaction = interactionLevelToNumber(controls?.interactionLevel);
  const risk = riskStrictnessToNumber(controls?.riskStrictness);
  const centerDistance = Math.abs(density - 0.5) + Math.abs(interaction - 0.5) + Math.abs(risk - 0.5);
  const confidence = clamp01(centerDistance / 1.5);
  const u = Number((1 - confidence).toFixed(6));
  return { intent: u, capability: u, overall: u };
}

function embeddingPrefix(queryEmbedding, maxDim = 16) {
  const n = Math.max(0, Math.min(maxDim, queryEmbedding.length));
  const out = [];
  for (let i = 0; i < n; i++) out.push(Number(queryEmbedding[i].toFixed(6)));
  return out;
}

function l2norm(vec) {
  let s = 0;
  for (let i = 0; i < vec.length; i++) s += vec[i] * vec[i];
  return Math.sqrt(s);
}

function normalizeIphOutput(rawOutput, text) {
  if (!isObj(rawOutput)) {
    throw new Error("buildIntentPosterior: iphProvider.infer must return an object");
  }
  if (!isObj(rawOutput.controls)) {
    throw new Error("buildIntentPosterior: iph output controls object required");
  }
  for (const key of IPH_REQUIRED_CONTROL_FIELDS) {
    if (!(key in rawOutput.controls)) {
      throw new Error(`buildIntentPosterior: iph output controls.${key} required`);
    }
  }
  if (!Array.isArray(rawOutput.atoms)) {
    throw new Error("buildIntentPosterior: iph output atoms[] required");
  }
  if (!Array.isArray(rawOutput.capabilityRequirements)) {
    throw new Error("buildIntentPosterior: iph output capabilityRequirements[] required");
  }
  if (!isObj(rawOutput.uncertainty)) {
    throw new Error("buildIntentPosterior: iph output uncertainty object required");
  }
  const controls = normalizeControls(rawOutput.controls);
  const iphModelHash = isObj(rawOutput.iphModelHash) ? rawOutput.iphModelHash : null;
  const iphInference = isObj(rawOutput.diffusionInference)
    ? rawOutput.diffusionInference
    : (isObj(rawOutput.inference) ? rawOutput.inference : null);
  const normalizedInference = normalizeIphDiffusionInference(iphInference, {
    iphModelHash
  });
  const atoms = normalizeAtoms(rawOutput.atoms, controls);
  const capabilityRequirements = normalizeCapabilityRequirements(rawOutput.capabilityRequirements, text);
  const uncertainty = normalizeUncertainty(rawOutput.uncertainty, controls);
  const outputHash = hashIphOutputPayload({
    controls,
    atoms,
    capabilityRequirements,
    uncertainty
  });
  if (
    normalizedInference.outputHash &&
    normalizedInference.outputHash.hex !== outputHash.hex
  ) {
    throw new Error("buildIntentPosterior: iph diffusionInference.outputHash mismatch");
  }
  return {
    schemaVersion: Number.isFinite(rawOutput.schemaVersion) ? Number(rawOutput.schemaVersion) : 1,
    controls,
    atoms,
    uncertainty,
    capabilityRequirements,
    iphModelId: String(rawOutput.iphModelId || "intent-controls-linear-v0"),
    iphModelHash,
    iphInference: {
      ...normalizedInference,
      outputHash
    },
    promptHash: isObj(rawOutput.promptHash)
      ? rawOutput.promptHash
      : { alg: "sha256", hex: sha256HexString(String(text || "")) }
  };
}

export async function buildIntentPosterior({
  intentText,
  nowIso,
  envContext = null,
  policyContext = null,
  embedProvider,
  iphProvider,
  queryEmbeddingInput = null,
  samplingSeed = null
} = {}) {
  const createdAt = String(nowIso || new Date().toISOString());
  const text = String(intentText || "");
  if (!text.trim()) throw new Error("buildIntentPosterior: intentText required");
  const providedQueryEmbedding = queryEmbeddingInput != null
    ? normalizeQueryEmbeddingInput(queryEmbeddingInput)
    : null;
  if (!providedQueryEmbedding && (!embedProvider || typeof embedProvider.embed !== "function")) {
    throw new Error("buildIntentPosterior: embedProvider.embed required");
  }
  if (!iphProvider || typeof iphProvider.infer !== "function") {
    throw new Error("buildIntentPosterior: iphProvider.infer required");
  }

  const embedRes = providedQueryEmbedding || await embedProvider.embed({ text, nowIso: createdAt });
  const queryEmbedding = embedRes?.queryEmbedding ?? embedRes?.embedding;
  ensureFiniteFloat32(queryEmbedding, "buildIntentPosterior: query embedding");
  const embedModelId = String(embedRes?.embedModelId || "");
  const embedModelHash = isObj(embedRes?.embedModelHash)
    ? embedRes.embedModelHash
    : normalizeHashObject(embedRes?.embedModelHash, "buildIntentPosterior: embedModelHash");

  const iphRaw = await iphProvider.infer({
    text,
    nowIso: createdAt,
    envContext,
    policyContext,
    ...(Number.isFinite(samplingSeed) ? { samplingSeed: Math.floor(Number(samplingSeed)) } : {}),
    queryEmbedding,
    embedding: {
      embedModelId,
      embedModelHash,
      dim: queryEmbedding.length
    }
  });
  const iph = normalizeIphOutput(iphRaw, text);

  const queryEmbeddingHash = {
    alg: "sha256",
    hex: sha256HexBytes(
      new Uint8Array(
        queryEmbedding.buffer.slice(
          queryEmbedding.byteOffset,
          queryEmbedding.byteOffset + queryEmbedding.byteLength
        )
      )
    )
  };

  const semanticFeatures = {
    dim: queryEmbedding.length,
    norm: Number(l2norm(queryEmbedding).toFixed(6)),
    embeddingPrefix: embeddingPrefix(queryEmbedding, 16)
  };

  const posteriorId = `intent_${sha256HexJSON({
    createdAt,
    text,
    queryEmbeddingHash: queryEmbeddingHash.hex,
    iphPromptHash: String(iph?.promptHash?.hex || "")
  }).slice(0, 12)}`;

  return {
    posteriorId,
    createdAt,
    intentTextHash: { alg: "sha256", hex: sha256HexString(text) },
    atoms: iph.atoms,
    controls: iph.controls,
    uncertainty: iph.uncertainty,
    capabilityRequirements: iph.capabilityRequirements,
    semanticFeatures,
    embedding: {
      embedModelId,
      embedModelHash,
      queryEmbeddingHash,
      dim: queryEmbedding.length,
      ...(embedRes?.promptHash ? { promptHash: embedRes.promptHash } : {})
    },
    provenance: {
      intentPosteriorVersion: "dream.intent-posterior.v0",
      iphSchemaVersion: iph.schemaVersion,
      iphModelId: iph.iphModelId,
      ...(iph.iphModelHash ? { iphModelHash: iph.iphModelHash } : {}),
      ...(iph.iphInference ? { iphInference: iph.iphInference } : {}),
      promptHash: iph.promptHash
    },
    // Runtime-only field for downstream operator scoring; not for persisted schema payloads.
    queryEmbedding
  };
}
