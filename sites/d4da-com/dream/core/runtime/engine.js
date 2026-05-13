import { runIntent } from "./session.js";
import { scoreIntentFidelity } from "./intent-fidelity-scorer.js";
import { buildSelectionPriors } from "./unified-prior-builder.js";
import { materializePlaceholders } from "./materialize.js";
import { composeFromPriors } from "./compose-from-priors.js";
import { activatedProfilesForTaskContract } from "./compose-profile-activation.js";
import { deriveSynthesisSeeds } from "../catalog/synthesis-seed-policy.js";
import { SynthesisAdmissionRegistry } from "../catalog/synthesis-admission.js";
import { sha256HexBytes, sha256HexJSON } from "../util/hash.js";
import { encodeIntent as encodeIntentUnified } from "./unified-encoder.js";
import { selectPriors } from "./select-priors.js";
import { createFreezeController, defaultFreezePolicy } from "../freeze/freeze-policy.js";
import { repairCGFromTrace } from "./repair-from-trace.js";
import { compileWithBackend } from "../graphs/compiler-backends.js";
import { checkWithBackend } from "../boundary/checker-backends.js";
import { EffectDispatcher } from "../effects/dispatcher.js";
import { bindEffectOutcomesToCG } from "./bind-effects.js";
import {
  selectThemeFromSpace,
  normalizeThemeSelection,
  attachThemeSelectionToCG
} from "./theme-selector.js";
import { isObj } from "../util/helpers.js";
import { compose as uiCompose } from "./ui-composer.js";
import { createUIGraphFreezeController } from "./ui-graph-freeze.js";
import { intentControlsFromTaskContract } from "./task-contract-adapter.js";
import { decomposeTaskContract } from "./concept-graph.js";
import { choreographComposition, noOpExperienceGraph } from "./experience-graph.js";
import {
  buildSituationFrame,
  detectOpportunities,
  normalizeSituationFrame,
  resolveActiveOpportunity,
  resolveIntentFromSituation,
  situationContextText
} from "./situation-runtime.js";

function countArray(value) {
  return Array.isArray(value) ? value.length : 0;
}

function toHashObject(hex) {
  return { alg: "sha256", hex: String(hex || "") };
}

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

function candidateKey(candidate) {
  return String(
    candidate?.candidateId ||
      `${String(candidate?.componentId || "")}@${String(candidate?.version || "")}`
  );
}

function normalizeIntentControls(intentControls) {
  if (!isObj(intentControls)) {
    throw new Error("runDream: IntentControls must be an object");
  }
  if (!Number.isFinite(intentControls.schemaVersion)) {
    throw new Error("runDream: IntentControls.schemaVersion must be a number");
  }
  if (!isObj(intentControls.controls)) {
    throw new Error("runDream: IntentControls.controls must be an object");
  }
  return intentControls;
}

function normalizeThemeSelectionOutput(themeOut) {
  return normalizeThemeSelection(themeOut);
}

function normalizeThemeSelectorProvider(themeSelectorProvider) {
  if (themeSelectorProvider == null) return null;
  if (isObj(themeSelectorProvider) && isObj(themeSelectorProvider.themeSpace)) {
    return {
      select(input = {}) {
        return selectThemeFromSpace({
          themeSpace: themeSelectorProvider.themeSpace,
          taskContract: input.taskContract || null,
          intentControls: input.intentControls || null,
          themePreferences: input.themePreferences || null,
          nowIso: input.nowIso || null
        });
      }
    };
  }
  if (!isObj(themeSelectorProvider) || typeof themeSelectorProvider.select !== "function") {
    throw new Error("theme selector provider must expose select({ taskContract, themePreferences, nowIso })");
  }
  return themeSelectorProvider;
}

function resolveThemeSelection({
  themeSelectorProvider,
  taskContract,
  themePreferences = null,
  nowIso
} = {}) {
  if (!themeSelectorProvider) return null;
  return themeSelectorProvider.select({
    taskContract,
    themePreferences,
    nowIso
  });
}

function normalizePipelineInputTheme(themeInput) {
  if (!isObj(themeInput)) return null;
  return normalizeThemeSelectionOutput(themeInput);
}

function mergePriorsWithSynthCandidates({ priors, admitted, synthesisState }) {
  const base = isObj(priors) ? priors : {};
  const inCandidates = Array.isArray(base.candidates) ? base.candidates : [];
  const out = inCandidates.map((c) => ({ ...c }));
  const seen = new Set(out.map((c) => candidateKey(c)));

  for (const rec of admitted) {
    const componentId = String(rec?.manifest?.componentId || "");
    const version = String(rec?.manifest?.version || "");
    const candidateId = String(rec?.candidateId || `${componentId}@${version}`);
    if (!componentId || !version || !candidateId) continue;
    if (seen.has(candidateId)) continue;
    out.push({
      candidateId,
      componentId,
      version,
      score: Number(rec?.score || 0),
      stage: "synth",
      synthesis: {
        operator: String(rec?.lineage?.operator || ""),
        seedParents: Array.isArray(rec?.lineage?.seedCandidateIds)
          ? rec.lineage.seedCandidateIds.map(String)
          : [],
        proposalHash: rec?.provenance?.proposalHash || null
      }
    });
    seen.add(candidateId);
  }

  out.sort((a, b) => (Number(b?.score || 0) - Number(a?.score || 0)) || candidateKey(a).localeCompare(candidateKey(b)));

  const notes = String(base?.provenance?.notes || "").trim();
  const synthNote = `+synth(admitted=${admitted.length})`;
  const mergedNotes = notes ? `${notes} ${synthNote}` : synthNote;

  return {
    ...base,
    candidates: out,
    synthesis: synthesisState,
    provenance: {
      ...(isObj(base.provenance) ? base.provenance : {}),
      notes: mergedNotes
    }
  };
}

function hashSynthesisProposals(candidates) {
  const rows = [];
  for (const c of candidates) {
    const manifest = c?.manifest;
    if (!isObj(manifest)) continue;
    rows.push({
      candidateId: String(c?.candidateId || `${String(manifest.componentId || "")}@${String(manifest.version || "")}`),
      manifestHash: String(c?.provenance?.manifestHash?.hex || ""),
      bundleHash: String(c?.provenance?.bundleHash?.hex || ""),
      operator: String(c?.lineage?.operator || ""),
      score: Number.isFinite(c?.score) ? Number(c.score) : null
    });
  }
  rows.sort((a, b) => a.candidateId.localeCompare(b.candidateId));
  return toHashObject(sha256HexJSON(rows));
}

function summarizeSynthProposals(candidates) {
  const out = [];
  for (const c of Array.isArray(candidates) ? candidates : []) {
    const componentId = String(c?.manifest?.componentId || c?.componentId || "");
    const version = String(c?.manifest?.version || c?.version || "");
    const candidateId = String(c?.candidateId || (componentId && version ? `${componentId}@${version}` : ""));
    if (!candidateId) continue;
    out.push({
      candidateId,
      key: componentId && version ? `${componentId}@${version}` : null,
      score: Number.isFinite(c?.score) ? Number(c.score) : 0,
      operator: c?.lineage?.operator || null
    });
  }
  out.sort((a, b) => String(a.candidateId || "").localeCompare(String(b.candidateId || "")));
  return out;
}

function toComponentSynthesisState({
  seedSet = null,
  synthOut = null,
  synthCandidates = [],
  proposalSetHash = null
} = {}) {
  if (!seedSet) return null;
  return {
    schemaVersion: 1,
    seedSetHash: seedSet.seedSetHash,
    seedPolicy: seedSet.policy,
    seedPolicyHash: seedSet.seedPolicyHash,
    proposalSetHash: proposalSetHash || hashSynthesisProposals(synthCandidates),
    proposedCount: Array.isArray(synthCandidates) ? synthCandidates.length : 0,
    proposedCandidates: summarizeSynthProposals(synthCandidates),
    mixerProvenance: isObj(synthOut?.provenance) ? synthOut.provenance : null
  };
}

function toComponentAdmissionState({
  proposalSetHash = null,
  admitted = null
} = {}) {
  const admittedRows = Array.isArray(admitted?.admitted) ? admitted.admitted : [];
  const rejectedRows = Array.isArray(admitted?.rejected) ? admitted.rejected : [];
  return {
    schemaVersion: 1,
    proposalSetHash: proposalSetHash || hashSynthesisProposals(admittedRows),
    admittedCount: Number(admitted?.admittedCount || 0),
    rejectedCount: Number(admitted?.rejectedCount || 0),
    admittedCandidates: admittedRows.map((a) => ({
      candidateId: a.candidateId,
      key: a.key,
      score: a.score,
      operator: a?.lineage?.operator || null
    })),
    rejectedCandidates: summarizeRejectedSynthesis(rejectedRows)
  };
}

function toLegacySynthesisState({ componentSynthesis = null, componentAdmission = null } = {}) {
  if (!componentSynthesis && !componentAdmission) return null;
  return {
    schemaVersion: 1,
    seedSetHash: componentSynthesis?.seedSetHash || null,
    seedPolicy: componentSynthesis?.seedPolicy || null,
    seedPolicyHash: componentSynthesis?.seedPolicyHash || null,
    proposalSetHash: componentAdmission?.proposalSetHash || componentSynthesis?.proposalSetHash || null,
    admittedCount: Number(componentAdmission?.admittedCount || 0),
    rejectedCount: Number(componentAdmission?.rejectedCount || 0),
    admittedCandidates: Array.isArray(componentAdmission?.admittedCandidates) ? componentAdmission.admittedCandidates : [],
    rejectedCandidates: Array.isArray(componentAdmission?.rejectedCandidates) ? componentAdmission.rejectedCandidates : [],
    mixerProvenance: componentSynthesis?.mixerProvenance || null
  };
}

function summarizeRejectedSynthesis(rejected) {
  const out = [];
  for (const r of rejected) {
    out.push({
      candidateId: r?.candidateId || null,
      key: r?.key || null,
      reason: r?.reason || "unknown"
    });
  }
  out.sort((a, b) => String(a.candidateId || "").localeCompare(String(b.candidateId || "")));
  return out;
}

