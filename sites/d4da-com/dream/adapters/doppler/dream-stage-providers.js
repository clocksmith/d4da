import { sha256HexJSON } from "../../core/util/hash.js";
import {
  SYNTHESIS_FEATURE_IDS,
  validateSynthesisMixerModel,
  buildSeededSynthesisProposals
} from "../../core/runtime/synthesis-model.js";
import {
  DIFFUSION_BRIDGE_FEATURE_IDS,
  inferDiffusionBridgeSeedsFromModel
} from "../../core/runtime/energy-bridge-model.js";
import { composeWithLinearEbrm } from "../../core/runtime/compose-with-ebrm.js";
import { intentControlsFromTaskContract } from "../../core/runtime/task-contract-adapter.js";

function isObj(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

function safeArray(x) {
  return Array.isArray(x) ? x : [];
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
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

function cloneJSON(value) {
  return JSON.parse(JSON.stringify(value));
}

function pipelineFeatureIds(pipeline, fallbackIds) {
  const ids = safeArray(pipeline?.model?.mainHead?.featureIds).map(String);
  if (ids.length) return ids;
  const manifestMainIds = safeArray(pipeline?.manifest?.mainHead?.featureIds).map(String);
  if (manifestMainIds.length) return manifestMainIds;
  const legacy = safeArray(pipeline?.model?.featureIds).map(String);
  if (legacy.length) return legacy;
  const manifestLegacy = safeArray(pipeline?.manifest?.featureIds).map(String);
  if (manifestLegacy.length) return manifestLegacy;
  return safeArray(fallbackIds).map(String);
}

const ROW_SCORER_MODEL_TYPES = new Set([
  "energy_row_head",
  "energy-row-head",
  "dream_energy_head",
  "dream-energy-head",
  "d1-to2-bridge-diffusion",
  "synthesis-mixer-diffusion",
  "ebrm-diffusion"
]);

function canScoreRows(pipeline) {
  if (!pipeline || typeof pipeline.infer !== "function") return false;
  if (typeof pipeline.scoreRows === "function") return true;
  const modelType = String(pipeline?.model?.modelType || pipeline?.manifest?.modelType || "");
  if (ROW_SCORER_MODEL_TYPES.has(modelType)) return true;
  return (
    safeArray(pipeline?.model?.mainHead?.featureIds).length > 0 &&
    safeArray(pipeline?.model?.mainHead?.weights).length > 0
  );
}

function requireFiniteNumericArray(values, label) {
  if (!Array.isArray(values) || !values.length) {
    throw new Error(`${label}: non-empty numeric array required`);
  }
  const out = values.map(Number);
  for (const value of out) {
    if (!Number.isFinite(value)) {
      throw new Error(`${label}: non-finite numeric value`);
    }
  }
  return out;
}

function resolveDiffusionStageModelFromPipeline({
  dopplerPipeline,
  stageLabel,
  expectedSourceModelType
} = {}) {
  if (!isObj(dopplerPipeline)) {
    throw new Error(`${stageLabel}: Doppler pipeline required`);
  }

  const manifest = isObj(dopplerPipeline?.manifest) ? dopplerPipeline.manifest : null;
  const modelDoc = (
    isObj(manifest) &&
    Array.isArray(manifest?.featureIds) &&
    Array.isArray(manifest?.weights)
  ) ? manifest : (
    isObj(dopplerPipeline?.model) ? dopplerPipeline.model : null
  );

  if (!isObj(modelDoc)) {
    throw new Error(
      `${stageLabel}: pipeline manifest/model with featureIds+weights required`
    );
  }

  const sourceModelType = String(
    modelDoc?.sourceModelType ||
    manifest?.sourceModelType ||
    modelDoc?.modelType ||
    manifest?.modelType ||
    ""
  ).toLowerCase();
  const modelType = String(
    modelDoc?.modelType ||
    manifest?.modelType ||
    ""
  ).toLowerCase();
  const expected = String(expectedSourceModelType || "").toLowerCase();

  if (!expected) {
    throw new Error(`${stageLabel}: expectedSourceModelType required`);
  }
  if (sourceModelType !== expected && modelType !== expected) {
    throw new Error(
      `${stageLabel}: diffusion-only runtime requires sourceModelType=${expected} ` +
      `(got sourceModelType="${sourceModelType || "(missing)"}", modelType="${modelType || "(missing)"}")`
    );
  }

  const diffusionHeads = isObj(modelDoc?.diffusionHeads)
    ? cloneJSON(modelDoc.diffusionHeads)
    : (isObj(manifest?.diffusionHeads) ? cloneJSON(manifest.diffusionHeads) : null);
  if (!isObj(diffusionHeads?.denoiserX0)) {
    throw new Error(`${stageLabel}: diffusionHeads.denoiserX0 required for diffusion runtime`);
  }

  const featureIds = safeArray(modelDoc?.featureIds).map(String);
  const weights = requireFiniteNumericArray(modelDoc?.weights, `${stageLabel}: weights`);
  if (!featureIds.length || featureIds.length !== weights.length) {
    throw new Error(`${stageLabel}: featureIds/weights length mismatch`);
  }

  const modelHash = normalizeHash(
    modelDoc?.modelHash ?? manifest?.modelHash,
    `${stageLabel}: modelHash`
  );

  return {
    version: Number.isFinite(modelDoc?.version) ? Number(modelDoc.version) : 1,
    modelType: expected,
    sourceModelType: expected,
    modelId: String(modelDoc?.modelId || manifest?.modelId || `${stageLabel}.diffusion.v0`),
    modelHash,
    featureIds,
    weights,
    bias: Number.isFinite(Number(modelDoc?.bias)) ? Number(modelDoc.bias) : 0,
    minScore: Number.isFinite(Number(modelDoc?.minScore)) ? Number(modelDoc.minScore) : 0,
    maxPool: Number.isFinite(Number(modelDoc?.maxPool)) ? Number(modelDoc.maxPool) : 64,
    defaultTopK: Number.isFinite(Number(modelDoc?.defaultTopK)) ? Number(modelDoc.defaultTopK) : 8,
    maxCandidates: Number.isFinite(Number(modelDoc?.maxCandidates)) ? Number(modelDoc.maxCandidates) : 8,
    diffusionHeads
  };
}

function resolveComposeSourceModelType(model, manifest = null) {
  const modelType = String(model?.modelType || manifest?.modelType || "").toLowerCase();
  const sourceModelType = String(model?.sourceModelType || manifest?.sourceModelType || modelType).toLowerCase();
  const hasComposeEnergyHeads = (
    safeArray(model?.localHead?.featureIds).length > 0 ||
    safeArray(model?.treeHead?.featureIds).length > 0 ||
    safeArray(model?.consistencyHead?.featureIds).length > 0 ||
    safeArray(manifest?.localHead?.featureIds).length > 0 ||
    safeArray(manifest?.treeHead?.featureIds).length > 0 ||
    safeArray(manifest?.consistencyHead?.featureIds).length > 0
  );
  if (modelType === "energy_row_head" || modelType === "energy-row-head") {
    if (sourceModelType === "ebrm-diffusion") {
      return sourceModelType;
    }
    // Some conversion manifests omit sourceModelType; infer compose family from required EBRM heads.
    if (hasComposeEnergyHeads) {
      return "ebrm-diffusion";
    }
    if (sourceModelType !== "ebrm-diffusion") {
      throw new Error(
        "createDopplerEnergyComposeProvider: diffusion-only runtime requires sourceModelType=ebrm-diffusion for compose"
      );
    }
    return "ebrm-diffusion";
  }
  if (sourceModelType !== "ebrm-diffusion" && modelType !== "ebrm-diffusion") {
    throw new Error(
      "createDopplerEnergyComposeProvider: diffusion-only runtime requires ebrm-diffusion compose model type"
    );
  }
  return "ebrm-diffusion";
}

function resolveComposeModelFromPipeline({
  dopplerPipeline,
  stageLabel = "createDopplerEnergyComposeProvider",
  modelId = null,
  modelHash = null
} = {}) {
  if (!isObj(dopplerPipeline)) {
    throw new Error(`${stageLabel}: Doppler pipeline required`);
  }
  const manifest = isObj(dopplerPipeline?.manifest) ? dopplerPipeline.manifest : null;
  const modelDoc = (
    isObj(manifest) &&
    Array.isArray(manifest?.featureIds) &&
    Array.isArray(manifest?.weights)
  ) ? manifest : (
    isObj(dopplerPipeline?.model) ? dopplerPipeline.model : null
  );
  if (!isObj(modelDoc)) {
    throw new Error(`${stageLabel}: compose pipeline manifest/model with featureIds+weights required`);
  }
  const sourceModelType = resolveComposeSourceModelType(modelDoc, manifest);
  if (sourceModelType !== "ebrm-diffusion") {
    throw new Error(`${stageLabel}: compose sourceModelType must resolve to ebrm-diffusion`);
  }

  const diffusionHeads = isObj(modelDoc?.diffusionHeads)
    ? cloneJSON(modelDoc.diffusionHeads)
    : (isObj(manifest?.diffusionHeads) ? cloneJSON(manifest.diffusionHeads) : null);
  if (!isObj(diffusionHeads?.eGlobalDenoiserX0)) {
    throw new Error(
      `${stageLabel}: compose diffusion model requires diffusionHeads.eGlobalDenoiserX0`
    );
  }

  const composeModelHash = normalizeHash(
    modelHash || modelDoc?.modelHash || manifest?.modelHash,
    `${stageLabel}: modelHash`
  );
  return {
    version: Number.isFinite(modelDoc?.version) ? Number(modelDoc.version) : 1,
    modelType: "ebrm-diffusion",
    sourceModelType: "ebrm-diffusion",
    modelId: String(modelId || modelDoc?.modelId || manifest?.modelId || "dream-ebrm-diffusion-v0"),
    modelHash: composeModelHash,
    featureIds: safeArray(modelDoc?.featureIds).map(String),
    weights: requireFiniteNumericArray(modelDoc?.weights, `${stageLabel}: weights`),
    bias: Number.isFinite(Number(modelDoc?.bias)) ? Number(modelDoc.bias) : 0,
    localHead: cloneJSON(modelDoc?.localHead || manifest?.localHead || null),
    treeHead: cloneJSON(modelDoc?.treeHead || manifest?.treeHead || null),
    consistencyHead: cloneJSON(modelDoc?.consistencyHead || manifest?.consistencyHead || null),
    diffusionHeads
  };
}

function featureArrayForIds({ featureMap, featureIds }) {
  return safeArray(featureIds).map((id) => Number(featureMap.get(id) || 0));
}

function hasHeadFeatureIds(pipeline, headId) {
  return safeArray(pipeline?.model?.[headId]?.featureIds).length > 0;
}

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
const IPH_ALLOWED_SAMPLER_TYPES = new Set(["iterative_linear_x0", "iterative_neural_x0", "ddim", "ddpm", "ancestral"]);
const IPH_ALLOWED_SCHEDULE_TYPES = new Set(["vp", "ve", "cosine", "linear"]);
const IPH_REQUIRED_CONTROL_FIELDS = Object.freeze([
  "density",
  "layoutBias",
  "tone",
  "interactionLevel",
  "latencyBudgetMs",
  "riskStrictness"
]);

const IPH_TYPED_PIPELINE_MODEL_TYPES = new Set([
  "intent_posterior_head",
  "intent-posterior-head",
  "dream_typed_intent_posterior_head",
  "dream-typed-intent-posterior-head"
]);
const IPH_AR_PIPELINE_MODEL_TYPES = new Set([
  "structured_json_head",
  "structured-json-head",
  "dream_structured",
  "dream-structured",
  "dream_intent_posterior_head",
  "dream-intent-posterior-head"
]);
const IPH_PIPELINE_INFER_QUEUE = new WeakMap();
const IPH_PROFILE_TABLE = Object.freeze([
  {
    id: 1,
    label: "quick_action",
    controls: { density: 0.6, layoutBias: "focus", tone: "neutral", interactionLevel: "low", latencyBudgetMs: 450, riskStrictness: "balanced" }
  },
  {
    id: 2,
    label: "guided_task",
    controls: { density: 0.55, layoutBias: "focus", tone: "assistive", interactionLevel: "medium", latencyBudgetMs: 700, riskStrictness: "balanced" }
  },
  {
    id: 3,
    label: "rich_planning",
    controls: { density: 0.75, layoutBias: "pipeline", tone: "assistive", interactionLevel: "high", latencyBudgetMs: 1400, riskStrictness: "balanced" }
  },
  {
    id: 4,
    label: "creative_mode",
    controls: { density: 0.65, layoutBias: "balanced", tone: "expressive", interactionLevel: "high", latencyBudgetMs: 1800, riskStrictness: "relaxed" }
  },
  {
    id: 5,
    label: "balanced_default",
    controls: { density: 0.5, layoutBias: "balanced", tone: "neutral", interactionLevel: "medium", latencyBudgetMs: 1100, riskStrictness: "balanced" }
  },
  {
    id: 6,
    label: "strict_guarded",
    controls: { density: 0.4, layoutBias: "focus", tone: "neutral", interactionLevel: "low", latencyBudgetMs: 900, riskStrictness: "strict" }
  }
]);

function queueIntentPosteriorInfer(pipeline, work) {
  const nextWork = typeof work === "function" ? work : () => work;
  const prev = IPH_PIPELINE_INFER_QUEUE.get(pipeline) || Promise.resolve();
  const run = prev.then(nextWork, nextWork);
  IPH_PIPELINE_INFER_QUEUE.set(
    pipeline,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  return run;
}

function resolvePipelineModelType(pipeline) {
  return String(pipeline?.model?.modelType || pipeline?.manifest?.modelType || "");
}

function requireIntentPosteriorHeadPipeline(dopplerPipeline) {
  if (!dopplerPipeline) {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: Doppler pipeline required"
    );
  }
  const modelType = resolvePipelineModelType(dopplerPipeline).toLowerCase();
  if (IPH_TYPED_PIPELINE_MODEL_TYPES.has(modelType) && typeof dopplerPipeline.infer === "function") {
    return { pipeline: dopplerPipeline, mode: "typed" };
  }
  if (IPH_AR_PIPELINE_MODEL_TYPES.has(modelType) && typeof dopplerPipeline.generate === "function") {
    return { pipeline: dopplerPipeline, mode: "ar_logit_single_token" };
  }
  if (IPH_TYPED_PIPELINE_MODEL_TYPES.has(modelType)) {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: typed intent pipeline requires infer(input)"
    );
  }
  if (IPH_AR_PIPELINE_MODEL_TYPES.has(modelType)) {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: AR intent pipeline requires generate(prompt, options)"
    );
  }
  throw new Error(
    `createDopplerIntentPosteriorHeadProvider: unsupported pipeline modelType '${modelType}'; ` +
    "expected typed intent head or AR dream/structured intent head"
  );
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

function uncertaintyNormFromControls(controls) {
  const density = clamp01(controls?.density);
  const interaction = interactionLevelToNumber(controls?.interactionLevel);
  const risk = riskStrictnessToNumber(controls?.riskStrictness);
  const centerDistance = Math.abs(density - 0.5) + Math.abs(interaction - 0.5) + Math.abs(risk - 0.5);
  const confidence = clamp01(centerDistance / 1.5);
  return Number((1 - confidence).toFixed(6));
}

function atomsFromControls(controls) {
  const latencyNorm = clamp01((Number(controls?.latencyBudgetMs || 1200) - 250) / 2750);
  return [
    { atomId: "ui.dense", probability: clamp01(controls?.density) },
    { atomId: "interaction.high", probability: interactionLevelToNumber(controls?.interactionLevel) },
    { atomId: "risk.strict", probability: riskStrictnessToNumber(controls?.riskStrictness) },
    { atomId: "latency.fast", probability: clamp01(1 - latencyNorm) },
    { atomId: `layout.${String(controls?.layoutBias || "balanced")}`, probability: 0.9 },
    { atomId: `tone.${String(controls?.tone || "neutral")}`, probability: 0.9 }
  ].sort((a, b) => (b.probability - a.probability) || String(a.atomId).localeCompare(String(b.atomId)));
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
  out.sort((a, b) => String(a.effectType).localeCompare(String(b.effectType)));
  return out;
}

function buildArIntentProfilePrompt({
  text,
  envContext,
  policyContext,
  queryEmbedding,
  embedding,
  samplingSeed = null
} = {}) {
  const embeddingValues = (queryEmbedding instanceof Float32Array)
    ? Array.from(queryEmbedding)
    : (Array.isArray(queryEmbedding) ? queryEmbedding : []);
  const profileLines = IPH_PROFILE_TABLE.map((p) => {
    const c = p.controls;
    return `${p.id}=${p.label}|density:${c.density}|layout:${c.layoutBias}|tone:${c.tone}|interaction:${c.interactionLevel}|latency:${c.latencyBudgetMs}|risk:${c.riskStrictness}`;
  }).join("\n");
  return [
    "You are Dream intent classifier.",
    "Choose exactly one profile id for the request.",
    `Allowed profile ids: ${IPH_PROFILE_TABLE.map((p) => p.id).join(", ")}.`,
    "Output rule: return one digit only, no prose, no punctuation.",
    "Profiles:",
    profileLines,
    `Policy: network=${String(policyContext?.modes?.network || "unknown")}, execution=${String(policyContext?.modes?.execution || "unknown")}`,
    `Env effects: ${safeArray(envContext?.supportedEffectTypes).map(String).sort().join(",") || "(none)"}`,
    `Embed: model=${String(embedding?.embedModelId || "")}, dim=${Number(queryEmbedding?.length || embedding?.dim || 0)}, prefix=${embeddingValues.slice(0, 8).map((v) => Number(v.toFixed(5))).join(",")}`,
    ...(Number.isFinite(samplingSeed) ? [`Seed: ${Math.floor(Number(samplingSeed))}`] : []),
    `Intent: ${String(text || "")}`,
    "ProfileId:"
  ].join("\n");
}

function parseProfileId(rawText) {
  const text = String(rawText || "");
  const digit = text.match(/[1-9]/);
  if (digit) return Number(digit[0]);
  const letter = text.match(/[A-Fa-f]/);
  if (letter) return letter[0].toUpperCase().charCodeAt(0) - "A".charCodeAt(0) + 1;
  return null;
}

async function decodeSingleTokenChoice({ pipeline, prompt, samplingSeed = null } = {}) {
  if (!pipeline || typeof pipeline.generate !== "function") {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: AR pipeline generate(prompt, options) required"
    );
  }
  if (typeof pipeline.reset === "function") pipeline.reset();
  const options = {
    maxTokens: 1,
    temperature: 0,
    useChatTemplate: false
  };
  if (Number.isFinite(samplingSeed)) {
    options.seed = Math.floor(Number(samplingSeed));
  }
  let raw = "";
  for await (const chunk of pipeline.generate(String(prompt || ""), options)) {
    raw += String(chunk || "");
    if (raw.trim().length) break;
  }
  return raw;
}

