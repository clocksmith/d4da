import {
  detectBiome,
  detectCameraIntent,
  detectColor,
  detectDensity,
  detectFeatures,
  detectMood,
  detectSecondaryBiome,
  detectTimeOfDay,
} from './sceneprops.js';
import { meaningfulTokens } from './util.js';
import { TREE_IGNORE_NOUNS } from './concept-tree.js';
import { WORLD_CONCEPTS } from './world-concepts.js';
import { classifyIntentState } from './intent-classifiers.js';
import { buildIntentCoverage } from './intent-coverage.js';
import { buildCompositionFrames } from './intent-frames.js';
import { scoreIntentFidelity } from './intent-fidelity.js';
import { updateIntentShapeCache } from './intent-shape-cache.js';
import { inferOpenObjects } from './open-object-lexicon.js';
import { attachPrimitivePrograms } from './primitive-program.js';
import {
  applySceneIntentContract,
  buildSceneIntentContract,
  contractRelations,
} from './scene-intent-contract.js';
import { applySemanticLayersToObjects, buildSemanticLayers } from './semantic-layers.js';
import { reduceIntentGraph } from './semantic-graph-reducer.js';
import { rankSemanticConcepts } from './semantic-ranker.js';
import { buildEventGraph } from './event-graph.js';
import { solveSpatialConstraints } from './spatial-constraints.js';
import { createWorldPlanStageRecorder, summarizeWorldPlanTrace } from './world-plan-stages.js';

export { WORLD_CONCEPTS } from './world-concepts.js';

const NUMBER_WORDS = new Map([
  ['one', 1], ['single', 1], ['solo', 1],
  ['two', 2], ['pair', 2], ['dual', 2], ['twin', 2],
  ['three', 3], ['triple', 3],
  ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9],
]);

const COLOR_WORDS = new Set([
  'red', 'crimson', 'pink', 'magenta', 'purple', 'violet', 'indigo', 'blue',
  'lavender', 'cyan', 'teal', 'green', 'emerald', 'yellow', 'golden', 'gold', 'amber',
  'orange', 'white', 'silver', 'black', 'bronze', 'brass', 'copper',
]);

const IGNORE_NOUNS = new Set([
  'view', 'shot', 'scene', 'world', 'landscape', 'foreground', 'background',
  'angle', 'light', 'lights', 'mood', 'style', 'reference', 'image', 'audio',
  'giant', 'tiny', 'floating', 'above', 'under', 'beside', 'near', 'inside',
  'outside', 'through', 'over', 'with', 'under', 'first', 'person', 'wide', 'overhead', 'cozy', 'ancient',
  'haunted', 'rainy', 'warning', 'glowing', 'lonely', 'arctic', 'samurai',
  'desert', 'forest', 'snowy', 'snow', 'city', 'urban', 'coast', 'ocean',
  'mountain', 'meadow', 'field', 'cave', 'underwater', 'void', 'room',
  'midnight', 'night', 'dawn', 'sunset', 'dusk', 'noon', 'moonlight',
  'moonlit', 'interior', 'window', 'windows', 'stairs', 'torches',
  'cliff', 'alley', 'base', 'research', 'aurora', 'hill', 'hillside',
  'around', 'surrounding', 'encircling', 'beside', 'near', 'by',
  'foggy', 'crumbling', 'circling', 'lantern', 'lanterns', 'firefly',
  'fireflies', 'warm-lit', 'warm', 'cabin', 'cottage', 'hut', 'lodge',
  'platform', 'terminal', 'tracks', 'track', 'waiting', 'ticket', 'clock',
  'telescope', 'dome', 'science', 'experiment', 'experiments', 'glass',
  'tube', 'tubes', 'test', 'chemistry', 'lunar', 'moon', 'moons', 'airlock', 'airlocks', 'mars',
  'struck',
  'while', 'then', 'when', 'where', 'after', 'during', 'chase', 'chasing',
  'pursue', 'pursuing', 'follow', 'following', 'strike', 'strikes',
  'lightning', 'thunder', 'thunderbolt',
  ...TREE_IGNORE_NOUNS,
]);

const CONCEPTS = WORLD_CONCEPTS;

const RELATION_WORDS = [
  ['in_front_of', /\b(.+?)\s+(?:in front of|before)\s+(.+)$/],
  ['behind', /\b(.+?)\s+behind\s+(.+)$/],
  ['around', /\b(.+?)\s+(?:around|surrounding|encircling)\s+(.+)$/],
  ['above', /\b(.+?)\s+(?:floating\s+)?above\s+(.+)$/],
  ['over', /\b(.+?)\s+over\s+(.+)$/],
  ['on', /\b(.+?)\s+(?:on|atop|upon)\s+(.+)$/],
  ['under', /\b(.+?)\s+under\s+(.+)$/],
  ['below', /\b(.+?)\s+below\s+(.+)$/],
  ['inside', /\b(.+?)\s+inside\s+(.+)$/],
  ['beside', /\b(.+?)\s+beside\s+(.+)$/],
  ['beside', /\b(.+?)\s+by\s+(.+)$/],
  ['near', /\b(.+?)\s+near\s+(.+)$/],
  ['with', /\b(.+?)\s+with\s+(.+)$/],
];

export function buildWorldPlan(intentText, opts = {}) {
  const ctx = createWorldPlanningContext(intentText, opts);
  stageLexicalEvidence(ctx);
  stageSemanticClassification(ctx);
  stageObjectResolution(ctx);
  const spatial = stageRelationAndSpatialSolve(ctx);
  const graphs = stageConceptAndEventGraphs(ctx, spatial);
  const plan = assembleWorldPlan(ctx, spatial, graphs);
  return stageFidelity(ctx, spatial, plan);
}

function createWorldPlanningContext(intentText, opts = {}) {
  const text = String(intentText || '');
  const lower = text.toLowerCase();
  const matched = matchConcepts(lower, opts);
  const dopplerHints = normalizeExternalDopplerHints(opts.dopplerHints);
  const intentState = classifyIntentState(text, {
    matches: matched.matches,
    graphReduction: matched.graphReduction,
    modelRanks: matched.modelRanks,
  });
  return {
    text,
    lower,
    opts,
    matched,
    matches: matched.matches,
    dopplerHints,
    intentState,
    components: new Map(),
    objects: [],
    openObjects: [],
    features: { ...detectFeatures(text) },
    moods: new Set(detectMood(text)),
    biomeVotes: voteMap(),
    timeVotes: voteMap(),
    stageRecorder: createWorldPlanStageRecorder(),
    intentContract: null,
    compositionFramePlan: null,
  };
}

function stageLexicalEvidence(ctx) {
  addVote(ctx.biomeVotes, detectBiome(ctx.text), 0.8, 'detector');
  addVote(ctx.timeVotes, detectTimeOfDay(ctx.text), 0.8, 'detector');
  ctx.stageRecorder.record('lexical_evidence', {
    objectCount: ctx.matches.filter((m) => m.concept?.objectType).length,
    componentCount: ctx.matches.filter((m) => m.concept?.componentId || m.concept?.components?.length).length,
    notes: [
      `concepts:${ctx.matches.length}`,
      `graph:${ctx.matched.graphReduction?.matches?.length || 0}`,
      `model:${ctx.matched.modelRanks?.length || 0}`,
    ],
  });
  return ctx;
}

function stageSemanticClassification(ctx) {
  for (const match of ctx.matches) {
    const c = match.concept;
    if (c.biome) addVote(ctx.biomeVotes, c.biome, 3, c.id);
    if (c.biomeHint) addVote(ctx.biomeVotes, c.biomeHint, 1.2, c.id);
    if (c.time) addVote(ctx.timeVotes, c.time, 2.5, c.id);
    for (const m of c.moods || []) ctx.moods.add(m);
    for (const f of c.features || []) ctx.features[f] = true;
    if (c.componentId) ctx.components.set(c.componentId, { componentId: c.componentId, reason: c.id, weight: match.weight });
    for (const componentId of c.components || []) {
      ctx.components.set(componentId, { componentId, reason: c.id, weight: match.weight * 0.86 });
    }
    if (c.objectType) ctx.objects.push(buildObject(match, ctx.lower));
  }
  ctx.openObjects = inferOpenObjects(ctx.text, { matches: ctx.matches, existingObjects: ctx.objects });
  ctx.objects.push(...ctx.openObjects);
  ctx.stageRecorder.record('semantic_classification', {
    objectCount: ctx.objects.length,
    componentCount: ctx.components.size,
    notes: [
      `domain:${ctx.intentState.domain?.id || 'unknown'}`,
      `function:${ctx.intentState.sceneFunction?.id || 'unknown'}`,
      `layout:${ctx.intentState.compositionDirectives?.layoutMode || 'auto'}`,
    ],
  });
  return ctx;
}

