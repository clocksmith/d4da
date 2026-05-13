// UI composer: produces UIGraphs for CG nodes.
// Static template lookup remains an explicit provider via compose().
// The default app provider is createDiffusionUIComposer() and fails fast.

import { isObj } from "../util/helpers.js";
import { sha256HexJSON } from "../util/hash.js";
import { validateBindMap } from "./bind-expr.js";
import { assertUIGraphPlacement } from "./uigraph-shape.js";
import { defaultPlacementForPrimitive } from "./composition-grammar-shape.js";

// Template corpus: componentId -> UIGraph root template.
// In Phase 2, this is populated from bootstrap templates or built-in defaults.
let templateCorpus = new Map();

export function setTemplateCorpus(corpus) {
  if (!(corpus instanceof Map)) throw new Error("setTemplateCorpus: Map required");
  templateCorpus = corpus;
}

export function getTemplateCorpus() {
  return templateCorpus;
}

// Generate a default UIGraph root for a CG node when no template exists.
// Creates a simple card wrapper with the component's display name.
function defaultUIGraphRoot(cgNode, manifest) {
  return {
    primitiveId: "display.card",
    params: {
      title: manifest?.displayName || cgNode?.componentId || "Unknown",
      elevation: 1
    },
    children: [
      {
        primitiveId: "text.body",
        params: {},
        bind: { text: "$.params.description" }
      }
    ]
  };
}

// Apply IPH controls (density, layoutBias) to a template root.
// In Phase 2, this does simple deterministic transformations.
export function applyControls(root, controls) {
  if (!isObj(root) || !isObj(controls)) return root;
  const out = { ...root, params: { ...root.params } };

  // density control: affects gap spacing in layout primitives.
  // density 0 = spacious (gap * 2), density 1 = compact (gap * 0.5).
  const density = Number(controls.density);
  if (Number.isFinite(density)) {
    if (out.primitiveId?.startsWith("layout.")) {
      const baseGap = Number(out.params.gap) || 8;
      const factor = 2 - 1.5 * Math.max(0, Math.min(1, density));
      out.params = { ...out.params, gap: Math.round(baseGap * factor) };
    }
  }

  // layoutBias control: affects layout direction (row vs col preference).
  const layoutBias = Number(controls.layoutBias);
  if (Number.isFinite(layoutBias) && out.primitiveId === "layout.col" && layoutBias > 0.7) {
    out.primitiveId = "layout.row";
  } else if (Number.isFinite(layoutBias) && out.primitiveId === "layout.row" && layoutBias < 0.3) {
    out.primitiveId = "layout.col";
  }

  // Recurse into children.
  if (Array.isArray(out.children)) {
    out.children = out.children.map(c => applyControls(c, controls));
  }

  return out;
}

// Main compose function: produce UIGraph for a CG node.
export function compose({ cgNode, controls, dataSchema, manifests } = {}) {
  if (!isObj(cgNode)) throw new Error("ui-composer: cgNode required");

  const componentId = String(cgNode.componentId || "");
  const nodeId = String(cgNode.nodeId || "");

  // Look up template from corpus.
  let root = templateCorpus.get(componentId) || null;
  const hasTemplate = root !== null;

  if (!root) {
    const manifest = manifests?.getManifest?.(componentId, cgNode.componentVersion) || null;
    root = defaultUIGraphRoot(cgNode, manifest);
  }

  // Deep clone to avoid mutating template.
  root = JSON.parse(JSON.stringify(root));

  // Apply IPH controls.
  if (isObj(controls)) {
    root = applyControls(root, controls);
  }

  const provenance = {
    modelId: "ui-composer-static-v0",
    modelHash: {
      alg: "sha256",
      hex: sha256HexJSON({ modelId: "ui-composer-static-v0", version: "0.1.0" })
    }
  };
  if (hasTemplate) {
    provenance.templateId = componentId;
  }

  const graph = assertUIGraphPlacement({
    uiGraphId: `uig_${sha256HexJSON({ nodeId, componentId, root }).slice(0, 12)}`,
    cgNodeId: nodeId,
    root,
    provenance
  });
  graph.uiGraphId = `uig_${sha256HexJSON({ nodeId, componentId, root: graph.root }).slice(0, 12)}`;
  return graph;
}

// --- Phase 3: Diffusion model-backed composer ---