function createDopplerEbrmScorer(dopplerPipeline) {
  const mainFeatureIds = pipelineFeatureIds(dopplerPipeline, []);
  if (!mainFeatureIds.length) {
    throw new Error("createDopplerEbrmScorer: pipeline main featureIds required");
  }
  const localFeatureIds = safeArray(dopplerPipeline?.model?.localHead?.featureIds).map(String);
  const treeFeatureIds = safeArray(dopplerPipeline?.model?.treeHead?.featureIds).map(String);
  const consistencyFeatureIds = safeArray(dopplerPipeline?.model?.consistencyHead?.featureIds).map(String);
  const cache = new Map();

  function rowFeaturesForIds({ row, featureIds }) {
    if (row?.featureMap instanceof Map) {
      return featureArrayForIds({ featureMap: row.featureMap, featureIds });
    }
    if (Array.isArray(row?.featureVector)) {
      const vec = row.featureVector.map(Number);
      if (vec.length !== featureIds.length) {
        throw new Error("createDopplerEbrmScorer: local featureVector length mismatch");
      }
      return vec;
    }
    throw new Error("createDopplerEbrmScorer: local row requires featureMap or featureVector");
  }

  async function scoreHead({ head, featureIds, featureMap }) {
    if (!safeArray(featureIds).length) return 0;
    const features = featureArrayForIds({ featureMap, featureIds });
    const cacheKey = sha256HexJSON({ head, features });
    if (cache.has(cacheKey)) return cache.get(cacheKey);

    const res = await dopplerPipeline.infer({
      rows: [{ rowId: cacheKey, features }],
      head,
      activation: "linear",
      backend: "auto"
    });
    const rows = safeArray(res?.rows);
    const row = rows.find((r) => String(r?.rowId || "") === cacheKey) || rows[0] || null;
    const score = Number(row?.score);
    const out = Number.isFinite(score) ? score : 0;
    cache.set(cacheKey, out);
    return out;
  }

  async function scoreRowsForHead({ head, featureIds, rows }) {
    if (!safeArray(featureIds).length) {
      return rows.map((row) => ({ rowId: String(row?.rowId || ""), score: 0 }));
    }
    const pending = [];
    const resolved = new Map();

    for (const row of safeArray(rows)) {
      const rowId = String(row?.rowId || "");
      if (!rowId) continue;
      const features = rowFeaturesForIds({ row, featureIds });
      const cacheKey = sha256HexJSON({ head, features });
      if (cache.has(cacheKey)) {
        resolved.set(rowId, cache.get(cacheKey));
      } else {
        pending.push({ rowId, cacheKey, features });
      }
    }

    if (pending.length) {
      const inferRows = pending.map((row) => ({ rowId: row.cacheKey, features: row.features }));
      const res = await dopplerPipeline.infer({
        rows: inferRows,
        head,
        activation: "linear",
        backend: "auto"
      });
      const scoreByCacheKey = new Map();
      for (const row of safeArray(res?.rows)) {
        const key = String(row?.rowId || "");
        if (!key) continue;
        const score = Number(row?.score);
        scoreByCacheKey.set(key, Number.isFinite(score) ? score : 0);
      }
      for (const row of pending) {
        const score = Number(scoreByCacheKey.get(row.cacheKey) ?? 0);
        cache.set(row.cacheKey, score);
        resolved.set(row.rowId, score);
      }
    }

    return safeArray(rows).map((row) => ({
      rowId: String(row?.rowId || ""),
      score: Number(resolved.get(String(row?.rowId || "")) ?? 0)
    }));
  }

  return {
    async score({ featureMap } = {}) {
      if (!(featureMap instanceof Map)) {
        throw new Error("createDopplerEbrmScorer.score: featureMap (Map) required");
      }
      const mainEnergy = await scoreHead({
        head: "main",
        featureIds: mainFeatureIds,
        featureMap
      });
      const treeHeadEnergy = await scoreHead({
        head: "tree",
        featureIds: treeFeatureIds,
        featureMap
      });
      const consistencyHeadEnergy = await scoreHead({
        head: "consistency",
        featureIds: consistencyFeatureIds,
        featureMap
      });
      return {
        mainEnergy,
        treeHeadEnergy,
        consistencyHeadEnergy
      };
    },
    async scoreLocal({ rows } = {}) {
      return {
        rows: await scoreRowsForHead({
          head: "local",
          featureIds: localFeatureIds,
          rows: safeArray(rows)
        })
      };
    }
  };
}

