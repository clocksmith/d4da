import { meaningfulTokens } from './util.js';
import { fnv1a32 } from './semantic-features.js';
import { WORLD_BLUEPRINTS, WORLD_BLUEPRINT_OVERRIDES, WORLD_BLUEPRINTS_VERSION, detail, optional } from './world-blueprints.js';
import { coverageForConceptNode } from './primitive-capabilities.js';
import { assertWorldConceptGraph, conceptNodeTypeForObject, WORLD_CONCEPT_GRAPH_SCHEMA_VERSION } from './world-concept-graph.js';

export const SEMANTIC_LAYERS_VERSION = 'grid.semantic-layers.v1';

const ASSEMBLY_BLUEPRINTS = WORLD_BLUEPRINTS;
const KIND_BLUEPRINT_OVERRIDES = WORLD_BLUEPRINT_OVERRIDES;

export function buildSemanticLayers({
  intentText = '',
  intentState = null,
  intentContract = null,
  matches = [],
  objects = [],
  relations = [],
  features = {},
  moods = [],
  biome = 'forest',
  time = 'noon',
  density = 'normal',
  color = null,
  cameraIntent = null,
  graphReduction = null,
  modelRanks = [],
} = {}) {
  const desireGraph = buildDesireGraph({ intentText, intentState, intentContract, matches, features, moods, biome, time, density, color, cameraIntent, graphReduction, modelRanks });
  const conceptGraph = buildConceptGraph({ objects, desireGraph, intentState, intentContract, features, moods, biome });
  const compositionGraph = buildCompositionGraph({ objects, relations, conceptGraph, intentState, biome, features });
  const experienceGraph = buildExperienceGraph({ intentState, cameraIntent, compositionGraph, desireGraph, biome, time, moods, objects });
  const renderGraph = buildRenderGraph({ conceptGraph, compositionGraph, experienceGraph, features, moods, biome, time });
  return {
    version: 1,
    semanticLayersVersion: SEMANTIC_LAYERS_VERSION,
    desireGraph,
    conceptGraph,
    compositionGraph,
    experienceGraph,
    renderGraph,
  };
}

export function applySemanticLayersToObjects(objects, layers) {
  const conceptByObjectId = new Map((layers?.conceptGraph?.nodes || []).map((node) => [node.objectId, node]));
  for (const [index, obj] of (objects || []).entries()) {
    const objectId = semanticObjectId(obj, index);
    const concept = conceptByObjectId.get(objectId);
    if (!concept) continue;
    obj.semanticObjectId = objectId;
    obj.conceptProgram = concept.program;
    obj.conceptNode = {
      id: concept.id,
      blueprintId: concept.blueprintId,
      signature: concept.signature,
      requiredParts: concept.parts.filter((p) => p.required).map((p) => p.id),
      optionalParts: concept.parts.filter((p) => !p.required).map((p) => p.id),
      materialBiases: concept.materialBiases,
      capabilityCoverage: concept.capabilityCoverage || null,
    };
  }
}

function buildDesireGraph(ctx) {
  const nodes = [];
  const edges = [];
  const stageMap = {
    domain: ctx.intentState?.domain,
    desire: ctx.intentState?.sceneFunction,
    spatialForm: ctx.intentState?.spatialForm,
    renderTone: ctx.intentState?.renderTone,
  };
  for (const [stage, result] of Object.entries(stageMap)) {
    nodes.push({
      id: `desire:${stage}:${result?.id || 'unknown'}`,
      kind: stage,
      label: result?.label || stage,
      confidence: result?.confidence || 0,
      evidence: result?.evidence || [],
      traits: result?.traits || {},
    });
  }
  for (const style of ctx.intentContract?.styles || []) {
    nodes.push({ id: `style:${style.id}`, kind: 'style', label: style.phrase || style.id, confidence: style.confidence, materialHints: style.materialHints || [] });
  }
  for (const metaphor of ctx.intentContract?.metaphors || []) {
    nodes.push({ id: `metaphor:${metaphor.id}`, kind: 'metaphor', label: metaphor.phrase || metaphor.id, confidence: metaphor.confidence });
  }
  for (const action of ctx.intentContract?.actionFrames || []) {
    nodes.push({ id: `action:${action.id}:${action.index}`, kind: 'action', label: action.phrase, subject: action.subjectKind, target: action.targetKind, confidence: action.confidence });
  }
  for (const noun of ctx.intentContract?.properNouns || []) {
    nodes.push({ id: `proper:${hashId(noun.phrase)}`, kind: 'proper_noun', label: noun.phrase, target: noun.kind, confidence: noun.confidence });
  }
  for (let i = 1; i < nodes.length; i++) edges.push({ from: nodes[0].id, to: nodes[i].id, kind: 'conditions' });
  return {
    id: `desire_${hashId(`${ctx.intentText}|${nodes.map((n) => n.id).join('|')}`)}`,
    nodes,
    edges,
    residualSlots: ctx.intentContract?.modelSlots || [],
    summary: {
      domain: ctx.intentState?.domain?.id || null,
      desire: ctx.intentState?.sceneFunction?.id || null,
      spatialForm: ctx.intentState?.spatialForm?.id || null,
      renderTone: ctx.intentState?.renderTone?.id || null,
      biome: ctx.biome,
      time: ctx.time,
    },
  };
}

