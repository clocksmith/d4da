const ENERGY_STACK_PLAN_VERSION = "dream.energy-stack.plan.v0";

const STACK_PIECES = Object.freeze([
  Object.freeze({
    order: 1,
    stageId: "ee_intent_encoder",
    name: "EE Intent Encoder",
    status: "done",
    modelType: "embedding",
    runtimeSeam: "buildIntentPosterior.embedProvider.embed",
    input: "userText + contextText",
    output: "semanticEmbedding"
  }),
  Object.freeze({
    order: 2,
    stageId: "intent_posterior_head",
    name: "Intent Posterior Head (IPH)",
    status: "done",
    modelType: "linear_head",
    runtimeSeam: "buildIntentPosterior.iphProvider.infer",
    input: "textContext + embedding features",
    output: "IntentPosterior"
  }),
  Object.freeze({
    order: 3,
    stageId: "d1_to_2_bridge",
    name: "D1->2 Bridge Model",
    status: "done",
    modelType: "bridge_model",
    runtimeSeam: "assets/training/energy/diffusion/d_1to2.intent_to_synth.*",
    input: "IntentPosterior + policy + envCaps",
    output: "seedConstraints + admissibleSeedPool"
  }),
  Object.freeze({
    order: 4,
    stageId: "e_synth",
    name: "E_synth Energy Refinement Model",
    status: "done",
    modelType: "diffusion",
    runtimeSeam: "synthesis-model.js (neural denoiserX0 iterative sampler active)",
    input: "seedSet + constraints",
    output: "candidateProgramGraphProposals"
  }),
  Object.freeze({
    order: 5,
    stageId: "e_global",
    name: "E_global Energy Refinement EBRM",
    status: "done",
    modelType: "ebrm_diffusion",
    runtimeSeam: "compose-with-ebrm.js (neural eGlobalDenoiserX0 iterative sampler + global scorer)",
    input: "graphTopology + intentFeatures",
    output: "globalEnergy + topologyRefinements"
  }),
  Object.freeze({
    order: 6,
    stageId: "e_local",
    name: "E_local Energy Refinement EBRM",
    status: "done",
    modelType: "ebrm_diffusion",
    runtimeSeam: "compose-with-ebrm.js per-node localHead scoring + node-local latent edits",
    input: "nodeState + manifestEnvelope + globalSummary",
    output: "sum_i(localEnergy_i) + per-node refinements"
  }),
  Object.freeze({
    order: 7,
    stageId: "e_tree",
    name: "E_tree Energy Refinement EBRM",
    status: "done",
    modelType: "ebrm_diffusion",
    runtimeSeam: "compose-with-ebrm.js treeHead scoring",
    input: "hierarchyTree + groupingState",
    output: "treeEnergy + hierarchyRefinements"
  }),
  Object.freeze({
    order: 8,
    stageId: "e_consistency",
    name: "E_consistency Model",
    status: "done",
    modelType: "mixed_learned_and_deterministic",
    runtimeSeam: "compose-with-ebrm.js consistencyHead + checker-driven repair",
    input: "crossNodeBindings + typing/layout constraints",
    output: "consistencyPenalty + repairSignals"
  }),
  Object.freeze({
    order: 9,
    stageId: "e_policy",
    name: "E_policy Deterministic Engine",
    status: "done",
    modelType: "deterministic",
    runtimeSeam: "compile-cg-to-eg.js + checker.js",
    input: "EffectGraph + policy",
    output: "hardAcceptRejectPenalty"
  })
]);

function cloneRow(row) {
  return { ...row };
}

export function listEnergyStackPieces() {
  return STACK_PIECES.map(cloneRow);
}

export function getEnergyStackPiece(stageId) {
  const id = String(stageId || "");
  const row = STACK_PIECES.find((p) => p.stageId === id);
  return row ? cloneRow(row) : null;
}

export function validateEnergyStackPlan() {
  const out = {
    planVersion: ENERGY_STACK_PLAN_VERSION,
    totalPieces: STACK_PIECES.length,
    ok: true,
    issues: []
  };

  const orders = new Set();
  const stageIds = new Set();

  for (const row of STACK_PIECES) {
    if (!Number.isInteger(row.order) || row.order < 1) {
      out.ok = false;
      out.issues.push(`invalid order for ${row.stageId}`);
    }
    if (orders.has(row.order)) {
      out.ok = false;
      out.issues.push(`duplicate order ${row.order}`);
    }
    orders.add(row.order);

    if (stageIds.has(row.stageId)) {
      out.ok = false;
      out.issues.push(`duplicate stageId ${row.stageId}`);
    }
    stageIds.add(row.stageId);

    if (!["done", "partial", "not_started"].includes(row.status)) {
      out.ok = false;
      out.issues.push(`invalid status for ${row.stageId}`);
    }
  }

  for (let i = 1; i <= STACK_PIECES.length; i++) {
    if (!orders.has(i)) {
      out.ok = false;
      out.issues.push(`missing order ${i}`);
    }
  }

  return out;
}

export { ENERGY_STACK_PLAN_VERSION };