function candidatePoolFromRegistry({ componentRegistry, policy, envCaps }) {
  if (!componentRegistry || typeof componentRegistry.listAdmissible !== "function") {
    throw new Error("candidatePoolFromRegistry: componentRegistry.listAdmissible required");
  }
  const { manifests } = componentRegistry.listAdmissible({ policy, envCaps });
  const out = [];
  for (const manifest of safeArray(manifests)) {
    const ports = safeArray(manifest?.ports);
    out.push({
      candidateId: `${String(manifest?.componentId || "")}@${String(manifest?.version || "")}`,
      componentId: String(manifest?.componentId || ""),
      version: String(manifest?.version || ""),
      displayName: String(manifest?.displayName || manifest?.componentId || ""),
      tags: safeArray(manifest?.tags).map(String),
      effectsEnvelope: safeArray(manifest?.effects?.envelope).map(String),
      inPorts: ports
        .filter((p) => String(p?.direction || "").toLowerCase() === "in")
        .map((p) => ({ portId: String(p?.portId || ""), type: String(p?.type || "") })),
      outPorts: ports
        .filter((p) => String(p?.direction || "").toLowerCase() === "out")
        .map((p) => ({ portId: String(p?.portId || ""), type: String(p?.type || "") }))
    });
  }
  return out;
}

