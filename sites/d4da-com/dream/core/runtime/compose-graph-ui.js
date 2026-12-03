import { compose as uiCompose } from "./ui-composer.js";
import { createUIGraphFreezeController } from "./ui-graph-freeze.js";

export async function composeGraphUI({ committedCG, manifests, uiComposerProvider, uiCandidatesPerNode, uiCandidateScorer, uiFreezePolicy, resolvedIntentControls, effectiveIntentText, activeConceptGraph, activeExperienceGraph, auditLog, createdAt }) {
  const cgNodes = Array.isArray(committedCG.nodes) ? committedCG.nodes : [];
  const activeManifestsForUI = manifests;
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
    const manifest = manifests?.get(`${node.componentId}@${node.componentVersion}`);
    if (manifest?.recipe || manifest?.synthLineage) throw new Error("ui_compose: synthesized recipes must expand before UI composition");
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
      if (raw) candidates.push(raw.uiGraph || raw);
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
  auditLog?.recordUICompose?.({
    uiGraphs: graphs,
    composerModelId,
    nowIso: createdAt
  });
  return graphs;
}
