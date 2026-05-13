import { meaningfulTokens } from './util.js';

export const INTENT_COVERAGE_VERSION = 'grid.intent-coverage.v1';

const COLOR_WORDS = new Set([
  'red', 'crimson', 'pink', 'magenta', 'purple', 'violet', 'indigo', 'blue',
  'lavender', 'cyan', 'teal', 'green', 'emerald', 'yellow', 'golden', 'gold', 'amber',
  'orange', 'white', 'silver', 'black', 'bronze', 'brass', 'copper',
]);

const COUNT_WORDS = new Set([
  'one', 'single', 'solo', 'two', 'pair', 'dual', 'twin', 'three', 'four',
  'five', 'six', 'seven', 'eight', 'nine', 'rows',
]);

const RELATION_WORDS = new Set([
  'above', 'over', 'under', 'below', 'inside', 'beside', 'near', 'with',
  'on', 'atop', 'upon', 'through', 'around', 'between', 'outside',
]);

const TIME_WORDS = new Set([
  'midnight', 'night', 'moonlit', 'moonlight', 'starry', 'dusk', 'sunset',
  'twilight', 'evening', 'dawn', 'sunrise', 'morning', 'overcast', 'foggy',
  'mist', 'misty', 'rainy', 'stormy', 'downpour', 'drizzle',
]);

const LOW_SIGNAL_TERMS = new Set([
  'scene', 'world', 'view', 'shot', 'place', 'small', 'large', 'giant',
  'tiny', 'old', 'new', 'good', 'bad', 'very', 'really', 'actual',
  'while', 'then', 'when', 'where', 'after', 'during', 'full',
]);

const SOURCE_PRIORITY = {
  graph_reduction: 7,
  composition_frame: 6,
  concept_exact: 6,
  contract_parser: 6,
  concept_fuzzy: 5,
  classifier: 4,
  detector: 4,
  shape_cache: 3,
  model_ranker: 2,
  unresolved: 0,
};

const DETERMINISTIC_SOURCES = new Set([
  'graph_reduction',
  'composition_frame',
  'concept_exact',
  'contract_parser',
  'concept_fuzzy',
  'classifier',
  'detector',
  'shape_cache',
]);