// Create a diffusion-backed UI composer. Fail-fast contract: missing model or
// thrown inference is an error, not a downgrade. The static template composer
// is only available as an explicitly selected provider via the bare `compose`
// export.
export function createDiffusionUIComposer({ model, primitiveRegistry } = {}) {
  const hasDiffusionModel = isObj(model)
    && isObj(model.diffusionHeads?.denoiserX0)
    && Array.isArray(model.diffusionHeads.denoiserX0.layers);
  if (!hasDiffusionModel) {
    throw new Error("createDiffusionUIComposer: diffusion model with diffusionHeads.denoiserX0.layers required");
  }

  return {
    modelId: String(model.modelId || "ui-composer-diffusion-v0"),
    hasDiffusionModel: true,

    compose(args) {
      return composeDiffusion({ ...args, model, primitiveRegistry });
    }
  };
}

// Diffusion inference compose path.
function composeDiffusion({ cgNode, controls, dataSchema, manifests, model, primitiveRegistry, seed = 0, intentText = "", conceptGraph = null } = {}) {
  if (!isObj(cgNode)) throw new Error("ui-composer: cgNode required");

  const componentId = String(cgNode.componentId || "");
  const nodeId = String(cgNode.nodeId || "");

  let root = inferDiffusion({ componentId, controls, dataSchema, model, primitiveRegistry, seed, intentText, conceptGraph });
  if (!root) {
    throw new Error(`composeDiffusion: inferDiffusion returned no root (componentId=${componentId})`);
  }

  // Deep clone to avoid mutation.
  root = JSON.parse(JSON.stringify(root));

  // Apply IPH controls on top of diffusion output.
  if (isObj(controls)) {
    root = applyControls(root, controls);
  }

  const provenance = {
    modelId: String(model.modelId || "ui-composer-diffusion-v0"),
    modelHash: model.weightsHash || null,
    inferenceMethod: "diffusion"
  };

  const graph = assertUIGraphPlacement({
    uiGraphId: `uig_${sha256HexJSON({ nodeId, componentId, root }).slice(0, 12)}`,
    cgNodeId: nodeId,
    root,
    provenance
  });
  graph.uiGraphId = `uig_${sha256HexJSON({ nodeId, componentId, root: graph.root }).slice(0, 12)}`;
  return graph;
}

// Run the diffusion denoiser MLP to produce a UIGraph target vector,
// then decode it back into a UIGraph tree structure.
export function inferDiffusion({ componentId, controls, dataSchema, model, seed = 0, intentText = "", conceptGraph = null }) {
  const head = model.diffusionHeads?.denoiserX0;
  if (!head || !Array.isArray(head.layers)) {
    throw new Error("inferDiffusion: model.diffusionHeads.denoiserX0.layers required");
  }

  const sampler = head.sampler;
  if (!isObj(sampler) || !Array.isArray(sampler.timesteps)) {
    throw new Error("inferDiffusion: diffusionHeads.denoiserX0.sampler.timesteps required");
  }

  const outputDim = head.outputDim;
  if (!Number.isInteger(outputDim) || outputDim <= 0) {
    throw new Error(`inferDiffusion: diffusionHeads.denoiserX0.outputDim must be a positive integer (got ${outputDim})`);
  }

  // Build condition vector from inputs (now intent-aware).
  const condition = buildConditionVector(componentId, controls, dataSchema, intentText, conceptGraph);

  // Initialize x_t from noise. Seed includes intentText so different intents
  // produce different noise (and therefore different UIGraphs through the
  // denoiser), and the per-candidate seed parameter so the multi-candidate
  // freeze controller sees actually-distinct candidates.
  const initSeed = parseInt(
    sha256HexJSON({ componentId, controls, intentText: String(intentText || ""), seed: Number(seed) || 0 }).slice(0, 8),
    16
  ) >>> 0;
  let x_t = deterministicNoise(outputDim, initSeed, sampler.initNoiseScale || 0.15);

  // Iterative denoising over timesteps (descending).
  const timesteps = sampler.timesteps.slice().sort((a, b) => b - a);
  const blend = Number(sampler.blend) || 0.65;

  for (const t of timesteps) {
    const features = [...x_t, t, ...condition];
    const predicted = forwardMLP(head.layers, features, outputDim);
    // Blend predicted x_0 with current x_t.
    x_t = x_t.map((v, i) => clamp01Mix(v * (1 - blend) + predicted[i] * blend));
  }

  // Decode the output vector into a UIGraph root.
  return decodeUIGraphVector(x_t, outputDim);
}

