// UIGraph-specific feature extraction for UI-EBRM scoring.
//
// V1 features are purely structural (depth, ratios, balance, bind validity).
// V2 features add semantic-fit signals computed against a TaskContract /
// design intent / data schema context: action presence, archetype fit,
// vocabulary richness, slot coverage, role vocabulary match, leaf bind
// coverage. The runtime scorer slices the feature vector by the model's
// declared `featureNames`, so V1 models keep working while a retrained
// V2 model can ingest the richer signal.

import { isObj } from "../util/helpers.js";
import { validateBindExpr } from "../runtime/bind-expr.js";

const LAYOUT_PREFIXES = ["layout."];
const TEXT_PREFIXES = ["text."];
const INPUT_PREFIXES = ["input.", "select.", "toggle.", "slider.", "checkbox.", "radio."];
const DISPLAY_PREFIXES = ["image.", "icon.", "media.", "chart.", "badge."];
const DATA_PREFIXES = ["data.", "list.", "table."];
const FEEDBACK_PREFIXES = ["toast.", "alert.", "progress.", "spinner.", "skeleton.", "dialog.", "modal."];

function matchesAnyPrefix(primitiveId, prefixes) {
  for (const p of prefixes) {
    if (primitiveId.startsWith(p)) return true;
  }
  return false;
}

function classifyPrimitive(primitiveId) {
  const id = String(primitiveId || "");
  if (matchesAnyPrefix(id, LAYOUT_PREFIXES)) return "layout";
  if (matchesAnyPrefix(id, TEXT_PREFIXES)) return "text";
  if (matchesAnyPrefix(id, INPUT_PREFIXES)) return "input";
  if (matchesAnyPrefix(id, DISPLAY_PREFIXES)) return "display";
  if (matchesAnyPrefix(id, DATA_PREFIXES)) return "data";
  if (matchesAnyPrefix(id, FEEDBACK_PREFIXES)) return "feedback";
  return "other";
}

function isInteractivePrimitive(primitiveId) {
  const id = String(primitiveId || "");
  return matchesAnyPrefix(id, INPUT_PREFIXES)
    || id.startsWith("button.")
    || id === "button";
}

function countBindings(node) {
  if (!isObj(node.bind)) return { total: 0, valid: 0 };
  let total = 0;
  let valid = 0;
  for (const expr of Object.values(node.bind)) {
    total++;
    if (typeof expr === "string") {
      const v = validateBindExpr(expr);
      if (v.ok) valid++;
    }
  }
  return { total, valid };
}

function walkTree(node, depth) {
  if (!isObj(node)) {
    return {
      maxDepth: depth,
      nodeCount: 0,
      leafCount: 0,
      totalChildren: 0,
      interactionCount: 0,
      totalBindings: 0,
      validBindings: 0,
      layoutCount: 0,
      textCount: 0,
      inputCount: 0,
      displayCount: 0,
      dataCount: 0,
      feedbackCount: 0,
      childCountsPerLevel: []
    };
  }

  const children = Array.isArray(node.children) ? node.children : [];
  const hasItemTemplate = isObj(node.itemTemplate);
  const isLeaf = children.length === 0 && !hasItemTemplate;

  const category = classifyPrimitive(node.primitiveId);
  const bindings = countBindings(node);
  const isInteractive = isInteractivePrimitive(node.primitiveId);

  const stats = {
    maxDepth: depth,
    nodeCount: 1,
    leafCount: isLeaf ? 1 : 0,
    totalChildren: children.length + (hasItemTemplate ? 1 : 0),
    interactionCount: isInteractive ? 1 : 0,
    totalBindings: bindings.total,
    validBindings: bindings.valid,
    layoutCount: category === "layout" ? 1 : 0,
    textCount: category === "text" ? 1 : 0,
    inputCount: category === "input" ? 1 : 0,
    displayCount: category === "display" ? 1 : 0,
    dataCount: category === "data" ? 1 : 0,
    feedbackCount: category === "feedback" ? 1 : 0,
    childCountsPerLevel: [children.length + (hasItemTemplate ? 1 : 0)]
  };

  for (const child of children) {
    const childStats = walkTree(child, depth + 1);
    mergeStats(stats, childStats);
  }

  if (hasItemTemplate) {
    const templateStats = walkTree(node.itemTemplate, depth + 1);
    mergeStats(stats, templateStats);
  }

  return stats;
}