export function buildIntentCoverage({
  intentText,
  matches = [],
  graphReduction = null,
  modelRanks = [],
  intentState = null,
  components = [],
  objects = [],
  relations = [],
  features = {},
  compositionFrames = [],
  shapeCache = null,
  intentContract = null,
} = {}) {
  const terms = coverageTerms(intentText);
  const ledger = new Map(terms.map((term) => [term, {
    term,
    source: 'unresolved',
    status: 'unresolved',
    channel: 'residual',
    confidence: 0,
    evidence: [],
  }]));

  for (const term of terms) {
    if (COLOR_WORDS.has(term)) mark(ledger, term, 'detector', 'color', 0.85, 'color-word');
    if (COUNT_WORDS.has(term) || /^[0-9]+$/.test(term)) mark(ledger, term, 'detector', 'count', 0.85, 'count-word');
    if (RELATION_WORDS.has(term)) mark(ledger, term, 'detector', 'relation', 0.84, 'relation-word');
    if (TIME_WORDS.has(term)) mark(ledger, term, 'detector', 'time', 0.86, 'time-word');
  }

  for (const match of matches || []) {
    const source = match.matchKind === 'reduction'
      ? 'graph_reduction'
      : match.matchKind === 'model'
        ? 'model_ranker'
        : match.matchKind === 'fuzzy'
          ? 'concept_fuzzy'
          : 'concept_exact';
    const channel = match.concept?.objectType ? 'object'
      : match.concept?.componentId ? 'component'
        : match.concept?.biome || match.concept?.biomeHint ? 'domain'
          : 'concept';
    const evidence = match.reductionId || match.modelId || match.concept?.id || match.phrase;
    for (const phrase of match.matchedPhrases || [match.phrase, match.canonicalPhrase]) {
      for (const term of coverageTerms(phrase)) {
        mark(ledger, term, source, channel, match.similarity ?? 1, evidence);
      }
    }
  }

  for (const term of graphReduction?.coverage?.coveredTerms || []) {
    mark(ledger, term, 'graph_reduction', 'graph', 0.9, 'coverage-span');
  }

  for (const result of classifierResults(intentState)) {
    for (const evidence of result.evidence || []) {
      const [, raw] = String(evidence).split(':');
      for (const term of coverageTerms(raw || evidence)) {
        mark(ledger, term, 'classifier', result.stage, result.confidence ?? 0.65, `${result.stage}:${result.id}`);
      }
    }
  }

  for (const obj of objects || []) {
    for (const term of coverageTerms(`${obj.kind} ${obj.label || ''} ${obj.phrase || ''}`)) {
      const source = obj.sourceConcept?.startsWith('intent_state')
        ? 'classifier'
        : obj.sourceConcept?.startsWith('composition_frame')
          ? 'composition_frame'
          : 'concept_exact';
      mark(ledger, term, source, 'object', obj.confidence ?? 0.7, obj.kind);
    }
    for (const term of impliedObjectTerms(obj.kind)) {
      mark(ledger, term, 'concept_exact', 'object', obj.confidence ?? 0.7, obj.kind);
    }
  }

  for (const frame of compositionFrames || []) {
    for (const term of coverageTerms(`${frame.id} ${frame.label || ''}`)) {
      mark(ledger, term, 'composition_frame', 'frame', frame.confidence ?? 0.78, frame.id);
    }
    for (const slot of frame.slots || []) {
      for (const term of coverageTerms(`${slot.kind} ${slot.assembly || ''} ${slot.role || ''}`)) {
        mark(ledger, term, 'composition_frame', 'frame-slot', frame.confidence ?? 0.78, `${frame.id}:${slot.kind}`);
      }
    }
    for (const edge of frame.edges || []) {
      mark(ledger, edge.kind, 'composition_frame', 'frame-edge', frame.confidence ?? 0.78, `${frame.id}:${edge.from}:${edge.to}`);
    }
  }

  if (intentContract) {
    for (const action of intentContract.actionFrames || []) {
      for (const term of coverageTerms(`${action.id} ${action.phrase || ''} ${action.subjectPhrase || ''} ${action.targetPhrase || ''}`)) {
        mark(ledger, term, 'contract_parser', 'action', action.confidence ?? 0.72, `action:${action.id}`);
      }
    }
    for (const style of intentContract.styles || []) {
      for (const term of coverageTerms(`${style.id} ${style.phrase || ''}`)) {
        mark(ledger, term, 'contract_parser', 'style', style.confidence ?? 0.72, `style:${style.id}`);
      }
    }
    for (const metaphor of intentContract.metaphors || []) {
      for (const term of coverageTerms(`${metaphor.id} ${metaphor.phrase || ''}`)) {
        mark(ledger, term, 'contract_parser', 'metaphor', metaphor.confidence ?? 0.68, `metaphor:${metaphor.id}`);
      }
    }
    for (const noun of intentContract.properNouns || []) {
      for (const term of coverageTerms(noun.phrase || '')) {
        mark(ledger, term, 'contract_parser', 'proper-noun', noun.confidence ?? 0.62, `proper:${noun.kind}`);
      }
    }
  }

  for (const [feature, enabled] of Object.entries(features || {})) {
    if (!enabled) continue;
    for (const term of featureTerms(feature)) mark(ledger, term, 'detector', 'feature', 0.78, feature);
  }

  for (const rel of relations || []) {
    mark(ledger, rel.kind, 'detector', 'relation', 0.82, `relation:${rel.kind}`);
  }

  for (const rank of modelRanks || []) {
    if ((rank.score || 0) < 0.62) continue;
    for (const term of coverageTerms(`${rank.conceptId || ''} ${rank.label || ''}`)) {
      mark(ledger, term, 'model_ranker', 'model', rank.score || 0.62, rank.modelId || rank.conceptId);
    }
  }

  if (shapeCache?.cacheHit) {
    for (const slot of shapeCache.skeleton?.slots || []) {
      for (const term of coverageTerms(`${slot.kind} ${slot.role} ${slot.assembly || ''}`)) {
        mark(ledger, term, 'shape_cache', 'shape', 0.7, shapeCache.shapeKey);
      }
    }
  }

  const rows = [...ledger.values()];
  const deterministic = rows.filter((r) => DETERMINISTIC_SOURCES.has(r.source));
  const learned = rows.filter((r) => r.source === 'model_ranker');
  const covered = rows.filter((r) => r.source !== 'unresolved');
  const residualTerms = rows.filter((r) => r.source === 'unresolved').map((r) => r.term);
  const total = rows.length || 1;

  return {
    version: 1,
    coverageVersion: INTENT_COVERAGE_VERSION,
    totalTerms: rows.length,
    coveredTerms: covered.map((r) => r.term),
    deterministicTerms: deterministic.map((r) => r.term),
    learnedTerms: learned.map((r) => r.term),
    residualTerms,
    deterministicRatio: ratio(deterministic.length, total),
    coveredRatio: ratio(covered.length, total),
    learnedRatio: ratio(learned.length, total),
    channels: {
      domain: intentState?.domain?.id || null,
      desire: intentState?.sceneFunction?.id || null,
      spatialForm: intentState?.spatialForm?.id || null,
      renderTone: intentState?.renderTone?.id || null,
      layoutMode: intentState?.compositionDirectives?.layoutMode || null,
      materialBiases: (intentState?.materialBiases || []).map((m) => m.id),
      contractShapeKey: intentContract?.shapeKey || null,
      contractActions: (intentContract?.actionFrames || []).map((a) => a.id),
      contractStyles: [
        ...(intentContract?.styles || []).map((s) => s.id),
        ...(intentContract?.metaphors || []).map((m) => m.id),
      ],
      objects: [...new Set((objects || []).map((o) => o.kind).filter(Boolean))],
      components: (components || []).map((c) => c.componentId).filter(Boolean),
    },
    bySource: sourceCounts(rows),
    termLedger: rows,
    residualFallback: buildResidualFallback(residualTerms, intentState, intentContract),
  };
}