function buildIntentHeadInput({ text, envContext, policyContext, queryEmbedding, embedding, samplingSeed = null }) {
  const embeddingValues = (queryEmbedding instanceof Float32Array)
    ? Array.from(queryEmbedding)
    : (Array.isArray(queryEmbedding) ? queryEmbedding : []);
  return {
    schemaVersion: 1,
    task: "dream.intent_posterior_head.v0",
    input: {
      text: String(text || ""),
      envContext: cloneJSON(envContext || {}),
      policyContext: cloneJSON(policyContext || {}),
      queryEmbedding: embeddingValues.map((v) => Number(v)),
      embedding: {
        embedModelId: String(embedding?.embedModelId || ""),
        embedModelHash: cloneJSON(embedding?.embedModelHash || null),
        dim: Number(queryEmbedding?.length || embedding?.dim || embeddingValues.length || 0)
      },
      ...(Number.isFinite(samplingSeed) ? { samplingSeed: Math.floor(Number(samplingSeed)) } : {})
    },
    outputContract: {
      targetSchemaHash: { alg: "sha256", hex: IPH_TARGET_SCHEMA_HASH_HEX },
      conditionSchemaHash: { alg: "sha256", hex: IPH_CONDITION_SCHEMA_HASH_HEX }
    },
    decode: {
      mode: "single_pass_typed",
      autoregressive: false
    }
  };
}