function stageObjectResolution(ctx) {
  applyIntentState(ctx.intentState, ctx);
  applyDopplerHints(ctx.dopplerHints, ctx);
  ctx.intentContract = buildSceneIntentContract(ctx.text, {
    matches: ctx.matches,
    objects: ctx.objects,
    semanticHints: ctx.matched.modelRanks,
    dopplerHints: ctx.dopplerHints,
  });
  applySceneIntentContract(ctx.intentContract, ctx);
  reconcileFeatures(ctx.features, ctx.lower);
  inferWorldDefaults(ctx);

  const negated = ctx.intentContract?.negatedTerms || [];
  if (negated.length) {
    ctx.objects = ctx.objects.filter((obj) => {
      const kind = String(obj.kind || '').toLowerCase();
      const phrase = String(obj.phrase || '').toLowerCase();
      const isNegated = negated.some(term => kind.includes(term) || phrase.includes(term));
      if (isNegated) {
        ctx.stageRecorder.record('object_negation', {
          rejectedKind: obj.kind,
          reason: `negated term matched: ${negated.join(', ')}`
        });
        return false;
      }
      return true;
    });
  }

  ctx.compositionFramePlan = buildCompositionFrames({
    intentText: ctx.text,
    intentState: ctx.intentState,
    objects: ctx.objects,
    features: ctx.features,
    graphReduction: ctx.matched.graphReduction,
  });
  applyCompositionFramePlan(ctx.compositionFramePlan, ctx);
  attachPrimitivePrograms(ctx.objects, ctx.intentContract);
  ctx.stageRecorder.record('object_resolution', {
    objectCount: ctx.objects.length,
    componentCount: ctx.components.size,
    notes: [
      `open:${ctx.openObjects.length}`,
      `primitivePrograms:${ctx.objects.filter((o) => o.primitiveProgram).length}`,
    ],
  });
  return ctx;
}

function stageRelationAndSpatialSolve(ctx) {
  resolveBiomeContradictions(ctx.biomeVotes);
  resolveTimeContradictions(ctx.timeVotes);
  const biome = topVote(ctx.biomeVotes, 'forest');
  const time = topVote(ctx.timeVotes, 'noon');
  const secondaryBiome = detectSecondaryBiome(ctx.text, biome);
  const color = detectColor(ctx.text);
  const density = detectDensity(ctx.text);
  const cameraIntent = detectCameraIntent(ctx.text);
  const compactedObjects = compactObjects(ctx.objects);
  const relationMatches = [...ctx.matches, ...objectRelationMatches(compactedObjects)];
  const relations = inferCompositionRelations([
    ...extractRelations(ctx.lower, relationMatches),
    ...contractRelations(ctx.intentContract),
    ...(ctx.dopplerHints?.relations || []),
    ...(ctx.compositionFramePlan?.relations || []),
  ], compactedObjects, ctx.lower);
  ctx.stageRecorder.record('relation_resolution', {
    objectCount: compactedObjects.length,
    relationCount: relations.length,
    componentCount: ctx.components.size,
    notes: relations.slice(0, 8).map((rel) => `${rel.from}:${rel.kind}:${rel.to}`),
  });
  const spatialPlan = layoutObjects(compactedObjects, relations, ctx.lower, {
    biome,
    features: ctx.features,
    cameraIntent,
    intentState: ctx.intentState,
  });
  ctx.stageRecorder.record('spatial_constraint_solve', {
    objectCount: spatialPlan.objects.length,
    relationCount: relations.length,
    notes: (spatialPlan.solved || []).slice(0, 8).map((item) => `${item.from}:${item.relation}:${item.to || 'scene'}`),
  });
  return { biome, time, secondaryBiome, color, density, cameraIntent, compactedObjects, relations, spatialPlan };
}

function stageConceptAndEventGraphs(ctx, spatial) {
  const plannedObjects = spatial.spatialPlan.objects;
  const semanticLayers = buildSemanticLayers({
    intentText: ctx.text,
    intentState: ctx.intentState,
    intentContract: ctx.intentContract,
    matches: ctx.matches,
    objects: plannedObjects,
    relations: spatial.relations,
    features: ctx.features,
    moods: [...ctx.moods],
    biome: spatial.biome,
    time: spatial.time,
    density: spatial.density,
    color: spatial.color,
    cameraIntent: spatial.cameraIntent,
    graphReduction: ctx.matched.graphReduction,
    modelRanks: ctx.matched.modelRanks,
  });
  applySemanticLayersToObjects(plannedObjects, semanticLayers);
  attachPrimitivePrograms(plannedObjects, ctx.intentContract);
  const eventGraph = buildEventGraph(ctx.text, plannedObjects, spatial.relations, ctx.features);
  ctx.stageRecorder.record('concept_graph', {
    objectCount: plannedObjects.length,
    relationCount: semanticLayers.conceptGraph?.edges?.length || 0,
    conceptCount: semanticLayers.conceptGraph?.nodes?.length || 0,
    notes: [
      `required:${semanticLayers.conceptGraph?.coverage?.requiredPartCount || 0}`,
      `grounded:${semanticLayers.conceptGraph?.coverage?.groundedRequiredPartCount || 0}`,
    ],
  });
  ctx.stageRecorder.record('event_graph', {
    objectCount: plannedObjects.length,
    relationCount: eventGraph.edges.length,
    eventCount: eventGraph.events.length,
    notes: eventGraph.events.map((event) => event.action),
  });
  return { semanticLayers, eventGraph };
}

function assembleWorldPlan(ctx, spatial, graphs) {
  const plannedObjects = spatial.spatialPlan.objects;
  const unresolvedTerms = extractUnresolvedTerms(ctx.text, ctx.matches, ctx.matched.graphReduction, plannedObjects);
  return {
    version: 1,
    intentText: ctx.text,
    time: spatial.time,
    biome: spatial.biome,
    secondaryBiome: spatial.secondaryBiome,
    features: ctx.features,
    moods: [...ctx.moods],
    density: spatial.density,
    color: spatial.color,
    cameraIntent: spatial.cameraIntent,
    components: [...ctx.components.values()].sort((a, b) => b.weight - a.weight),
    objects: plannedObjects,
    relations: spatial.relations,
    semanticLayers: graphs.semanticLayers,
    eventGraph: graphs.eventGraph,
    compositionFrames: ctx.compositionFramePlan?.frames || [],
    unresolvedTerms,
    intentState: ctx.intentState,
    intentContract: ctx.intentContract,
    evidence: {
      concepts: ctx.matches.map(conceptEvidence),
      graphReduction: ctx.matched.graphReduction,
      modelRanks: ctx.matched.modelRanks,
      dopplerHints: ctx.dopplerHints,
      openObjects: ctx.openObjects,
      spatialConstraints: spatial.spatialPlan.solved || [],
      eventGraph: graphs.eventGraph,
      intentState: ctx.intentState,
      intentContract: ctx.intentContract,
      compositionFrames: ctx.compositionFramePlan?.frames || [],
      biomeVotes: [...ctx.biomeVotes.entries()],
      timeVotes: [...ctx.timeVotes.entries()],
    },
    directives: {
      defaultOutdoorScatter: ctx.intentState.compositionDirectives?.defaultOutdoorScatter === false
        ? false
        : allowOutdoorScatter(spatial.biome, ctx.matches, ctx.lower),
      objectFocused: !!ctx.intentState.compositionDirectives?.objectFocused || ctx.objects.some((o) => o.tags?.includes('hero')) || /\b(single|one|solo|lonely)\b/.test(ctx.lower),
      layoutMode: ctx.intentState.compositionDirectives?.layoutMode || null,
      cameraMode: ctx.intentState.compositionDirectives?.cameraMode || null,
    },
  };
}