function mergeStats(target, source) {
  target.maxDepth = Math.max(target.maxDepth, source.maxDepth);
  target.nodeCount += source.nodeCount;
  target.leafCount += source.leafCount;
  target.totalChildren += source.totalChildren;
  target.interactionCount += source.interactionCount;
  target.totalBindings += source.totalBindings;
  target.validBindings += source.validBindings;
  target.layoutCount += source.layoutCount;
  target.textCount += source.textCount;
  target.inputCount += source.inputCount;
  target.displayCount += source.displayCount;
  target.dataCount += source.dataCount;
  target.feedbackCount += source.feedbackCount;

  // Merge child counts per level by extending or accumulating
  for (let i = 0; i < source.childCountsPerLevel.length; i++) {
    if (i < target.childCountsPerLevel.length) {
      // This is fine: we store per-node child counts at level offsets for balance computation
    }
    // We actually want all child counts from every level for balance
  }
  target.childCountsPerLevel = target.childCountsPerLevel.concat(source.childCountsPerLevel);
}

function computeReadingFlow(root) {
  // Score based on proper nesting: layout primitives wrap content, which wraps data/input.
  // A well-structured UIGraph has layout containers at the top levels and leaves as
  // content/data/input primitives. We measure this by checking the fraction of
  // internal (non-leaf) nodes that are layout primitives, and the fraction of
  // leaf nodes that are content (text/input/data/display/feedback) primitives.

  if (!isObj(root)) return 0;

  let internalNodes = 0;
  let internalLayouts = 0;
  let leafNodes = 0;
  let leafContent = 0;

  function walk(node) {
    if (!isObj(node)) return;
    const children = Array.isArray(node.children) ? node.children : [];
    const hasItemTemplate = isObj(node.itemTemplate);
    const isLeaf = children.length === 0 && !hasItemTemplate;
    const category = classifyPrimitive(node.primitiveId);

    if (isLeaf) {
      leafNodes++;
      if (category !== "layout") leafContent++;
    } else {
      internalNodes++;
      if (category === "layout") internalLayouts++;
    }

    for (const child of children) walk(child);
    if (hasItemTemplate) walk(node.itemTemplate);
  }

  walk(root);

  // A single-node tree gets a moderate score
  if (internalNodes === 0 && leafNodes <= 1) return 0.5;

  const internalRatio = internalNodes > 0 ? internalLayouts / internalNodes : 1;
  const leafRatio = leafNodes > 0 ? leafContent / leafNodes : 1;

  // Weighted combination: internal layout structure matters more
  return (internalRatio * 0.6) + (leafRatio * 0.4);
}

function computeVisualBalance(root) {
  // Score based on how evenly children are distributed at each branching level.
  // Perfectly symmetric trees score 1.0; extremely lopsided trees score near 0.

  if (!isObj(root)) return 0;

  const branchChildCounts = [];

  function walk(node) {
    if (!isObj(node)) return;
    const children = Array.isArray(node.children) ? node.children : [];
    const hasItemTemplate = isObj(node.itemTemplate);

    if (children.length > 0 || hasItemTemplate) {
      branchChildCounts.push(children.length + (hasItemTemplate ? 1 : 0));
    }

    for (const child of children) walk(child);
    if (hasItemTemplate) walk(node.itemTemplate);
  }

  walk(root);

  if (branchChildCounts.length === 0) return 1.0; // Single leaf => balanced
  if (branchChildCounts.length === 1) return 1.0; // Single branch => balanced by definition

  // Compute coefficient of variation of child counts across branches.
  // Lower variation => better balance => higher score.
  const sum = branchChildCounts.reduce((a, b) => a + b, 0);
  const mean = sum / branchChildCounts.length;
  if (mean === 0) return 1.0;

  let variance = 0;
  for (const c of branchChildCounts) {
    variance += (c - mean) * (c - mean);
  }
  variance /= branchChildCounts.length;
  const stddev = Math.sqrt(variance);
  const cv = stddev / mean; // coefficient of variation

  // Map CV to 0-1 score: CV=0 => 1.0, CV>=2 => 0.0
  return Math.max(0, Math.min(1, 1 - (cv / 2)));
}

export function defaultFeatures() {
  return {
    depth: 0,
    nodeCount: 0,
    leafCount: 0,
    branchingFactor: 0,
    readingFlowScore: 0,
    visualBalance: 0,
    interactionCount: 0,
    bindingValidityRatio: 0,
    layoutPrimitiveRatio: 0,
    textPrimitiveRatio: 0,
    inputPrimitiveRatio: 0,
    displayPrimitiveRatio: 0,
    dataPrimitiveRatio: 0,
    feedbackPrimitiveRatio: 0
  };
}

/**
 * Extract features from a UIGraph for UI-EBRM scoring.
 * Returns a feature vector as a plain object (not Float32Array - that's the model's job).
 * @param {{ root: object }} uiGraph
 * @returns {Record<string, number>}
 */
