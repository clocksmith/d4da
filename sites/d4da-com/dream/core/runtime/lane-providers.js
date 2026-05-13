// core/runtime/lane-providers.js
//
// Production lane providers: thin adapters that map each speculative lane's
// provider contract (see core/runtime/lanes/<lane>.js) onto the matching
// engine call. The factory takes the same dependency bundle that
// runIntent/session.js receives at app boot, so production wiring is a
// drop-in replacement for the synchronous pipeline.
//
// The adapters never own state; they only translate argument shapes.

import { isObj } from "../util/helpers.js";
import { encodeIntent } from "./unified-encoder.js";
import { selectPriors } from "./select-priors.js";
import { runPolicyPreflight } from "./policy-preflight.js";
import { composeWithLinearEbrm } from "./compose-with-ebrm.js";
import { composeFromPriors } from "./compose-from-priors.js";
import { compileCGtoEG } from "../graphs/compile-cg-to-eg.js";
import { check as checkPolicy } from "../boundary/js/checker.js";
import { buildSpeculativeDecision } from "./speculative-decision.js";
import { compose as uiComposeStatic } from "./ui-composer.js";

function pickFirstUIGraph(cg, manifests) {
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  const previews = [];
  for (const node of nodes) {
    try {
      const out = uiComposeStatic({
        cgNode: node,
        controls: node?.params?.controls || {},
        dataSchema: node?.params?.dataSchema || null,
        manifests
      });
      if (out?.uiGraph) previews.push({ nodeId: node.nodeId, uiGraph: out.uiGraph });
    } catch {
      // Static lookup is a best-effort preview; missing template -> skip node.
    }
  }
  return previews;
}

export function createProductionLaneProviders({
  // Required core seams
  embedProvider,
  componentIndex,
  componentRegistry,
  manifests,
  // Optional but expected in default runtime
  intentProjectorProvider = null,
  intentPosteriorHeadProvider = null,
  linearModel = null,
  energyScorer = null,
  intentControls = null,
  // Optional UI / personalisation / prefetch
  uiComposerProvider = null,
  personalPriorAdapter = null,
  prefetchHandler = null,
  // Compute deps
  searchProfile = "assistant_v0",
  retrievalMode = null,
  hybridWeights = null,
  rerankMode = null,
  energyRerankProvider = null
} = {}) {
  if (!embedProvider) throw new Error("createProductionLaneProviders: embedProvider required");
  if (!componentIndex) throw new Error("createProductionLaneProviders: componentIndex required");
  if (!componentRegistry) throw new Error("createProductionLaneProviders: componentRegistry required");
  if (!manifests) throw new Error("createProductionLaneProviders: manifests required");

  const intentEncodeProvider = {
    async encode({ intentText, policy, envCaps, revisionRef, signal }) {
      const out = await encodeIntent({
        intentText,
        policy,
        envCaps,
        embedProvider,
        intentProjectorProvider,
        intentPosteriorHeadProvider,
        revisionRef,
        signal
      });
      return {
        taskContract: out?.taskContract || out?.contract || null,
        intentEmbedding: out?.queryEmbedding || out?.intentEmbedding || null,
        provenance: out?.provenance || null
      };
    }
  };

  const policyPreflightProvider = {
    async preflight({ policy, envCaps }) {
      return runPolicyPreflight({ policy, envCaps });
    }
  };

  const retrievalProvider = {
    async retrieve({ taskContract, policy, intentEmbedding, signal }) {
      const intentText = taskContract?.goal || taskContract?.intentText || "";
      const priors = await selectPriors({
        intentText: String(intentText || ""),
        policy,
        componentIndex,
        componentRegistry,
        embedProvider,
        retrievalMode,
        hybridWeights,
        rerankMode,
        energyRerankProvider,
        signal
      });
      // Inject the intentEmbedding under selectionPriors so downstream lanes
      // can reuse it without re-embedding.
      return { selectionPriors: { ...priors, _intentEmbedding: intentEmbedding } };
    }
  };

  const composeProvider = {
    async compose({ selectionPriors, taskContract, policy, signal }) {
      const intentText = taskContract?.goal || "";
      if (linearModel) {
        const out = await composeWithLinearEbrm({
          intentText,
          policy,
          priors: selectionPriors,
          componentRegistry,
          linearModel,
          intentControls,
          energyScorer,
          searchProfile,
          signal
        });
        return { compositionGraph: out?.cg || out?.compositionGraph || null, provenance: out?.provenance || null };
      }
      // Heuristic fallback (composeFromPriors produces a CG without the EBRM head).
      const out = await composeFromPriors({
        intentText,
        policy,
        priors: selectionPriors,
        componentRegistry
      });
      return { compositionGraph: out?.cg || null, provenance: { engine: "compose-from-priors" } };
    }
  };

  const projectFreezeProvider = {
    async freeze({ compositionGraph, policy }) {
      if (!isObj(compositionGraph)) throw new Error("project_freeze: compositionGraph required");
      const eg = compileCGtoEG({ cg: compositionGraph, manifests });
      return {
        compositionGraph,
        effectGraph: eg,
        provenance: { engine: "compile-cg-to-eg", policyHash: null }
      };
    }
  };

  const speculativeCheckProvider = {
    async check({ compositionGraph, effectGraph, policy, envCaps, revisionEntry, revisionRef }) {
      const decisionInput = checkPolicy(policy, effectGraph, compositionGraph || null, {
        nowIso: new Date().toISOString()
      });
      // Map JS-checker output ({kind, receipt, trace}) into buildSpeculativeDecision's expected shape.
      const checkOutput = decisionInput;
      const speculativeDecision = buildSpeculativeDecision({
        revisionRef,
        intentTextHash: revisionEntry.intentTextHash,
        policyHash: revisionEntry.policyHash,
        envCapsHash: revisionEntry.envCapsHash,
        situationFrameHash: revisionEntry.situationFrameHash || null,
        opportunityHash: revisionEntry.opportunityHash || null,
        compositionGraph,
        effectGraph,
        checkOutput,
        checker: {
          checkerId: "dream.checker.js",
          checkerVersion: "0.0.0",
          implementation: "js"
        }
      });
      return { speculativeDecision, effectGraph };
    }
  };

  const uiDraftProvider = uiComposerProvider
    ? {
      async draft({ compositionGraph }) {
        const out = await uiComposerProvider.draft({ compositionGraph, manifests });
        return { previewUIGraph: out?.previewUIGraph ?? out };
      }
    }
    : {
      async draft({ compositionGraph }) {
        const previews = pickFirstUIGraph(compositionGraph, manifests);
        return {
          previewUIGraph: previews.length ? { draft: true, nodes: previews } : null
        };
      }
    };

  const personalPriorProvider = personalPriorAdapter
    ? {
      async fuse({ taskContract, revisionEntry }) {
        const userId = revisionEntry?.userId || revisionEntry?.sessionId;
        const prior = await personalPriorAdapter.read?.(userId);
        return {
          taskContract,
          provenance: { source: "personal-prior-adapter", priorAvailable: !!prior }
        };
      }
    }
    : null;

  const prefetchProvider = prefetchHandler
    ? {
      async prefetch({ policy, preflight }) {
        return prefetchHandler({ policy, preflight });
      }
    }
    : null;

  const rerankProvider = null; // Re-rank in production runs inside selectPriors via rerankMode.

  return {
    intentEncodeProvider,
    policyPreflightProvider,
    retrievalProvider,
    composeProvider,
    projectFreezeProvider,
    speculativeCheckProvider,
    uiDraftProvider,
    personalPriorProvider,
    prefetchProvider,
    rerankProvider
  };
}
