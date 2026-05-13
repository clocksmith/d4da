import { runDream, runDreamPipeline } from "../../core/runtime/engine.js";
import { sha256HexJSON } from "../../core/util/hash.js";
import {
  DREAM_PROFILE as DREAM_AS_PLASMA_PROFILE_VALUE,
  DREAM_PROFILE_ID as PLASMA_DREAM_PROFILE_ID,
  PLASMA_CORE_PROFILE_ID,
  createContextualArtifact,
  createStageBoundaryTrace,
  resolvePlasmaProfile as resolveSharedPlasmaProfile
} from "/dream/vendor/plasma/src/index.js";

// capabilityId -> recommended Dream phase.
const DREAM_CAPABILITY_TO_PHASE_MAP = Object.freeze({
  "context.perceive": "situation_frame",
  "intent.map": "query_embedding",
  "logic.validate": "check_policy",
  "transformation.state_to_state": "compose",
  "evaluation.score": "selection_priors",
  "memory.read_write": "dispatch",
  "optimizer.update": "compose",
  "portal.nested_mesh": "hydrate",
  "materializer.canonical_to_artifact": "compile_eg",
  "compiler.cg_to_eg": "compile_eg",
  "checker.eg_to_decision": "check_policy",
  "dispatcher.receipt_bound_effects": "dispatch",
  "hydrator.mount_runtime_ui": "hydrate",
  "memory.pack_import_export": "dispatch"
});

// Dream phase -> primary capability expected at that boundary.
const DREAM_PHASE_TO_CAPABILITY_MAP = Object.freeze(
  Object.fromEntries(
    Object.keys(DREAM_CAPABILITY_TO_PHASE_MAP)
      .map((capabilityId) => [DREAM_CAPABILITY_TO_PHASE_MAP[capabilityId], capabilityId])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  )
);

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizeProfileId(raw) {
  if (raw == null) return PLASMA_DREAM_PROFILE_ID;
  if (typeof raw === "object" && String(raw.profileId || "").trim()) {
    raw = raw.profileId;
  }
  const lower = String(raw).trim().toLowerCase();
  if (!lower || lower === "dream") return PLASMA_DREAM_PROFILE_ID;
  if (lower === "plasma-core" || lower === "plasma_core") return PLASMA_CORE_PROFILE_ID;
  return String(raw).trim();
}

function normalizeCapabilityList(value, fallback = []) {
  if (!Array.isArray(value)) return fallback.slice();
  return Array.from(new Set(value.map((item) => String(item)).filter(Boolean)));
}

function lookupSharedProfile(profileId) {
  try {
    return resolveSharedPlasmaProfile(profileId);
  } catch {
    return null;
  }
}

function normalizeProfile(profile) {
  if (profile == null) return DREAM_AS_PLASMA_PROFILE;
  if (typeof profile === "string") {
    return resolveSharedPlasmaProfile(normalizeProfileId(profile));
  }
  if (!isObj(profile)) {
    throw new Error("runPlasma: profile must be an object, string, or undefined");
  }

  const base = lookupSharedProfile(normalizeProfileId(profile));
  const requiredCapabilities = normalizeCapabilityList(profile.requiredCapabilities, base?.requiredCapabilities || []);
  const optionalCapabilities = normalizeCapabilityList(profile.optionalCapabilities, base?.optionalCapabilities || []);
  return {
    profileId: String(profile.profileId || base?.profileId || PLASMA_DREAM_PROFILE_ID),
    version: String(profile.version || base?.version || "0.0.1"),
    ...(profile.extends ? { extends: profile.extends } : base?.extends ? { extends: base.extends } : {}),
    requiredCapabilities,
    optionalCapabilities
  };
}

