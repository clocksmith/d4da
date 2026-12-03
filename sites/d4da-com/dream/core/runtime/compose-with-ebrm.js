import { sha256HexJSON } from "../util/hash.js";
import { cloneJSON, toFinite, clamp01 } from "../util/helpers.js";
import { composeFromPriors } from "./compose-from-priors.js";
import { compileCGtoEG } from "../graphs/compile-cg-to-eg.js";
import { check } from "../boundary/js/checker.js";
import { repairCGFromTrace } from "./repair-from-trace.js";
import {
  buildEbrmDenoiserConditionVector,
  sampleEbrmDiffusionFeatureVector,
  scoreLinearEbrmEnergy,
  scoreLinearEbrmEnergyForCG,
  scoreLinearHeadByFeatureMap,
  validateLinearEbrmModel
} from "../ebrm/linear-model.js";
import { EBRM_FEATURE_IDS, buildEbrmFeatureVector } from "../ebrm/feature-space.js";
import {
  buildLocalEbrmFeatureVector,
  candidateIdFromNode,
  localFeatureMapFromVector
} from "../ebrm/local-feature-space.js";
import { interactionLevelToNumber, riskStrictnessToNumber } from "./intent-controls-model.js";

async function materializeComposedCG({ refine, intentText, nowIso }) {
  if (typeof refine !== "function") throw new Error("materializeComposedCG: refine function required");
  let last = null;
  for await (const frame of refine({ intentText, nowIso })) {
    last = frame;
  }
  if (!last?.projection) throw new Error("materializeComposedCG: refine produced no projection");
  return cloneJSON(last.projection);
}

function nodeLocalKey(node) {
  return String(node?.nodeId || candidateIdFromNode(node));
}

function targetLocalState(intentControls) {
  const controls = intentControls?.controls || {};
  return {
    density: clamp01(controls.density ?? 0.5),
    interaction: clamp01(interactionLevelToNumber(controls.interactionLevel)),
    risk: clamp01(riskStrictnessToNumber(controls.riskStrictness))
  };
}

function seedLocalStateFromTarget(target) {
  return {
    density: Number((0.5 + (clamp01(target?.density) - 0.5) * 0.25).toFixed(6)),
    interaction: Number((0.5 + (clamp01(target?.interaction) - 0.5) * 0.25).toFixed(6)),
    risk: Number((0.5 + (clamp01(target?.risk) - 0.5) * 0.25).toFixed(6))
  };
}

function normalizeLocalState(localState, fallback) {
  return {
    density: clamp01((localState && "density" in localState) ? localState.density : fallback?.density),
    interaction: clamp01((localState && "interaction" in localState) ? localState.interaction : fallback?.interaction),
    risk: clamp01((localState && "risk" in localState) ? localState.risk : fallback?.risk)
  };
}

function withUpdatedNodeLocalState(nodeLocalState, nodeKey, patch, fallbackLocal) {
  const out = { ...(nodeLocalState || {}) };
  const current = normalizeLocalState(out[nodeKey], fallbackLocal);
  out[nodeKey] = normalizeLocalState({
    density: (patch && "density" in patch) ? patch.density : current.density,
    interaction: (patch && "interaction" in patch) ? patch.interaction : current.interaction,
    risk: (patch && "risk" in patch) ? patch.risk : current.risk
  }, fallbackLocal);
  return out;
}

function applyLocalRefineState({ cg, nodeLocalState, defaultLocalState }) {
  const out = cloneJSON(cg);

  for (const node of Array.isArray(out.nodes) ? out.nodes : []) {
    const nodeKey = nodeLocalKey(node);
    const localRefine = normalizeLocalState(nodeLocalState?.[nodeKey], defaultLocalState);
    const params = (node.params && typeof node.params === "object") ? node.params : {};
    node.params = {
      ...params,
      localRefine
    };
  }
  return out;
}

function applyLayoutShift({ cg, layoutShift = 0 }) {
  const out = cloneJSON(cg);
  const shift = Math.max(0, Math.floor(layoutShift));
  if (!shift) return out;
  const nodes = Array.isArray(out.nodes) ? out.nodes : [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const params = (node.params && typeof node.params === "object") ? node.params : {};
    node.params = {
      ...params,
      layout: {
        group: `g${(i + shift) % 3}`
      }
    };
  }
  return out;
}

function applyRewireShift({ cg, rewireShift = 0 }) {
  const out = cloneJSON(cg);
  const shift = Math.max(0, Math.floor(rewireShift));
  const links = Array.isArray(out.links) ? out.links : [];
  if (!shift || links.length < 2) return out;

  const tos = links.map((l) => ({ ...l.to }));
  for (let i = 0; i < links.length; i++) {
    links[i].to = tos[(i + shift) % tos.length];
  }
  return out;
}

function scoreAdjustForCandidate(scoreAdjust, candidateId) {
  return toFinite(scoreAdjust?.[candidateId], 0);
}

function applyScoreDelta(scoreAdjust, candidateId, delta) {
  const out = { ...(scoreAdjust || {}) };
  const next = Math.max(-3, Math.min(3, scoreAdjustForCandidate(out, candidateId) + toFinite(delta, 0)));
  if (Math.abs(next) < 1e-9) {
    delete out[candidateId];
  } else {
    out[candidateId] = Number(next.toFixed(6));
  }
  return out;
}

function applyScoreDeltas(scoreAdjust, deltas) {
  let out = { ...(scoreAdjust || {}) };
  for (const row of Array.isArray(deltas) ? deltas : []) {
    out = applyScoreDelta(out, String(row?.candidateId || ""), toFinite(row?.delta, 0));
  }
  return out;
}

function adjustedPriors({ priors, scoreAdjust }) {
  const out = cloneJSON(priors || {});
  const candidates = Array.isArray(out.candidates) ? out.candidates : [];
  for (const c of candidates) {
    const candidateId = String(c?.candidateId || `${String(c?.componentId || "")}@${String(c?.version || "")}`);
    c.score = toFinite(c.score, 0) + scoreAdjustForCandidate(scoreAdjust, candidateId);
  }
  candidates.sort((a, b) => {
    const sa = toFinite(a?.score, 0);
    const sb = toFinite(b?.score, 0);
    if (sa !== sb) return sb - sa;
    const ca = String(a?.candidateId || "");
    const cb = String(b?.candidateId || "");
    return ca.localeCompare(cb);
  });
  out.candidates = candidates;
  return out;
}