function toFiniteNumber(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeBridgeCandidate(candidate) {
  const candidateId = String(
    candidate?.candidateId ||
      `${String(candidate?.componentId || "")}@${String(candidate?.version || "")}`
  );
  const componentId = String(candidate?.componentId || "");
  const version = String(candidate?.version || "");
  if (!candidateId || !componentId || !version) return null;
  return {
    candidateId,
    componentId,
    version,
    score: toFiniteNumber(candidate?.score, 0),
    stage: "bridge"
  };
}

function normalizeBridgeSeedConstraints(seedConstraints) {
  const src = isObj(seedConstraints) ? seedConstraints : {};
  const topK = Math.max(1, Math.min(64, Math.floor(toFiniteNumber(src.topK, 8))));
  const minScore = toFiniteNumber(src.minScore, 0);
  const stages = Array.isArray(src.stages) && src.stages.length
    ? Array.from(new Set(src.stages.map((s) => String(s || "").trim()).filter(Boolean)))
    : ["bridge"];
  stages.sort((a, b) => a.localeCompare(b));
  return {
    schemaVersion: 1,
    strategy: "topk_min_score",
    topK,
    minScore,
    stages
  };
}

function normalizeBridgeOutput(bridgeOut) {
  if (!isObj(bridgeOut)) {
    throw new Error("runDream: energyBridgeProvider.infer must return an object");
  }
  const inPool = Array.isArray(bridgeOut.admissiblePrimitivePool) ? bridgeOut.admissiblePrimitivePool : [];
  const pool = [];
  const seen = new Set();
  for (const row of inPool) {
    const norm = normalizeBridgeCandidate(row);
    if (!norm) continue;
    if (seen.has(norm.candidateId)) continue;
    seen.add(norm.candidateId);
    pool.push(norm);
  }
  pool.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));

  const constraints = normalizeBridgeSeedConstraints(
    bridgeOut.seedConstraints || bridgeOut.constraints || null
  );

  return {
    schemaVersion: Number.isFinite(bridgeOut.schemaVersion) ? Number(bridgeOut.schemaVersion) : 1,
    bridgeModelId: String(bridgeOut.bridgeModelId || "bridge-provider"),
    bridgeModelHash: bridgeOut.bridgeModelHash || null,
    admissiblePrimitivePool: pool,
    goldSeedSet: Array.isArray(bridgeOut.goldSeedSet) ? bridgeOut.goldSeedSet.map(String) : [],
    hardNegativeSeedSet: Array.isArray(bridgeOut.hardNegativeSeedSet) ? bridgeOut.hardNegativeSeedSet.map(String) : [],
    seedConstraints: constraints,
    provenance: isObj(bridgeOut.provenance) ? bridgeOut.provenance : null
  };
}

function priorsFromBridgeOutput({ bridge, createdAt, taskContract }) {
  const candidates = Array.isArray(bridge?.admissiblePrimitivePool)
    ? bridge.admissiblePrimitivePool.map((row) => ({
      candidateId: row.candidateId,
      componentId: row.componentId,
      version: row.version,
      score: row.score,
      stage: "bridge"
    }))
    : [];

  return {
    priorsId: `bridge_${sha256HexJSON({
      createdAt,
      contractId: String(taskContract?.contractId || ""),
      bridgeModelId: String(bridge?.bridgeModelId || ""),
      candidateCount: candidates.length
    }).slice(0, 12)}`,
    createdAt,
    intentTextHash: { alg: "sha256", hex: sha256HexJSON(String(taskContract?.goal || "")) },
    taskContractRef: {
      contractId: taskContract?.contractId || null,
      hash: {
        alg: "sha256",
        hex: sha256HexJSON({
          contractId: taskContract?.contractId || null,
          outputHash: taskContract?.provenance?.outputHash || null
        })
      }
    },
    candidates,
    bridge: {
      seedConstraints: bridge.seedConstraints,
      bridgeModelId: bridge.bridgeModelId,
      bridgeModelHash: bridge.bridgeModelHash || null,
      goldSeedSet: bridge.goldSeedSet,
      hardNegativeSeedSet: bridge.hardNegativeSeedSet
    },
    provenance: {
      stage: "d1_to2_bridge",
      notes: `bridge(admissible=${candidates.length})`,
      bridgeProvenance: bridge.provenance || null
    }
  };
}

function normalizeQueryEmbeddingInput(input) {
  if (!isObj(input)) {
    throw new Error("runDreamPipeline: queryEmbedding input must be an object");
  }
  const queryEmbedding = toFloat32(
    input.queryEmbedding ?? input.embedding ?? input.vector,
    "runDreamPipeline: queryEmbedding"
  );
  const embedModelId = String(input.embedModelId || input.modelId || "");
  if (!embedModelId) {
    throw new Error("runDreamPipeline: queryEmbedding.embedModelId required");
  }
  const embedModelHash = normalizeHashObject(
    input.embedModelHash ?? input.modelHash,
    "runDreamPipeline: queryEmbedding.embedModelHash"
  );
  const promptHash = (input.promptHash != null)
    ? normalizeHashObject(input.promptHash, "runDreamPipeline: queryEmbedding.promptHash")
    : null;
  const queryEmbeddingHash = toHashObject(
    sha256HexBytes(
      new Uint8Array(
        queryEmbedding.buffer.slice(
          queryEmbedding.byteOffset,
          queryEmbedding.byteOffset + queryEmbedding.byteLength
        )
      )
    )
  );
  return {
    queryEmbedding,
    embedModelId,
    embedModelHash,
    ...(promptHash ? { promptHash } : {}),
    queryEmbeddingHash,
    dim: queryEmbedding.length
  };
}

function queryEmbeddingSummary(state) {
  if (!isObj(state)) return null;
  if (!state.embedModelId || !state.embedModelHash || !state.queryEmbeddingHash) return null;
  return {
    embedModelId: state.embedModelId,
    embedModelHash: state.embedModelHash,
    queryEmbeddingHash: state.queryEmbeddingHash,
    dim: Number(state.dim || 0),
    ...(state.promptHash ? { promptHash: state.promptHash } : {})
  };
}

function intentRevisionRef({ intentText, createdAt }) {
  return {
    sessionId: `intent-${sha256HexJSON({
      intentText: String(intentText || ""),
      createdAt: String(createdAt || "")
    }).slice(0, 16)}`,
    revision: 0
  };
}

export async function encodeIntent({
  intentText,
  contextText = null,
  createdAt,
  nowIso = null,
  policy,
  envCaps,
  embedProvider,
  intentPosteriorHeadProvider = null,
  intentProjectorProvider = null,
  queryEmbeddingState = null,
  revisionRef = null,
  userPriorHash = null,
  samplingSeed = null
} = {}) {
  const resolvedNowIso = String(nowIso || createdAt || new Date().toISOString());
  const encoded = await encodeIntentUnified({
    intentText,
    contextText,
    policy,
    envCaps,
    embedProvider,
    intentPosteriorHeadProvider,
    intentProjectorProvider,
    queryEmbeddingInput: queryEmbeddingState,
    samplingSeed,
    revisionRef: revisionRef || intentRevisionRef({ intentText, createdAt: resolvedNowIso }),
    userPriorHash,
    nowIso: resolvedNowIso
  });
  return encoded;
}

export const DREAM_PIPELINE_STAGE_ORDER = Object.freeze([
  "situation_frame",
  "query_embedding",
  "intent_posterior",
  "concept_decomposition",
  "selection_priors",
  "component_synthesis",
  "component_admission",
  "compose",
  "experience_choreography",
  "ui_compose",
  "compile_eg",
  "check_policy",
  "dispatch",
  "hydrate"
]);

// Phase 2: theme_select demoted from a runtime stage to a sub-step of
// intent_posterior. Pipeline ranges that historically referenced theme_select
// are silently aliased to intent_posterior so callers keep working.
const LEGACY_STAGE_ALIASES = new Map([
  ["theme_select", "intent_posterior"]
]);

const DREAM_PIPELINE_STAGE_INDEX = new Map(
  DREAM_PIPELINE_STAGE_ORDER.map((stage, idx) => [stage, idx])
);

function normalizePipelineSpec(pipeline) {
  if (pipeline == null) {
    throw new Error("runDreamPipeline: pipeline required");
  }
  let startStage = null;
  let endStage = null;
  const normalizeStage = (rawStage, position) => {
    const raw = String(rawStage || "").trim();
    if (raw === "synthesis") {
      return position === "end" ? "component_admission" : "component_synthesis";
    }
    if (LEGACY_STAGE_ALIASES.has(raw)) {
      return LEGACY_STAGE_ALIASES.get(raw);
    }
    return raw;
  };
  if (typeof pipeline === "string") {
    const raw = String(pipeline || "").trim();
    if (!raw) throw new Error("runDreamPipeline: pipeline string cannot be empty");
    if (raw.includes(":")) {
      const parts = raw.split(":");
      if (parts.length !== 2) {
        throw new Error("runDreamPipeline: pipeline string must use start:end");
      }
      startStage = normalizeStage(parts[0], "start");
      endStage = normalizeStage(parts[1], "end");
    } else {
      startStage = normalizeStage(raw, "start");
      endStage = normalizeStage(raw, raw === "synthesis" ? "end" : "start");
    }
  } else if (isObj(pipeline)) {
    startStage = normalizeStage(pipeline.startStage, "start");
    endStage = normalizeStage(pipeline.endStage || pipeline.startStage, "end") || startStage;
  } else {
    throw new Error("runDreamPipeline: pipeline must be a string or object");
  }

  if (!DREAM_PIPELINE_STAGE_INDEX.has(startStage)) {
    throw new Error(`runDreamPipeline: unknown startStage "${startStage}"`);
  }
  if (!DREAM_PIPELINE_STAGE_INDEX.has(endStage)) {
    throw new Error(`runDreamPipeline: unknown endStage "${endStage}"`);
  }
  const startIndex = DREAM_PIPELINE_STAGE_INDEX.get(startStage);
  const endIndex = DREAM_PIPELINE_STAGE_INDEX.get(endStage);
  if (startIndex > endIndex) {
    throw new Error(`runDreamPipeline: non-contiguous range "${startStage}:${endStage}"`);
  }
  return { startStage, endStage, startIndex, endIndex };
}