export function extractUIGraphFeatures(uiGraph) {
  if (!isObj(uiGraph) || !isObj(uiGraph.root)) {
    return defaultFeatures();
  }

  const stats = walkTree(uiGraph.root, 0);
  const innerNodes = stats.nodeCount - stats.leafCount;

  return {
    depth: stats.maxDepth,
    nodeCount: stats.nodeCount,
    leafCount: stats.leafCount,
    branchingFactor: innerNodes > 0
      ? stats.totalChildren / innerNodes
      : 0,
    readingFlowScore: computeReadingFlow(uiGraph.root),
    visualBalance: computeVisualBalance(uiGraph.root),
    interactionCount: stats.interactionCount,
    bindingValidityRatio: stats.totalBindings > 0
      ? stats.validBindings / stats.totalBindings
      : 1.0,
    layoutPrimitiveRatio: stats.nodeCount > 0 ? stats.layoutCount / stats.nodeCount : 0,
    textPrimitiveRatio: stats.nodeCount > 0 ? stats.textCount / stats.nodeCount : 0,
    inputPrimitiveRatio: stats.nodeCount > 0 ? stats.inputCount / stats.nodeCount : 0,
    displayPrimitiveRatio: stats.nodeCount > 0 ? stats.displayCount / stats.nodeCount : 0,
    dataPrimitiveRatio: stats.nodeCount > 0 ? stats.dataCount / stats.nodeCount : 0,
    feedbackPrimitiveRatio: stats.nodeCount > 0 ? stats.feedbackCount / stats.nodeCount : 0
  };
}

/**
 * Convert feature object to Float32Array for model input.
 * Keys are sorted alphabetically to ensure deterministic ordering.
 * @param {Record<string, number>} features
 * @returns {Float32Array}
 */
export function featuresToFloat32(features) {
  const keys = Object.keys(features).sort();
  const out = new Float32Array(keys.length);
  for (let i = 0; i < keys.length; i++) {
    out[i] = Number(features[keys[i]]) || 0;
  }
  return out;
}

/**
 * Canonical sorted feature names for UI-EBRM.
 * Must match the alphabetical sort order used by featuresToFloat32.
 */
export const FEATURE_NAMES = Object.freeze(
  Object.keys(defaultFeatures()).sort()
);

const ARCHETYPE_PRIORS = Object.freeze({
  planner: { layout: 0.25, text: 0.25, data: 0.20, input: 0.10, display: 0.10, feedback: 0.10 },
  feed: { layout: 0.15, text: 0.30, data: 0.40, input: 0.05, display: 0.05, feedback: 0.05 },
  viewer: { layout: 0.20, text: 0.40, data: 0.20, input: 0.05, display: 0.10, feedback: 0.05 },
  editor: { layout: 0.20, text: 0.20, data: 0.10, input: 0.40, display: 0.05, feedback: 0.05 },
  transactor: { layout: 0.20, text: 0.25, data: 0.10, input: 0.30, display: 0.05, feedback: 0.10 },
  decision_board: { layout: 0.20, text: 0.30, data: 0.30, input: 0.10, display: 0.05, feedback: 0.05 },
  dashboard: { layout: 0.20, text: 0.20, data: 0.40, input: 0.05, display: 0.10, feedback: 0.05 },
  wizard: { layout: 0.25, text: 0.25, data: 0.10, input: 0.30, display: 0.05, feedback: 0.05 }
});

const ACTION_PRIMITIVE_IDS = new Set(["button", "button.primary", "button.secondary", "button.icon"]);

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t && t.length >= 3);
}

function collectPrimitives(node, out = []) {
  if (!isObj(node)) return out;
  out.push(node);
  for (const child of Array.isArray(node.children) ? node.children : []) collectPrimitives(child, out);
  if (isObj(node.itemTemplate)) collectPrimitives(node.itemTemplate, out);
  return out;
}

function collectBindReferences(node, out = []) {
  if (!isObj(node)) return out;
  if (isObj(node.bind)) {
    for (const expr of Object.values(node.bind)) out.push(String(expr || ""));
  }
  for (const child of Array.isArray(node.children) ? node.children : []) collectBindReferences(child, out);
  if (isObj(node.itemTemplate)) collectBindReferences(node.itemTemplate, out);
  return out;
}

function leafBindFraction(node) {
  let leaves = 0;
  let leavesWithBind = 0;
  function walk(n) {
    if (!isObj(n)) return;
    const children = Array.isArray(n.children) ? n.children : [];
    const isLeaf = children.length === 0 && !isObj(n.itemTemplate);
    if (isLeaf) {
      leaves += 1;
      if (isObj(n.bind) && Object.keys(n.bind).length > 0) leavesWithBind += 1;
    }
    for (const c of children) walk(c);
    if (isObj(n.itemTemplate)) walk(n.itemTemplate);
  }
  walk(node);
  return leaves === 0 ? 0 : leavesWithBind / leaves;
}