function policyViolationCount(decision) {
  if (decision?.kind !== "reject") return 0;
  return Array.isArray(decision?.trace?.violations) ? decision.trace.violations.length : 0;
}

function consistencyViolationCount(cg) {
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  const links = Array.isArray(cg?.links) ? cg.links : [];
  const nodeIds = new Set(nodes.map((n) => String(n?.nodeId || "")));
  let missingEndpoint = 0;
  const linkKeys = new Set();
  let duplicateLinks = 0;
  for (const l of links) {
    const fromId = String(l?.from?.nodeId || "");
    const toId = String(l?.to?.nodeId || "");
    if (!nodeIds.has(fromId) || !nodeIds.has(toId)) missingEndpoint++;
    const key = `${fromId}:${String(l?.from?.portId || "")}->${toId}:${String(l?.to?.portId || "")}`;
    if (linkKeys.has(key)) duplicateLinks++;
    else linkKeys.add(key);
  }
  return missingEndpoint + duplicateLinks;
}

// Required lifecycle roles for CG completeness. Mirrors the heuristic compose
// path's contract; kept inline here so the energy term doesn't pull in the
// whole compose-from-priors module.
const REQUIRED_LIFECYCLE_ROLES = ["source.collect", "xform.score", "planner.compose", "action.handoff"];

function nodeRole(node) {
  const declared = String(node?.manifest?.role || node?.role || "").trim();
  if (declared) return declared;
  const id = String(node?.componentId || "");
  for (const r of REQUIRED_LIFECYCLE_ROLES) {
    if (id.endsWith(`.${r}`) || id === r) return r;
  }
  // Also check non-required lifecycle roles so we don't misclassify them.
  for (const r of ["xform.extract", "state.track"]) {
    if (id.endsWith(`.${r}`) || id === r) return r;
  }
  return null;
}

function countMissingRequiredRoles(cg) {
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  const present = new Set(nodes.map(nodeRole).filter(Boolean));
  let missing = 0;
  for (const r of REQUIRED_LIFECYCLE_ROLES) {
    if (!present.has(r)) missing++;
  }
  return missing;
}

function treeViolationCount(cg) {
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  const links = Array.isArray(cg?.links) ? cg.links : [];
  if (nodes.length <= 1) return 0;

  const nodeIds = new Set(nodes.map((n) => String(n?.nodeId || "")));
  const indegree = new Map(Array.from(nodeIds).map((id) => [id, 0]));
  let selfLoops = 0;
  let invalidEndpoints = 0;

  for (const l of links) {
    const from = String(l?.from?.nodeId || "");
    const to = String(l?.to?.nodeId || "");
    if (!nodeIds.has(from) || !nodeIds.has(to)) {
      invalidEndpoints++;
      continue;
    }
    if (from === to) selfLoops++;
    indegree.set(to, Number(indegree.get(to) || 0) + 1);
  }

  let multiParent = 0;
  let rootCount = 0;
  for (const deg of indegree.values()) {
    if (deg > 1) multiParent++;
    if (deg === 0) rootCount++;
  }

  const expectedMaxEdges = Math.max(0, nodes.length - 1);
  const excessEdges = Math.max(0, links.length - expectedMaxEdges);
  const extraRoots = Math.max(0, rootCount - 1);
  return selfLoops + invalidEndpoints + multiParent + excessEdges + extraRoots;
}

function chooseBestEval(evals) {
  const sorted = evals.slice().sort((a, b) => {
    if (a.totalEnergy !== b.totalEnergy) return a.totalEnergy - b.totalEnergy;
    const aAccept = a.decision?.kind === "accept" ? 1 : 0;
    const bAccept = b.decision?.kind === "accept" ? 1 : 0;
    if (aAccept !== bAccept) return bAccept - aAccept;
    const aRepair = a.repaired ? 1 : 0;
    const bRepair = b.repaired ? 1 : 0;
    if (aRepair !== bRepair) return aRepair - bRepair;
    return String(a.cgHash || "").localeCompare(String(b.cgHash || ""));
  });
  return sorted[0] || null;
}

function synthCandidateSet(priors) {
  const ids = new Set();
  for (const c of Array.isArray(priors?.candidates) ? priors.candidates : []) {
    if (String(c?.stage || "") === "synth") {
      const id = String(c?.candidateId || `${String(c?.componentId || "")}@${String(c?.version || "")}`);
      if (id) ids.add(id);
    }
  }
  return ids;
}

function selectedCandidateIds(cg) {
  return new Set((Array.isArray(cg?.nodes) ? cg.nodes : []).map(candidateIdFromNode));
}

function currentCandidateRanking(priors, scoreAdjust) {
  const rows = [];
  for (const c of Array.isArray(priors?.candidates) ? priors.candidates : []) {
    const candidateId = String(c?.candidateId || `${String(c?.componentId || "")}@${String(c?.version || "")}`);
    rows.push({
      candidateId,
      stage: String(c?.stage || ""),
      score: toFinite(c?.score, 0) + scoreAdjustForCandidate(scoreAdjust, candidateId)
    });
  }
  rows.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
  return rows;
}

function vectorSignalByFeatureId(featureIds, vector, featureId, fallback = 0.5) {
  const idx = safeFeatureIndex(featureIds, featureId);
  if (idx < 0 || idx >= vector.length) return clamp01(fallback);
  return clamp01(vector[idx]);
}

function safeFeatureIndex(featureIds, featureId) {
  const id = String(featureId || "");
  for (let i = 0; i < featureIds.length; i++) {
    if (String(featureIds[i]) === id) return i;
  }
  return -1;
}

function vectorSignalByOffset(vector, offset, fallback = 0.5) {
  if (!Array.isArray(vector) || !vector.length) return clamp01(fallback);
  const idx = Math.abs(Math.floor(Number(offset) || 0)) % vector.length;
  return clamp01(vector[idx]);
}