// Build the condition input vector: role embedding + controls + data schema + cg position + policy.
export function buildConditionVector(componentId, controls, dataSchema, intentText = "", conceptGraph = null) {
  const ROLE_DIM = 32;
  const CONTROLS_DIM = 8;
  const SCHEMA_DIM = 16;
  const POSITION_DIM = 8;
  const POLICY_DIM = 8;
  const CONCEPT_GRAPH_DIM = 16;

  // Role embedding: hash of componentId mixed with intent text so distinct
  // intents land on different neighborhoods of the role-embedding space even
  // when they map to the same component family.
  const roleSeed = parseInt(
    sha256HexJSON({ componentId: String(componentId), intentText: String(intentText || "") }).slice(0, 8),
    16
  ) >>> 0;
  const roleVec = deterministicNoise(ROLE_DIM, roleSeed, 1.0);

  // Controls vector. layoutBias and interactionLevel are commonly emitted as
  // strings ("balanced"/"dense"/"focus" and "low"/"medium"/"high"); map them
  // to numeric values so they actually feed the denoiser. The previous
  // implementation cast the strings via Number(...) which produced NaN→0 and
  // made these dimensions effectively dead.
  const c = isObj(controls) ? controls : {};
  const TONE_MAP = { neutral: 0, assistive: 0.5, expressive: 1 };
  const LAYOUT_BIAS_MAP = { focus: 0.15, balanced: 0.5, dense: 0.85 };
  const INTERACTION_MAP = { low: 0.2, medium: 0.5, high: 0.85 };
  const numericLayoutBias = typeof c.layoutBias === "string"
    ? (LAYOUT_BIAS_MAP[c.layoutBias.toLowerCase()] ?? 0.5)
    : (Number.isFinite(Number(c.layoutBias)) ? Number(c.layoutBias) : 0.5);
  const numericInteraction = typeof c.interactionLevel === "string"
    ? (INTERACTION_MAP[c.interactionLevel.toLowerCase()] ?? 0.5)
    : (Number.isFinite(Number(c.interactionLevel)) ? Number(c.interactionLevel) : 0.5);
  const ctrlVec = [
    clamp01Mix(Number(c.density) || 0),
    clamp01Mix(numericLayoutBias),
    clamp01Mix(TONE_MAP[c.tone] ?? 0.25),
    clamp01Mix(numericInteraction),
    0, 0, 0, 0
  ];

  // Data schema features.
  const ports = Array.isArray(dataSchema?.ports) ? dataSchema.ports : [];
  const schemaVec = new Array(SCHEMA_DIM).fill(0);
  schemaVec[0] = clamp01Mix(ports.filter(p => p.direction === "in" || p.direction === "inout").length / 4);
  schemaVec[1] = clamp01Mix(ports.filter(p => p.direction === "out" || p.direction === "inout").length / 4);
  schemaVec[2] = clamp01Mix(ports.length / 6);

  // CG position features.
  const id = String(componentId).toLowerCase();
  const posVec = [
    clamp01Mix(componentId.split(".").length / 5),
    id.includes("source") ? 1 : 0,
    id.includes("xform") ? 1 : 0,
    id.includes("action") || id.includes("handoff") ? 1 : 0,
    id.includes("planner") || id.includes("compose") ? 1 : 0,
    id.includes("feed") || id.includes("rank") ? 1 : 0,
    id.includes("state") || id.includes("track") ? 1 : 0,
    id.includes("data") || id.includes("table") || id.includes("chart") ? 1 : 0
  ];

  // Policy context (defaults).
  const policyVec = new Array(POLICY_DIM).fill(0.5);
  const conceptSeed = parseInt(
    sha256HexJSON(isObj(conceptGraph) ? conceptGraph : { empty: true }).slice(0, 8),
    16
  ) >>> 0;
  const conceptVec = deterministicNoise(CONCEPT_GRAPH_DIM, conceptSeed, 1.0);

  return [...roleVec, ...ctrlVec, ...schemaVec, ...posVec, ...policyVec, ...conceptVec];
}

// Forward pass through a serialized MLP (layers with weight + bias).
function forwardMLP(layers, features, outputDim) {
  let cur = features.map(v => Number(v || 0));
  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    const isLast = li === layers.length - 1;
    const biasArr = layer.bias;
    const next = new Array(biasArr.length);
    for (let i = 0; i < biasArr.length; i++) {
      let z = Number(biasArr[i] || 0);
      const w = layer.weight[i];
      for (let j = 0; j < w.length; j++) z += w[j] * cur[j];
      if (isLast) {
        next[i] = Math.max(0, Math.min(1, z));
      } else {
        // SiLU activation.
        if (z >= 30) next[i] = z;
        else if (z <= -30) next[i] = 0;
        else { const sig = 1 / (1 + Math.exp(-z)); next[i] = z * sig; }
      }
    }
    cur = next;
  }
  return cur;
}