export function coverageTerms(text) {
  return [...new Set(meaningfulTokens(text)
    .map((t) => t.replace(/_/g, '-').toLowerCase())
    .filter((t) => t.length >= 3 && !LOW_SIGNAL_TERMS.has(t)))];
}

function classifierResults(intentState) {
  if (!intentState) return [];
  const out = [];
  for (const stage of ['domain', 'sceneFunction', 'spatialForm', 'renderTone']) {
    if (intentState[stage]) out.push(intentState[stage]);
  }
  for (const material of intentState.materialBiases || []) out.push(material);
  return out;
}

function featureTerms(feature) {
  const special = {
    hasFire: ['fire', 'flame', 'torch', 'torches', 'lava', 'magma', 'ember'],
    hasCampfire: ['campfire', 'bonfire', 'firepit'],
    hasRoad: ['road', 'path', 'trail', 'tracks', 'railway'],
    hasLake: ['water', 'lake', 'river', 'ocean', 'sea'],
    hasMoon: ['moon', 'moonlit', 'moonlight'],
    hasStars: ['star', 'stars', 'starry'],
  };
  if (special[feature]) return special[feature];
  return String(feature || '')
    .replace(/^has/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

function impliedObjectTerms(kind) {
  const map = {
    ziggurat: ['stairs', 'steps', 'stepped'],
    castle: ['ramparts', 'battlements', 'fortress', 'citadel'],
    station: ['platform', 'terminal', 'tracks'],
    airport: ['airport', 'terminal', 'runway', 'airfield'],
    city_blocks: ['city', 'street', 'urban', 'downtown'],
    building: ['building', 'buildings'],
    vehicle: ['car', 'cars', 'truck', 'trucks', 'bus', 'buses', 'vehicle'],
    theater: ['stage', 'curtain', 'curtains', 'seats'],
    classroom: ['desks', 'chalkboard', 'board'],
    restaurant: ['counter', 'menu'],
    office: ['desks', 'monitors'],
    museum: ['paintings', 'plinths', 'art'],
    moat: ['moat', 'water', 'ditch'],
    drawbridge: ['drawbridge', 'bridge'],
    fountain: ['fountain', 'well', 'water'],
    bed: ['bed', 'bedroom'],
    window: ['window', 'moonlight', 'moonlit'],
    toy: ['toy', 'toys', 'playroom'],
  };
  return map[kind] || [];
}

function mark(ledger, term, source, channel, confidence, evidence) {
  const key = String(term || '').toLowerCase();
  if (!ledger.has(key)) return;
  const prev = ledger.get(key);
  if ((SOURCE_PRIORITY[source] || 0) < (SOURCE_PRIORITY[prev.source] || 0)) {
    prev.evidence.push(evidence);
    return;
  }
  ledger.set(key, {
    term: key,
    source,
    status: source === 'unresolved' ? 'unresolved' : 'covered',
    channel,
    confidence: Number(Math.max(prev.confidence || 0, confidence || 0).toFixed(3)),
    evidence: [...new Set([...(prev.evidence || []), evidence].filter(Boolean))].slice(0, 6),
  });
}

function sourceCounts(rows) {
  const counts = {};
  for (const row of rows) counts[row.source] = (counts[row.source] || 0) + 1;
  return counts;
}

function buildResidualFallback(residualTerms, intentState, intentContract = null) {
  const lowConfidenceStages = ['domain', 'sceneFunction', 'spatialForm', 'renderTone']
    .map((stage) => intentState?.[stage])
    .filter((r) => r && (r.confidence || 0) < 0.34)
    .map((r) => r.stage);
  const modelSlots = (intentContract?.modelSlots || []).map((slot) => ({
    kind: slot.kind,
    phrase: slot.phrase,
    target: slot.target,
    backend: slot.backend || 'webgpu_or_worker_model',
    confidence: slot.confidence ?? 0.5,
  }));
  const needed = residualTerms.length > 0 || lowConfidenceStages.length > 0 || modelSlots.length > 0;
  return {
    needed,
    status: needed ? 'ready' : 'not-needed',
    terms: residualTerms,
    modelSlots,
    lowConfidenceStages,
    target: needed ? 'residual_model_or_llm' : null,
    promptScope: needed ? 'residual-only' : null,
  };
}

function ratio(n, total) {
  return Number((n / Math.max(1, total)).toFixed(3));
}