function generateDiffusionGuidedProposals({
  model,
  state,
  priors,
  currentCG,
  currentEval,
  synthIds,
  nowIso,
  step,
  proposalBudget = 24,
  topSelectedBudget = 3,
  topMissingBudget = 4,
  topSynthMissingBudget = 2,
  topSynthSelectedBudget = 2,
  pairwiseBudget = 2,
  localNodeBudget = 4
}) {
  const head = model?.diffusionHead || null;
  if (!head) {
    return {
      proposals: generateProposals({
        state,
        priors,
        currentCG,
        synthIds,
        step,
        proposalBudget,
        topSelectedBudget,
        topMissingBudget,
        topSynthMissingBudget,
        topSynthSelectedBudget,
        pairwiseBudget,
        localNodeBudget
      }),
      diffusionInference: null
    };
  }

  const ranked = currentCandidateRanking(priors, state.scoreAdjust);
  const selected = selectedCandidateIds(currentCG);
  const topSelected = ranked.filter((r) => selected.has(r.candidateId)).slice(0, topSelectedBudget);
  const topMissing = ranked.filter((r) => !selected.has(r.candidateId)).slice(0, topMissingBudget);
  const topSynthMissing = ranked
    .filter((r) => r.stage === "synth" && !selected.has(r.candidateId))
    .slice(0, topSynthMissingBudget);
  const topSynthSelected = ranked
    .filter((r) => r.stage === "synth" && selected.has(r.candidateId))
    .slice(0, topSynthSelectedBudget);

  const baseFeatureVector = Array.isArray(currentEval?.featureVector) &&
    currentEval.featureVector.length === head.outputDim
    ? currentEval.featureVector.map((v) => clamp01(v))
    : Array.from({ length: head.outputDim }, () => 0.5);
  const conditionVec = buildEbrmDenoiserConditionVector({
    decision: currentEval?.decision || null,
    compileErrorMessage: currentEval?.compileErrorMessage || "",
    conditionFeatureIds: head.inputSchema.conditionFeatureIds
  });
  const seedMaterial = {
    stage: "compose_graph_guidance",
    modelId: model?.modelId || null,
    modelHash: model?.modelHash?.hex || null,
    nowIso: String(nowIso || ""),
    step,
    stateId: String(state?.id || ""),
    cgHash: String(currentEval?.cgHash || ""),
    energy: Number(currentEval?.totalEnergy || 0),
    decision: String(currentEval?.decision?.kind || "unknown")
  };
  const sampled = sampleEbrmDiffusionFeatureVector({
    head,
    featureVector: baseFeatureVector,
    conditionVec,
    seedMaterial
  });
  const replay = sampleEbrmDiffusionFeatureVector({
    head,
    featureVector: baseFeatureVector,
    conditionVec,
    seedMaterial
  });
  if (sampled?.diffusionInference?.outputHash?.hex !== replay?.diffusionInference?.outputHash?.hex) {
    throw new Error("composeWithLinearEbrm: deterministic replay failed for compose graph energy refinement guidance");
  }
  const v = sampled.vector;
  const f = model.featureIds;

  const addStrength = clamp01((
    vectorSignalByFeatureId(f, v, "node_count", 0.5) +
    vectorSignalByFeatureId(f, v, "requested_effect_count", 0.5)
  ) / 2);
  const removeStrength = clamp01((
    vectorSignalByFeatureId(f, v, "duplicate_effect_id_count", 0.4) +
    vectorSignalByFeatureId(f, v, "dangling_dep_count", 0.4)
  ) / 2);
  const synthStrength = clamp01((
    vectorSignalByFeatureId(f, v, "requested_dep_count", 0.5) +
    vectorSignalByFeatureId(f, v, "ui_patch_count", 0.5)
  ) / 2);
  const swapStrength = clamp01(vectorSignalByFeatureId(f, v, "eg_edge_count", 0.5));
  const localStrength = clamp01(vectorSignalByFeatureId(f, v, "write_bytes_total_norm", 0.5));
  const layoutStrength = clamp01(vectorSignalByFeatureId(f, v, "link_count", 0.5));
  const rewireStrength = clamp01(vectorSignalByFeatureId(f, v, "eg_effect_count", 0.5));

  const addDelta = Number((0.12 + (0.28 * addStrength)).toFixed(6));
  const removeDelta = Number((0.12 + (0.28 * removeStrength)).toFixed(6));
  const synthDelta = Number((0.14 + (0.24 * synthStrength)).toFixed(6));

  const addCount = Math.max(1, Math.min(topMissing.length, Math.round(1 + addStrength * Math.max(1, topMissingBudget - 1))));
  const removeCount = Math.max(0, Math.min(topSelected.length, Math.round(removeStrength * topSelectedBudget)));
  const swapCount = Math.max(0, Math.min(pairwiseBudget, Math.round(swapStrength * pairwiseBudget)));

  const proposals = [];
  for (const row of topMissing.slice(0, addCount)) {
    proposals.push(proposalState(state, {
      id: `step${step}.diff.add.${row.candidateId}`,
      scoreAdjust: applyScoreDelta(state.scoreAdjust, row.candidateId, addDelta),
      op: {
        op: "add",
        scope: "global",
        candidateId: row.candidateId,
        generation: "diffusion_guidance"
      }
    }));
  }
  for (const row of topSelected.slice(0, removeCount)) {
    proposals.push(proposalState(state, {
      id: `step${step}.diff.remove.${row.candidateId}`,
      scoreAdjust: applyScoreDelta(state.scoreAdjust, row.candidateId, -removeDelta),
      op: {
        op: "remove",
        scope: "global",
        candidateId: row.candidateId,
        generation: "diffusion_guidance"
      }
    }));
  }
  for (let i = 0; i < swapCount; i++) {
    const addRow = topMissing[i % Math.max(1, topMissing.length)] || null;
    const dropRow = topSelected[i % Math.max(1, topSelected.length)] || null;
    if (!addRow || !dropRow) break;
    proposals.push(proposalState(state, {
      id: `step${step}.diff.swap.${dropRow.candidateId}.${addRow.candidateId}`,
      scoreAdjust: applyScoreDeltas(state.scoreAdjust, [
        { candidateId: addRow.candidateId, delta: addDelta * 0.9 },
        { candidateId: dropRow.candidateId, delta: -removeDelta * 0.9 }
      ]),
      op: {
        op: "swap",
        scope: "global",
        removeCandidateId: dropRow.candidateId,
        addCandidateId: addRow.candidateId,
        generation: "diffusion_guidance"
      }
    }));
  }
  for (const row of topSynthMissing.slice(0, Math.max(1, Math.round(synthStrength * topSynthMissingBudget)))) {
    proposals.push(proposalState(state, {
      id: `step${step}.diff.synth.promote.${row.candidateId}`,
      scoreAdjust: applyScoreDelta(state.scoreAdjust, row.candidateId, synthDelta),
      op: {
        op: "seed_promote",
        scope: "synthesis",
        candidateId: row.candidateId,
        generation: "diffusion_guidance"
      }
    }));
  }
  for (const row of topSynthSelected.slice(0, Math.max(0, Math.round((1 - synthStrength) * topSynthSelectedBudget)))) {
    proposals.push(proposalState(state, {
      id: `step${step}.diff.synth.demote.${row.candidateId}`,
      scoreAdjust: applyScoreDelta(state.scoreAdjust, row.candidateId, -synthDelta),
      op: {
        op: "seed_demote",
        scope: "synthesis",
        candidateId: row.candidateId,
        generation: "diffusion_guidance"
      }
    }));
  }

  const localNodes = (Array.isArray(currentCG?.nodes) ? currentCG.nodes : []).slice(0, localNodeBudget);
  const localBlend = 0.2 + (0.4 * localStrength);
  for (let i = 0; i < localNodes.length; i++) {
    const node = localNodes[i];
    const nodeKey = nodeLocalKey(node);
    const baseLocal = normalizeLocalState(state.nodeLocalState?.[nodeKey], state.defaultLocalState);
    const densityTarget = vectorSignalByOffset(v, (i * 3) + 0, baseLocal.density);
    const interactionTarget = vectorSignalByOffset(v, (i * 3) + 1, baseLocal.interaction);
    const riskTarget = vectorSignalByOffset(v, (i * 3) + 2, baseLocal.risk);
    const nextNodeLocalState = withUpdatedNodeLocalState(
      state.nodeLocalState,
      nodeKey,
      {
        density: Number((baseLocal.density + ((densityTarget - baseLocal.density) * localBlend)).toFixed(6)),
        interaction: Number((baseLocal.interaction + ((interactionTarget - baseLocal.interaction) * localBlend)).toFixed(6)),
        risk: Number((baseLocal.risk + ((riskTarget - baseLocal.risk) * localBlend)).toFixed(6))
      },
      state.defaultLocalState
    );
    proposals.push(proposalState(state, {
      id: `step${step}.diff.local.${nodeKey}`,
      nodeLocalState: nextNodeLocalState,
      op: {
        op: "param_edit",
        scope: "local_node",
        nodeId: String(node?.nodeId || ""),
        nodeKey,
        generation: "diffusion_guidance"
      }
    }));
  }

  const layoutDelta = Math.max(1, Math.round(layoutStrength * 3));
  proposals.push(proposalState(state, {
    id: `step${step}.diff.layout`,
    layoutShift: (state.layoutShift + layoutDelta) % 4,
    op: { op: "move_group", scope: "global", delta: layoutDelta, generation: "diffusion_guidance" }
  }));
  const rewireDelta = Math.max(1, Math.round(rewireStrength * 3));
  proposals.push(proposalState(state, {
    id: `step${step}.diff.rewire`,
    rewireShift: (state.rewireShift + rewireDelta) % 4,
    op: { op: "rewire", scope: "global", delta: rewireDelta, generation: "diffusion_guidance" }
  }));

  const dedup = new Map();
  for (const p of proposals) {
    if (dedup.has(p.id)) continue;
    dedup.set(p.id, p);
  }
  const out = Array.from(dedup.values()).slice(0, Math.max(6, Math.floor(proposalBudget)));
  return {
    proposals: out.length ? out : [proposalState(state, {
      id: `step${step}.diff.stable`,
      op: { op: "stable", scope: "global", detail: "no energy refinement proposals" }
    })],
    diffusionInference: sampled.diffusionInference
  };
}

