import { DREAM_PIPELINE_STAGE_ORDER } from "../core/runtime/engine.js";
import { sha256HexJSON } from "../core/util/hash.js";

const PIPELINE_STAGE_INDEX = new Map(
  DREAM_PIPELINE_STAGE_ORDER.map((stage, idx) => [stage, idx])
);

function normalizePipelineStageAlias(stage, position = "start") {
  const raw = String(stage || "").trim();
  if (raw === "synthesis") {
    return position === "end" ? "component_admission" : "component_synthesis";
  }
  return raw;
}

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function stageLabel(stageId) {
  const raw = String(stageId || "").trim();
  if (!raw) return "unknown";
  return raw.replace(/_/g, " ");
}

function shortHash(value) {
  const s = String(value || "");
  if (s.length <= 12) return s || "n/a";
  return `${s.slice(0, 8)}…${s.slice(-4)}`;
}

function hashHex(value) {
  if (isObj(value) && typeof value.hex === "string") return String(value.hex);
  if (typeof value === "string") return value;
  return "";
}

function safeCountArray(value) {
  return Array.isArray(value) ? value.length : 0;
}

function summarizeGraphShape(cg) {
  if (!isObj(cg)) return null;
  return {
    nodes: safeCountArray(cg.nodes),
    links: safeCountArray(cg.links)
  };
}

function summarizeEffectGraphShape(eg) {
  if (!isObj(eg)) return null;
  return {
    effects: safeCountArray(eg.effects),
    nodes: safeCountArray(eg.nodes),
    links: safeCountArray(eg.links)
  };
}

function summarizeDecisionOutcome({ decision, receipt, trace }) {
  const kind = String(decision?.kind || "").trim();
  if (kind === "accept" || receipt) {
    return {
      decision: "accept",
      receiptId: String(receipt?.receiptId || decision?.receipt?.receiptId || ""),
      properties: safeCountArray(receipt?.properties || decision?.receipt?.properties),
      warnings: safeCountArray(receipt?.warnings || decision?.receipt?.warnings)
    };
  }
  if (kind === "reject" || trace) {
    return {
      decision: "reject",
      traceId: String(trace?.traceId || decision?.trace?.traceId || ""),
      violations: safeCountArray(trace?.violations || decision?.trace?.violations)
    };
  }
  return null;
}

function summarizeDispatchOutcomes(outcomes) {
  if (!Array.isArray(outcomes)) return null;
  let ok = 0;
  let error = 0;
  for (const entry of outcomes) {
    if (entry?.ok === true) ok += 1;
    else error += 1;
  }
  return { total: outcomes.length, ok, error };
}

function inferPipelineLastReachedStage(result = {}) {
  if (!isObj(result)) return null;
  if (isObj(result.hydratedCG)) return "hydrate";
  if (Array.isArray(result.outcomes)) return "dispatch";
  if (isObj(result.decision) || result.receipt || result.trace) return "check_policy";
  if (isObj(result.eg)) return "compile_eg";
  if (isObj(result.committedCG) || isObj(result.composition)) return "compose";
  if (isObj(result.componentAdmission)) return "component_admission";
  if (isObj(result.componentSynthesis) || isObj(result.synthesis)) return "component_synthesis";
  if (isObj(result.priors)) return "selection_priors";
  if (isObj(result.theme)) return "theme_select";
  if (isObj(result.intentPosterior)) return "intent_posterior";
  if (isObj(result.queryEmbedding)) return "query_embedding";
  return null;
}