// Decode a target vector back into a UIGraph root node.
// This is a simplified decoder: it reads the primitive histogram from the first 32 dims
// and structural features from the last 32 dims to build a tree.
export function decodeUIGraphVector(vec, outputDim) {
  const TEMPLATE_DIM = 32;
  const PARAM_DIM = 32;
  const templateSel = vec.slice(0, TEMPLATE_DIM);
  const paramVec = vec.slice(TEMPLATE_DIM, TEMPLATE_DIM + PARAM_DIM);
  const placementVec = vec.slice(TEMPLATE_DIM + PARAM_DIM);

  // Catalog of known primitives aligned to template selection indices.
  const PRIMITIVES = [
    "layout.row", "layout.col", "layout.stack", "layout.grid", "layout.scroll",
    "text.heading", "text.body", "text.caption", "text.label", "text.mono",
    "input.button", "input.text-field", "input.select", "input.toggle", "input.slider",
    "display.card", "display.chip", "display.badge", "display.divider", "display.avatar",
    "data.table", "data.chart-bar", "data.chart-line", "data.chart-scatter", "data.empty-state",
    "feedback.spinner", "feedback.error", "feedback.status-row",
    "media.image", "media.icon"
  ];

  // Find top-scoring primitives to include.
  const scored = templateSel
    .map((score, i) => ({ score, idx: i }))
    .filter(s => s.idx < PRIMITIVES.length && s.score > 0.15)
    .sort((a, b) => b.score - a.score);

  if (!scored.length) return null;

  // Determine root layout from paramVec[5..9] (one-hot layout indicator).
  let rootPrim = "layout.col";
  let bestLayoutScore = -1;
  for (let i = 0; i < 5; i++) {
    const s = paramVec[5 + i] || 0;
    if (s > bestLayoutScore) {
      bestLayoutScore = s;
      rootPrim = PRIMITIVES[i];
    }
  }

  // Gap from paramVec[4].
  const gap = Math.round((paramVec[4] || 0.33) * 24);

  // Build children from top-scoring non-layout primitives.
  const children = [];
  for (const { idx } of scored) {
    if (idx < 5) continue; // Skip layout primitives as children.
    const prim = PRIMITIVES[idx];
    if (!prim) continue;
    children.push({ primitiveId: prim, params: {} });
    if (children.length >= 6) break;
  }

  if (!children.length) {
    children.push({ primitiveId: "text.body", params: {}, bind: { text: "$.params.description" } });
  }

  const root = {
    primitiveId: rootPrim,
    params: { gap },
    children
  };
  if (placementVec.length >= 8) {
    root.placement = decodePlacementVector(placementVec, rootPrim, 0);
  }
  return root;
}

function decodePlacementVector(vec, primitiveId, depth) {
  const anchors = ["top", "bottom", "left", "right", "center", "primary", "secondary", "footer"];
  const symmetries = ["none", "mirror-x", "mirror-y", "radial"];
  const layers = ["fg", "mg", "bg"];
  const bestIndex = (start, count) => {
    let best = 0;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < count; i++) {
      const score = Number(vec[start + i] || 0);
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    }
    return best;
  };
  const fallback = defaultPlacementForPrimitive({ primitiveId, depth });
  return {
    anchor: anchors[bestIndex(0, anchors.length)] || fallback.anchor,
    rhythm: {
      period: Math.max(0, Math.round(Number(vec[8] || fallback.rhythm.period))),
      axis: Number(vec[9] || 0) >= 0.5 ? "x" : "y"
    },
    symmetry: symmetries[bestIndex(10, symmetries.length)] || fallback.symmetry,
    layer: layers[bestIndex(14, layers.length)] || fallback.layer,
    revealsWhen: null,
    clustersWith: []
  };
}

export function deterministicNoise(dim, seed, scale) {
  let t = seed >>> 0;
  const out = new Array(dim);
  for (let i = 0; i < dim; i++) {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    const r = ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    out[i] = (r * 2 - 1) * scale;
  }
  return out;
}

function clamp01Mix(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}