async function materializeStateCG({
  state,
  intentText,
  nowIso,
  origin,
  policy,
  priors,
  componentRegistry,
  taskContract,
  conceptGraph
}) {
  const composed = composeFromPriors({
    intentText,
    nowIso,
    origin,
    policy,
    priors: adjustedPriors({ priors, scoreAdjust: state.scoreAdjust }),
    componentRegistry,
    taskContract,
    conceptGraph
  });
  let cg = await materializeComposedCG({ refine: composed.refine, intentText, nowIso });
  cg = applyLocalRefineState({
    cg,
    nodeLocalState: state.nodeLocalState,
    defaultLocalState: state.defaultLocalState
  });
  cg = applyLayoutShift({ cg, layoutShift: state.layoutShift });
  cg = applyRewireShift({ cg, rewireShift: state.rewireShift });
  return cg;
}

function featureMapFromVector(featureVector) {
  return new Map(EBRM_FEATURE_IDS.map((id, i) => [id, Number(featureVector[i] || 0)]));
}

function buildLocalNodeRows({ cg, manifestsByKey, intentControls, synthIds }) {
  const rows = [];
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  const target = targetLocalState(intentControls);
  for (const node of nodes) {
    const candidateId = candidateIdFromNode(node);
    const manifest = manifestsByKey?.get?.(candidateId) || null;
    const nodeId = String(node?.nodeId || "");
    const featureVector = buildLocalEbrmFeatureVector({
      cg,
      node,
      nodeId,
      manifest,
      localState: node?.params?.localRefine || null,
      targetState: target,
      isSynthCandidate: synthIds.has(candidateId)
    });
    const featureMap = localFeatureMapFromVector(featureVector);
    rows.push({
      rowId: `${nodeId || "node"}:${candidateId}`,
      nodeId,
      candidateId,
      featureVector,
      featureMap,
      absDeltaMean: toFinite(featureMap.get("local_l1_delta_mean"), 0)
    });
  }
  return rows;
}