function stageInputSummary(stageId, ctx = {}) {
  const { intentText = "", result = {}, policy = null, composeEngine = "energy_diffusion" } = ctx;
  if (stageId === "query_embedding") {
    return {
      intentChars: String(intentText || "").length
    };
  }
  if (stageId === "intent_posterior") {
    return {
      queryEmbeddingHash: shortHash(hashHex(result?.queryEmbedding?.queryEmbeddingHash)),
      embedModelId: String(result?.queryEmbedding?.embedModelId || "")
    };
  }
  if (stageId === "theme_select") {
    return {
      posteriorId: String(result?.intentPosterior?.posteriorId || ""),
      controlsModelId: String(result?.intentControls?.controlModelId || "")
    };
  }
  if (stageId === "selection_priors") {
    return {
      posteriorId: String(result?.intentPosterior?.posteriorId || ""),
      selectedThemeId: String(result?.theme?.selectedThemeId || ""),
      indexHash: shortHash(hashHex(result?.priors?.componentIndex?.indexHash))
    };
  }
  if (stageId === "component_synthesis") {
    return {
      priorsId: String(result?.priors?.priorsId || ""),
      candidateCount: safeCountArray(result?.priors?.candidates)
    };
  }
  if (stageId === "component_admission") {
    return {
      proposalSetHash: shortHash(
        hashHex(result?.componentSynthesis?.proposalSetHash || result?.synthesis?.proposalSetHash)
      ),
      proposed: Number(
        result?.componentSynthesis?.proposedCount
          || (safeCountArray(result?.synthesis?.admittedCandidates) + safeCountArray(result?.synthesis?.rejectedCandidates))
      )
    };
  }
  if (stageId === "compose") {
    return {
      priorsId: String(result?.priors?.priorsId || ""),
      engine: String(composeEngine || "energy_diffusion")
    };
  }
  if (stageId === "compile_eg") {
    return {
      committed: summarizeGraphShape(result?.committedCG)
    };
  }
  if (stageId === "check_policy") {
    return {
      policyHash: shortHash(sha256HexJSON(policy || {})),
      eg: summarizeEffectGraphShape(result?.eg)
    };
  }
  if (stageId === "dispatch") {
    return {
      receiptId: String(result?.receipt?.receiptId || ""),
      eg: summarizeEffectGraphShape(result?.eg)
    };
  }
  if (stageId === "hydrate") {
    return {
      committed: summarizeGraphShape(result?.committedCG),
      outcomes: safeCountArray(result?.outcomes)
    };
  }
  return null;
}

function stageOutputSummary(stageId, result = {}) {
  if (stageId === "query_embedding") {
    if (!isObj(result.queryEmbedding)) return null;
    return {
      embedModelId: String(result?.queryEmbedding?.embedModelId || ""),
      dim: Number(result?.queryEmbedding?.dim || 0),
      queryEmbeddingHash: shortHash(hashHex(result?.queryEmbedding?.queryEmbeddingHash))
    };
  }
  if (stageId === "intent_posterior") {
    if (!isObj(result.intentPosterior)) return null;
    return {
      posteriorId: String(result?.intentPosterior?.posteriorId || ""),
      uncertainty: Number(result?.intentPosterior?.uncertainty || 0),
      modelId: String(result?.intentPosterior?.provenance?.iphModelId || "")
    };
  }
  if (stageId === "theme_select") {
    if (!isObj(result.theme)) return null;
    return {
      selectedThemeId: String(result?.theme?.selectedThemeId || ""),
      spaceId: String(result?.theme?.spaceId || ""),
      modelId: String(result?.theme?.model?.modelId || ""),
      ranking: safeCountArray(result?.theme?.ranking)
    };
  }
  if (stageId === "selection_priors") {
    if (!isObj(result.priors)) return null;
    return {
      priorsId: String(result?.priors?.priorsId || ""),
      candidates: safeCountArray(result?.priors?.candidates),
      nodes: safeCountArray(result?.priors?.priors?.nodes),
      links: safeCountArray(result?.priors?.priors?.links)
    };
  }
  if (stageId === "component_synthesis") {
    if (!isObj(result.componentSynthesis) && !isObj(result.synthesis)) return null;
    const synthesis = isObj(result.componentSynthesis)
      ? result.componentSynthesis
      : result.synthesis;
    return {
      proposed: Number(synthesis?.proposedCount || 0),
      proposalSetHash: shortHash(hashHex(synthesis?.proposalSetHash)),
      seedSetHash: shortHash(hashHex(synthesis?.seedSetHash))
    };
  }
  if (stageId === "component_admission") {
    if (!isObj(result.componentAdmission) && !isObj(result.synthesis)) return null;
    const admission = isObj(result.componentAdmission)
      ? result.componentAdmission
      : result.synthesis;
    return {
      admitted: Number(admission?.admittedCount || 0),
      rejected: Number(admission?.rejectedCount || 0),
      proposalSetHash: shortHash(hashHex(admission?.proposalSetHash))
    };
  }
  if (stageId === "compose") {
    if (!isObj(result.composition) && !isObj(result.committedCG)) return null;
    return {
      mode: String(result?.composition?.mode || ""),
      committed: summarizeGraphShape(result?.committedCG),
      freezeReason: String(result?.commitInfo?.freezeReason || "")
    };
  }
  if (stageId === "compile_eg") {
    if (!isObj(result.eg)) return null;
    return summarizeEffectGraphShape(result.eg);
  }
  if (stageId === "check_policy") {
    return summarizeDecisionOutcome({
      decision: result?.decision,
      receipt: result?.receipt,
      trace: result?.trace
    });
  }
  if (stageId === "dispatch") {
    return summarizeDispatchOutcomes(result?.outcomes);
  }
  if (stageId === "hydrate") {
    return summarizeGraphShape(result?.hydratedCG);
  }
  return null;
}