function validateIphInputContract({
  text,
  envContext,
  policyContext,
  queryEmbedding,
  embedding
} = {}) {
  if (!String(text || "").trim()) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: infer requires non-empty text");
  }
  if (!isObj(envContext)) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: infer requires envContext object");
  }
  if (!isObj(policyContext)) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: infer requires policyContext object");
  }
  if (!(queryEmbedding instanceof Float32Array)) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: infer requires queryEmbedding Float32Array");
  }
  if (!isObj(embedding)) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: infer requires embedding metadata");
  }
  if (!String(embedding.embedModelId || "").trim()) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: embedding.embedModelId required");
  }
  normalizeHash(embedding.embedModelHash, "createDopplerIntentPosteriorHeadProvider: embedding.embedModelHash");
}

function normalizeIphDiffusionInference(info, { expectedModelHashHex } = {}) {
  if (!isObj(info)) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: output.diffusionInference object required");
  }
  const samplerType = String(info.samplerType || "").trim();
  if (!IPH_ALLOWED_SAMPLER_TYPES.has(samplerType)) {
    throw new Error(
      `createDopplerIntentPosteriorHeadProvider: unsupported diffusion samplerType '${samplerType}'`
    );
  }
  const scheduleType = String(info.scheduleType || "").trim();
  if (!IPH_ALLOWED_SCHEDULE_TYPES.has(scheduleType)) {
    throw new Error(
      `createDopplerIntentPosteriorHeadProvider: unsupported diffusion scheduleType '${scheduleType}'`
    );
  }
  const targetSchemaHash = normalizeHash(
    info.targetSchemaHash,
    "createDopplerIntentPosteriorHeadProvider: diffusionInference.targetSchemaHash"
  );
  const conditionSchemaHash = normalizeHash(
    info.conditionSchemaHash,
    "createDopplerIntentPosteriorHeadProvider: diffusionInference.conditionSchemaHash"
  );
  if (targetSchemaHash.hex !== IPH_TARGET_SCHEMA_HASH_HEX) {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: target schema hash mismatch"
    );
  }
  if (conditionSchemaHash.hex !== IPH_CONDITION_SCHEMA_HASH_HEX) {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: condition schema hash mismatch"
    );
  }
  const modelHash = normalizeHash(
    info.modelHash ?? expectedModelHashHex,
    "createDopplerIntentPosteriorHeadProvider: diffusionInference.modelHash"
  );
  if (expectedModelHashHex && modelHash.hex !== expectedModelHashHex) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: diffusionInference.modelHash mismatch");
  }
  const outputHash = normalizeHash(
    info.outputHash,
    "createDopplerIntentPosteriorHeadProvider: diffusionInference.outputHash"
  );
  return {
    samplerType,
    scheduleType,
    targetSchemaHash,
    conditionSchemaHash,
    modelHash,
    outputHash
  };
}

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