function normalizeIntentTextFromTensor({ tensor, intentText, pipelineInput = null }) {
  if (typeof intentText === "string" && intentText.trim()) return intentText;
  if (isObj(pipelineInput) && typeof pipelineInput.intentText === "string" && pipelineInput.intentText.trim()) {
    return pipelineInput.intentText;
  }
  if (!isObj(tensor)) return "";
  if (typeof tensor?.metadata?.intentText === "string" && tensor.metadata.intentText.trim()) return tensor.metadata.intentText;
  if (typeof tensor?.metadata?.text === "string" && tensor.metadata.text.trim()) return tensor.metadata.text;
  if (typeof tensor?.metadata?.prompt === "string" && tensor.metadata.prompt.trim()) return tensor.metadata.prompt;
  if (typeof tensor?.metadata?.goal === "string" && tensor.metadata.goal.trim()) return tensor.metadata.goal;
  if (typeof tensor?.dataRef === "string" && tensor.dataRef.startsWith("text:")) {
    try {
      return decodeURIComponent(tensor.dataRef.slice("text:".length));
    } catch {
      return tensor.dataRef.slice("text:".length);
    }
  }
  if (typeof tensor?.data?.text === "string" && tensor.data.text.trim()) return tensor.data.text;
  return "";
}

function normalizePipelineInput(raw) {
  if (raw == null) return null;
  return isObj(raw) ? raw : null;
}

function hasPipelineInputIntentPosterior(pipelineInput) {
  return isObj(pipelineInput?.intentPosterior);
}

const DREAM_ARTIFACT_SPECS = Object.freeze({
  query_embedding: { role: "query_embedding", schemaRef: "dream://runtime/query-embedding.v0", artifactKind: "json", stageSlot: "intent.project" },
  situation_frame: { role: "situation_frame", schemaRef: "schemas/situation-frame.json", artifactKind: "json", stageSlot: "context.perceive" },
  ambient_opportunity: { role: "ambient_opportunity", schemaRef: "schemas/opportunity.json", artifactKind: "json", stageSlot: "context.perceive" },
  intent_posterior: { role: "intent_posterior", schemaRef: "schemas/intent-posterior.json", artifactKind: "json", stageSlot: "intent.project" },
  task_contract: { role: "task_contract", schemaRef: "schemas/task-contract.json", artifactKind: "json", stageSlot: "intent.project" },
  readout_set: { role: "readout_set", schemaRef: "dream://runtime/readout-set.v0", artifactKind: "json", stageSlot: "intent.project" },
  concept_graph: { role: "concept_graph", schemaRef: "schemas/concept-graph.json", artifactKind: "graph", stageSlot: "semantic.decompose" },
  theme_select: { role: "theme_selection", schemaRef: "schemas/theme-selection.json", artifactKind: "json", stageSlot: "style.condition" },
  experience_graph: { role: "experience_graph", schemaRef: "schemas/experience-graph.json", artifactKind: "graph", stageSlot: "style.condition" },
  ui_graphs: { role: "ui_graphs", schemaRef: "schemas/ui-graph.json", artifactKind: "graph", stageSlot: "style.condition" },
  selection_priors: { role: "selection_priors", schemaRef: "schemas/selection-priors.json", artifactKind: "json", stageSlot: "candidate.select" },
  bridge: { role: "bridge", schemaRef: "dream://runtime/diffusion-bridge-output.v0", artifactKind: "json", stageSlot: "candidate.select" },
  component_synthesis: { role: "component_synthesis", schemaRef: "dream://runtime/component-synthesis.v0", artifactKind: "json", stageSlot: "candidate.select" },
  component_admission: { role: "component_admission", schemaRef: "dream://runtime/component-admission.v0", artifactKind: "json", stageSlot: "candidate.select" },
  selection_synthesis: { role: "synthesis", schemaRef: "dream://runtime/selection-synthesis.v0", artifactKind: "json", stageSlot: "candidate.select" },
  compose: { role: "compose", schemaRef: "dream://runtime/compose-output.v0", artifactKind: "json", stageSlot: "graph.compose" },
  compose_committed: { role: "composition_graph", schemaRef: "schemas/composition-graph.json", artifactKind: "graph", stageSlot: "graph.compose" },
  compile_eg: { role: "effect_graph", schemaRef: "schemas/effect-graph.json", artifactKind: "effect-plan", stageSlot: "target.materialize" },
  check_policy_decision: { role: "decision", schemaRef: "dream://runtime/boundary-decision.v0", artifactKind: "json", stageSlot: "target.validate" },
  receipt: { role: "receipt", schemaRef: "schemas/receipt.json", artifactKind: "receipt", stageSlot: "target.validate" },
  trace: { role: "trace", schemaRef: "schemas/trace.json", artifactKind: "trace", stageSlot: "target.validate" },
  dispatch_outcomes: { role: "dispatch_outcomes", schemaRef: "dream://runtime/dispatch-outcomes.v0", artifactKind: "json", stageSlot: "target.execute" },
  hydrate: { role: "hydrated_graph", schemaRef: "schemas/composition-graph.json", artifactKind: "graph", stageSlot: "target.render" }
});

