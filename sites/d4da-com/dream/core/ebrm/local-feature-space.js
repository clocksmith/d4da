import { sha256HexString } from "../util/hash.js";
import { isObj, toFinite, clamp01 } from "../util/helpers.js";

function norm(v, scale) {
  return toFinite(v, 0) / (Number.isFinite(scale) && scale > 0 ? scale : 1);
}

function safeCount(v) {
  return Array.isArray(v) ? v.length : 0;
}

function effectsEnvelopeForNode({ node, manifest }) {
  const out = new Set();
  for (const e of Array.isArray(manifest?.effects?.envelope) ? manifest.effects.envelope : []) {
    out.add(String(e));
  }
  for (const req of Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : []) {
    const t = String(req?.type || "");
    if (t) out.add(t);
  }
  return out;
}

function degreeStats({ cg, nodeId }) {
  const links = Array.isArray(cg?.links) ? cg.links : [];
  let inDegree = 0;
  let outDegree = 0;
  for (const link of links) {
    if (String(link?.to?.nodeId || "") === nodeId) inDegree++;
    if (String(link?.from?.nodeId || "") === nodeId) outDegree++;
  }
  return { inDegree, outDegree };
}

export function candidateIdFromNode(node) {
  return String(
    node?.params?.provenance?.candidateId ||
      `${String(node?.componentId || "")}@${String(node?.componentVersion || "")}`
  );
}

export function deterministicTargetLocalState(key) {
  const hex = sha256HexString(String(key || "local-target"));
  const n0 = Number.parseInt(hex.slice(0, 8), 16) / 0xffffffff;
  const n1 = Number.parseInt(hex.slice(8, 16), 16) / 0xffffffff;
  const n2 = Number.parseInt(hex.slice(16, 24), 16) / 0xffffffff;
  // keep targets away from edges to avoid saturating all node-local examples
  const map = (x) => Number((0.2 + (0.6 * x)).toFixed(6));
  return {
    density: map(n0),
    interaction: map(n1),
    risk: map(n2)
  };
}

export const LOCAL_EBRM_FEATURE_IDS = Object.freeze([
  "node_effect_count_norm",
  "node_in_degree_norm",
  "node_out_degree_norm",
  "node_is_source",
  "node_is_sink",
  "local_density",
  "local_interaction",
  "local_risk",
  "target_density",
  "target_interaction",
  "target_risk",
  "abs_density_delta",
  "abs_interaction_delta",
  "abs_risk_delta",
  "local_l1_delta_mean",
  "has_store_write_effect",
  "has_net_fetch_effect",
  "has_ui_patch_effect",
  "has_compute_run_effect",
  "manifest_effect_count_norm",
  "is_synth_candidate",
  "params_key_count_norm",
  "has_local_refine_state"
]);

export function buildLocalEbrmFeatureVector({
  cg,
  node,
  nodeId = null,
  manifest = null,
  localState = null,
  targetState = null,
  isSynthCandidate = false
} = {}) {
  const id = String(nodeId || node?.nodeId || "");
  const activeNode = isObj(node) ? node : null;
  const localRefine = isObj(activeNode?.params?.localRefine) ? activeNode.params.localRefine : null;
  const state = isObj(localState) ? localState : localRefine;
  const target = isObj(targetState) ? targetState : deterministicTargetLocalState(id || candidateIdFromNode(activeNode));

  const density = clamp01(state?.density);
  const interaction = clamp01(state?.interaction);
  const risk = clamp01(state?.risk);

  const targetDensity = clamp01(target?.density);
  const targetInteraction = clamp01(target?.interaction);
  const targetRisk = clamp01(target?.risk);

  const absDensityDelta = Math.abs(density - targetDensity);
  const absInteractionDelta = Math.abs(interaction - targetInteraction);
  const absRiskDelta = Math.abs(risk - targetRisk);
  const meanDelta = (absDensityDelta + absInteractionDelta + absRiskDelta) / 3;

  const effectReqCount = safeCount(activeNode?.params?.effectRequests);
  const { inDegree, outDegree } = degreeStats({ cg, nodeId: id });
  const envelope = effectsEnvelopeForNode({ node: activeNode, manifest });

  const vector = [
    norm(effectReqCount, 8),
    norm(inDegree, 8),
    norm(outDegree, 8),
    inDegree === 0 ? 1 : 0,
    outDegree === 0 ? 1 : 0,
    density,
    interaction,
    risk,
    targetDensity,
    targetInteraction,
    targetRisk,
    absDensityDelta,
    absInteractionDelta,
    absRiskDelta,
    meanDelta,
    envelope.has("Store.Write") ? 1 : 0,
    envelope.has("Net.Fetch") ? 1 : 0,
    envelope.has("UI.Patch") ? 1 : 0,
    envelope.has("Compute.Run") ? 1 : 0,
    norm(safeCount(manifest?.effects?.envelope), 8),
    isSynthCandidate ? 1 : 0,
    norm(Object.keys(isObj(activeNode?.params) ? activeNode.params : {}).length, 24),
    localRefine ? 1 : 0
  ];

  if (vector.length !== LOCAL_EBRM_FEATURE_IDS.length) {
    throw new Error(
      `buildLocalEbrmFeatureVector: feature length mismatch (${vector.length} != ${LOCAL_EBRM_FEATURE_IDS.length})`
    );
  }
  for (let i = 0; i < vector.length; i++) {
    if (!Number.isFinite(vector[i])) {
      throw new Error(`buildLocalEbrmFeatureVector: non-finite feature '${LOCAL_EBRM_FEATURE_IDS[i]}'`);
    }
  }
  return vector;
}

export function localFeatureMapFromVector(vector) {
  return new Map(LOCAL_EBRM_FEATURE_IDS.map((id, i) => [id, Number(vector?.[i] || 0)]));
}