function validateIphOutputContract(out, { expectedModelHashHex } = {}) {
  if (!isObj(out.controls)) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: output.controls object required");
  }
  for (const key of IPH_REQUIRED_CONTROL_FIELDS) {
    if (!(key in out.controls)) {
      throw new Error(`createDopplerIntentPosteriorHeadProvider: output.controls.${key} required`);
    }
  }
  if (!Array.isArray(out.atoms)) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: output.atoms array required");
  }
  if (!Array.isArray(out.capabilityRequirements)) {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: output.capabilityRequirements array required"
    );
  }
  if (!isObj(out.uncertainty)) {
    throw new Error("createDopplerIntentPosteriorHeadProvider: output.uncertainty object required");
  }
  const diffusionInference = normalizeIphDiffusionInference(out.diffusionInference, {
    expectedModelHashHex
  });
  const computedOutputHash = hashIphOutputPayload({
    controls: out.controls,
    atoms: safeArray(out.atoms),
    capabilityRequirements: safeArray(out.capabilityRequirements),
    uncertainty: out.uncertainty
  });
  if (diffusionInference.outputHash.hex !== computedOutputHash.hex) {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: diffusionInference.outputHash mismatch"
    );
  }
  return {
    schemaVersion: Number.isFinite(out.schemaVersion) ? Number(out.schemaVersion) : 1,
    controls: out.controls,
    atoms: safeArray(out.atoms),
    capabilityRequirements: safeArray(out.capabilityRequirements),
    uncertainty: out.uncertainty,
    diffusionInference: {
      ...diffusionInference,
      outputHash: computedOutputHash
    }
  };
}

export function createDopplerIntentPosteriorHeadProvider({
  dopplerPipeline = null,
  structuredProvider = null,
  modelId = null,
  modelHash = null
} = {}) {
  if (structuredProvider != null) {
    throw new Error(
      "createDopplerIntentPosteriorHeadProvider: structuredProvider injection is disabled; " +
      "provide a typed Doppler intentPosteriorHead pipeline instead"
    );
  }
  const resolved = requireIntentPosteriorHeadPipeline(dopplerPipeline);
  const typedPipeline = resolved.pipeline;
  const pipelineMode = resolved.mode;
  return {
    async infer({
      text,
      nowIso,
      envContext = null,
      policyContext = null,
      queryEmbedding = null,
      embedding = null,
      samplingSeed = null
    } = {}) {
      validateIphInputContract({
        text,
        envContext,
        policyContext,
        queryEmbedding,
        embedding
      });
      const inferInput = buildIntentHeadInput({
        text,
        envContext,
        policyContext,
        queryEmbedding,
        embedding,
        samplingSeed
      });
      return queueIntentPosteriorInfer(typedPipeline, async () => {
        const resolvedModelHash = (
          modelHash ??
          typedPipeline?.model?.modelHash ??
          typedPipeline?.manifest?.modelHash
        );
        const iphModelHashObj = normalizeHash(
          resolvedModelHash,
          "createDopplerIntentPosteriorHeadProvider: modelHash"
        );

        if (pipelineMode === "ar_logit_single_token") {
          const prompt = buildArIntentProfilePrompt({
            text,
            envContext,
            policyContext,
            queryEmbedding,
            embedding,
            samplingSeed
          });
          const rawChoice = await decodeSingleTokenChoice({
            pipeline: typedPipeline,
            prompt,
            samplingSeed
          });
          const profileId = parseProfileId(rawChoice);
          const selectedProfile = IPH_PROFILE_TABLE.find((p) => p.id === profileId) || IPH_PROFILE_TABLE[4];
          const controls = cloneJSON(selectedProfile.controls);
          const atoms = atomsFromControls(controls);
          const capabilityRequirements = capabilityRequirementFromText(text);
          const uncertaintyNorm = uncertaintyNormFromControls(controls);
          const uncertainty = {
            intent: uncertaintyNorm,
            capability: uncertaintyNorm,
            overall: uncertaintyNorm
          };
          return {
            schemaVersion: 1,
            controls,
            atoms,
            capabilityRequirements,
            uncertainty,
            diffusionInference: {
              mode: "linear_single_pass",
              samplerType: "none",
              scheduleType: "none",
              steps: 1
            },
            iphModelId: String(
              modelId ||
              typedPipeline?.model?.modelId ||
              typedPipeline?.manifest?.modelId ||
              "doppler-iph-ar"
            ),
            iphModelHash: iphModelHashObj,
            promptHash: {
              alg: "sha256",
              hex: sha256HexJSON({
                task: "dream.intent_profile_select.v0",
                prompt,
                rawChoice: String(rawChoice || ""),
                profileId: selectedProfile.id
              })
            }
          };
        }

        const res = await typedPipeline.infer({
          input: inferInput,
          nowIso
        });
        const out = isObj(res?.output) ? res.output : (isObj(res) ? res : {});
        const resModelHash = res?.modelHash ?? iphModelHashObj;
        const normalized = validateIphOutputContract(out, {
          expectedModelHashHex: normalizeHash(
            resModelHash,
            "createDopplerIntentPosteriorHeadProvider: modelHash"
          ).hex
        });
        return {
          schemaVersion: normalized.schemaVersion,
          controls: normalized.controls,
          atoms: normalized.atoms,
          capabilityRequirements: normalized.capabilityRequirements,
          uncertainty: normalized.uncertainty,
          diffusionInference: normalized.diffusionInference,
          iphModelId: String(
            res?.modelId ||
            modelId ||
            typedPipeline?.model?.modelId ||
            typedPipeline?.manifest?.modelId ||
            "doppler-iph"
          ),
          iphModelHash: iphModelHashObj,
          promptHash: normalizeHash(
            res?.promptHash ?? {
              alg: "sha256",
              hex: sha256HexJSON({ task: inferInput.task, input: inferInput.input, nowIso: String(nowIso || "") })
            },
            "createDopplerIntentPosteriorHeadProvider: promptHash"
          )
        };
      });
    }
  };
}