function requirePipelineObjectInput({ pipelineInput, startStage }) {
  if (!isObj(pipelineInput)) {
    throw new Error(`runDreamPipeline: pipelineInput object required when startStage="${startStage}"`);
  }
  return pipelineInput;
}

function requirePipelineInputField({ pipelineInput, startStage, field }) {
  const src = requirePipelineObjectInput({ pipelineInput, startStage });
  const value = src[field];
  if (value == null) {
    throw new Error(`runDreamPipeline: pipelineInput.${field} required when startStage="${startStage}"`);
  }
  return value;
}

function hasSituationRuntimeInput({
  situationFrame,
  ambientContext,
  opportunityRuleAsset,
  opportunityRules,
  activeOpportunityId,
  personalStateSnapshot
} = {}) {
  return isObj(situationFrame)
    || isObj(ambientContext)
    || isObj(opportunityRuleAsset)
    || isObj(opportunityRules)
    || typeof activeOpportunityId === "string"
    || isObj(personalStateSnapshot);
}

function resolveSituationRuntime({
  intentText,
  createdAt,
  envCaps,
  ambientContext = null,
  situationFrame = null,
  opportunities = null,
  activeOpportunity = null,
  activeOpportunityId = null,
  opportunityRuleAsset = null,
  opportunityRules = null,
  personalStateSnapshot = null
} = {}) {
  const frame = situationFrame
    ? normalizeSituationFrame(situationFrame)
    : buildSituationFrame({
      nowIso: createdAt,
      intentText,
      ambientContext,
      envCaps,
      personalStateSnapshot
    });
  const detected = Array.isArray(opportunities)
    ? opportunities
    : detectOpportunities({
      situationFrame: frame,
      ruleAsset: opportunityRuleAsset || opportunityRules || null,
      nowIso: createdAt
    });
  const chosen = activeOpportunity || resolveActiveOpportunity({
    opportunities: detected,
    activeOpportunityId
  });
  const resolved = resolveIntentFromSituation({
    intentText,
    situationFrame: frame,
    opportunities: detected,
    activeOpportunityId: chosen?.opportunityId || activeOpportunityId || null
  });
  return {
    situationFrame: frame,
    opportunities: detected,
    activeOpportunity: chosen || resolved.activeOpportunity || null,
    intentText: resolved.intentText,
    intentSource: resolved.intentSource,
    contextText: situationContextText({
      situationFrame: frame,
      activeOpportunity: chosen || resolved.activeOpportunity || null
    })
  };
}

async function commitFromRefine({
  refine,
  intentText,
  nowIso,
  freezePolicy = null,
  onFrame = null,
  auditLog = null
} = {}) {
  if (typeof refine !== "function") {
    throw new Error("runDreamPipeline: refine() required to commit composition");
  }

  const freeze = createFreezeController({
    ...defaultFreezePolicy(),
    ...(freezePolicy || {})
  });

  let lastFrame = null;
  let committed = null;
  let freezeReason = "freeze";

  for await (const frame of refine({ intentText, nowIso })) {
    lastFrame = frame;
    onFrame?.(frame);

    auditLog?.recordRefineStep?.({
      step: frame.step,
      energy: frame.energy,
      violations: frame.violations,
      projectionHash: frame.projectionHash,
      energyBreakdown: frame.energyBreakdown || null,
      synthDeltas: Array.isArray(frame.synthDeltas) ? frame.synthDeltas : null,
      nowIso
    });

    const observed = freeze.observe(frame);
    if (observed.committed) {
      committed = observed.committed;
      freezeReason = observed.reason || "freeze";
      break;
    }
  }

  if (!committed) {
    const tailHash = lastFrame?.projection ? sha256HexJSON(lastFrame.projection) : null;
    throw new Error(`runDreamPipeline: failed to commit refine projection (lastProjectionHash=${tailHash || "null"})`);
  }

  return { committed, freezeReason };
}