async function evaluateCandidate({
  model,
  cg,
  policy,
  manifestsByKey,
  nowIso,
  intentControls = null,
  synthIds = new Set(),
  energyScorer = null
}) {
  let eg = null;
  let decision = null;
  let compileErrorMessage = "";

  try {
    eg = compileCGtoEG({ cg, manifests: manifestsByKey, nowIso });
    decision = check(policy, eg, cg, { nowIso });
  } catch (e) {
    compileErrorMessage = String(e?.message || e || "unknown compile/check error");
  }
  const candidateCgHash = sha256HexJSON(cg);

  let linearEnergy = 0;
  let featureVector = [];
  let featureMap = new Map();
  let diffusionInference = null;
  let treeHeadEnergy = 0;
  let consistencyHeadEnergy = 0;
  let localHeadEnergySum = 0;
  let localPenaltySum = 0;
  let localNodePenalties = [];

  if (energyScorer && typeof energyScorer.score === "function") {
    featureVector = buildEbrmFeatureVector({
      cg,
      policy,
      eg,
      compileErrorMessage
    });
    featureMap = featureMapFromVector(featureVector);
    const scored = await energyScorer.score({
      cg,
      policy,
      eg,
      decision,
      compileErrorMessage,
      featureVector,
      featureMap
    });
    linearEnergy = toFinite(scored?.mainEnergy, 0);
    treeHeadEnergy = toFinite(scored?.treeHeadEnergy, 0);
    consistencyHeadEnergy = toFinite(scored?.consistencyHeadEnergy, 0);
  } else {
    const scored = scoreLinearEbrmEnergyForCG({
      model,
      cg,
      policy,
      eg,
      decision,
      compileErrorMessage
    });
    linearEnergy = Number(scored.energy);
    featureVector = scored.featureVector;
    featureMap = scored.featureMap;
    if (model.modelType === "ebrm-diffusion" && model.diffusionHead) {
      const conditionVec = buildEbrmDenoiserConditionVector({
        decision,
        compileErrorMessage,
        conditionFeatureIds: model.diffusionHead.inputSchema.conditionFeatureIds
      });
      const seedMaterial = {
        stage: "e_global",
        modelId: model.modelId,
        modelHash: model.modelHash?.hex || null,
        cgHash: candidateCgHash,
        nowIso: String(nowIso || ""),
        decision: decision?.kind || "compile_error",
        conditionVec
      };
      const sampled = sampleEbrmDiffusionFeatureVector({
        head: model.diffusionHead,
        featureVector,
        conditionVec,
        seedMaterial
      });
      const replay = sampleEbrmDiffusionFeatureVector({
        head: model.diffusionHead,
        featureVector,
        conditionVec,
        seedMaterial
      });
      if (sampled?.diffusionInference?.outputHash?.hex !== replay?.diffusionInference?.outputHash?.hex) {
        throw new Error("composeWithLinearEbrm: deterministic replay failed for E_global energy refinement sampler");
      }
      featureVector = sampled.vector;
      featureMap = featureMapFromVector(featureVector);
      linearEnergy = Number(scoreLinearEbrmEnergy({ model, featureVector }));
      diffusionInference = sampled.diffusionInference;
    }
    treeHeadEnergy = Number(scoreLinearHeadByFeatureMap({ head: model.treeHead, featureMap }));
    consistencyHeadEnergy = Number(
      scoreLinearHeadByFeatureMap({ head: model.consistencyHead, featureMap })
    );
  }

  const localRows = buildLocalNodeRows({
    cg,
    manifestsByKey,
    intentControls,
    synthIds
  });
  const localScoreByRowId = new Map();
  if (localRows.length) {
    if (energyScorer && typeof energyScorer.scoreLocal === "function") {
      const scored = await energyScorer.scoreLocal({
        rows: localRows.map((row) => ({
          rowId: row.rowId,
          featureVector: row.featureVector,
          featureMap: row.featureMap
        }))
      });
      for (const row of Array.isArray(scored?.rows) ? scored.rows : []) {
        localScoreByRowId.set(String(row?.rowId || ""), Number(row?.score || 0));
      }
    } else {
      for (const row of localRows) {
        localScoreByRowId.set(
          row.rowId,
          Number(scoreLinearHeadByFeatureMap({ head: model.localHead, featureMap: row.featureMap }))
        );
      }
    }
  }

  localNodePenalties = localRows.map((row) => {
    const headPenalty = Math.max(0, Math.min(2, toFinite(localScoreByRowId.get(row.rowId), 0)));
    const deterministicPenalty = Math.max(0, Math.min(1, toFinite(row.absDeltaMean, 0)));
    const E_local_i = Number(((deterministicPenalty * 0.35) + (headPenalty * 0.65)).toFixed(6));
    localHeadEnergySum += headPenalty;
    localPenaltySum += E_local_i;
    return {
      nodeId: row.nodeId,
      candidateId: row.candidateId,
      E_local_i
    };
  });

  return {
    cg,
    eg,
    decision,
    compileErrorMessage,
    linearEnergy: Number(linearEnergy),
    featureVector,
    localHeadEnergySum: Number(localHeadEnergySum.toFixed(6)),
    localPenaltySum: Number(localPenaltySum.toFixed(6)),
    localNodePenalties,
    treeHeadEnergy: Number(treeHeadEnergy),
    consistencyHeadEnergy: Number(consistencyHeadEnergy),
    diffusionInference,
    cgHash: candidateCgHash,
    nodeCount: Array.isArray(cg?.nodes) ? cg.nodes.length : 0,
    linkCount: Array.isArray(cg?.links) ? cg.links.length : 0
  };
}

function energyBreakdown({
  evalRow,
  state,
  intentControls,
  synthIds
}) {
  const controls = intentControls?.controls || {};
  const selected = selectedCandidateIds(evalRow.cg);
  let synthSelected = 0;
  for (const id of selected) if (synthIds.has(id)) synthSelected++;
  const synthTarget = clamp01(controls.density) > 0.55 ? 1 : 0;

  const policyViolations = policyViolationCount(evalRow.decision);
  const consistencyViolations = consistencyViolationCount(evalRow.cg);
  const treeViolations = treeViolationCount(evalRow.cg);
  const compilePenalty = evalRow.compileErrorMessage ? 1 : 0;
  const treeHeadPenalty = Math.max(0, Math.min(2, toFinite(evalRow.treeHeadEnergy, 0)));
  const consistencyHeadPenalty = Math.max(0, Math.min(2, toFinite(evalRow.consistencyHeadEnergy, 0)));

  const E_synth = Number((Math.abs(synthSelected - synthTarget) * 0.8).toFixed(6));
  const E_global = Number((Math.max(0, evalRow.linearEnergy + 0.5)).toFixed(6));
  const E_local = Number(Math.max(0, toFinite(evalRow.localPenaltySum, 0)).toFixed(6));
  const E_tree = Number(((treeViolations * 0.35) + (treeHeadPenalty * 0.6)).toFixed(6));
  const E_consistency = Number(
    (((consistencyViolations + compilePenalty) * 0.35) + (consistencyHeadPenalty * 0.8)).toFixed(6)
  );
  const E_policy = Number((policyViolations * 2.0).toFixed(6));
  // E_role: penalize CGs that omit required lifecycle roles (source / xform.score
  // / planner.compose / action.handoff). Same contract as the heuristic
  // selectCandidates' role-completeness pass — but enforced energetically here
  // so the diffusion proposal sampler can't drop a required role for free.
  // Per-missing-role penalty is comparable to a single E_tree violation; this
  // is intentionally smaller than E_policy so it never overrides admissibility.
  const roleMissingCount = countMissingRequiredRoles(evalRow.cg);
  const E_role = Number((roleMissingCount * 0.4).toFixed(6));
  const total = Number(
    (E_synth + E_global + E_local + E_tree + E_consistency + E_policy + E_role).toFixed(6)
  );

  return {
    total,
    E_synth,
    E_global,
    E_local,
    E_tree,
    E_consistency,
    E_policy,
    E_role,
    roleMissingCount,
    localNodePenalties: Array.isArray(evalRow.localNodePenalties) ? evalRow.localNodePenalties : [],
    eGlobalDiffusionInference: evalRow.diffusionInference || null,
    policyViolations,
    consistencyViolations,
    treeViolations
  };
}