function stageFidelity(ctx, spatial, plan) {
  const coverageArgs = {
    intentText: ctx.text,
    matches: ctx.matches,
    graphReduction: ctx.matched.graphReduction,
    modelRanks: ctx.matched.modelRanks,
    intentState: ctx.intentState,
    components: plan.components,
    objects: plan.objects,
    relations: spatial.relations,
    features: ctx.features,
    compositionFrames: ctx.compositionFramePlan?.frames || [],
    intentContract: ctx.intentContract,
  };
  const coverage = buildIntentCoverage(coverageArgs);
  const shapeCache = updateIntentShapeCache({
    intentState: ctx.intentState,
    objects: plan.objects,
    components: plan.components,
    relations: spatial.relations,
    compositionFrames: ctx.compositionFramePlan?.frames || [],
    coverage,
  });
  const coverageWithCache = buildIntentCoverage({ ...coverageArgs, shapeCache });
  const intentFidelity = scoreIntentFidelity({ intentText: ctx.text, worldPlan: { ...plan, coverage: coverageWithCache, shapeCache } });
  ctx.stageRecorder.record('fidelity', {
    objectCount: plan.objects.length,
    relationCount: spatial.relations.length,
    componentCount: plan.components.length,
    notes: [
      `score:${intentFidelity.score}`,
      ...(intentFidelity.reasons || []).slice(0, 4),
    ],
  });
  plan.coverage = coverageWithCache;
  plan.shapeCache = shapeCache;
  plan.residualFallback = coverageWithCache.residualFallback;
  plan.intentFidelity = intentFidelity;
  plan.stageTrace = summarizeWorldPlanTrace(ctx.stageRecorder.list());
  plan.evidence.coverage = coverageWithCache;
  plan.evidence.shapeCache = shapeCache;
  plan.evidence.intentFidelity = intentFidelity;
  plan.evidence.stageTrace = plan.stageTrace;
  return plan;
}

function conceptEvidence(m) {
  return {
    id: m.concept.id,
    phrase: m.phrase,
    canonicalPhrase: m.canonicalPhrase || m.phrase,
    matchKind: m.matchKind || 'exact',
    similarity: m.similarity ?? 1,
    assembly: m.concept.assembly || null,
    conceptPath: m.concept.conceptPath || [],
    reductionId: m.reductionId || null,
    modelId: m.modelId || null,
    modelScore: m.modelScore || null,
    index: m.index,
  };
}

function normalizeExternalDopplerHints(hints) {
  if (!hints || hints.unavailable || hints.aborted) return null;
  return {
    biome: normalizeHintId(hints.biome),
    time: normalizeHintId(hints.time),
    features: Array.isArray(hints.features) ? hints.features.filter((f) => /^has[A-Z][A-Za-z0-9]*$/.test(f)) : [],
    components: Array.isArray(hints.components) ? hints.components.filter((c) => String(c).startsWith('scene/')) : [],
    moods: Array.isArray(hints.moods) ? hints.moods.map(normalizeHintId).filter(Boolean) : [],
    objects: Array.isArray(hints.objects) ? hints.objects.map(normalizeHintObject).filter(Boolean) : [],
    relations: Array.isArray(hints.relations) ? hints.relations.map(normalizeHintRelation).filter(Boolean) : [],
    graphDelta: hints.graphDelta || null,
    confidence: Number.isFinite(hints.confidence) ? hints.confidence : 0.68,
  };
}

function applyDopplerHints(hints, ctx) {
  if (!hints) return;
  if (hints.biome) addVote(ctx.biomeVotes, hints.biome, 2.1 * (hints.confidence || 0.68), 'doppler');
  if (hints.time) addVote(ctx.timeVotes, hints.time, 1.9 * (hints.confidence || 0.68), 'doppler');
  for (const mood of hints.moods || []) ctx.moods.add(mood);
  for (const feature of hints.features || []) ctx.features[feature] = true;
  for (const componentId of hints.components || []) {
    const existing = ctx.components.get(componentId);
    const next = { componentId, reason: 'doppler', weight: 2.2 * (hints.confidence || 0.68) };
    if (!existing || next.weight > existing.weight) ctx.components.set(componentId, next);
  }
  for (const object of hints.objects || []) {
    const existing = ctx.objects.find((row) => row.kind === object.kind);
    if (existing) {
      mergeDopplerObjectHint(existing, object);
      continue;
    }
    ctx.objects.push(object);
  }
  if ((hints.objects || []).length) {
    const existing = ctx.components.get('scene/world-objects');
    if (!existing || existing.weight < 3.8) {
      ctx.components.set('scene/world-objects', { componentId: 'scene/world-objects', reason: 'doppler:world_objects', weight: 3.8 });
    }
  }
}

function mergeDopplerObjectHint(existing, hint) {
  if (!existing || !hint) return;
  const existingOpen = String(existing.sourceConcept || '').startsWith('open_object');
  if (existingOpen || !existing.assembly || existing.assembly === 'prop') existing.assembly = hint.assembly || existing.assembly;
  existing.confidence = Math.max(existing.confidence || 0, hint.confidence || 0);
  existing.conceptPath = existing.conceptPath?.length ? existing.conceptPath : hint.conceptPath;
  existing.sourceConcept = [existing.sourceConcept, 'doppler'].filter(Boolean).join('+');
  existing.phrase = [existing.phrase, hint.phrase].filter(Boolean).join('+');
  existing.tags = [...new Set([...(existing.tags || []), 'doppler-object'])];
  existing.modifiers = [...new Set([...(existing.modifiers || []), ...(hint.modifiers || [])])];
  existing.color = existing.color || hint.color || null;
}

function normalizeHintObject(item, index) {
  if (!item || typeof item !== 'object') return null;
  const kind = normalizeHintId(item.kind);
  if (!kind) return null;
  const assembly = normalizeHintId(item.assembly) || 'prop';
  const phrase = String(item.phrase || item.label || kind).toLowerCase();
  return {
    id: `doppler:${kind}:${index}`,
    label: String(item.label || phrase).replace(/\b[a-z]/g, (m) => m.toUpperCase()),
    kind,
    assembly,
    conceptPath: ['doppler', assembly, kind],
    sourceConcept: `doppler:${assembly}`,
    phrase,
    count: Math.max(1, Math.min(12, Number(item.count) || 1)),
    color: item.color || null,
    modifiers: Array.isArray(item.modifiers) ? item.modifiers.map(normalizeHintId).filter(Boolean) : [],
    tags: ['doppler-object'],
    confidence: Math.max(0.45, Math.min(1, Number(item.confidence) || 0.68)),
    index: 0,
  };
}

function normalizeHintRelation(rel) {
  if (!rel || typeof rel !== 'object') return null;
  const kind = normalizeHintId(rel.kind);
  const from = normalizeHintId(rel.from);
  const to = normalizeHintId(rel.to);
  if (!kind || !from || !to || from === to) return null;
  return { kind, from, to, inferred: true, sourceFrame: 'doppler:intent' };
}

function normalizeHintId(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}


function matchConcepts(lower, opts = {}) {
  const out = [];
  const takenConcepts = new Set();
  const exactTokens = new Set();
  const intentTokens = tokenWindows(lower);
  const pushMatch = (match) => {
    out.push(match);
    takenConcepts.add(match.concept.id);
    for (const phrase of match.matchedPhrases || [match.phrase]) {
      for (const token of meaningfulTokens(phrase)) exactTokens.add(token);
    }
  };
  for (const c of CONCEPTS) {
    let best = null;
    const matchedPhrases = [];
    for (const phrase of c.phrases) {
      const index = findPhrase(lower, phrase);
      if (index < 0) continue;
      if (isAdjectiveUse(lower, phrase, index)) continue;
      matchedPhrases.push(phrase);
      const weight = phrase.split(/\s+/).length + phrase.length / 30;
      if (!best || weight > best.weight) best = { concept: c, phrase, index, weight };
    }
    if (best) {
      pushMatch({ ...best, matchedPhrases, matchKind: 'exact' });
    }
  }

  const graphReduction = reduceIntentGraph(lower, { concepts: CONCEPTS, semanticHints: opts.semanticHints || [] });
  for (const match of graphReduction.matches) {
    if (takenConcepts.has(match.concept.id)) {
      for (const phrase of match.matchedPhrases || [match.phrase]) {
        for (const token of meaningfulTokens(phrase)) exactTokens.add(token);
      }
      continue;
    }
    pushMatch(match);
  }

  for (const c of CONCEPTS) {
    if (takenConcepts.has(c.id)) continue;
    const fuzzy = bestFuzzyConceptMatch(c, intentTokens, exactTokens);
    if (fuzzy) {
      pushMatch(fuzzy);
    }
  }

  const modelRanks = opts.semanticHints?.length
    ? opts.semanticHints
    : rankSemanticConcepts(lower, { topK: 10, minScore: 0.62 });
  for (const rank of modelRanks) {
    if (takenConcepts.has(rank.conceptId)) continue;
    const conceptDef = CONCEPTS.find((c) => c.id === rank.conceptId);
    if (!conceptDef) continue;
    if (rank.score < (out.length ? 0.68 : 0.62)) continue;
    pushMatch({
      concept: conceptDef,
      phrase: rank.label || conceptDef.label,
      canonicalPhrase: conceptDef.label,
      index: 0,
      weight: 1.3 + rank.score,
      matchedPhrases: [rank.label || conceptDef.label, ...(conceptDef.phrases || []).slice(0, 2)],
      matchKind: 'model',
      similarity: rank.score,
      modelId: rank.modelId || null,
      modelScore: rank.score,
    });
  }

  out.sort((a, b) => a.index - b.index || b.weight - a.weight);
  return { matches: out, graphReduction, modelRanks };
}