export async function runDream({
  intentText,
  nowIso,
  samplingSeed = null,
  origin,
  policyOrigin = null,
  policy,
  envCaps = null,
  ambientContext = null,
  situationFrame = null,
  opportunityRuleAsset = null,
  opportunityRules = null,
  activeOpportunityId = null,
  personalStateSnapshot = null,

  // Component registry.
  componentRegistry,
  // Back-compat alias.
  catalogProvider,
  componentIndex = null,
  // Back-compat alias.
  catalogIndex = null,

  // EE provider.
  embedProvider,

  // Direct composition hook: SelectionPriors -> { refine } (preferred) or { cgCommitted }.
  compose,
  freezePolicy = null,

  // Intent Posterior Head (IPH) provider.
  intentPosteriorHeadProvider = null,
  intentProjectorProvider = null,
  themeSelectorProvider = null,
  themePreferences = null,

  // Optional externally precomputed intent artifacts.
  taskContract = null,
  readoutSet = null,
  conceptGraph = null,
  conceptGraphEnabled = false,
  conceptGraphRuleset = null,
  conceptGraphModel = null,
  experienceGraph = null,
  experienceGraphEnabled = false,
  diffusionBridgeProvider = null,

  synthesisProvider = null,
  synthesisSeedPolicy = null,

  // Dispatch
  makeHandlers,
  auditLog,
  onFrame,
  compileFn = null,
  compileBackendId = "deterministic_js",
  compileBackendRegistry = null,
  checkFn = null,
  checkBackendId = "js",
  checkerBackendRegistry = null,

  // Phase 1.5: optional speculative runtime revision binding. When supplied,
  // forwarded to runIntent so the final receipt is promoted to scope:
  // "committed" via commitCheck and dispatch enforces revision hash equality.
  intentRevisionBinding = null,

  // ComposeProfile activation. The caller supplies an index built from
  // shipped compose-profile assets via indexComposeProfilesByFrame(profiles).
  // The engine resolves activated profiles from the matched TaskContract
  // frameRefs and forwards them to compose as `composeProfiles`. This is the
  // canonical data-driven activation surface declared in the compose-profile
  // schema; no inference from intent text occurs here.
  composeProfileIndex = null,

  // In-session graph-reduction layer. When supplied, the engine looks up
  // the structural shape of the matched TaskContract in the shared stage
  // cache and serves cached intent_projector, theme_select,
  // selection_priors, component_synthesis, and compose outputs without
  // re-running the underlying provider. Strictly opt-in: omit this
  // parameter for legacy behavior. When supplied, finalize() emits a
  // stageCoverageSummary that is also propagated to the audit log.
  graphReductionLayer = null,

  // Intent-fidelity scoring. When `intentFidelityEnabled: true`, after
  // compose lands a CG, scoreIntentFidelity runs and the result is
  // surfaced as `intentFidelity` in the run result and emitted via
  // `auditLog.recordIntentFidelity`. Distinct from quality-scorer
  // (structural validation) — fidelity asks "did the runtime do what
  // the user actually asked for?" Strictly opt-in.
  intentFidelityEnabled = false,
  intentFidelityPenalties = null
} = {}) {
  const createdAt = String(nowIso || new Date().toISOString());
  const baseOrigin = String(origin || "${ORIGIN}");
  const basePolicyOrigin = String(policyOrigin || baseOrigin);

  const resolvedRegistry = componentRegistry ?? catalogProvider;
  const resolvedComponentIndex = componentIndex ?? catalogIndex ?? null;
  if (!resolvedRegistry) throw new Error("runDream: componentRegistry required");
  if (!embedProvider) throw new Error("runDream: embedProvider required");
  if (!policy) throw new Error("runDream: policy required");
  if (diffusionBridgeProvider == null && !resolvedComponentIndex) {
    throw new Error("runDream: componentIndex required when energyBridgeProvider is not set");
  }
  const composeFn = (typeof compose === "function")
    ? compose
    : (ctx) => composeFromPriors({ ...ctx, maxNodes: 8 });
  const themeProvider = normalizeThemeSelectorProvider(themeSelectorProvider);
  if (!themeProvider && themePreferences != null) {
    throw new Error("runDream: themePreferences provided without themeSelectorProvider");
  }

  const policyResolved = materializePlaceholders(policy, { "${ORIGIN}": basePolicyOrigin });
  const shouldResolveSituation = hasSituationRuntimeInput({
    situationFrame,
    ambientContext,
    opportunityRuleAsset,
    opportunityRules,
    activeOpportunityId,
    personalStateSnapshot
  }) || !String(intentText || "").trim();
  const situationRuntime = shouldResolveSituation
    ? resolveSituationRuntime({
      intentText,
      createdAt,
      envCaps: envCaps || {},
      ambientContext,
      situationFrame,
      opportunityRuleAsset,
      opportunityRules,
      activeOpportunityId,
      personalStateSnapshot
    })
    : {
      situationFrame: null,
      opportunities: [],
      activeOpportunity: null,
      intentText: String(intentText || ""),
      intentSource: "user_text",
      contextText: null
    };
  const effectiveIntentText = String(situationRuntime.intentText || "");
  if (!effectiveIntentText.trim() && !taskContract) {
    throw new Error("runDream: intentText or ambient opportunity required");
  }
  if (situationRuntime.situationFrame) {
    auditLog?.recordSituation?.({
      situationFrame: situationRuntime.situationFrame,
      opportunities: situationRuntime.opportunities,
      activeOpportunity: situationRuntime.activeOpportunity,
      intentSource: situationRuntime.intentSource,
      nowIso: createdAt
    });
  }

  let activeTaskContract = taskContract;
  let activeReadoutSet = readoutSet;
  let queryEmbeddingState = null;
  if (!activeTaskContract) {
    if (
      !intentProjectorProvider &&
      (!intentPosteriorHeadProvider || typeof intentPosteriorHeadProvider.infer !== "function")
    ) {
      throw new Error("runDream: intentPosteriorHeadProvider.infer required unless intentProjectorProvider.project is provided");
    }
    if (!embedProvider || typeof embedProvider.embed !== "function") {
      throw new Error("runDream: embedProvider.embed required");
    }
    const encoded = await encodeIntent({
      intentText: effectiveIntentText,
      contextText: situationRuntime.contextText,
      createdAt,
      policy: policyResolved,
      envCaps: envCaps || {},
      embedProvider,
      intentPosteriorHeadProvider,
      intentProjectorProvider,
      samplingSeed
    });
    activeTaskContract = encoded.taskContract;
    activeReadoutSet = encoded.readoutSet || activeReadoutSet;
    queryEmbeddingState = encoded.queryEmbedding || null;
  }
  if (!activeTaskContract) {
    throw new Error("runDream: taskContract required after intent projection");
  }
  // Once we have a TaskContract, enter the graph-reduction context so
  // downstream stages can be cached by structural shape. The layer is
  // optional; when absent, all stage providers run unwrapped.
  const reductionCtx = (graphReductionLayer && typeof graphReductionLayer.enterContract === "function")
    ? graphReductionLayer.enterContract(activeTaskContract)
    : null;
  const reductionStartedAtMs = reductionCtx
    ? ((globalThis.performance && typeof globalThis.performance.now === "function")
        ? globalThis.performance.now()
        : Date.now())
    : null;
  function maybeWrapStage(asyncFn, opts) {
    if (!reductionCtx) return asyncFn;
    const wrapped = reductionCtx.wrapStage(
      { async run(input) { return asyncFn(input); } },
      opts
    );
    return (input) => wrapped.run(input);
  }
  auditLog?.recordTaskContract?.({
    taskContract: activeTaskContract,
    readoutSet: activeReadoutSet || null,
    nowIso: createdAt
  });

  const resolvedIntentControls = intentControlsFromTaskContract(activeTaskContract);
  auditLog?.recordIntentControls?.({
    intentControls: resolvedIntentControls,
    nowIso: createdAt
  });

  let themeSelection = null;
  if (themeProvider) {
    const themeStage = maybeWrapStage(
      (input) => resolveThemeSelection(input),
      { stageName: "theme_select" }
    );
    const themeOut = await themeStage({
      themeSelectorProvider: themeProvider,
      taskContract: activeTaskContract,
      themePreferences,
      nowIso: createdAt
    });
    themeSelection = normalizeThemeSelectionOutput(themeOut);
    auditLog?.recordTheme?.({ themeSelection, nowIso: createdAt });
  }

  let activeConceptGraph = conceptGraph;
  if (conceptGraphEnabled) {
    if (!activeConceptGraph) {
      if (!conceptGraphRuleset) {
        throw new Error("runDream: conceptGraphRuleset required when conceptGraphEnabled=true");
      }
      const conceptStage = maybeWrapStage(
        (input) => decomposeTaskContract(input.taskContract, input.ruleset, {
          model: input.model,
          intentText: input.intentText
        }),
        { stageName: "concept_decomposition" }
      );
      activeConceptGraph = await conceptStage({
        taskContract: activeTaskContract,
        ruleset: conceptGraphRuleset,
        model: conceptGraphModel,
        intentText: effectiveIntentText
      });
    }
    auditLog?.recordConceptGraph?.({ conceptGraph: activeConceptGraph, nowIso: createdAt });
  }

  const priorBuildStage = maybeWrapStage(
    (input) => buildSelectionPriors(input),
    { stageName: "selection_priors" }
  );
  const priorBuild = await priorBuildStage({
    diffusionBridgeProvider,
    bridgeArgs: {
      intentText: effectiveIntentText,
      nowIso: createdAt,
      policy: policyResolved,
      envCaps: envCaps || null,
      componentRegistry: resolvedRegistry,
      taskContract: activeTaskContract,
      conceptGraph: activeConceptGraph || null,
      themeSelection
    },
    retrievalArgs: {
      intentText: effectiveIntentText,
      nowIso: createdAt,
      policy: policyResolved,
      envCaps,
      componentIndex: resolvedComponentIndex,
      componentRegistry: resolvedRegistry,
      conceptGraph: activeConceptGraph || null,
      embedProvider,
      topK: 64
    },
    normalizeBridgeOutput,
    priorsFromBridgeOutput
  });
  let bridgeState = priorBuild.bridgeState;
  let priors = priorBuild.priors;
  auditLog?.recordSelection?.({ priors, nowIso: createdAt });

  let activeRegistry = resolvedRegistry;
  let activePriors = priors;
  let componentSynthesisState = null;
  let componentAdmissionState = null;
  let synthesisState = null;

  if (synthesisProvider != null) {
    if (typeof synthesisProvider.synthesize !== "function") {
      throw new Error("runDream: synthesisProvider.synthesize required when synthesisProvider is set");
    }

    const defaultSeedPolicy = bridgeState?.seedConstraints || { topK: 8, minScore: 0, stages: ["operator", "rerank"] };
    const seedSet = deriveSynthesisSeeds({
      priors,
      seedPolicy: synthesisSeedPolicy || defaultSeedPolicy
    });
    if (!activeTaskContract) {
      throw new Error("runDream: taskContract required before component_synthesis");
    }
    const synthInput = {
      nowIso: createdAt,
      intentText: effectiveIntentText,
      policy: policyResolved,
      envCaps: envCaps || null,
      selectionPriors: priors,
      componentRegistry: resolvedRegistry,
      themeSelection,
      taskContract: activeTaskContract,
      bridge: bridgeState,
      seedSetHash: seedSet.seedSetHash,
      seedPolicy: seedSet.policy,
      seedPolicyHash: seedSet.seedPolicyHash,
      seeds: seedSet.seeds
    };
    const synthesizeStage = maybeWrapStage(
      (input) => synthesisProvider.synthesize(input),
      { stageName: "component_synthesis" }
    );
    const synthOut = await synthesizeStage(synthInput);
    const synthCandidates = Array.isArray(synthOut?.candidates) ? synthOut.candidates : [];
    const proposalSetHash = hashSynthesisProposals(synthCandidates);
    componentSynthesisState = toComponentSynthesisState({
      seedSet,
      synthOut,
      synthCandidates,
      proposalSetHash
    });

    const admission = new SynthesisAdmissionRegistry({ baseRegistry: resolvedRegistry });
    const admitted = admission.admitCandidates({
      candidates: synthCandidates,
      policy: policyResolved,
      envCaps,
      nowIso: createdAt
    });
    activeRegistry = admission.toComponentRegistry();
    componentAdmissionState = toComponentAdmissionState({
      proposalSetHash,
      admitted
    });
    synthesisState = toLegacySynthesisState({
      componentSynthesis: componentSynthesisState,
      componentAdmission: componentAdmissionState
    });
    auditLog?.recordSynthesis?.({ synthesis: synthesisState, nowIso: createdAt });

    activePriors = mergePriorsWithSynthCandidates({
      priors,
      admitted: admitted.admitted,
      synthesisState
    });
  }

  if (!activeTaskContract) {
    throw new Error("runDream: taskContract required before compose");
  }
  const activatedProfiles = composeProfileIndex
    ? activatedProfilesForTaskContract({
        taskContract: activeTaskContract,
        profileIndex: composeProfileIndex
      })
    : [];
  const composeStage = maybeWrapStage(
    (input) => composeFn(input),
    { stageName: "compose" }
  );
  const composed = await composeStage({
    intentText: effectiveIntentText,
    nowIso: createdAt,
    origin: baseOrigin,
    policy: policyResolved,
    envCaps,
    priors: activePriors,
    componentRegistry: activeRegistry,
    themeSelection,
    taskContract: activeTaskContract,
    bridge: bridgeState,
    synthesis: synthesisState,
    ...(activatedProfiles.length ? { composeProfiles: activatedProfiles } : {})
  });
  if (!composed || typeof composed !== "object") {
    throw new Error("runDream: compose must return an object");
  }

  const refine = typeof composed.refine === "function" ? composed.refine : null;
  const cgCommitted = composed.cgCommitted && typeof composed.cgCommitted === "object"
    ? (themeSelection
      ? attachThemeSelectionToCG({ cg: composed.cgCommitted, themeSelection, nowIso: createdAt })
      : composed.cgCommitted)
    : null;
  if (!refine && !cgCommitted) {
    throw new Error("runDream: compose must return either { cgCommitted } or { refine }");
  }

  const refineWithTheme = (refine && themeSelection)
    ? async function* themedRefine(input = {}) {
      for await (const frame of refine(input)) {
        if (!isObj(frame) || !isObj(frame.projection)) {
          yield frame;
          continue;
        }
        yield {
          ...frame,
          projection: attachThemeSelectionToCG({
            cg: frame.projection,
            themeSelection,
            nowIso: input?.nowIso || createdAt
          })
        };
      }
    }
    : refine;

  const result = await runIntent({
    intentText: effectiveIntentText,
    nowIso: createdAt,
    policy: policyResolved,
    manifests: activeRegistry.manifestsByKey,
    ...(refineWithTheme ? { refine: refineWithTheme } : { cgCommitted }),
    freezePolicy,
    onFrame,
    makeHandlers,
    auditLog,
    compileFn,
    compileBackendId,
    compileBackendRegistry,
    checkFn,
    checkBackendId,
    checkerBackendRegistry,
    ...(intentRevisionBinding ? { intentRevisionBinding, envCaps } : {})
  });

  let activeExperienceGraph = experienceGraph;
  if (!activeExperienceGraph && result?.committedCG) {
    activeExperienceGraph = experienceGraphEnabled
      ? choreographComposition(result.committedCG, activeTaskContract, activeConceptGraph || null)
      : noOpExperienceGraph(result.committedCG);
  }
  if (activeExperienceGraph) {
    auditLog?.recordExperienceGraph?.({ experienceGraph: activeExperienceGraph, nowIso: createdAt });
  }

  let stageCoverageSummary = null;
  if (reductionCtx) {
    const endMs = (globalThis.performance && typeof globalThis.performance.now === "function")
      ? globalThis.performance.now()
      : Date.now();
    stageCoverageSummary = reductionCtx.finalize({
      runtimeMs: Number.isFinite(reductionStartedAtMs) ? Math.max(0, endMs - reductionStartedAtMs) : null
    });
  }

  let intentFidelity = null;
  if (intentFidelityEnabled && activeTaskContract && result?.committedCG) {
    intentFidelity = scoreIntentFidelity({
      taskContract: activeTaskContract,
      committedCg: result.committedCG,
      eg: result.eg || null,
      outcomes: Array.isArray(result.outcomes) ? result.outcomes : null,
      themeSelection,
      penalties: intentFidelityPenalties
    });
    auditLog?.recordIntentFidelity?.({ ...intentFidelity, nowIso: createdAt });
  }

  return {
    ...(queryEmbeddingSummary(queryEmbeddingState) ? { queryEmbedding: queryEmbeddingSummary(queryEmbeddingState) } : {}),
    ...(situationRuntime.situationFrame ? { situationFrame: situationRuntime.situationFrame } : {}),
    ...(situationRuntime.opportunities?.length ? { opportunities: situationRuntime.opportunities } : {}),
    ...(situationRuntime.activeOpportunity ? { activeOpportunity: situationRuntime.activeOpportunity } : {}),
    intentSource: situationRuntime.intentSource,
    intentText: effectiveIntentText,
    ...(activeTaskContract ? { taskContract: activeTaskContract } : {}),
    ...(activeReadoutSet ? { readoutSet: activeReadoutSet } : {}),
    ...(activeConceptGraph ? { conceptGraph: activeConceptGraph } : {}),
    ...(activeExperienceGraph ? { experienceGraph: activeExperienceGraph } : {}),
    ...(bridgeState ? { bridge: bridgeState } : {}),
    priors: activePriors,
    intentControls: resolvedIntentControls,
    ...(componentSynthesisState ? { componentSynthesis: componentSynthesisState } : {}),
    ...(componentAdmissionState ? { componentAdmission: componentAdmissionState } : {}),
    ...(synthesisState ? { synthesis: synthesisState } : {}),
    ...(themeSelection ? { theme: themeSelection } : {}),
    composition: composed.composition || null,
    ...result,
    ...(activeRegistry?.manifestsByKey ? { manifests: activeRegistry.manifestsByKey } : {}),
    ...(activeRegistry ? { componentRegistry: activeRegistry } : {}),
    ...(stageCoverageSummary ? { stageCoverageSummary } : {}),
    ...(intentFidelity ? { intentFidelity } : {})
  };
}