function archetypeFit(stats, archetype) {
  if (!archetype || stats.nodeCount === 0) return 0;
  const prior = ARCHETYPE_PRIORS[archetype];
  if (!prior) return 0;
  const total = stats.nodeCount;
  const observed = {
    layout: stats.layoutCount / total,
    text: stats.textCount / total,
    data: stats.dataCount / total,
    input: stats.inputCount / total,
    display: stats.displayCount / total,
    feedback: stats.feedbackCount / total
  };
  let l1 = 0;
  for (const key of Object.keys(prior)) {
    l1 += Math.abs(observed[key] - prior[key]);
  }
  return Math.max(0, 1 - (l1 / 2));
}

function actionPresence(primitives, primaryAction) {
  if (!primaryAction) return 0;
  const verbTokens = tokenize(primaryAction);
  const actionPrimitives = primitives.filter((node) => ACTION_PRIMITIVE_IDS.has(String(node?.primitiveId || "")));
  if (!actionPrimitives.length) return 0;
  if (!verbTokens.length) return 0.5;
  let best = 0;
  for (const node of actionPrimitives) {
    const haystackText = JSON.stringify(node?.params || {}).toLowerCase();
    let hits = 0;
    for (const tok of verbTokens) if (haystackText.includes(tok)) hits += 1;
    const score = verbTokens.length === 0 ? 0 : hits / verbTokens.length;
    if (score > best) best = score;
  }
  return best;
}

function vocabRichness(primitives) {
  if (!primitives.length) return 0;
  const ids = new Set(primitives.map((node) => String(node?.primitiveId || "")));
  return ids.size / primitives.length;
}

function slotCoverage(uiGraph, dataSchema) {
  if (!isObj(dataSchema)) return 0;
  const properties = isObj(dataSchema?.properties) ? Object.keys(dataSchema.properties) : [];
  if (!properties.length) return 0;
  const exprs = collectBindReferences(uiGraph?.root || {});
  const haystack = exprs.join("\n");
  let hits = 0;
  for (const prop of properties) {
    const re = new RegExp(`\\$\\.(inputs|derived|params)(\\.${prop}|\\[)`);
    if (re.test(haystack)) hits += 1;
  }
  return hits / properties.length;
}

function roleVocabularyMatch(primitives, role) {
  if (!role) return 0;
  const tokens = tokenize(role);
  if (!tokens.length || !primitives.length) return 0;
  let matches = 0;
  for (const node of primitives) {
    const id = String(node?.primitiveId || "").toLowerCase();
    const params = JSON.stringify(node?.params || {}).toLowerCase();
    if (tokens.some((tok) => id.includes(tok) || params.includes(tok))) matches += 1;
  }
  return matches / primitives.length;
}

export function defaultSemanticFeatures() {
  return {
    actionPresenceScore: 0,
    archetypeFitScore: 0,
    bindCoverageOnLeaves: 0,
    primitiveVocabRichness: 0,
    roleVocabularyMatch: 0,
    slotCoverageRatio: 0
  };
}

/**
 * Extract V2 features (structural + semantic) for UI-EBRM scoring.
 * The semantic context is optional; missing context yields neutral
 * (zero) semantic features without affecting the structural ones.
 *
 * @param {{ root: object }} uiGraph
 * @param {{ designArchetype?: string, role?: string, primaryAction?: string, dataSchema?: object }} [context]
 * @returns {Record<string, number>}
 */
export function extractUIGraphFeaturesV2(uiGraph, context = {}) {
  const structural = extractUIGraphFeatures(uiGraph);
  if (!isObj(uiGraph) || !isObj(uiGraph.root)) {
    return { ...structural, ...defaultSemanticFeatures() };
  }
  const stats = walkTree(uiGraph.root, 0);
  const primitives = collectPrimitives(uiGraph.root);
  const archetype = String(context?.designArchetype || "").trim();
  const primaryAction = String(context?.primaryAction || "").trim();
  const role = String(context?.role || "").trim();
  const dataSchema = isObj(context?.dataSchema) ? context.dataSchema : null;
  const semantic = {
    actionPresenceScore: actionPresence(primitives, primaryAction),
    archetypeFitScore: archetypeFit(stats, archetype),
    bindCoverageOnLeaves: leafBindFraction(uiGraph.root),
    primitiveVocabRichness: vocabRichness(primitives),
    roleVocabularyMatch: roleVocabularyMatch(primitives, role),
    slotCoverageRatio: slotCoverage(uiGraph, dataSchema)
  };
  return { ...structural, ...semantic };
}

export const FEATURE_NAMES_V2 = Object.freeze(
  Object.keys({ ...defaultFeatures(), ...defaultSemanticFeatures() }).sort()
);