export function createDopplerDiffusionBridgeProvider({
  dopplerPipeline = null,
  structuredProvider = null,
  modelId = null,
  modelHash = null,
  maxTokens = 1024
} = {}) {
  const bridgeModel = resolveDiffusionStageModelFromPipeline({
    dopplerPipeline,
    stageLabel: "createDopplerDiffusionBridgeProvider",
    expectedSourceModelType: "d1-to2-bridge-diffusion"
  });
  if (structuredProvider != null) {
    throw new Error(
      "createDopplerDiffusionBridgeProvider: structuredProvider injection is disabled"
    );
  }
  return {
    async infer({
      intentText,
      nowIso,
      policy,
      envCaps,
      taskContract,
      componentRegistry
    } = {}) {
      const candidatePool = candidatePoolFromRegistry({ componentRegistry, policy, envCaps });
      if (!candidatePool.length) {
        throw new Error("createDopplerDiffusionBridgeProvider: no admissible components");
      }
      const inferred = inferDiffusionBridgeSeedsFromModel({
        model: {
          ...bridgeModel,
          ...(modelId ? { modelId: String(modelId) } : {}),
          ...(modelHash ? { modelHash: normalizeHash(modelHash, "createDopplerDiffusionBridgeProvider: modelHash") } : {})
        },
        intentText,
        nowIso,
        policy,
        envCaps,
        taskContract,
        candidatePool,
        allowLinearizedDiffusion: true
      });
      return inferred;
    }
  };
}

export function createDopplerSynthesisProvider({
  dopplerPipeline = null,
  structuredProvider = null,
  modelId = null,
  modelHash = null,
  maxTokens = 1024,
  maxCandidates = 16
} = {}) {
  if (structuredProvider != null) {
    throw new Error(
      "createDopplerSynthesisProvider: structuredProvider injection is disabled"
    );
  }
  const synthesisModel = validateSynthesisMixerModel(
    {
      ...resolveDiffusionStageModelFromPipeline({
        dopplerPipeline,
        stageLabel: "createDopplerSynthesisProvider",
        expectedSourceModelType: "synthesis-mixer-diffusion"
      }),
      ...(modelId ? { modelId: String(modelId) } : {}),
      ...(modelHash ? { modelHash: normalizeHash(modelHash, "createDopplerSynthesisProvider: modelHash") } : {})
    },
    { allowLinearizedDiffusion: true }
  );
  return {
    async synthesize({
      nowIso,
      intentText,
      policy,
      envCaps,
      componentRegistry,
      taskContract,
      conceptGraph,
      intentControls,
      seeds,
      selectionPriors,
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
        model: synthesisModel,
        maxSeedsForMerge: 4,
        salt: sha256HexJSON({
          nowIso: String(nowIso || ""),
          priorsId: selectionPriors?.priorsId || null,
          seedSetHash: seedSetHash?.hex || null,
          seedPolicyHash: seedPolicyHash?.hex || null
        })
      });
      if (!proposals.length) {
        return {
          schemaVersion: 1,
          candidates: [],
          provenance: {
            modelId: synthesisModel.modelId,
            modelHash: synthesisModel.modelHash,
            outputHash: {
              alg: "sha256",
              hex: sha256HexJSON({ candidates: [] })
            }
          }
        };
      }

      const intentTextValue = String(intentText || "");

      const modelMaxCandidates = Number.isFinite(synthesisModel?.maxCandidates)
        ? Number(synthesisModel.maxCandidates)
        : Number.POSITIVE_INFINITY;
      const cap = Math.max(
        1,
        Math.min(64, Math.min(Math.floor(Number(maxCandidates) || 16), Math.floor(modelMaxCandidates)))
      );
      const minScore = clamp01(synthesisModel?.minScore);

      const ranked = proposals
        .sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId))
        .filter((proposal) => proposal.score >= minScore)
        .slice(0, cap);

      const resolvedModelId = String(synthesisModel?.modelId || "doppler-e-synth");
      const resolvedModelHash = synthesisModel?.modelHash || null;
      const resolvedPromptHash = {
        alg: "sha256",
        hex: sha256HexJSON({
          task: "dream.e_synth.diffusion_sampler",
          intentText: intentTextValue,
          seedIds: safeArray(seeds).map((seed) => String(seed?.candidateId || "")).filter(Boolean),
          minScore,
          cap
        })
      };

      return {
        schemaVersion: 1,
        candidates: ranked,
        provenance: {
          modelId: String(resolvedModelId || "doppler-e-synth"),
          modelHash: normalizeHash(
            resolvedModelHash || {
              alg: "sha256",
              hex: sha256HexJSON({ mixerModelId: resolvedModelId || "doppler-e-synth" })
            },
            "createDopplerSynthesisProvider: modelHash"
          ),
          promptHash: normalizeHash(
            resolvedPromptHash || {
              alg: "sha256",
              hex: sha256HexJSON({ mixerModelId: resolvedModelId || "doppler-e-synth", intentText: intentTextValue })
            },
            "createDopplerSynthesisProvider: promptHash"
          ),
          sampling: synthesisModel?.diffusionHead
            ? {
              mode: synthesisModel.diffusionHead.denoiserKind === "mlp_v0"
                ? "neural_diffusion_sampler"
                : "linearized_diffusion_sampler",
              samplerType: synthesisModel.diffusionHead.sampler.type,
              scheduleType: synthesisModel.diffusionHead.artifactContract.scheduleType,
              targetSchemaHash: synthesisModel.diffusionHead.artifactContract.targetSchemaHash,
              conditionSchemaHash: synthesisModel.diffusionHead.artifactContract.conditionSchemaHash
            }
            : { mode: "linear_single_pass" },
          outputHash: {
            alg: "sha256",
            hex: sha256HexJSON({
              candidateIds: ranked.map((r) => r.candidateId),
              scores: ranked.map((r) => r.score),
              diffusionOutputs: ranked.map((r) => ({
                candidateId: r.candidateId,
                outputHash: r?.diffusionInference?.outputHash?.hex || null
              }))
            })
          }
        }
      };
    }
  };
}