export async function runDreamPipeline({
  intentText,
  nowIso,
  samplingSeed = null,
  origin,
  policyOrigin = null,
  policy,
  envCaps = null,
  ambientContext = null,
  situationFrame = null,
  opportunityRuleAsset = null,
  opportunityRules = null,
  activeOpportunityId = null,
  personalStateSnapshot = null,

  componentRegistry,
  catalogProvider,
  componentIndex = null,
  catalogIndex = null,
  embedProvider,
  compose,
  freezePolicy = null,
  onFrame = null,

  intentPosteriorHeadProvider = null,
  intentProjectorProvider = null,
  themeSelectorProvider = null,
  themePreferences = null,
  taskContract = null,
  readoutSet = null,
  conceptGraph = null,
  conceptGraphEnabled = false,
  conceptGraphRuleset = null,
  conceptGraphModel = null,
  experienceGraph = null,
  experienceGraphEnabled = false,
  diffusionBridgeProvider = null,
  synthesisProvider = null,
  synthesisSeedPolicy = null,

  // Phase 4 UI: explicit UI composer provider (diffusion or static template
  // wrapper). When omitted, the engine falls back to the static `compose`
  // export from ui-composer.js. Multi-candidate scored freeze is enabled by
  // passing uiCandidatesPerNode > 1 plus uiCandidateScorer.
  uiComposerProvider = null,
  uiCandidatesPerNode = 1,
  uiCandidateScorer = null,
  uiFreezePolicy = null,

  makeHandlers = null,
  handlers = null,
  auditLog = null,
  repairOnReject = { enabled: true, maxAttempts: 1 },
  compileFn = null,
  compileBackendId = "deterministic_js",
  compileBackendRegistry = null,
  checkFn = null,
  checkBackendId = "js",
  checkerBackendRegistry = null,

  pipeline,
  pipelineInput = null,
  composeProfileIndex = null,
  graphReductionLayer = null,
  intentFidelityEnabled = false,
  intentFidelityPenalties = null
} = {}) {
  const spec = normalizePipelineSpec(pipeline);
  const createdAt = String(nowIso || new Date().toISOString());
  const baseOrigin = String(origin || "${ORIGIN}");
  const basePolicyOrigin = String(policyOrigin || baseOrigin);
  const resolvedRegistry = componentRegistry ?? catalogProvider ?? null;
  const resolvedComponentIndex = componentIndex ?? catalogIndex ?? null;
  const input = isObj(pipelineInput) ? pipelineInput : null;
  const hasInputQueryEmbedding = isObj(input?.queryEmbedding);
  const includesStage = (stage) => {
    const idx = DREAM_PIPELINE_STAGE_INDEX.get(stage);
    return spec.startIndex <= idx && idx <= spec.endIndex;
  };

  const idxCompose = DREAM_PIPELINE_STAGE_INDEX.get("compose");
  const idxDispatch = DREAM_PIPELINE_STAGE_INDEX.get("dispatch");
  const needsEmbedForQueryStage = includesStage("query_embedding");
  const needsEmbedForIntentProjection =
    includesStage("intent_posterior") && !hasInputQueryEmbedding && !isObj(taskContract) && !isObj(input?.taskContract);
  const needsEmbedForOperatorSelection =
    includesStage("selection_priors") && diffusionBridgeProvider == null;
  const needsComponentIndexForOperatorSelection =
    includesStage("selection_priors") && diffusionBridgeProvider == null;

  if (spec.startIndex <= idxCompose && !resolvedRegistry) {
    throw new Error("runDreamPipeline: componentRegistry required for stages up to compose");
  }
  if ((needsEmbedForQueryStage || needsEmbedForIntentProjection || needsEmbedForOperatorSelection) && !embedProvider) {
    throw new Error("runDreamPipeline: embedProvider required for selected stages");
  }
  if (needsComponentIndexForOperatorSelection && !resolvedComponentIndex) {
    throw new Error("runDreamPipeline: componentIndex required for selection_priors when energyBridgeProvider is not set");
  }
  if (spec.startIndex <= idxDispatch && !policy) {
    throw new Error("runDreamPipeline: policy required for stages up to dispatch");
  }

  const policyResolved = policy
    ? materializePlaceholders(policy, { "${ORIGIN}": basePolicyOrigin })
    : null;
  let activeSituationFrame = isObj(input?.situationFrame)
    ? normalizeSituationFrame(input.situationFrame)
    : (isObj(situationFrame) ? normalizeSituationFrame(situationFrame) : null);
  let activeOpportunities = Array.isArray(input?.opportunities) ? input.opportunities : null;
  let activeOpportunity = isObj(input?.activeOpportunity) ? input.activeOpportunity : null;
  const requestedIntentText = String(intentText || "");
  let effectiveIntentText = requestedIntentText;
  let intentSource = effectiveIntentText.trim() ? "user_text" : "none";
  let situationContext = null;
  const shouldResolveSituation = includesStage("situation_frame")
    || hasSituationRuntimeInput({
      situationFrame: activeSituationFrame,
      ambientContext,
      opportunityRuleAsset,
      opportunityRules,
      activeOpportunityId,
      personalStateSnapshot
    })
    || !effectiveIntentText.trim();
  const applySituationRuntime = () => {
    const runtime = resolveSituationRuntime({
      intentText: requestedIntentText,
      createdAt,
      envCaps: envCaps || {},
      ambientContext,
      situationFrame: activeSituationFrame,
      opportunities: activeOpportunities,
      activeOpportunity,
      opportunityRuleAsset,
      opportunityRules,
      activeOpportunityId,
      personalStateSnapshot
    });
    activeSituationFrame = runtime.situationFrame;
    activeOpportunities = runtime.opportunities;
    activeOpportunity = runtime.activeOpportunity;
    effectiveIntentText = runtime.intentText;
    intentSource = runtime.intentSource;
    situationContext = runtime.contextText;
    return runtime;
  };
  if (shouldResolveSituation) {
    applySituationRuntime();
  }
  const composeFn =
    (typeof compose === "function")
      ? compose
      : (ctx) => composeFromPriors({ ...ctx, maxNodes: 8 });
  const themeProvider = normalizeThemeSelectorProvider(themeSelectorProvider);
  if (!themeProvider && themePreferences != null && includesStage("theme_select")) {
    throw new Error("runDreamPipeline: themePreferences provided without themeSelectorProvider");
  }
  const compileGraph = (typeof compileFn === "function")
    ? compileFn
    : ({ cg, manifests: compileManifests, nowIso: compileNowIso }) => compileWithBackend({
      backendId: compileBackendId,
      cg,
      manifests: compileManifests,
      nowIso: compileNowIso,
      ...(compileBackendRegistry ? { registry: compileBackendRegistry } : {})
    });
  const checkPolicy = (typeof checkFn === "function")
    ? checkFn
    : (policyInput, egInput, cgInput, { nowIso: checkNowIso } = {}) => checkWithBackend({
      backendId: checkBackendId,
      policy: policyInput,
      eg: egInput,
      cg: cgInput,
      nowIso: checkNowIso,
      ...(checkerBackendRegistry ? { registry: checkerBackendRegistry } : {})
    });

  let activeTaskContract = null;
  let activeReadoutSet = null;
  let queryEmbeddingState = null;
  let resolvedIntentControls = null;
  let themeSelection = null;
  let bridgeState = null;
  let priors = null;
  let activePriors = null;
  let activeRegistry = resolvedRegistry;

  // Lazy graph-reduction context — instantiated as soon as the
  // TaskContract is available so subsequent stages can be wrapped with
  // shape-based caching. Same opt-in semantics as runDream.
  let reductionCtx = null;
  let reductionStartedAtMs = null;
  function ensureReductionCtx() {
    if (reductionCtx) return reductionCtx;
    if (!graphReductionLayer || typeof graphReductionLayer.enterContract !== "function") return null;
    if (!activeTaskContract) return null;
    reductionCtx = graphReductionLayer.enterContract(activeTaskContract);
    reductionStartedAtMs = (globalThis.performance && typeof globalThis.performance.now === "function")
      ? globalThis.performance.now()
      : Date.now();
    return reductionCtx;
  }
  function maybeWrapStage(asyncFn, opts) {
    const ctx = ensureReductionCtx();
    if (!ctx) return asyncFn;
    const wrapped = ctx.wrapStage(
      { async run(input) { return asyncFn(input); } },
      opts
    );
    return (input) => wrapped.run(input);
  }
  let componentSynthesisState = null;
  let componentAdmissionState = null;
  let pendingSynthCandidates = null;
  let synthesisState = null;
  let composed = null;
  let committedCG = null;
  let freezeReason = null;
  let manifests = resolvedRegistry?.manifestsByKey || null;
  let eg = null;
  let decision = null;
  let receipt = null;
  let trace = null;
  let outcomes = null;
  let hydratedCG = null;
  let uiGraphs = null;
  let repairAttempt = 0;
  const repairHistory = [];
  activeTaskContract = taskContract || (isObj(input?.taskContract) ? input.taskContract : null);
  activeReadoutSet = readoutSet || (isObj(input?.readoutSet) ? input.readoutSet : null);
  let activeConceptGraph = conceptGraph || (isObj(input?.conceptGraph) ? input.conceptGraph : null);
  let activeExperienceGraph = experienceGraph || (isObj(input?.experienceGraph) ? input.experienceGraph : null);
  const repairsEnabled =
    repairOnReject !== false && (repairOnReject == null || repairOnReject.enabled !== false);
  const repairMaxAttempts = Math.max(
    0,
    Math.min(4, Math.floor(Number((repairOnReject && repairOnReject.maxAttempts) ?? 1)))
  );

  switch (spec.startStage) {
    case "situation_frame":
      break;
    case "query_embedding":
      if (hasInputQueryEmbedding) {
        queryEmbeddingState = normalizeQueryEmbeddingInput(input.queryEmbedding);
      }
      break;
    case "intent_posterior":
      if (hasInputQueryEmbedding) {
        queryEmbeddingState = normalizeQueryEmbeddingInput(input.queryEmbedding);
      }
      // Phase 2: themed input still honored even though theme_select stage was removed.
      if (input?.theme) {
        themeSelection = normalizePipelineInputTheme(input.theme);
      }
      break;
    case "concept_decomposition":
      activeTaskContract = activeTaskContract || requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "taskContract"
      });
      activeReadoutSet = readoutSet || (isObj(input?.readoutSet) ? input.readoutSet : activeReadoutSet);
      resolvedIntentControls = input?.intentControls
        ? normalizeIntentControls(input.intentControls)
        : intentControlsFromTaskContract(activeTaskContract);
      themeSelection = normalizePipelineInputTheme(input?.theme);
      break;
    case "selection_priors":
      activeTaskContract = taskContract || requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "taskContract"
      });
      resolvedIntentControls = input?.intentControls
        ? normalizeIntentControls(input.intentControls)
        : intentControlsFromTaskContract(activeTaskContract);
      themeSelection = normalizePipelineInputTheme(input?.theme);
      break;
    case "component_synthesis":
      activeTaskContract = activeTaskContract || requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "taskContract"
      });
      resolvedIntentControls = input?.intentControls
        ? normalizeIntentControls(input.intentControls)
        : intentControlsFromTaskContract(activeTaskContract);
      themeSelection = normalizePipelineInputTheme(input?.theme);
      priors = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "priors"
      });
      activePriors = priors;
      componentSynthesisState = isObj(input?.componentSynthesis) ? input.componentSynthesis : null;
      componentAdmissionState = isObj(input?.componentAdmission) ? input.componentAdmission : null;
      synthesisState = isObj(input?.synthesis)
        ? input.synthesis
        : toLegacySynthesisState({
          componentSynthesis: componentSynthesisState,
          componentAdmission: componentAdmissionState
        });
      pendingSynthCandidates = Array.isArray(input?.componentSynthesisCandidates)
        ? input.componentSynthesisCandidates
        : null;
      break;
    case "component_admission":
      activeTaskContract = activeTaskContract || requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "taskContract"
      });
      resolvedIntentControls = input?.intentControls
        ? normalizeIntentControls(input.intentControls)
        : intentControlsFromTaskContract(activeTaskContract);
      themeSelection = normalizePipelineInputTheme(input?.theme);
      priors = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "priors"
      });
      activePriors = priors;
      componentSynthesisState = isObj(input?.componentSynthesis)
        ? input.componentSynthesis
        : (isObj(input?.synthesis)
          ? {
            schemaVersion: 1,
            seedSetHash: input.synthesis.seedSetHash || null,
            seedPolicy: input.synthesis.seedPolicy || null,
            seedPolicyHash: input.synthesis.seedPolicyHash || null,
            proposalSetHash: input.synthesis.proposalSetHash || null,
            proposedCount: countArray(input.synthesis.admittedCandidates) + countArray(input.synthesis.rejectedCandidates),
            proposedCandidates: [],
            mixerProvenance: input.synthesis.mixerProvenance || null
          }
          : null);
      componentAdmissionState = isObj(input?.componentAdmission) ? input.componentAdmission : null;
      synthesisState = isObj(input?.synthesis)
        ? input.synthesis
        : toLegacySynthesisState({
          componentSynthesis: componentSynthesisState,
          componentAdmission: componentAdmissionState
        });
      pendingSynthCandidates = Array.isArray(input?.componentSynthesisCandidates)
        ? input.componentSynthesisCandidates
        : null;
      break;
    case "compose":
      activeTaskContract = activeTaskContract || requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "taskContract"
      });
      resolvedIntentControls = input?.intentControls
        ? normalizeIntentControls(input.intentControls)
        : intentControlsFromTaskContract(activeTaskContract);
      themeSelection = normalizePipelineInputTheme(input?.theme);
      priors = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "priors"
      });
      activePriors = priors;
      componentSynthesisState = isObj(input?.componentSynthesis) ? input.componentSynthesis : null;
      componentAdmissionState = isObj(input?.componentAdmission) ? input.componentAdmission : null;
      synthesisState = isObj(input?.synthesis)
        ? input.synthesis
        : toLegacySynthesisState({
          componentSynthesis: componentSynthesisState,
          componentAdmission: componentAdmissionState
        });
      break;
    case "experience_choreography":
      committedCG = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "cgCommitted"
      });
      activeTaskContract = activeTaskContract || (isObj(input?.taskContract) ? input.taskContract : null);
      activeConceptGraph = activeConceptGraph || (isObj(input?.conceptGraph) ? input.conceptGraph : null);
      resolvedIntentControls = input?.intentControls
        ? normalizeIntentControls(input.intentControls)
        : (activeTaskContract ? intentControlsFromTaskContract(activeTaskContract) : null);
      themeSelection = normalizePipelineInputTheme(input?.theme);
      if (input?.manifests != null) {
        manifests = input.manifests;
      }
      break;
    case "ui_compose":
      committedCG = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "cgCommitted"
      });
      resolvedIntentControls = input?.intentControls
        ? normalizeIntentControls(input.intentControls)
        : null;
      activeExperienceGraph = activeExperienceGraph || (isObj(input?.experienceGraph) ? input.experienceGraph : null);
      if (input?.manifests != null) {
        manifests = input.manifests;
      }
      break;
    case "compile_eg":
      committedCG = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "cgCommitted"
      });
      if (input?.manifests != null) {
        manifests = input.manifests;
      }
      break;
    case "check_policy":
      committedCG = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "cgCommitted"
      });
      eg = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "eg"
      });
      break;
    case "dispatch":
      committedCG = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "cgCommitted"
      });
      eg = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "eg"
      });
      receipt = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "receipt"
      });
      decision = { kind: "accept", receipt };
      break;
    case "hydrate":
      committedCG = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "cgCommitted"
      });
      outcomes = requirePipelineInputField({
        pipelineInput: input,
        startStage: spec.startStage,
        field: "outcomes"
      });
      break;
    default:
      throw new Error(`runDreamPipeline: unsupported startStage "${spec.startStage}"`);
  }

  if (!themeSelection) {
    themeSelection = normalizePipelineInputTheme(input?.theme);
  }
  if (themeSelection && isObj(committedCG)) {
    committedCG = attachThemeSelectionToCG({
      cg: committedCG,
      themeSelection,
      nowIso: createdAt
    });
  }

  stageLoop:
  for (let stageIdx = spec.startIndex; stageIdx <= spec.endIndex; stageIdx += 1) {
    const stage = DREAM_PIPELINE_STAGE_ORDER[stageIdx];
    if (stage === "situation_frame") {
      applySituationRuntime();
      if (!effectiveIntentText.trim() && !activeTaskContract) {
        throw new Error("runDreamPipeline: intentText or ambient opportunity required after situation_frame");
      }
      auditLog?.recordSituation?.({
        situationFrame: activeSituationFrame,
        opportunities: activeOpportunities || [],
        activeOpportunity,
        intentSource,
        nowIso: createdAt
      });
      continue;
    }

    if (stage === "query_embedding") {
      if (!queryEmbeddingState) {
        if (!embedProvider || typeof embedProvider.embed !== "function") {
          throw new Error("runDreamPipeline: embedProvider.embed required for query_embedding");
        }
        const embedRes = await embedProvider.embed({
          text: effectiveIntentText,
          nowIso: createdAt
        });
        queryEmbeddingState = normalizeQueryEmbeddingInput(embedRes);
      }
      continue;
    }

    if (stage === "intent_posterior") {
      if (!activeTaskContract) {
        if (
          !intentProjectorProvider &&
          (!intentPosteriorHeadProvider || typeof intentPosteriorHeadProvider.infer !== "function")
        ) {
          throw new Error("runDreamPipeline: intentPosteriorHeadProvider.infer required unless intentProjectorProvider.project is provided for intent_posterior");
        }
        const encoded = await encodeIntent({
          intentText: effectiveIntentText,
          contextText: situationContext,
          createdAt,
          policy: policyResolved,
          envCaps: envCaps || {},
          embedProvider,
          intentPosteriorHeadProvider,
          intentProjectorProvider,
          samplingSeed,
          queryEmbeddingInput: queryEmbeddingState
        });
        activeTaskContract = encoded.taskContract;
        activeReadoutSet = encoded.readoutSet || activeReadoutSet;
        queryEmbeddingState = encoded.queryEmbedding || queryEmbeddingState;
      }
      if (!activeTaskContract) {
        throw new Error("runDreamPipeline: taskContract required after intent_posterior");
      }
      auditLog?.recordTaskContract?.({
        taskContract: activeTaskContract,
        readoutSet: activeReadoutSet || null,
        nowIso: createdAt
      });
      resolvedIntentControls = intentControlsFromTaskContract(activeTaskContract);
      auditLog?.recordIntentControls?.({
        intentControls: resolvedIntentControls,
        nowIso: createdAt
      });
      // Phase 2: theme selection folded into intent_posterior. Runs as a
      // sub-step when a themeSelectorProvider is wired; result still surfaces
      // as result.theme on downstream callers.
      if (!themeSelection && themeProvider) {
        const themeStage = maybeWrapStage(
          (input) => resolveThemeSelection(input),
          { stageName: "theme_select" }
        );
        const themeOut = await themeStage({
          themeSelectorProvider: themeProvider,
          taskContract: activeTaskContract,
          themePreferences,
          nowIso: createdAt
        });
        themeSelection = normalizeThemeSelectionOutput(themeOut);
      }
      if (themeSelection) {
        auditLog?.recordTheme?.({ themeSelection, nowIso: createdAt });
      }
      continue;
    }

    if (stage === "concept_decomposition") {
      if (conceptGraphEnabled) {
        if (!activeTaskContract) {
          throw new Error("runDreamPipeline: taskContract required before concept_decomposition");
        }
        if (!activeConceptGraph) {
          if (!conceptGraphRuleset) {
            throw new Error("runDreamPipeline: conceptGraphRuleset required when conceptGraphEnabled=true");
          }
          const conceptStage = maybeWrapStage(
            (input) => decomposeTaskContract(input.taskContract, input.ruleset, {
              model: input.model,
              intentText: input.intentText
            }),
            { stageName: "concept_decomposition" }
          );
          activeConceptGraph = await conceptStage({
            taskContract: activeTaskContract,
            ruleset: conceptGraphRuleset,
            model: conceptGraphModel,
            intentText: effectiveIntentText
          });
        }
        auditLog?.recordConceptGraph?.({ conceptGraph: activeConceptGraph, nowIso: createdAt });
      }
      continue;
    }

    if (stage === "selection_priors") {
      if (!activeTaskContract) {
        throw new Error("runDreamPipeline: taskContract required before selection_priors");
      }
      const stagePriorBuildStage = maybeWrapStage(
        (input) => buildSelectionPriors(input),
        { stageName: "selection_priors" }
      );
      const stagePriorBuild = await stagePriorBuildStage({
        diffusionBridgeProvider,
        bridgeArgs: {
          intentText: effectiveIntentText,
          nowIso: createdAt,
          policy: policyResolved,
          envCaps: envCaps || null,
          componentRegistry: activeRegistry,
          taskContract: activeTaskContract,
          conceptGraph: activeConceptGraph || null,
          themeSelection
        },
        retrievalArgs: {
          intentText: effectiveIntentText,
          nowIso: createdAt,
          policy: policyResolved,
          envCaps,
          componentIndex: resolvedComponentIndex,
          componentRegistry: activeRegistry,
          conceptGraph: activeConceptGraph || null,
          embedProvider,
          topK: 64
        },
        normalizeBridgeOutput,
        priorsFromBridgeOutput
      });
      bridgeState = stagePriorBuild.bridgeState;
      priors = stagePriorBuild.priors;
      activePriors = priors;
      auditLog?.recordSelection?.({ priors, nowIso: createdAt });
      continue;
    }

    if (stage === "component_synthesis") {
      if (!activePriors) {
        throw new Error("runDreamPipeline: priors required before component_synthesis");
      }
      componentSynthesisState = null;
      componentAdmissionState = null;
      pendingSynthCandidates = null;
      synthesisState = null;
      if (synthesisProvider != null) {
        if (typeof synthesisProvider.synthesize !== "function") {
          throw new Error("runDreamPipeline: synthesisProvider.synthesize required for component_synthesis");
        }
        const defaultSeedPolicy = bridgeState?.seedConstraints || { topK: 8, minScore: 0, stages: ["operator", "rerank"] };
        const seedSet = deriveSynthesisSeeds({
          priors: activePriors,
          seedPolicy: synthesisSeedPolicy || defaultSeedPolicy
        });
        if (!activeTaskContract) {
          throw new Error("runDreamPipeline: taskContract required before component_synthesis");
        }
        const synthInput = {
          nowIso: createdAt,
          intentText: effectiveIntentText,
          policy: policyResolved,
          envCaps: envCaps || null,
          selectionPriors: activePriors,
          componentRegistry: activeRegistry,
          themeSelection,
          taskContract: activeTaskContract,
          bridge: bridgeState,
          seedSetHash: seedSet.seedSetHash,
          seedPolicy: seedSet.policy,
          seedPolicyHash: seedSet.seedPolicyHash,
          seeds: seedSet.seeds
        };
        const synthesizeStage = maybeWrapStage(
          (input) => synthesisProvider.synthesize(input),
          { stageName: "component_synthesis" }
        );
        const synthOut = await synthesizeStage(synthInput);
        const synthCandidates = Array.isArray(synthOut?.candidates) ? synthOut.candidates : [];
        const proposalSetHash = hashSynthesisProposals(synthCandidates);
        pendingSynthCandidates = synthCandidates;
        componentSynthesisState = toComponentSynthesisState({
          seedSet,
          synthOut,
          synthCandidates,
          proposalSetHash
        });
      }
      continue;
    }

    if (stage === "component_admission") {
      if (!activePriors) {
        throw new Error("runDreamPipeline: priors required before component_admission");
      }
      componentAdmissionState = null;
      synthesisState = toLegacySynthesisState({
        componentSynthesis: componentSynthesisState,
        componentAdmission: null
      });
      if (synthesisProvider != null) {
        if (!Array.isArray(pendingSynthCandidates)) {
          throw new Error(
            "runDreamPipeline: component_synthesis must run before component_admission when synthesisProvider is enabled"
          );
        }
        const proposalSetHash = componentSynthesisState?.proposalSetHash || hashSynthesisProposals(pendingSynthCandidates);
        const admission = new SynthesisAdmissionRegistry({ baseRegistry: activeRegistry });
        const admitted = admission.admitCandidates({
          candidates: pendingSynthCandidates,
          policy: policyResolved,
          envCaps,
          nowIso: createdAt
        });
        activeRegistry = admission.toComponentRegistry();
        manifests = activeRegistry?.manifestsByKey || manifests;
        componentAdmissionState = toComponentAdmissionState({
          proposalSetHash,
          admitted
        });
        synthesisState = toLegacySynthesisState({
          componentSynthesis: componentSynthesisState,
          componentAdmission: componentAdmissionState
        });
        auditLog?.recordSynthesis?.({ synthesis: synthesisState, nowIso: createdAt });

        activePriors = mergePriorsWithSynthCandidates({
          priors: activePriors,
          admitted: admitted.admitted,
          synthesisState
        });
      }
      continue;
    }

    if (stage === "compose") {
      if (!activePriors) {
        throw new Error("runDreamPipeline: priors required before compose");
      }
      if (!activeTaskContract) {
        throw new Error("runDreamPipeline: taskContract required before compose");
      }
      const pipelineProfiles = composeProfileIndex
        ? activatedProfilesForTaskContract({
            taskContract: activeTaskContract,
            profileIndex: composeProfileIndex
          })
        : [];
      const composeStage = maybeWrapStage(
        (input) => composeFn(input),
        { stageName: "compose" }
      );
      composed = await composeStage({
        intentText: effectiveIntentText,
        nowIso: createdAt,
        origin: baseOrigin,
        policy: policyResolved,
        envCaps,
        priors: activePriors,
        componentRegistry: activeRegistry,
        themeSelection,
        taskContract: activeTaskContract,
        bridge: bridgeState,
        synthesis: synthesisState,
        ...(pipelineProfiles.length ? { composeProfiles: pipelineProfiles } : {})
      });
      if (!isObj(composed)) {
        throw new Error("runDreamPipeline: compose must return an object");
      }
      if (isObj(composed.cgCommitted)) {
        committedCG = composed.cgCommitted;
      } else if (stageIdx < spec.endIndex) {
        const committed = await commitFromRefine({
          refine: composed.refine,
          intentText: effectiveIntentText,
          nowIso: createdAt,
          freezePolicy,
          onFrame,
          auditLog
        });
        committedCG = committed.committed;
        freezeReason = committed.freezeReason;
      }
      if (themeSelection && isObj(committedCG)) {
        committedCG = attachThemeSelectionToCG({
          cg: committedCG,
          themeSelection,
          nowIso: createdAt
        });
      }
      continue;
    }

    if (stage === "experience_choreography") {
      if (!committedCG || !isObj(committedCG)) {
        throw new Error("runDreamPipeline: cgCommitted required before experience_choreography");
      }
      if (!activeExperienceGraph) {
        activeExperienceGraph = experienceGraphEnabled
          ? choreographComposition(committedCG, activeTaskContract, activeConceptGraph || null)
          : noOpExperienceGraph(committedCG);
      }
      auditLog?.recordExperienceGraph?.({ experienceGraph: activeExperienceGraph, nowIso: createdAt });
      continue;
    }

    if (stage === "ui_compose") {
      if (!committedCG || !isObj(committedCG)) {
        throw new Error("runDreamPipeline: cgCommitted required before ui_compose");
      }
      const cgNodes = Array.isArray(committedCG.nodes) ? committedCG.nodes : [];
      const activeManifestsForUI = manifests || input?.manifests || null;
      const composerProviderRef = uiComposerProvider || null;
      const candidatesPerNode = Math.max(1, Math.min(8, Math.floor(uiCandidatesPerNode || 1)));
      // Multi-candidate freeze: when the freeze controller is in scored mode
      // (uiEbrmModel + onlinePreference + grammar) it picks the best from K
      // candidates. Auto-commit mode still works with K=1.
      const freezeCtrl = createUIGraphFreezeController(uiFreezePolicy || undefined);
      const graphs = [];
      const composerModelId = composerProviderRef?.modelId
        || (composerProviderRef?.hasDiffusionModel ? "ui-composer-diffusion-v0" : "static_template_v0");
      for (const node of cgNodes) {
        const candidates = [];
        for (let k = 0; k < candidatesPerNode; k++) {
          const composeArgs = {
            cgNode: node,
            controls: resolvedIntentControls || {},
            dataSchema: node.dataSchema || null,
            manifests: activeManifestsForUI,
            seed: k,
            intentText: effectiveIntentText,
            conceptGraph: activeConceptGraph || null,
            experienceGraph: activeExperienceGraph || null
          };
          const raw = composerProviderRef
            ? await composerProviderRef.compose(composeArgs)
            : uiCompose(composeArgs);
          if (raw) candidates.push(raw);
        }
        if (candidates.length === 0) {
          throw new Error(`runDreamPipeline: ui_compose produced no candidates for node ${node?.nodeId || "?"}`);
        }
        const submitArgs = { candidates };
        if (uiCandidateScorer) submitArgs.scorer = uiCandidateScorer;
        const { committed, reason } = freezeCtrl.submit(submitArgs);
        const finalUIGraph = committed || candidates[0];
        graphs.push({
          uiGraphId: finalUIGraph?.uiGraphId || null,
          cgNodeId: node.nodeId || null,
          uiGraph: finalUIGraph,
          provenance: {
            ...(finalUIGraph?.provenance || {}),
            ...(reason ? { freezeReason: reason } : {}),
            candidateCount: candidates.length
          }
        });
      }
      uiGraphs = graphs;
      auditLog?.recordUICompose?.({
        uiGraphs: graphs,
        composerModelId,
        nowIso: createdAt
      });
      continue;
    }

    if (stage === "compile_eg") {
      if (!committedCG) {
        throw new Error("runDreamPipeline: cgCommitted required before compile_eg");
      }
      if (themeSelection && isObj(committedCG)) {
        committedCG = attachThemeSelectionToCG({
          cg: committedCG,
          themeSelection,
          nowIso: createdAt
        });
      }
      const activeManifests = manifests || input?.manifests || null;
      if (!activeManifests) {
        throw new Error("runDreamPipeline: manifests required for compile_eg");
      }
      manifests = activeManifests;
      eg = await compileGraph({ cg: committedCG, manifests: activeManifests, nowIso: createdAt });
      continue;
    }

    if (stage === "check_policy") {
      if (!eg) {
        throw new Error("runDreamPipeline: eg required before check_policy");
      }
      if (!committedCG) {
        throw new Error("runDreamPipeline: cgCommitted required before check_policy");
      }
      if (!policyResolved) {
        throw new Error("runDreamPipeline: policy required for check_policy");
      }
      let activeCG = committedCG;
      let activeEG = eg;
      let activeDecision = null;
      repairAttempt = 0;
      while (true) {
        activeDecision = await checkPolicy(policyResolved, activeEG, activeCG, { nowIso: createdAt });
        const egHash = sha256HexJSON(activeEG);
        auditLog?.recordCheck?.({
          decision: activeDecision.kind,
          egHash,
          receiptOrTraceHash: sha256HexJSON(activeDecision.kind === "accept" ? activeDecision.receipt : activeDecision.trace),
          nowIso: createdAt,
          attempt: repairAttempt
        });

        if (activeDecision.kind !== "reject") break;
        if (!repairsEnabled || repairAttempt >= repairMaxAttempts) break;

        const repaired = repairCGFromTrace({
          cg: activeCG,
          trace: activeDecision.trace,
          policy: policyResolved
        });
        if (!repaired.changed) break;

        const activeManifests = manifests || input?.manifests || null;
        if (!activeManifests) {
          throw new Error("runDreamPipeline: manifests required to apply repair loop after check_policy reject");
        }
        manifests = activeManifests;

        repairAttempt += 1;
        repairHistory.push({
          attempt: repairAttempt,
          beforeCgHash: repaired.beforeCgHash,
          afterCgHash: repaired.afterCgHash,
          repairs: repaired.repairs
        });
        auditLog?.recordRepair?.({
          nowIso: createdAt,
          attempt: repairAttempt,
          beforeCgHash: repaired.beforeCgHash,
          afterCgHash: repaired.afterCgHash,
          beforeEgHash: egHash,
          repairs: repaired.repairs
        });

        activeCG = repaired.cg;
        activeEG = await compileGraph({ cg: activeCG, manifests, nowIso: createdAt });
      }

      committedCG = activeCG;
      eg = activeEG;
      decision = activeDecision;
      if (decision.kind === "accept") {
        receipt = decision.receipt;
        trace = null;
      } else {
        trace = decision.trace;
        receipt = null;
        break stageLoop;
      }
      continue;
    }

    if (stage === "dispatch") {
      if (!eg) throw new Error("runDreamPipeline: eg required before dispatch");
      if (!committedCG) throw new Error("runDreamPipeline: cgCommitted required before dispatch");
      if (!receipt) {
        throw new Error("runDreamPipeline: receipt required before dispatch");
      }
      let effHandlers = handlers;
      if (typeof makeHandlers === "function") {
        effHandlers = await makeHandlers({
          cg: committedCG,
          eg,
          receipt,
          policy: policyResolved,
          nowIso: createdAt
        });
      }
      if (!effHandlers) {
        throw new Error("runDreamPipeline: dispatch stage requires handlers or makeHandlers");
      }
      const dispatcher = new EffectDispatcher({ handlers: effHandlers });
      outcomes = await dispatcher.dispatch({
        policy: policyResolved,
        eg,
        receipt,
        experienceGraph: activeExperienceGraph
      });
      auditLog?.recordDispatch?.({ outcomes, nowIso: createdAt });
      continue;
    }

    if (stage === "hydrate") {
      if (!committedCG) throw new Error("runDreamPipeline: cgCommitted required before hydrate");
      if (!Array.isArray(outcomes)) {
        throw new Error("runDreamPipeline: outcomes required before hydrate");
      }
      hydratedCG = bindEffectOutcomesToCG({ cg: committedCG, outcomes, nowIso: createdAt });
      continue;
    }
  }

  const commitInfo = committedCG && (freezeReason || repairHistory.length)
    ? {
      cgHash: sha256HexJSON(committedCG),
      freezeReason: freezeReason || "provided",
      ...(repairHistory.length ? { repairAttempts: repairHistory.length } : {})
    }
    : null;

  let stageCoverageSummary = null;
  if (reductionCtx) {
    const endMs = (globalThis.performance && typeof globalThis.performance.now === "function")
      ? globalThis.performance.now()
      : Date.now();
    stageCoverageSummary = reductionCtx.finalize({
      runtimeMs: Number.isFinite(reductionStartedAtMs) ? Math.max(0, endMs - reductionStartedAtMs) : null
    });
  }

  const result = {
    pipeline: {
      startStage: spec.startStage,
      endStage: spec.endStage
    },
    ...(activeSituationFrame ? { situationFrame: activeSituationFrame } : {}),
    ...(Array.isArray(activeOpportunities) && activeOpportunities.length ? { opportunities: activeOpportunities } : {}),
    ...(activeOpportunity ? { activeOpportunity } : {}),
    intentSource,
    intentText: effectiveIntentText,
    ...(queryEmbeddingSummary(queryEmbeddingState) ? { queryEmbedding: queryEmbeddingSummary(queryEmbeddingState) } : {}),
    ...(activeTaskContract ? { taskContract: activeTaskContract } : {}),
    ...(activeReadoutSet ? { readoutSet: activeReadoutSet } : {}),
    ...(activeConceptGraph ? { conceptGraph: activeConceptGraph } : {}),
    ...(activeExperienceGraph ? { experienceGraph: activeExperienceGraph } : {}),
    ...(themeSelection ? { theme: themeSelection } : {}),
    ...(bridgeState ? { bridge: bridgeState } : {}),
    ...(activePriors ? { priors: activePriors } : {}),
    ...(resolvedIntentControls ? { intentControls: resolvedIntentControls } : {}),
    ...(componentSynthesisState ? { componentSynthesis: componentSynthesisState } : {}),
    ...(componentAdmissionState ? { componentAdmission: componentAdmissionState } : {}),
    ...(synthesisState ? { synthesis: synthesisState } : {}),
    ...(composed?.composition ? { composition: composed.composition } : {}),
    ...(Array.isArray(uiGraphs) ? { uiGraphs } : {}),
    ...(committedCG ? { committedCG } : {}),
    ...(commitInfo ? { commitInfo } : {}),
    ...(eg ? { eg } : {}),
    ...(decision ? { decision } : {}),
    ...(receipt ? { receipt } : {}),
    ...(trace ? { trace } : {}),
    ...(Array.isArray(outcomes) ? { outcomes } : {}),
    ...(hydratedCG ? { hydratedCG } : {}),
    ...(repairHistory.length ? { repairs: repairHistory } : {}),
    ...(manifests ? { manifests } : {}),
    ...(activeRegistry ? { componentRegistry: activeRegistry } : {}),
    ...(stageCoverageSummary ? { stageCoverageSummary } : {})
  };

  if (intentFidelityEnabled && activeTaskContract && committedCG) {
    const fidelity = scoreIntentFidelity({
      taskContract: activeTaskContract,
      committedCg: committedCG,
      eg: eg || null,
      outcomes: Array.isArray(outcomes) ? outcomes : null,
      themeSelection,
      penalties: intentFidelityPenalties
    });
    auditLog?.recordIntentFidelity?.({ ...fidelity, nowIso: createdAt });
    result.intentFidelity = fidelity;
  }

  return result;
}