const DREAM_STAGE_TRACE_SPECS = Object.freeze([
  {
    stageSlot: "context.perceive",
    stageId: "dream.situation_frame",
    implementationRef: "local://core/runtime/situation-runtime.js#buildSituationFrame",
    inputs: [],
    outputs: ["situation_frame", "ambient_opportunity"]
  },
  {
    stageSlot: "intent.project",
    stageId: "dream.intent_project",
    implementationRef: "local://core/runtime/engine.js#encodeIntent",
    inputs: ["situation_frame", "ambient_opportunity"],
    outputs: ["query_embedding", "intent_posterior", "task_contract", "readout_set"]
  },
  {
    stageSlot: "semantic.decompose",
    stageId: "dream.concept_decomposition",
    implementationRef: "local://core/runtime/concept-graph.js#decomposeTaskContract",
    inputs: ["task_contract"],
    outputs: ["concept_graph"]
  },
  {
    stageSlot: "candidate.select",
    stageId: "dream.selection_priors",
    implementationRef: "local://core/runtime/select-priors.js#selectPriors",
    inputs: ["task_contract", "concept_graph", "query_embedding"],
    outputs: ["selection_priors", "bridge", "component_synthesis", "component_admission", "selection_synthesis"]
  },
  {
    stageSlot: "graph.compose",
    stageId: "dream.compose",
    implementationRef: "local://core/runtime/compose-from-priors.js#composeFromPriors",
    inputs: ["selection_priors", "component_synthesis", "component_admission"],
    outputs: ["compose", "compose_committed"]
  },
  {
    stageSlot: "style.condition",
    stageId: "dream.experience_and_ui_compose",
    implementationRef: "local://core/runtime/experience-graph.js#choreographComposition",
    inputs: ["compose_committed", "task_contract", "concept_graph"],
    outputs: ["theme_select", "experience_graph", "ui_graphs"]
  },
  {
    stageSlot: "target.materialize",
    stageId: "dream.compile_eg",
    implementationRef: "local://core/graphs/compiler-backends.js#compileWithBackend",
    inputs: ["compose_committed", "experience_graph", "ui_graphs"],
    outputs: ["compile_eg"]
  },
  {
    stageSlot: "target.validate",
    stageId: "dream.check_policy",
    implementationRef: "local://core/boundary/checker-backends.js#checkWithBackend",
    inputs: ["compile_eg"],
    outputs: ["check_policy_decision", "receipt", "trace"]
  },
  {
    stageSlot: "target.execute",
    stageId: "dream.dispatch",
    implementationRef: "local://core/effects/dispatcher.js#dispatch",
    inputs: ["receipt", "compile_eg"],
    outputs: ["dispatch_outcomes"]
  },
  {
    stageSlot: "target.render",
    stageId: "dream.hydrate",
    implementationRef: "local://adapters/web/ui-graph-renderer.js#mountCompositionGraph",
    inputs: ["dispatch_outcomes", "compose_committed", "experience_graph", "ui_graphs"],
    outputs: ["hydrate"]
  }
]);