function isAdjectiveUse(lower, phrase, index) {
  const normalized = String(phrase || '').toLowerCase().trim();
  if (!COLOR_WORDS.has(normalized)) return false;
  const after = lower.slice(index + normalized.length).match(/^\s+([a-z0-9][a-z0-9'-]*)/);
  if (!after) return false;
  const next = after[1].replace(/'s$/, '');
  return !IGNORE_NOUNS.has(next) && !COLOR_WORDS.has(next) && next.length >= 3;
}

function findPhrase(lower, phrase) {
  return lower.search(new RegExp(`\\b${escapeRe(phrase)}\\b`));
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

function tokenWindows(lower) {
  const tokens = [];
  const re = /[a-z0-9][a-z0-9'-]*/g;
  let m;
  while ((m = re.exec(lower))) {
    const token = m[0].replace(/'/g, '');
    if (token.length < 4 || IGNORE_NOUNS.has(token) || COLOR_WORDS.has(token) || NUMBER_WORDS.has(token)) continue;
    tokens.push({ token, index: m.index });
  }
  return tokens;
}

function bestFuzzyConceptMatch(conceptDef, intentTokens, exactTokens) {
  let best = null;
  for (const phrase of conceptDef.phrases) {
    const phraseTokens = meaningfulTokens(phrase).filter((t) => t.length >= 4);
    if (phraseTokens.length !== 1) continue;
    const target = phraseTokens[0];
    if (IGNORE_NOUNS.has(target)) continue;
    for (const source of intentTokens) {
      if (exactTokens.has(source.token)) continue;
      if (source.token === target) continue;
      const score = typoScore(source.token, target);
      if (score < 0.78) continue;
      const candidate = {
        concept: conceptDef,
        phrase: source.token,
        canonicalPhrase: phrase,
        index: source.index,
        weight: 0.75 + score + phrase.length / 80,
        matchedPhrases: [source.token, phrase],
        matchKind: 'fuzzy',
        similarity: Number(score.toFixed(3)),
      };
      if (!best || candidate.weight > best.weight) best = candidate;
    }
  }
  return best;
}

function typoScore(source, target) {
  if (Math.abs(source.length - target.length) > 2) return 0;
  const lev = levenshtein(source, target);
  const maxLen = Math.max(source.length, target.length);
  const editScore = 1 - lev / maxLen;
  const dice = bigramDice(source, target);
  const transposed = hasAdjacentTransposition(source, target) ? 0.94 : 0;
  return Math.max(editScore, dice, transposed);
}

function levenshtein(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function bigramDice(a, b) {
  const aa = bigramCounts(a);
  const bb = bigramCounts(b);
  let overlap = 0;
  for (const [gram, count] of aa) overlap += Math.min(count, bb.get(gram) || 0);
  const denom = Math.max(1, Math.max(0, a.length - 1) + Math.max(0, b.length - 1));
  return (2 * overlap) / denom;
}

function bigramCounts(s) {
  const map = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const gram = s.slice(i, i + 2);
    map.set(gram, (map.get(gram) || 0) + 1);
  }
  return map;
}

function hasAdjacentTransposition(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length - 1; i++) {
    const swapped = a.slice(0, i) + a[i + 1] + a[i] + a.slice(i + 2);
    if (swapped === b) return true;
  }
  return false;
}

function buildObject(match, lower) {
  const windowStart = Math.max(0, match.index - 40);
  const windowEnd = Math.min(lower.length, match.index + match.phrase.length + 50);
  const context = lower.slice(windowStart, windowEnd);
  const subkind = objectSubkind(match);
  return {
    id: match.concept.id,
    label: match.concept.label,
    kind: match.concept.objectType,
    subkind,
    specificKind: subkind || match.concept.objectType,
    assembly: match.concept.assembly || null,
    conceptPath: match.concept.conceptPath || [],
    sourceConcept: match.concept.id,
    phrase: match.phrase,
    count: inferCount(context),
    color: inferObjectColor(lower, match),
    modifiers: inferModifiers(context),
    tags: match.concept.tags || [],
    confidence: Math.min(1, 0.55 + match.weight / 8),
    index: match.index,
  };
}

function objectSubkind(match) {
  const head = meaningfulTokens(match?.phrase || '').at(-1);
  if (!head || head === match?.concept?.objectType) return null;
  return head;
}

function inferCount(context) {
  const digit = context.match(/\b([2-9])\b/);
  if (digit) return Number(digit[1]);
  for (const [word, n] of NUMBER_WORDS) {
    if (new RegExp(`\\b${word}\\b`).test(context)) return n;
  }
  return 1;
}

function inferLocalColor(context) {
  for (const word of COLOR_WORDS) {
    if (new RegExp(`\\b${word}\\b`).test(context)) return word;
  }
  return null;
}

function inferObjectColor(lower, match) {
  const phraseColor = inferLocalColor(match.phrase || '');
  if (phraseColor) return phraseColor;
  const before = lower.slice(Math.max(0, match.index - 30), match.index).trim().split(/\s+/).filter(Boolean);
  const stop = new Set(['and', 'or', 'with', 'beside', 'near', 'inside', 'outside', 'around', 'over', 'under', 'on', 'at', 'in', 'of', 'by']);
  const tail = [];
  for (let i = before.length - 1; i >= 0 && tail.length < 3; i--) {
    const token = before[i].replace(/[^a-z0-9-]/g, '');
    if (!token || stop.has(token)) break;
    tail.unshift(token);
  }
  for (const token of tail) if (COLOR_WORDS.has(token)) return token;
  return null;
}

function inferModifiers(context) {
  const mods = [];
  for (const word of [
    'broken', 'rusted', 'sunken', 'crashed', 'floating', 'giant', 'tiny',
    'glowing', 'wooden', 'glass', 'ancient', 'haunted', 'ruined', 'crumbling',
    'abandoned', 'fortified', 'stone', 'metal', 'industrial', 'overgrown',
    'burning', 'wet', 'snowy', 'golden', 'submerged', 'underwater',
  ]) {
    if (new RegExp(`\\b${word}\\b`).test(context)) mods.push(word);
  }
  return mods;
}

function compactObjects(objects) {
  const out = [];
  const seen = new Map();
  const hasSpecific = objects.some(o => o.kind !== 'object' && o.kind !== 'building' && o.kind !== 'structure' && o.kind !== 'prop');

  for (const obj of objects) {
    if (hasSpecific && (obj.kind === 'object' || obj.kind === 'building' || obj.kind === 'structure' || obj.kind === 'prop')) {
      continue;
    }
    const key = `${obj.kind}:${normalizedAssemblyKey(obj)}:${obj.color || ''}:${obj.modifiers.join(',')}`;
    if (seen.has(key)) {
      const existing = seen.get(key);
      existing.count = Math.max(existing.count, obj.count);
      existing.confidence = Math.max(existing.confidence, obj.confidence);
      existing.assembly = existing.assembly || obj.assembly || null;
      existing.conceptPath = existing.conceptPath?.length ? existing.conceptPath : obj.conceptPath;
      existing.sourceConcept = [existing.sourceConcept, obj.sourceConcept].filter(Boolean).join('+');
      existing.phrase = [existing.phrase, obj.phrase].filter(Boolean).join('+');
    } else {
      const clone = { ...obj, modifiers: [...obj.modifiers], tags: [...obj.tags] };
      seen.set(key, clone);
      out.push(clone);
    }
  }
  return out.slice(0, 18);
}

function normalizedAssemblyKey(obj) {
  if (obj.kind === 'castle' && (!obj.assembly || obj.assembly === 'fortified')) return 'fortified';
  return obj.assembly || '';
}

function layoutObjects(objects, relations, lower, ctx) {
  const out = objects.map((obj, index) => ({
    ...obj,
    modifiers: [...(obj.modifiers || [])],
    tags: [...(obj.tags || [])],
    layout: defaultObjectLayout(obj, index, lower, ctx),
  }));

  applySceneAnchors(out, lower, ctx);
  for (const rel of relations || []) applyRelationLayout(out, rel, lower);
  resolveLayoutCollisions(out);
  return solveSpatialConstraints(out, relations, ctx);
}

function defaultObjectLayout(obj, index, lower, ctx) {
  const role = objectRole(obj);
  const slot = defaultSlot(role, index, ctx);
  const reasons = [`role:${role}`];
  if (hasObjectMod(obj, 'floating')) reasons.push('modifier:floating');
  if (hasObjectMod(obj, 'sunken') || hasObjectMod(obj, 'submerged')) reasons.push('modifier:submerged');
  if (/\bridge|cliff|hill|hillside|mountain\b/.test(lower) && ['landmark', 'structure'].includes(role)) reasons.push('terrain:high-ground');
  return {
    position: slot,
    role,
    anchor: role,
    reasons,
  };
}

function objectRole(obj) {
  if (obj.tags?.includes('landmark')) return 'landmark';
  if (['terminal', 'urban_block', 'house', 'industrial', 'sacred', 'tower', 'monument'].includes(obj.assembly)) return 'structure';
  if (['bridge', 'stairs', 'wall', 'gate', 'water_ring'].includes(obj.assembly)) return 'terrain-prop';
  if (['lab', 'room_set', 'corridor'].includes(obj.assembly)) return 'room-shell';
  if (obj.assembly === 'furniture') return 'room-prop';
  if (['ship', 'vehicle'].includes(obj.assembly)) return 'vehicle';
  if (['tree', 'plant'].includes(obj.assembly)) return 'vegetation';
  if (obj.assembly === 'creature') return 'actor';
  if (obj.assembly === 'machine') return 'prop';
  if (['castle', 'station', 'airport', 'observatory', 'research_base', 'gas_station', 'city_blocks'].includes(obj.kind)) return 'landmark';
  if (['kitchen', 'library', 'lab', 'spaceship_corridor'].includes(obj.kind)) return 'room-shell';
  if (['table', 'chair', 'shelves', 'candles', 'machine', 'bed', 'window', 'toy'].includes(obj.kind)) return 'room-prop';
  if (['ship', 'vehicle', 'train', 'airplane', 'spacecraft', 'submarine'].includes(obj.kind)) return 'vehicle';
  if (['door', 'portal', 'gate', 'shrine_gate'].includes(obj.kind)) return 'threshold';
  if (['tree', 'flower', 'palm_tree', 'bamboo', 'garden', 'maze'].includes(obj.kind)) return 'vegetation';
  if (['robot', 'creature'].includes(obj.kind)) return 'actor';
  if (['island', 'rock_formation', 'moat', 'drawbridge'].includes(obj.kind)) return 'terrain-prop';
  if (obj.kind === 'fountain') return 'landmark';
  if (obj.kind === 'building') return 'structure';
  return obj.tags?.includes('structure') ? 'structure' : 'prop';
}

function defaultSlot(role, index, ctx) {
  const layoutMode = ctx?.intentState?.compositionDirectives?.layoutMode;
  const layoutSlot = slotForLayoutMode(layoutMode, role, index, ctx);
  if (layoutSlot) return layoutSlot;
  const slots = {
    landmark: [0, 0, -2],
    structure: [0, 0, -2],
    'room-shell': [0, 0, -1],
    'room-prop': [3.2, 0, 1.6],
    vehicle: [-3.8, 0, 2.4],
    threshold: [4.6, 0, 0.4],
    vegetation: [-5.2, 0, 2.8],
    actor: [-3.4, 0, 1.4],
    'terrain-prop': [0, 0, 3.2],
    prop: [3.8, 0, 2.8],
  };
  const base = slots[role] || slots.prop;
  const spread = [
    ((index % 3) - 1) * 2.2,
    0,
    Math.floor(index / 3) * 2.1,
  ];
  const y = role === 'landmark' && ctx?.biome === 'mountain' ? 0.8 : base[1];
  return [
    Number((base[0] + spread[0]).toFixed(2)),
    y,
    Number((base[2] + spread[2]).toFixed(2)),
  ];
}

function slotForLayoutMode(layoutMode, role, index, ctx) {
  if (!layoutMode) return null;
  const col = index % 4;
  const row = Math.floor(index / 4);
  if (layoutMode === 'corridor_axis') {
    const side = index % 2 === 0 ? -1 : 1;
    if (role === 'room-shell') return [0, 0, -2.2];
    if (role === 'landmark' || role === 'vehicle') return [0, role === 'landmark' && ctx?.biome === 'mountain' ? 0.8 : 0, -4 + row * 3.2];
    return [Number((side * (2.6 + row * 0.2)).toFixed(2)), 0, Number((-2 + row * 2.6).toFixed(2))];
  }
  if (layoutMode === 'street_axis') {
    if (role === 'landmark' || role === 'structure') return [0, 0, -3.4];
    return [Number((((index % 2) ? 4.2 : -4.2)).toFixed(2)), 0, Number((-2.4 + row * 2.8).toFixed(2))];
  }
  if (layoutMode === 'grid_room') {
    if (role === 'room-shell') return [0, 0, -1.2];
    if (role === 'landmark') return [0, 0, 0.4];
    return [
      Number((-3.6 + col * 2.4).toFixed(2)),
      0,
      Number((0.4 + row * 2.0).toFixed(2)),
    ];
  }
  if (layoutMode === 'gallery_wall') {
    if (role === 'room-shell') return [0, 0, -1.5];
    if (role === 'landmark' || role === 'prop') return [Number((-4 + col * 2.7).toFixed(2)), 0, -3.2];
    return [Number((-3 + col * 2).toFixed(2)), 0, Number((1.2 + row * 1.8).toFixed(2))];
  }
  if (layoutMode === 'stage_front') {
    if (role === 'room-shell' || role === 'landmark') return [0, 0, -3.2];
    return [Number((-4.5 + col * 3).toFixed(2)), 0, Number((1.8 + row * 1.7).toFixed(2))];
  }
  if (layoutMode === 'waterfront_edge') {
    if (role === 'vehicle') return [-2.6, 0, -0.8];
    if (role === 'landmark' || role === 'structure') return [2.8, 0, -2.4];
    return [Number((-3.2 + col * 2.2).toFixed(2)), 0, Number((1.6 + row * 1.8).toFixed(2))];
  }
  if (layoutMode === 'floating_vertical') {
    const y = role === 'threshold' ? 1.6 : 2.2 + (index % 3) * 0.6;
    return [Number((-3.2 + col * 2.2).toFixed(2)), Number(y.toFixed(2)), Number((-1.6 + row * 1.8).toFixed(2))];
  }
  if (layoutMode === 'landmark_high' && (role === 'landmark' || role === 'structure')) {
    return [0, ctx?.biome === 'snow' ? 0.7 : 1.0, -3.2];
  }
  if (layoutMode === 'object_focus' && (role === 'landmark' || role === 'threshold' || role === 'prop')) {
    return [0, role === 'threshold' ? 0 : 0.2, -1.4];
  }
  return null;
}

function applyRelationLayout(objects, rel, lower) {
  const from = objectForRelationTerm(objects, rel.from);
  const to = objectForRelationTerm(objects, rel.to);
  if (!from && !to) return;
  if (rel.kind === 'with') {
    placeWith(objects, from, to);
    return;
  }
  if (!from || !to) return;

  const toPos = to.layout?.position || [0, 0, 0];
  if (rel.kind === 'around') {
    const radius = relationRadius(from, to);
    const ring = ringPositions(toPos, radius, relationCopies(from));
    from.layout.position = [toPos[0], toPos[1], toPos[2]];
    from.layout.positions = shouldUseRingPositions(from) ? ring : [[toPos[0], toPos[1], toPos[2]]];
    from.layout.spread = 0;
    from.layout.anchor = `around:${to.kind}`;
  } else if (rel.kind === 'beside' || rel.kind === 'near') {
    from.layout.position = [toPos[0] - 3.4, toPos[1], toPos[2] + 0.8];
    from.layout.anchor = `${rel.kind}:${to.kind}`;
  } else if (rel.kind === 'in_front_of') {
    from.layout.position = [toPos[0], toPos[1], toPos[2] + 4.3];
    from.layout.anchor = `front:${to.kind}`;
  } else if (rel.kind === 'behind') {
    from.layout.position = [toPos[0], toPos[1], toPos[2] - 4.2];
    from.layout.anchor = `behind:${to.kind}`;
  } else if (rel.kind === 'above' || rel.kind === 'over') {
    const waterLift = /\bocean|sea|river|lake|water|canal|harbor\b/.test(String(rel.to)) ? 2.4 : 3.8;
    from.layout.position = [toPos[0], toPos[1] + waterLift, toPos[2]];
    from.layout.anchor = `${rel.kind}:${to.kind}`;
    if (!from.modifiers.includes('floating')) from.modifiers.push('floating');
  } else if (rel.kind === 'under' || rel.kind === 'below') {
    from.layout.position = [toPos[0], Math.max(0, toPos[1] - 0.2), toPos[2] + 2.8];
    from.layout.anchor = `${rel.kind}:${to.kind}`;
  } else if (rel.kind === 'inside') {
    from.layout.position = [toPos[0], toPos[1], toPos[2] + 1.4];
    from.layout.anchor = `inside:${to.kind}`;
  } else if (rel.kind === 'on') {
    const lift = /\bridge|cliff|ridge|hill|mountain|platform\b/.test(String(rel.to)) ? 1.15 : 0.25;
    from.layout.position = [toPos[0], toPos[1] + lift, toPos[2] - 0.4];
    from.layout.anchor = `on:${to.kind}`;
  }
  from.layout.reasons.push(`relation:${rel.kind}`);
}

function relationRadius(from, to) {
  if (from.kind === 'moat') return 6.2;
  if (from.kind === 'wall') return 5.3;
  if (from.kind === 'market') return to.kind === 'fountain' ? 4.2 : 5.0;
  if (from.kind === 'chair') return 3.2;
  return 3.6;
}

function relationCopies(obj) {
  if (obj.kind === 'market') return 4;
  if (obj.kind === 'wall') return 4;
  if (obj.kind === 'chair') return Math.max(4, Math.min(12, obj.count || 6));
  return Math.max(1, Math.min(8, obj.count || 1));
}

function shouldUseRingPositions(obj) {
  return ['market', 'wall', 'chair', 'toy', 'tree', 'flower'].includes(obj.kind);
}

function ringPositions(center, radius, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    out.push([
      Number((center[0] + Math.cos(a) * radius).toFixed(2)),
      center[1],
      Number((center[2] + Math.sin(a) * radius).toFixed(2)),
    ]);
  }
  return out;
}

function placeWith(objects, from, to) {
  if (from && to) {
    if (hasStrongRelationAnchor(to)) return;
    const fp = from.layout?.position || [0, 0, 0];
    to.layout.position = [fp[0] + 3.2, fp[1], fp[2] + 0.7];
    to.layout.anchor = `with:${from.kind}`;
    to.layout.reasons.push('relation:with');
    return;
  }
  const anchor = from || to;
  if (!anchor) return;
  const ap = anchor.layout?.position || [0, 0, 0];
  let ordinal = 1;
  for (const obj of objects) {
    if (obj === anchor || obj.layout?.anchor?.startsWith('with:')) continue;
    if (objectRole(obj) === 'room-prop' || objectRole(obj) === 'actor' || objectRole(obj) === 'vehicle') {
      obj.layout.position = [ap[0] + ordinal * 2.8, ap[1], ap[2] + (ordinal % 2 ? 1.4 : -1.4)];
      obj.layout.anchor = `with:${anchor.kind}`;
      obj.layout.reasons.push('relation:with');
      ordinal++;
    }
  }
}

function hasStrongRelationAnchor(obj) {
  const anchor = String(obj?.layout?.anchor || '');
  return /^(above|over|under|below|on|inside|front|behind|around|beside|near):/.test(anchor);
}

function applySceneAnchors(objects, lower, ctx) {
  for (const obj of objects) {
    const pos = obj.layout.position;
    if ((hasObjectMod(obj, 'sunken') || hasObjectMod(obj, 'submerged')) && ctx?.biome === 'underwater') {
      obj.layout.position = [pos[0], -0.15, pos[2]];
      obj.layout.anchor = 'seafloor';
      obj.layout.reasons.push('scene:seafloor');
    }
    if (hasObjectMod(obj, 'floating') && obj.kind !== 'door') {
      obj.layout.position = [pos[0], Math.max(pos[1], 2.4), pos[2]];
      obj.layout.reasons.push('scene:floating');
    }
    if (obj.kind === 'door' && /\bfloating\s+above\b/.test(lower)) {
      obj.layout.position = [pos[0], Math.max(pos[1], 1.4), pos[2]];
      obj.layout.anchor = 'floating-threshold';
      obj.layout.reasons.push('scene:floating-threshold');
    }
    if (['castle', 'observatory'].includes(obj.kind) && /\bridge|cliff|hill|mountain\b/.test(lower)) {
      obj.layout.position = [pos[0], Math.max(pos[1], ctx?.biome === 'snow' ? 0.7 : 1.0), pos[2] - 1.0];
      obj.layout.anchor = 'high-ground';
      obj.layout.reasons.push('scene:high-ground');
    }
    if (obj.kind === 'station') {
      obj.layout.position = [0, 0, -1.2];
      obj.layout.anchor = 'transport-axis';
      obj.layout.reasons.push('scene:transport-axis');
    }
  }
}

function resolveLayoutCollisions(objects) {
  for (let i = 0; i < objects.length; i++) {
    for (let j = 0; j < i; j++) {
      if (collisionProtected(objects[i]) || collisionProtected(objects[j])) continue;
      const a = objects[i].layout.position;
      const b = objects[j].layout.position;
      const dx = a[0] - b[0];
      const dz = a[2] - b[2];
      if (Math.hypot(dx, dz) >= 1.6 || Math.abs(a[1] - b[1]) > 1.2) continue;
      objects[i].layout.position = [
        Number((a[0] + 2.2 + (i % 2) * 1.2).toFixed(2)),
        a[1],
        Number((a[2] + 1.3).toFixed(2)),
      ];
      objects[i].layout.reasons.push('layout:collision-spread');
    }
  }
}

function collisionProtected(obj) {
  const anchor = String(obj.layout?.anchor || '');
  return anchor.startsWith('around:')
    || anchor.startsWith('front:')
    || anchor.startsWith('behind:')
    || anchor.startsWith('on:')
    || anchor.startsWith('inside:')
    || Array.isArray(obj.layout?.positions);
}

function objectRelationMatches(objects) {
  return (objects || [])
    .filter((obj) => Number.isFinite(obj.index) && obj.phrase && obj.sourceConcept?.startsWith('open_object'))
    .map((obj) => ({
      concept: {
        id: obj.kind,
        phrases: [obj.phrase, obj.label, obj.kind].filter(Boolean),
        objectType: obj.kind,
        assembly: obj.assembly || null,
      },
      phrase: obj.phrase,
      canonicalPhrase: obj.label || obj.phrase,
      index: obj.index,
      weight: obj.confidence || 0.7,
      matchedPhrases: [obj.phrase, obj.label, obj.kind, obj.assembly].filter(Boolean),
      matchKind: obj.sourceConcept?.startsWith('open_object') ? 'open_object' : 'object',
      similarity: obj.confidence || 0.7,
    }));
}

function objectForRelationTerm(objects, term) {
  const s = String(term || '').toLowerCase();
  if (!s) return null;
  let best = null;
  let bestScore = 0;
  for (const obj of objects) {
    const candidates = [
      [obj.id, 90],
      [obj.sourceConcept, 90],
      [obj.kind, 80],
      [obj.label, 70],
      [obj.assembly, 48],
      ...(obj.conceptPath || []).map((p) => [p, 38]),
      [obj.phrase, 18],
    ];
    for (const [raw, weight] of candidates) {
      if (!raw) continue;
      const label = String(raw).toLowerCase().replace(/_/g, ' ');
      if (!label) continue;
      let score = 0;
      if (s === label) score = weight + 30;
      else if (s.endsWith(`.${label}`) || s.endsWith(`:${label}`)) score = weight + 20;
      else if (s.includes(label)) score = weight + Math.min(12, label.length / 2);
      else if (label.includes(s.trim())) score = weight * 0.45;
      if (score > bestScore) {
        bestScore = score;
        best = obj;
      }
    }
  }
  return best;
}

function hasObjectMod(obj, mod) {
  return Array.isArray(obj.modifiers) && obj.modifiers.includes(mod);
}

function extractRelations(lower, matches) {
  const relations = [];
  const sorted = [...matches].sort((a, b) => a.index - b.index || b.weight - a.weight);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < Math.min(sorted.length, i + 2); j++) {
      const a = sorted[i];
      const b = sorted[j];
      const between = lower.slice(a.index + String(a.phrase || '').length, b.index);
      const kind = relationKindFromBetween(between);
      if (!kind) continue;
      relations.push({ kind, from: a.concept.id, to: b.concept.id });
    }
  }

  for (const [kind, re] of RELATION_WORDS) {
    const m = lower.match(re);
    if (!m) continue;
    if (String(m[1] || '').trim().length < 2 || String(m[2] || '').trim().length < 2) continue;
    const from = nearestConceptId(m[1], matches, 'from');
    const to = nearestConceptId(m[2], matches, 'to');
    if (from || to) relations.push({ kind, from: from || m[1].trim().slice(-40), to: to || m[2].trim().slice(0, 40) });
  }
  return dedupeRelations(relations).slice(0, 8);
}

function inferCompositionRelations(relations, objects, lower) {
  const out = [...relations];
  const has = (kind) => objects.some((obj) => obj.kind === kind);
  const add = (kind, from, to) => {
    if (!from || !to || !has(from) || !has(to)) return;
    out.push({ kind, from, to, inferred: true });
  };

  if (has('castle') && has('moat')) add('around', 'moat', 'castle');
  if (has('castle') && has('drawbridge')) add('in_front_of', 'drawbridge', 'castle');
  if (has('castle') && has('wall')) add('around', 'wall', 'castle');
  if (has('fountain') && has('market') && /\baround|surrounding|encircling|marketplace|plaza\b/.test(lower)) add('around', 'market', 'fountain');
  if (has('bed') && has('window') && /\b(?:bed|crib|mattress)\b.*\b(?:by|near|beside|under)\b.*\bwindow\b/.test(lower)) add('beside', 'bed', 'window');
  return dedupeRelations(out).slice(0, 12);
}

function relationKindFromBetween(text) {
  const t = String(text || '').toLowerCase();
  if (/\bin front of|before\b/.test(t)) return 'in_front_of';
  if (/\bbehind\b/.test(t)) return 'behind';
  if (/\baround|surrounding|encircling\b/.test(t)) return 'around';
  if (/\babove\b/.test(t)) return 'above';
  if (/\bover\b/.test(t)) return 'over';
  if (/\b(on|atop|upon)\b/.test(t)) return 'on';
  if (/\bunder\b/.test(t)) return 'under';
  if (/\bbelow\b/.test(t)) return 'below';
  if (/\binside|within\b/.test(t)) return 'inside';
  if (/\bbeside|next to|alongside|\bby\b/.test(t)) return 'beside';
  if (/\bnear|close to\b/.test(t)) return 'near';
  if (/\bwith\b/.test(t)) return 'with';
  return null;
}

function dedupeRelations(relations) {
  const out = [];
  const seen = new Set();
  for (const rel of relations) {
    if (rel.from && rel.to && rel.from === rel.to) continue;
    const key = `${rel.kind}:${rel.from}:${rel.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rel);
  }
  return out;
}

function nearestConceptId(fragment, matches, side = 'to') {
  const text = String(fragment || '').toLowerCase();
  let best = null;
  let bestScore = -Infinity;
  for (const m of matches) {
    const phrases = [m.phrase, ...(m.matchedPhrases || [])].filter(Boolean);
    for (const phrase of phrases) {
      const p = String(phrase || '').toLowerCase();
      const idx = text.indexOf(p);
      const reverseIdx = idx >= 0 ? text.length - idx : -1;
      const contains = idx >= 0 || p.includes(text.trim());
      if (!contains) continue;
      const directional = side === 'from' ? reverseIdx : (idx >= 0 ? 200 - idx : 0);
      const score = directional + p.length / 20 + (m.matchKind === 'exact' ? 2 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = m.concept.id;
      }
    }
  }
  return best;
}

function extractUnresolvedTerms(text, matches, graphReduction = null, objects = []) {
  const matched = new Set();
  for (const m of matches) {
    const phrases = m.matchedPhrases || [m.phrase];
    for (const phrase of phrases) {
      for (const tok of meaningfulTokens(phrase)) matched.add(tok);
    }
  }
  for (const obj of objects || []) {
    for (const tok of meaningfulTokens(`${obj.kind || ''} ${obj.label || ''} ${obj.phrase || ''} ${obj.assembly || ''}`)) {
      matched.add(tok);
    }
  }
  for (const tok of graphReduction?.coverage?.coveredTerms || []) matched.add(tok);
  const terms = [];
  for (const tok of meaningfulTokens(text)) {
    if (tok.length < 4 || matched.has(tok) || IGNORE_NOUNS.has(tok)) continue;
    if (isFuzzyAliasOfMatchedConcept(tok, matches)) continue;
    if (COLOR_WORDS.has(tok) || NUMBER_WORDS.has(tok)) continue;
    if (!terms.includes(tok)) terms.push(tok);
  }
  return terms.slice(0, 12);
}

function isFuzzyAliasOfMatchedConcept(token, matches) {
  for (const match of matches) {
    for (const phrase of match.concept.phrases || []) {
      const phraseTokens = meaningfulTokens(phrase).filter((t) => t.length >= 4);
      if (phraseTokens.length !== 1) continue;
      if (typoScore(token, phraseTokens[0]) >= 0.78) return true;
    }
  }
  return false;
}

function voteMap() { return new Map(); }

function addVote(map, key, weight, reason) {
  if (!key) return;
  const prev = map.get(key) || { score: 0, reasons: [] };
  prev.score += weight;
  prev.reasons.push(reason);
  map.set(key, prev);
}

function topVote(map, fallback) {
  let bestKey = fallback;
  let best = -Infinity;
  for (const [key, v] of map) {
    if (v.score > best) {
      best = v.score;
      bestKey = key;
    }
  }
  return bestKey;
}

function reconcileFeatures(features, lower) {
  if (features.hasTwoMoons) features.hasMoon = true;
  if (features.hasCrossing) features.hasRoad = true;
  if (features.hasSubway) features.hasNeon = true;
  if (features.hasUnderwater || features.hasCoral || features.hasFish || features.hasSubmarine) features.hasLake = false;
  if (features.hasBedroom) features.hasCabin = false;
  if (features.hasVoid && !/\bocean|sea|lake|river\b/.test(lower)) features.hasLake = false;
}

function inferWorldDefaults(ctx) {
  const { lower, features, moods, biomeVotes, timeVotes, components, objects } = ctx;
  if (objects.some((o) => ['urban_block', 'terminal', 'industrial', 'market'].includes(o.assembly))) {
    addVote(biomeVotes, 'city', 2.4, 'open_object:built');
  }
  if (objects.some((o) => ['stadium', 'arena', 'mall', 'courthouse'].includes(o.kind) || /\bstadium|arena|courthouse|mall\b/.test(o.phrase || ''))) {
    addVote(biomeVotes, 'city', 4.2, 'public_urban_structure');
  }
  if (objects.some((o) => ['room_set', 'lab', 'furniture'].includes(o.assembly)) && !/\boutside|street|road|city|forest|desert|mountain|coast|beach\b/.test(lower)) {
    addVote(biomeVotes, 'room', 2.2, 'open_object:interior');
  }
  if (objects.some((o) => ['ship', 'water_ring'].includes(o.assembly))) addVote(biomeVotes, 'coast', 1.8, 'open_object:water');
  if (/\brainy alley|alley|street|avenue|boulevard|airport|runway|london|berlin|paris|tokyo|new york|nyc|manhattan|downtown\b/.test(lower)) addVote(biomeVotes, 'city', 2.2, 'urban_phrase');
  if (/\brain|rainy|storm|stormy|thunderstorm|downpour|drizzle\b/.test(lower)) addVote(timeVotes, 'overcast', 1.8, 'weather_light');
  if (/\b(midnight|pitch black|witching hour)\b/.test(lower)) addVote(timeVotes, 'midnight', 2.4, 'midnight_context');
  else if (/\b(at night|night|moonlit|moonlight|tokyo|shibuya|cyberpunk|neon|subway|metropolis)\b/.test(lower)) addVote(timeVotes, 'night', 2.2, 'night_context');
  if (/\bsnow|snowy|snow-covered|frozen|icy|ice\b/.test(lower)) addVote(biomeVotes, 'snow', 8, 'snow_modifier');
  if (/\bcave|cavern|grotto|underground\b/.test(lower)) addVote(biomeVotes, 'cave', 2.6, 'cave_phrase');
  if (/\bdesert highway|gas station\b/.test(lower)) addVote(biomeVotes, 'desert', 2.2, 'roadside_phrase');
  if (/\bwhite ocean\b/.test(lower)) addVote(biomeVotes, 'coast', 2.5, 'white_ocean');
  if (/\bmoonlight|moonlit\b/.test(lower)) addVote(timeVotes, 'night', 2.2, 'moonlight');
  if (/\btorches|candle|candles\b/.test(lower)) features.hasFire = true;
  if (/\bneon|warning lights|blue warning\b/.test(lower)) features.hasNeon = true;
  if (/\bglass\b/.test(lower) && objects.some((o) => o.kind === 'hourglass')) moods.add('austere');
  if (/\bhaunted\b/.test(lower)) moods.add('eerie');
  if (/\bcozy\b/.test(lower)) moods.add('cozy');
  if (/\bmedieval\b/.test(lower)) moods.add('medieval');
  if (/\bancient|ziggurat\b/.test(lower)) moods.add('ancient');
  if (/\bmoon\b/.test(lower)) features.hasMoon = true;
  if (features.hasMoon) components.set('scene/celestial', { componentId: 'scene/celestial', reason: 'moon', weight: 2 });
  if (features.hasFire) components.set('scene/scatter-fire', { componentId: 'scene/scatter-fire', reason: 'fire', weight: 2 });
  if (features.hasNeon) components.set('scene/neon-pillars', { componentId: 'scene/neon-pillars', reason: 'neon', weight: 1.4 });
  if (objects.length) components.set('scene/world-objects', { componentId: 'scene/world-objects', reason: 'world_objects', weight: 4 });
}

function applyCompositionFramePlan(framePlan, ctx) {
  for (const [feature, enabled] of Object.entries(framePlan?.features || {})) {
    if (enabled) ctx.features[feature] = true;
  }
  for (const obj of framePlan?.objects || []) ctx.objects.push(obj);
  for (const boost of framePlan?.components || []) {
    const existing = ctx.components.get(boost.componentId);
    if (!existing || (boost.weight || 0) > existing.weight) ctx.components.set(boost.componentId, boost);
  }
  if ((framePlan?.objects || []).length) {
    const existing = ctx.components.get('scene/world-objects');
    if (!existing || existing.weight < 4.2) {
      ctx.components.set('scene/world-objects', { componentId: 'scene/world-objects', reason: 'composition_frame:world_objects', weight: 4.2 });
    }
  }
}

function applyIntentState(intentState, ctx) {
  const directives = intentState?.compositionDirectives || {};
  for (const boost of directives.biomeVotes || []) addVote(ctx.biomeVotes, boost.id, boost.weight || 1.2, boost.reason || 'intent_state');
  for (const boost of directives.timeVotes || []) addVote(ctx.timeVotes, boost.id, boost.weight || 1.2, boost.reason || 'intent_state');
  for (const mood of directives.moodBoosts || []) ctx.moods.add(mood);
  for (const [feature, enabled] of Object.entries(directives.featureBoosts || {})) {
    if (enabled) ctx.features[feature] = true;
  }
  for (const boost of directives.componentBoosts || []) {
    const existing = ctx.components.get(boost.id);
    const next = {
      componentId: boost.id,
      reason: boost.reason || `intent_state:${intentState.sceneFunction?.id || intentState.domain?.id || 'classifier'}`,
      weight: boost.weight || 1.2,
    };
    if (!existing || next.weight > existing.weight) ctx.components.set(boost.id, next);
  }
  if (directives.preferWorldObjects && (ctx.objects.length || intentState.objectSlots?.some((s) => s.materialize))) {
    const existing = ctx.components.get('scene/world-objects');
    if (!existing || existing.weight < 3.4) {
      ctx.components.set('scene/world-objects', { componentId: 'scene/world-objects', reason: 'intent_state:world_objects', weight: 3.4 });
    }
  }
  for (const obj of synthesizeObjectsFromIntentState(intentState, ctx.lower)) ctx.objects.push(obj);
}

function synthesizeObjectsFromIntentState(intentState, lower) {
  const out = [];
  const hasExplicitObject = new Set((intentState.objectSlots || []).filter((s) => !s.materialize).map((s) => s.kind));
  for (const slot of intentState.objectSlots || []) {
    if (!slot.materialize || hasExplicitObject.has(slot.kind)) continue;
    if ((slot.confidence || 0) < 0.7) continue;
    out.push({
      id: `intent_state:${slot.kind}`,
      label: labelForObjectKind(slot.kind),
      kind: slot.kind,
      assembly: slot.assembly || null,
      conceptPath: ['intent_state', intentState.sceneFunction?.id || intentState.domain?.id || 'scene'],
      sourceConcept: slot.source || 'intent_state',
      phrase: slot.source || 'intent_state',
      count: slot.count || 1,
      color: null,
      modifiers: inferModifiers(lower),
      tags: tagsForObjectSlot(slot),
      confidence: Math.max(0.7, slot.confidence || 0.7),
    });
  }
  return out;
}

function labelForObjectKind(kind) {
  return String(kind || 'object').replace(/_/g, ' ');
}

function tagsForObjectSlot(slot) {
  const tags = [];
  if (slot.role === 'landmark') tags.push('landmark');
  if (slot.role === 'vehicle') tags.push('vehicle');
  if (slot.role === 'room-shell' || slot.role === 'room-prop') tags.push('interior');
  if (slot.role === 'structure') tags.push('structure');
  return tags;
}

function allowOutdoorScatter(biome, matches, lower) {
  if (['city', 'cave', 'room', 'void', 'underwater', 'sky'].includes(biome)) return false;
  if (/\b(single|one|solo)\b/.test(lower) && matches.length <= 2) return false;
  if (/\bfloating\s+above\b/.test(lower) && matches.length <= 3) return false;
  if (/\bgiant\b/.test(lower) && matches.length <= 3) return false;
  return true;
}

const BIOME_CONTRADICTIONS = [
  ['desert', 'underwater'],
  ['desert', 'snow'],
  ['room', 'forest'],
  ['room', 'desert'],
  ['room', 'mountain'],
  ['void', 'city'],
  ['void', 'forest'],
  ['underwater', 'desert'],
  ['underwater', 'snow']
];

function resolveBiomeContradictions(votes) {
  for (const [b1, b2] of BIOME_CONTRADICTIONS) {
    if (votes.has(b1) && votes.has(b2)) {
      const v1 = votes.get(b1);
      const v2 = votes.get(b2);
      if (v1.score >= v2.score) {
        v2.score = 0;
        v2.reasons.push(`contradiction with ${b1}`);
      } else {
        v1.score = 0;
        v1.reasons.push(`contradiction with ${b2}`);
      }
    }
  }
}

const TIME_CONTRADICTIONS = [
  ['noon', 'midnight'],
  ['noon', 'night'],
  ['dawn', 'dusk'],
  ['dawn', 'midnight']
];

function resolveTimeContradictions(votes) {
  for (const [t1, t2] of TIME_CONTRADICTIONS) {
    if (votes.has(t1) && votes.has(t2)) {
      const v1 = votes.get(t1);
      const v2 = votes.get(t2);
      if (v1.score >= v2.score) {
        v2.score = 0;
        v2.reasons.push(`contradiction with ${t1}`);
      } else {
        v1.score = 0;
        v1.reasons.push(`contradiction with ${t2}`);
      }
    }
  }
}