function buildConceptGraph({ objects, desireGraph, intentState, intentContract, features, moods, biome }) {
  const nodes = (objects || []).map((obj, index) => expandObjectConcept(obj, index, { desireGraph, intentState, intentContract, features, moods, biome }));
  const edges = [];
  for (const node of nodes) {
    for (const part of node.parts) edges.push({ from: node.id, to: `${node.id}:part:${part.id}`, relation: part.required ? 'requires' : 'canAdd' });
  }
  const graph = {
    schemaVersion: WORLD_CONCEPT_GRAPH_SCHEMA_VERSION,
    id: `concept_${hashId(nodes.map((n) => n.signature).join('|') || 'empty')}`,
    rootConceptId: nodes[0]?.id || null,
    nodes,
    edges,
    coverage: {
      objectCount: nodes.length,
      requiredPartCount: nodes.reduce((sum, n) => sum + n.parts.filter((p) => p.required).length, 0),
      optionalPartCount: nodes.reduce((sum, n) => sum + n.parts.filter((p) => !p.required).length, 0),
      groundedRequiredPartCount: nodes.reduce((sum, n) => sum + (n.capabilityCoverage?.coveredRequiredParts || 0), 0),
    },
    provenance: {
      source: 'semantic-layers',
      blueprintsVersion: WORLD_BLUEPRINTS_VERSION,
      domain: intentState?.domain?.id || null,
      sceneFunction: intentState?.sceneFunction?.id || null,
      biome,
    },
  };
  return assertWorldConceptGraph(graph);
}

function expandObjectConcept(obj, index, ctx) {
  const objectId = semanticObjectId(obj, index);
  const blueprintId = blueprintIdForObject(obj);
  const bp = ASSEMBLY_BLUEPRINTS[blueprintId] || ASSEMBLY_BLUEPRINTS.prop;
  const phrase = String(obj.phrase || obj.label || obj.kind || 'object').toLowerCase();
  const tokens = meaningfulTokens(phrase);
  const variantSeed = fnv1a32(`${blueprintId}|${phrase}|${ctx.desireGraph?.id || ''}|${index}`);
  const materialBiases = materialBiasesFor(obj, ctx);
  const parts = specializeParts(bp.parts, obj, { tokens, variantSeed, materialBiases });
  const detailParts = parts
    .filter((p) => p.detail)
    .map((p, detailIndex) => jitterDetail(p.detail, variantSeed + detailIndex * 131, p.id));
  const requiredParts = parts.filter((p) => p.required).map((p) => p.id);
  const varyingParts = parts.filter((p) => !p.required).map((p) => p.id);
  const reducers = [
    obj.sourceConcept || 'open_object',
    ...(obj.conceptPath || []).slice(0, 5),
  ].filter(Boolean);

  const node = {
    id: `concept:${objectId}`,
    type: conceptNodeTypeForObject(obj),
    conceptId: obj.sourceConcept || obj.kind || objectId,
    objectId,
    blueprintId,
    label: obj.label || obj.kind,
    kind: obj.kind,
    assembly: obj.assembly || null,
    phrase,
    conceptPath: obj.conceptPath || [],
    tokens,
    variantSeed,
    materialBiases,
    parts,
    requiredParts,
    varyingParts,
    reducers,
    program: {
      version: 1,
      source: 'semantic_layers',
      detailParts,
      materialBiases,
      blueprintId,
      variantSeed,
    },
    signature: `${blueprintId}<${obj.kind}>:${tokens.slice(0, 5).join('+')}:${variantSeed.toString(16)}`,
  };
  node.capabilityCoverage = coverageForConceptNode(node);
  return node;
}