function proposalState(base, patch) {
  return {
    id: String(patch?.id || base.id),
    scoreAdjust: patch?.scoreAdjust || base.scoreAdjust,
    nodeLocalState: patch?.nodeLocalState || base.nodeLocalState,
    defaultLocalState: patch?.defaultLocalState || base.defaultLocalState,
    layoutShift: Number.isFinite(patch?.layoutShift) ? patch.layoutShift : base.layoutShift,
    rewireShift: Number.isFinite(patch?.rewireShift) ? patch.rewireShift : base.rewireShift,
    op: patch?.op || { op: "stable", scope: "global", detail: "no-op" }
  };
}

const SEARCH_PROFILE_CONFIGS = Object.freeze({
  assistant_v0: {
    maxCandidates: 24,
    stableFrames: 6,
    maxSteps: 28,
    topSelectedBudget: 3,
    topMissingBudget: 4,
    topSynthMissingBudget: 2,
    topSynthSelectedBudget: 2,
    pairwiseBudget: 2,
    localNodeBudget: 4
  },
  broad_catalog: {
    maxCandidates: 48,
    stableFrames: 8,
    maxSteps: 48,
    topSelectedBudget: 6,
    topMissingBudget: 8,
    topSynthMissingBudget: 4,
    topSynthSelectedBudget: 4,
    pairwiseBudget: 4,
    localNodeBudget: 8
  }
});

function resolveSearchConfig({
  searchProfile = "assistant_v0",
  candidateCount = 0,
  maxCandidates = null,
  stableFrames = null,
  maxSteps = null
} = {}) {
  const requested = String(searchProfile || "assistant_v0").trim().toLowerCase();
  const resolvedProfile = requested === "auto"
    ? (candidateCount >= 96 ? "broad_catalog" : "assistant_v0")
    : (requested === "broad_catalog" ? "broad_catalog" : "assistant_v0");
  const defaults = SEARCH_PROFILE_CONFIGS[resolvedProfile];
  return {
    requestedProfile: requested,
    profile: resolvedProfile,
    maxCandidates: Number.isFinite(maxCandidates) ? Number(maxCandidates) : defaults.maxCandidates,
    stableFrames: Number.isFinite(stableFrames) ? Number(stableFrames) : defaults.stableFrames,
    maxSteps: Number.isFinite(maxSteps) ? Number(maxSteps) : defaults.maxSteps,
    topSelectedBudget: defaults.topSelectedBudget,
    topMissingBudget: defaults.topMissingBudget,
    topSynthMissingBudget: defaults.topSynthMissingBudget,
    topSynthSelectedBudget: defaults.topSynthSelectedBudget,
    pairwiseBudget: defaults.pairwiseBudget,
    localNodeBudget: defaults.localNodeBudget
  };
}