export function createDopplerEnergyComposeProvider({
  dopplerPipeline = null,
  structuredProvider = null,
  modelId = null,
  modelHash = null,
  maxTokens = 2048
} = {}) {
  if (structuredProvider != null) {
    throw new Error(
      "createDopplerEnergyComposeProvider: structuredProvider injection is disabled"
    );
  }
  const canRunEnergyHeadCompose = canScoreRows(dopplerPipeline) &&
    (
      String(dopplerPipeline?.model?.modelType || "").includes("ebrm") ||
      hasHeadFeatureIds(dopplerPipeline, "treeHead") ||
      hasHeadFeatureIds(dopplerPipeline, "consistencyHead")
    );
  if (!canRunEnergyHeadCompose) {
    throw new Error(
      "createDopplerEnergyComposeProvider: requires an ebrm-diffusion row-scoring Doppler pipeline " +
      "with energy heads; structured fallback is disabled"
    );
  }
  const energyScorer = canRunEnergyHeadCompose
    ? createDopplerEbrmScorer(dopplerPipeline)
    : null;
  const composeModel = resolveComposeModelFromPipeline({
    dopplerPipeline,
    stageLabel: "createDopplerEnergyComposeProvider",
    modelId,
    modelHash
  });

  return {
    async compose({
      intentText,
      nowIso,
      origin,
      policy,
      priors,
      componentRegistry,
      taskContract,
      conceptGraph,
      intentControls,
      synthesis
    } = {}) {
      if (!componentRegistry) {
        throw new Error("createDopplerEnergyComposeProvider: componentRegistry required for energy-head compose");
      }
      const resolvedIntentControls = taskContract
        ? intentControlsFromTaskContract(taskContract)
        : (intentControls || null);
      const composed = await composeWithLinearEbrm({
        intentText: String(intentText || ""),
        nowIso,
        origin: String(origin || ""),
        policy,
        priors: cloneJSON(priors),
        componentRegistry,
        linearModel: composeModel,
        intentControls: resolvedIntentControls,
        taskContract,
        conceptGraph,
        energyScorer,
        searchProfile: "auto"
      });
      const baseComposition = isObj(composed?.composition) ? composed.composition : {};
      return {
        ...composed,
        composition: {
          ...baseComposition,
          mode: "doppler_energy_compose_diffusion",
          modelId: String(
            modelId ||
            dopplerPipeline?.model?.modelId ||
            dopplerPipeline?.manifest?.modelId ||
            "doppler-energy-compose"
          ),
          modelHash: normalizeHash(
            modelHash ||
            dopplerPipeline?.model?.modelHash ||
            dopplerPipeline?.manifest?.modelHash || {
              alg: "sha256",
              hex: sha256HexJSON({ modelId: String(dopplerPipeline?.model?.modelId || "doppler-energy-compose") })
            },
            "createDopplerEnergyComposeProvider: modelHash"
          ),
          scorer: "doppler_energy_head_diffusion",
          sourceModelType: "ebrm-diffusion",
          composeDiffusionEnabled: !!baseComposition?.composeDiffusionEnabled,
          energy: {
            mainEnergy: Number(baseComposition?.chosenEnergy || 0),
            baselineEnergy: Number(baseComposition?.baselineEnergy || 0)
          }
        }
      };
    }
  };
}

export const DOPPLER_STAGE_MODEL_TYPES = Object.freeze({
  intentPosteriorHead: "structured_json_head|dream_intent_posterior_head|intent_posterior_head",
  bridge: "energy_row_head(sourceModelType=d1-to2-bridge-diffusion)|d1-to2-bridge-diffusion",
  synthesis: "energy_row_head(sourceModelType=synthesis-mixer-diffusion)|synthesis-mixer-diffusion",
  compose: "energy_row_head(sourceModelType=ebrm-diffusion)|ebrm-diffusion"
});

export const DOPPLER_STAGE_FEATURE_IDS = Object.freeze({
  d1To2Bridge: DIFFUSION_BRIDGE_FEATURE_IDS.slice(),
  synthesis: SYNTHESIS_FEATURE_IDS.slice()
});