function resolvePipelineRange({ result = {}, pipelineRange = null } = {}) {
  const start = normalizePipelineStageAlias(
    result?.pipeline?.startStage || pipelineRange?.startStage || "query_embedding",
    "start"
  );
  const end = normalizePipelineStageAlias(
    result?.pipeline?.endStage || pipelineRange?.endStage || "hydrate",
    "end"
  );
  const startIdx = PIPELINE_STAGE_INDEX.get(start);
  const endIdx = PIPELINE_STAGE_INDEX.get(end);
  if (!Number.isFinite(startIdx) || !Number.isFinite(endIdx)) {
    return {
      startStage: "query_embedding",
      endStage: "hydrate",
      startIdx: 0,
      endIdx: DREAM_PIPELINE_STAGE_ORDER.length - 1
    };
  }
  return { startStage: start, endStage: end, startIdx, endIdx };
}

export function buildPipelineTimeline({
  result = {},
  intentText = "",
  pipelineRange = null,
  composeEngine = "energy_diffusion",
  runtimeMode = "dream_as_plasma",
  policy = null
} = {}) {
  const range = resolvePipelineRange({ result, pipelineRange });
  const lastStage = inferPipelineLastReachedStage(result);
  const lastIdx = PIPELINE_STAGE_INDEX.get(lastStage);
  const repairs = safeCountArray(result?.repairs);

  const stages = DREAM_PIPELINE_STAGE_ORDER.map((stageId, idx) => {
    const inRange = range.startIdx <= idx && idx <= range.endIdx;
    const output = stageOutputSummary(stageId, result);
    const outputPresent = output != null;
    let status = "skipped";
    if (inRange) {
      if (outputPresent) status = "done";
      else if (Number.isFinite(lastIdx) && idx <= lastIdx) status = "done";
      else if (result?.decision?.kind === "reject" && idx > PIPELINE_STAGE_INDEX.get("check_policy")) status = "blocked";
      else status = "pending";
    }
    return {
      step: idx + 1,
      stage: stageId,
      label: stageLabel(stageId),
      status,
      input: inRange ? stageInputSummary(stageId, { intentText, result, policy, composeEngine }) : null,
      output
    };
  });

  const doneCount = stages.filter((s) => s.status === "done").length;
  const blockedCount = stages.filter((s) => s.status === "blocked").length;
  const summary = {
    range: { startStage: range.startStage, endStage: range.endStage },
    runtime: String(runtimeMode || "dream_as_plasma"),
    decision: String(result?.decision?.kind || ""),
    repairs,
    doneStages: doneCount,
    blockedStages: blockedCount,
    totalStages: stages.length
  };
  return { summary, stages };
}