function generateProposals({
  state,
  priors,
  currentCG,
  synthIds,
  step,
  proposalBudget = 24,
  topSelectedBudget = 3,
  topMissingBudget = 4,
  topSynthMissingBudget = 2,
  topSynthSelectedBudget = 2,
  pairwiseBudget = 2,
  localNodeBudget = 4
}) {
  const proposals = [];
  const selected = selectedCandidateIds(currentCG);
  const ranked = currentCandidateRanking(priors, state.scoreAdjust);

  const topSelected = ranked.filter((r) => selected.has(r.candidateId)).slice(0, topSelectedBudget);
  const topMissing = ranked.filter((r) => !selected.has(r.candidateId)).slice(0, topMissingBudget);
  const topSynthMissing = ranked
    .filter((r) => r.stage === "synth" && !selected.has(r.candidateId))
    .slice(0, topSynthMissingBudget);
  const topSynthSelected = ranked
    .filter((r) => r.stage === "synth" && selected.has(r.candidateId))
    .slice(0, topSynthSelectedBudget);

  for (const row of topMissing) {
    proposals.push(proposalState(state, {
      id: `step${step}.add.${row.candidateId}`,
      scoreAdjust: applyScoreDelta(state.scoreAdjust, row.candidateId, 0.28),
      op: { op: "add", scope: "global", candidateId: row.candidateId }
    }));
  }
  for (const row of topSelected) {
    proposals.push(proposalState(state, {
      id: `step${step}.remove.${row.candidateId}`,
      scoreAdjust: applyScoreDelta(state.scoreAdjust, row.candidateId, -0.26),
      op: { op: "remove", scope: "global", candidateId: row.candidateId }
    }));
  }
  for (const addRow of topMissing.slice(0, pairwiseBudget)) {
    for (const dropRow of topSelected.slice(0, pairwiseBudget)) {
      proposals.push(proposalState(state, {
        id: `step${step}.swap.${dropRow.candidateId}.${addRow.candidateId}`,
        scoreAdjust: applyScoreDeltas(state.scoreAdjust, [
          { candidateId: addRow.candidateId, delta: 0.24 },
          { candidateId: dropRow.candidateId, delta: -0.24 }
        ]),
        op: {
          op: "swap",
          scope: "global",
          removeCandidateId: dropRow.candidateId,
          addCandidateId: addRow.candidateId
        }
      }));
    }
  }

  for (const row of topSynthMissing) {
    proposals.push(proposalState(state, {
      id: `step${step}.synth.promote.${row.candidateId}`,
      scoreAdjust: applyScoreDelta(state.scoreAdjust, row.candidateId, 0.35),
      op: { op: "seed_promote", scope: "synthesis", candidateId: row.candidateId }
    }));
  }
  for (const row of topSynthSelected) {
    proposals.push(proposalState(state, {
      id: `step${step}.synth.demote.${row.candidateId}`,
      scoreAdjust: applyScoreDelta(state.scoreAdjust, row.candidateId, -0.3),
      op: { op: "seed_demote", scope: "synthesis", candidateId: row.candidateId }
    }));
  }

  const localNodes = (Array.isArray(currentCG?.nodes) ? currentCG.nodes : []).slice(0, localNodeBudget);
  const localFields = ["density", "interaction", "risk"];
  for (const node of localNodes) {
    const nodeKey = nodeLocalKey(node);
    const baseLocal = normalizeLocalState(state.nodeLocalState?.[nodeKey], state.defaultLocalState);
    for (const field of localFields) {
      for (const delta of [+0.08, -0.08]) {
        const nextNodeLocalState = withUpdatedNodeLocalState(
          state.nodeLocalState,
          nodeKey,
          { [field]: toFinite(baseLocal[field], 0) + delta },
          state.defaultLocalState
        );
        proposals.push(proposalState(state, {
          id: `step${step}.local.${nodeKey}.${field}.${delta > 0 ? "up" : "down"}`,
          nodeLocalState: nextNodeLocalState,
          op: {
            op: "param_edit",
            scope: "local_node",
            nodeId: String(node?.nodeId || null),
            nodeKey,
            field,
            delta
          }
        }));
      }
    }
  }

  proposals.push(proposalState(state, {
    id: `step${step}.move_group`,
    layoutShift: (state.layoutShift + 1) % 4,
    op: { op: "move_group", scope: "global", delta: +1 }
  }));
  proposals.push(proposalState(state, {
    id: `step${step}.rewire`,
    rewireShift: (state.rewireShift + 1) % 4,
    op: { op: "rewire", scope: "global", delta: +1 }
  }));

  const dedup = new Map();
  for (const p of proposals) {
    if (dedup.has(p.id)) continue;
    dedup.set(p.id, p);
  }
  return Array.from(dedup.values()).slice(0, Math.max(6, Math.floor(proposalBudget)));
}

function makeFrame({
  step,
  evalRow,
  op,
  energy,
  stable = false
}) {
  const synthDeltas = [];
  if (op?.scope === "synthesis") {
    synthDeltas.push({
      kind: op?.op || "synthesis_op",
      candidateId: op?.candidateId || null
    });
  }
  return {
    step,
    energy: energy.total,
    violations: {
      missing_nodes: 0,
      missing_links: 0,
      policy_violations: energy.policyViolations,
      consistency_violations: energy.consistencyViolations
    },
    ops: [stable ? { op: "stable", scope: "global", detail: "no lower-energy proposal" } : op],
    energyBreakdown: {
      E_synth: energy.E_synth,
      E_global: energy.E_global,
      E_local: energy.E_local,
      E_tree: energy.E_tree,
      E_consistency: energy.E_consistency,
      E_policy: energy.E_policy,
      localNodePenalties: Array.isArray(energy.localNodePenalties) ? energy.localNodePenalties : [],
      eGlobalDiffusionInference: energy.eGlobalDiffusionInference || null
    },
    ...(synthDeltas.length ? { synthDeltas } : {}),
    projection: evalRow.cg,
    projectionHash: evalRow.cgHash
  };
}

function createTrajectoryRefine(frames, settledFrames = 4) {
  const seq = frames.map((f, i) => ({ ...cloneJSON(f), step: i }));
  const tail = seq[seq.length - 1];
  const stableCount = Math.max(2, Math.min(16, Math.floor(settledFrames)));
  for (let i = 0; i < stableCount; i++) {
    seq.push({
      ...cloneJSON(tail),
      step: seq.length,
      ops: [{ op: "stable", scope: "global", detail: "converged" }],
      energyBreakdown: {
        ...(tail.energyBreakdown || {}),
        E_policy: 0
      }
    });
  }

  return async function* refine() {
    for (const f of seq) {
      yield f;
    }
  };
}