async function collectPlasmaArtifacts(result = {}, { createdAt, runtimeContext } = {}) {
  const out = {};
  const maybeSet = async (key, value) => {
    if (!value) return;
    const spec = DREAM_ARTIFACT_SPECS[key];
    if (!spec) return;
    out[key] = await createContextualArtifact(value, {
      ...spec,
      createdAt,
      source: "dream",
      runtime: runtimeContext ? { meshId: runtimeContext.meshId, runId: runtimeContext.runId } : null
    });
  };

  await maybeSet("query_embedding", result.queryEmbedding);
  await maybeSet("situation_frame", result.situationFrame);
  await maybeSet("ambient_opportunity", result.activeOpportunity);
  await maybeSet("intent_posterior", result.intentPosterior);
  await maybeSet("task_contract", result.taskContract);
  await maybeSet("readout_set", result.readoutSet);
  await maybeSet("concept_graph", result.conceptGraph);
  await maybeSet("theme_select", result.theme);
  await maybeSet("experience_graph", result.experienceGraph);
  await maybeSet("ui_graphs", result.uiGraphs);
  await maybeSet("selection_priors", result.priors);
  await maybeSet("bridge", result.bridge);
  await maybeSet("component_synthesis", result.componentSynthesis);
  await maybeSet("component_admission", result.componentAdmission);
  await maybeSet("selection_synthesis", result.synthesis);
  await maybeSet("compose", result.composition);
  await maybeSet("compose_committed", result.committedCG);
  await maybeSet("compile_eg", result.eg);
  await maybeSet("check_policy_decision", result.decision);
  await maybeSet("receipt", result.receipt);
  await maybeSet("trace", result.trace);
  await maybeSet("dispatch_outcomes", result.outcomes);
  await maybeSet("hydrate", result.hydratedCG);
  return out;
}

function collectArtifactsByKey(artifacts, keys) {
  return keys.map((key) => artifacts[key]).filter(Boolean);
}

function buildDreamStageTraces(artifacts = {}, { createdAt } = {}) {
  const out = [];
  for (const spec of DREAM_STAGE_TRACE_SPECS) {
    const outputArtifacts = collectArtifactsByKey(artifacts, spec.outputs);
    if (!outputArtifacts.length) continue;
    const inputArtifacts = collectArtifactsByKey(artifacts, spec.inputs);
    out.push(createStageBoundaryTrace({
      stageSlot: spec.stageSlot,
      stageId: spec.stageId,
      implementationRef: spec.implementationRef,
      inputArtifacts,
      outputArtifacts,
      decision: artifacts.trace && spec.stageSlot === "target.validate" ? "reject" : "accept",
      createdAt,
      metadata: {
        product: "dream",
        outputKeys: spec.outputs.filter((key) => artifacts[key])
      }
    }));
  }
  return out;
}

function createDefaultRuntimeContext(ctx = {}, policy) {
  const safePolicyHash = (() => {
    if (ctx.policyHash) return String(ctx.policyHash);
    if (policy == null) return "";
    return isObj(policy) ? sha256HexJSON(policy) : String(policy);
  })();
  const topology = isObj(ctx.topology)
    ? {
      graphId: String(ctx.topology.graphId || "dream.cg.v0"),
      edgeStats: isObj(ctx.topology.edgeStats) ? ctx.topology.edgeStats : {}
    }
    : { graphId: "dream.cg.v0", edgeStats: {} };

  return {
    meshId: String(ctx.meshId || `mesh:dream.local`),
    runId: String(ctx.runId || `run-${Date.now()}`),
    globalStep: Number.isFinite(ctx.globalStep) ? Math.max(0, Math.floor(Number(ctx.globalStep))) : 0,
    maxSteps: Number.isFinite(ctx.maxSteps) ? Math.max(1, Math.floor(Number(ctx.maxSteps))) : 128,
    accumulatedEnergy: Number.isFinite(ctx.accumulatedEnergy) ? Number(ctx.accumulatedEnergy) : 0,
    traceStack: Array.isArray(ctx.traceStack) ? ctx.traceStack.map(String) : [],
    policyHash: safePolicyHash,
    topology
  };
}

function runPipelineRangeFromStartEnd(pipelineStart, pipelineEnd) {
  if (!pipelineStart) return null;
  if (!pipelineEnd) return `${String(pipelineStart)}:${String(pipelineStart)}`;
  return `${String(pipelineStart)}:${String(pipelineEnd)}`;
}

export const DREAM_AS_PLASMA_PROFILE_ID = PLASMA_DREAM_PROFILE_ID;
export const DREAM_AS_PLASMA_PROFILE = DREAM_AS_PLASMA_PROFILE_VALUE;
export const DREAM_CAPABILITY_STAGE_MAP = DREAM_CAPABILITY_TO_PHASE_MAP;

export function resolvePlasmaProfile(profile = PLASMA_DREAM_PROFILE_ID) {
  return normalizeProfile(profile);
}