function buildCompositionGraph({ objects, relations, conceptGraph, intentState, biome, features }) {
  const nodes = (objects || []).map((obj, index) => {
    const pos = obj.layout?.position || [0, 0, 0];
    return {
      id: obj.semanticObjectId || semanticObjectId(obj, index),
      kind: obj.kind,
      role: obj.layout?.role || null,
      anchor: obj.layout?.anchor || null,
      position: pos,
      copies: Math.max(1, Math.min(12, obj.count || 1)),
      constraints: obj.layout?.reasons || [],
    };
  });
  return {
    id: `composition_${hashId(`${intentState?.typedProgram?.signature || ''}|${nodes.map((n) => `${n.kind}@${n.position.join(',')}`).join('|')}`)}`,
    layoutMode: intentState?.compositionDirectives?.layoutMode || null,
    biome,
    features: Object.keys(features || {}).filter((key) => features[key]).sort(),
    nodes,
    relations: (relations || []).map((rel) => ({
      kind: rel.kind,
      from: rel.from,
      to: rel.to,
      sourceFrame: rel.sourceFrame || null,
      inferred: !!rel.inferred,
    })),
    conceptGraphId: conceptGraph?.id || null,
  };
}

function buildExperienceGraph({ intentState, cameraIntent, compositionGraph, desireGraph, biome, time, moods, objects }) {
  const focal = selectFocalObject(objects);
  const focalIndex = Math.max(0, objects.indexOf(focal));
  const mode = cameraIntent || intentState?.compositionDirectives?.cameraMode || cameraModeForLayout(compositionGraph?.layoutMode, biome);
  return {
    id: `experience_${hashId(`${mode}|${focal?.kind || 'scene'}|${time}`)}`,
    cameraMode: mode,
    focalObjectId: focal ? (focal.semanticObjectId || semanticObjectId(focal, focalIndex)) : null,
    revealPath: buildRevealPath(objects, mode),
    lightingBeat: {
      time,
      mood: moods?.[0] || desireGraph?.summary?.renderTone || 'neutral',
      emphasize: focal?.kind || null,
    },
    interactionHints: buildInteractionHints(objects),
  };
}

function buildRenderGraph({ conceptGraph, compositionGraph, experienceGraph, features, moods, biome, time }) {
  const renderables = [];
  for (const node of conceptGraph?.nodes || []) {
    renderables.push({
      id: `render:${node.objectId}`,
      objectId: node.objectId,
      blueprintId: node.blueprintId,
      materialBiases: node.materialBiases,
      detailPartCount: node.program?.detailParts?.length || 0,
    });
  }
  return {
    id: `render_${hashId(`${conceptGraph?.id}|${compositionGraph?.id}|${experienceGraph?.id}`)}`,
    renderables,
    postIntent: {
      biome,
      time,
      glow: !!(features?.hasNeon || features?.hasFireflies || moods?.includes('magical') || moods?.includes('futuristic')),
      atmosphere: features?.hasFog ? 'fog' : features?.hasRain ? 'rain' : null,
    },
  };
}

function specializeParts(parts, obj, ctx) {
  const out = parts.map((part) => ({ ...part }));
  if (hasMod(obj, 'ruined') || hasMod(obj, 'broken') || hasMod(obj, 'crumbling')) {
    out.push(optional('damage_breaks', 'missing_edges', { role: 'history', detail: detail('box', 'dark', [1.15, 1.35, 0.74], { size: [0.52, 0.28, 0.1], rotation: [0, 0, -0.22] }) }));
  }
  if (hasMod(obj, 'overgrown')) {
    out.push(optional('overgrowth', 'foliage_cling', { role: 'history', detail: detail('sphere', 'foliage', [-1.0, 1.7, 0.72], { radius: 0.28, scale: [1.8, 0.45, 0.8] }) }));
  }
  if (hasMod(obj, 'glowing') || ctx.materialBiases.includes('neon')) {
    out.push(optional('glow_accent', 'emissive_marker', { role: 'atmosphere', detail: detail('sphere', 'glow', [0, 2.65, 0.72], { radius: 0.15 }) }));
  }
  if (obj.color) {
    out.push(optional('color_mark', 'accent_surface', { role: 'readability', detail: detail('box', 'accent', [0, 1.45, 0.76], { size: [0.72, 0.18, 0.08] }) }));
  }
  if (ctx.tokens.includes('wing') || ctx.tokens.includes('wings') || /\bdragon|airplane|bird|eagle|wyvern|griffin\b/.test(String(obj.phrase || obj.kind))) {
    out.push(optional('wings', 'paired_planes', { role: 'silhouette', detail: detail('cone', 'accent', [-0.2, 1.32, 0.82], { radius: 0.7, height: 1.5, radialSegments: 3, rotation: [0, 0, Math.PI / 2] }) }));
  }
  return out.slice(0, 14);
}