export async function composeWithLinearEbrm({
  intentText,
  nowIso,
  origin,
  policy,
  priors,
  componentRegistry,
  linearModel,
  taskContract = null,
  conceptGraph = null,
  intentControls = null,
  energyScorer = null,
  maxCandidates = null,
  stableFrames = null,
  maxSteps = null,
  searchProfile = "assistant_v0"
} = {}) {
  if (!componentRegistry) throw new Error("composeWithLinearEbrm: componentRegistry required");
  if (!componentRegistry.manifestsByKey) {
    throw new Error("composeWithLinearEbrm: componentRegistry.manifestsByKey required");
  }
  const validatedModel = validateLinearEbrmModel(linearModel, {
    allowMissingDiffusionHead: !!energyScorer
  });
  const composeDiffusionEnabled =
    validatedModel.modelType === "ebrm-diffusion" &&
    !!validatedModel.diffusionHead;
  const globalDiffusionEnabled = composeDiffusionEnabled && !energyScorer;
  const searchConfig = resolveSearchConfig({
    searchProfile,
    candidateCount: Array.isArray(priors?.candidates) ? priors.candidates.length : 0,
    maxCandidates,
    stableFrames,
    maxSteps
  });
  const synthIds = synthCandidateSet(priors);
  const defaultLocalState = seedLocalStateFromTarget(targetLocalState(intentControls));

  const initialState = {
    id: "s0",
    scoreAdjust: {},
    nodeLocalState: {},
    defaultLocalState,
    layoutShift: 0,
    rewireShift: 0,
    op: { op: "init", scope: "global" }
  };

  async function evalState(state) {
    const cg = await materializeStateCG({
      state,
      intentText,
      nowIso,
      origin,
      policy,
      priors,
      componentRegistry,
      taskContract,
      conceptGraph
    });

    const baseEval = await evaluateCandidate({
      model: validatedModel,
      cg,
      policy,
      manifestsByKey: componentRegistry.manifestsByKey,
      nowIso,
      intentControls,
      synthIds,
      energyScorer
    });

    let bestEval = { ...baseEval, repaired: false };
    if (baseEval.decision?.kind === "reject") {
      const repaired = repairCGFromTrace({ cg: baseEval.cg, trace: baseEval.decision.trace, policy });
      if (repaired.changed) {
        const repairedEval = await evaluateCandidate({
          model: validatedModel,
          cg: repaired.cg,
          policy,
          manifestsByKey: componentRegistry.manifestsByKey,
          nowIso,
          intentControls,
          synthIds,
          energyScorer
        });
        const baseEnergy = energyBreakdown({
          evalRow: baseEval,
          state,
          intentControls,
          synthIds
        }).total;
        const repairedEnergy = energyBreakdown({
          evalRow: repairedEval,
          state,
          intentControls,
          synthIds
        }).total;
        if (repairedEnergy <= baseEnergy) {
          bestEval = { ...repairedEval, repaired: true };
        }
      }
    }

    const energy = energyBreakdown({
      evalRow: bestEval,
      state,
      intentControls,
      synthIds
    });

    return {
      ...bestEval,
      state,
      totalEnergy: energy.total,
      energy
    };
  }

  const baselineEval = await evalState(initialState);
  let bestEval = baselineEval;
  let currentState = initialState;
  let stableCount = 0;
  const proposalScopesSeen = new Set();
  const frames = [makeFrame({
    step: 0,
    evalRow: baselineEval,
    op: initialState.op,
    energy: baselineEval.energy,
    stable: false
  })];

  const maxLoopSteps = Math.max(4, Math.min(96, Math.floor(searchConfig.maxSteps)));
  const proposalBudget = Math.max(6, Math.floor(searchConfig.maxCandidates));
  const convergedStableFrames = Math.max(2, Math.floor(searchConfig.stableFrames));
  let evaluatedStates = 1;
  let composeDiffusionGuidance = null;
  for (let step = 1; step <= maxLoopSteps; step++) {
    const proposalBundle = composeDiffusionEnabled
      ? generateDiffusionGuidedProposals({
        model: validatedModel,
        state: currentState,
        priors,
        currentCG: bestEval.cg,
        currentEval: bestEval,
        synthIds,
        nowIso,
        step,
        proposalBudget,
        topSelectedBudget: searchConfig.topSelectedBudget,
        topMissingBudget: searchConfig.topMissingBudget,
        topSynthMissingBudget: searchConfig.topSynthMissingBudget,
        topSynthSelectedBudget: searchConfig.topSynthSelectedBudget,
        pairwiseBudget: searchConfig.pairwiseBudget,
        localNodeBudget: searchConfig.localNodeBudget
      })
      : {
        proposals: generateProposals({
          state: currentState,
          priors,
          currentCG: bestEval.cg,
          synthIds,
          step,
          proposalBudget,
          topSelectedBudget: searchConfig.topSelectedBudget,
          topMissingBudget: searchConfig.topMissingBudget,
          topSynthMissingBudget: searchConfig.topSynthMissingBudget,
          topSynthSelectedBudget: searchConfig.topSynthSelectedBudget,
          pairwiseBudget: searchConfig.pairwiseBudget,
          localNodeBudget: searchConfig.localNodeBudget
        }),
        diffusionInference: null
      };
    const proposals = proposalBundle.proposals;
    if (proposalBundle.diffusionInference) {
      composeDiffusionGuidance = proposalBundle.diffusionInference;
      proposalScopesSeen.add("diffusion_guidance");
    }
    for (const p of proposals) {
      const scope = String(p?.op?.scope || "");
      if (scope) proposalScopesSeen.add(scope);
    }

    const evals = [];
    for (const proposal of proposals) {
      const e = await evalState(proposal);
      evals.push(e);
      evaluatedStates += 1;
      if (evaluatedStates >= Math.max(8, proposalBudget * maxLoopSteps)) break;
    }
    evals.push(bestEval);

    const chosen = chooseBestEval(evals);
    if (!chosen) break;

    const improved = chosen.totalEnergy + 1e-9 < bestEval.totalEnergy;
    if (improved) {
      bestEval = chosen;
      currentState = chosen.state;
      stableCount = 0;
      frames.push(makeFrame({
        step,
        evalRow: chosen,
        op: chosen.state.op,
        energy: chosen.energy,
        stable: false
      }));
    } else {
      stableCount += 1;
      frames.push(makeFrame({
        step,
        evalRow: bestEval,
        op: bestEval.state.op,
        energy: bestEval.energy,
        stable: true
      }));
    }

    if (stableCount >= convergedStableFrames) break;
    if (evaluatedStates >= Math.max(8, proposalBudget * maxLoopSteps)) break;
  }

  const finalCG = bestEval.cg;
  const baselineEnergy = baselineEval.totalEnergy;
  const chosenEnergy = bestEval.totalEnergy;
  const refine = createTrajectoryRefine(frames, Math.max(4, searchConfig.stableFrames));

  return {
    composition: {
      mode: globalDiffusionEnabled
        ? "refine.compose-with-ebrm-diffusion"
        : "refine.compose-with-ebrm-linear",
      composerVersion: globalDiffusionEnabled
        ? "dream.compose.ebrm-diffusion.v0-global-denoiser"
        : "dream.compose.ebrm-linear.v3-local-head",
      composeDiffusionEnabled,
      search: {
        profile: searchConfig.profile,
        requestedProfile: searchConfig.requestedProfile,
        candidateCount: Array.isArray(priors?.candidates) ? priors.candidates.length : 0,
        maxSteps: maxLoopSteps,
        proposalBudget,
        evaluatedStates,
        convergedStableFrames,
        localNodeBudget: searchConfig.localNodeBudget,
        proposalScopes: Array.from(proposalScopesSeen).sort()
      },
      chosenStateId: bestEval.state.id,
      chosenEnergy,
      baselineEnergy,
      improvedOverBaseline: chosenEnergy < baselineEnergy,
      globalDiffusionEnabled,
      ...(composeDiffusionGuidance ? { composeDiffusionGuidance } : {}),
      ...(bestEval.diffusionInference ? { globalDiffusionInference: bestEval.diffusionInference } : {}),
      repaired: !!bestEval.repaired,
      targetCgHash: sha256HexJSON(finalCG)
    },
    refine
  };
}