export function plasmaCapabilityPipeline(phaseOrCapabilityId) {
  const directByCap = DREAM_CAPABILITY_TO_PHASE_MAP[String(phaseOrCapabilityId || "").trim()];
  if (directByCap) return directByCap;
  const directByPhase = DREAM_PHASE_TO_CAPABILITY_MAP[String(phaseOrCapabilityId || "").trim()];
  return directByPhase ? DREAM_CAPABILITY_TO_PHASE_MAP[directByPhase] : null;
}

export async function runPlasma({
  tensor = null,
  intentText = "",
  runtimeContext = null,
  profile = PLASMA_DREAM_PROFILE_ID,
  emitArtifacts = true,
  emitArtifactEnvelope = true,
  pipeline = null,
  pipelineInput = null,
  ...dreamRunArgs
}) {
  const resolvedProfile = normalizeProfile(profile);
  const normalizedInput = normalizePipelineInput(pipelineInput);
  const resolvedIntentText = normalizeIntentTextFromTensor({
    tensor,
    intentText,
    pipelineInput: normalizedInput
  });
  const nowIso = String(dreamRunArgs.nowIso || new Date().toISOString());
  const resolvedPolicy = dreamRunArgs.policy;
  const runTimeIntentPosterior = isObj(dreamRunArgs.intentPosterior)
    ? dreamRunArgs.intentPosterior
    : hasPipelineInputIntentPosterior(normalizedInput)
      ? normalizedInput.intentPosterior
      : null;
  const shouldUseFullRun = !pipeline;

  if (shouldUseFullRun && !resolvedPolicy) {
    throw new Error("runPlasma: policy is required for full-run mode");
  }

  const hasSituationInput = isObj(dreamRunArgs.situationFrame)
    || isObj(dreamRunArgs.ambientContext)
    || isObj(dreamRunArgs.opportunityRuleAsset)
    || isObj(dreamRunArgs.opportunityRules);

  if (shouldUseFullRun && !resolvedIntentText && !hasSituationInput) {
    throw new Error("runPlasma: intentText/tensor is required for full-run mode");
  }

  const effectiveIntentText = resolvedIntentText || String((normalizedInput && normalizedInput.intentText) || "");
  const plasmaContext = createDefaultRuntimeContext(runtimeContext || {}, resolvedPolicy);
  const runArgs = {
    ...dreamRunArgs,
    intentText: effectiveIntentText,
    ...(runTimeIntentPosterior ? { intentPosterior: runTimeIntentPosterior } : {}),
    nowIso
  };

  const result = shouldUseFullRun
    ? await runDream(runArgs)
    : await runDreamPipeline({
      ...runArgs,
      pipeline: isObj(pipeline) ? runPipelineRangeFromStartEnd(pipeline.startStage, pipeline.endStage) : pipeline,
      pipelineInput: normalizedInput || null
    });

  if (!emitArtifacts) {
    return {
      ...result,
      plasma: {
        mode: "dream_as_plasma",
        profile: resolvedProfile.profileId,
        profileVersion: resolvedProfile.version,
        requiredCapabilities: resolvedProfile.requiredCapabilities,
        optionalCapabilities: resolvedProfile.optionalCapabilities,
        extends: resolvedProfile.extends || null,
        runtimeContext: plasmaContext
      }
    };
  }

  const plasmaArtifacts = emitArtifactEnvelope
    ? await collectPlasmaArtifacts(result, { createdAt: nowIso, runtimeContext: plasmaContext })
    : null;
  const plasmaStageTraces = plasmaArtifacts
    ? buildDreamStageTraces(plasmaArtifacts, { createdAt: nowIso })
    : [];

  return {
    ...result,
    plasma: {
      mode: "dream_as_plasma",
      profile: resolvedProfile.profileId,
      profileVersion: resolvedProfile.version,
      requiredCapabilities: resolvedProfile.requiredCapabilities,
      optionalCapabilities: resolvedProfile.optionalCapabilities,
      extends: resolvedProfile.extends || null,
      runtimeContext: plasmaContext,
      createdAt: nowIso,
      capabilityMap: DREAM_CAPABILITY_TO_PHASE_MAP,
      artifacts: plasmaArtifacts,
      stageTraces: plasmaStageTraces
    }
  };
}