function jitterDetail(part, seed, partId) {
  const h = seed >>> 0;
  const dx = (((h & 0xff) / 255) - 0.5) * 0.18;
  const dz = ((((h >>> 8) & 0xff) / 255) - 0.5) * 0.12;
  return {
    ...part,
    partId,
    position: [
      Number(((part.position?.[0] || 0) + dx).toFixed(3)),
      Number((part.position?.[1] || 0).toFixed(3)),
      Number(((part.position?.[2] || 0) + dz).toFixed(3)),
    ],
  };
}

function materialBiasesFor(obj, ctx) {
  const out = new Set();
  for (const item of ctx.intentState?.compositionDirectives?.materialBiases || []) out.add(item);
  for (const mod of obj.modifiers || []) {
    if (['stone', 'wooden', 'metal', 'glass', 'wet', 'snowy'].includes(mod)) out.add(mod === 'wooden' ? 'wood' : mod);
  }
  if (obj.color) out.add(`color:${obj.color}`);
  if (obj.assembly === 'creature') out.add('organic');
  if (obj.assembly === 'machine' || obj.assembly === 'vehicle') out.add('metal');
  if (obj.assembly === 'plant' || obj.assembly === 'tree') out.add('foliage');
  return [...out].slice(0, 8);
}

function blueprintIdForObject(obj) {
  if (KIND_BLUEPRINT_OVERRIDES[obj?.kind]) return KIND_BLUEPRINT_OVERRIDES[obj.kind];
  return obj?.assembly && ASSEMBLY_BLUEPRINTS[obj.assembly] ? obj.assembly : 'prop';
}

function semanticObjectId(obj, index) {
  return `obj_${index}_${hashId(`${obj?.kind || 'object'}|${obj?.phrase || obj?.label || ''}|${obj?.assembly || ''}`)}`;
}

function selectFocalObject(objects = []) {
  return objects.find((o) => o.tags?.includes('hero'))
    || objects.find((o) => ['landmark', 'structure'].includes(o.layout?.role))
    || objects[0]
    || null;
}

function buildRevealPath(objects = [], mode) {
  return objects.slice(0, 5).map((obj, index) => ({
    order: index,
    objectId: obj.semanticObjectId || semanticObjectId(obj, index),
    kind: obj.kind,
    beat: index === 0 ? 'establish' : mode === 'firstPerson' ? 'approach' : 'discover',
  }));
}

function buildInteractionHints(objects = []) {
  return objects
    .map((obj, index) => ({ obj, index }))
    .filter(({ obj }) => ['door', 'portal', 'machine', 'vehicle', 'ship', 'train', 'airplane'].includes(obj.kind) || ['gate', 'machine', 'vehicle', 'ship'].includes(obj.assembly))
    .slice(0, 6)
    .map(({ obj, index }) => ({ objectId: obj.semanticObjectId || semanticObjectId(obj, index), kind: obj.kind, affordance: affordanceFor(obj) }));
}

function affordanceFor(obj) {
  if (obj.kind === 'door' || obj.kind === 'portal' || obj.assembly === 'gate') return 'enter';
  if (obj.assembly === 'vehicle' || obj.assembly === 'ship') return 'inspect-route';
  if (obj.assembly === 'machine') return 'inspect-status';
  return 'inspect';
}

function cameraModeForLayout(layoutMode, biome) {
  if (layoutMode === 'corridor_axis') return 'firstPerson';
  if (layoutMode === 'floating_vertical') return 'wide';
  if (layoutMode === 'landmark_high') return 'low';
  if (biome === 'city') return 'street';
  return 'hero';
}

function hashId(value) {
  return fnv1a32(String(value || '')).toString(16).padStart(8, '0');
}

function hasMod(obj, mod) {
  return Array.isArray(obj?.modifiers) && obj.modifiers.includes(mod);
}
