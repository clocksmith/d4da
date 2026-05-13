import { meaningfulTokens } from './util.js';
import { fnv1a32 } from './semantic-features.js';
import { TEACHER_GRAPH_REDUCTIONS } from './semantic-reduction-traces.js';

export const SEMANTIC_GRAPH_REDUCER_VERSION = 'grid.semantic.reducer.v2';

const CACHE_SCHEMA_VERSION = 'grid.semantic.subgraph-cache.v2';
const CACHE_PREFIX = `${CACHE_SCHEMA_VERSION}:`;
const MEMORY_CACHE = new Map();
const COLOR_WORDS = new Set(['red', 'green', 'blue', 'white', 'black', 'gold', 'golden', 'purple', 'lavender', 'cyan', 'pink', 'orange', 'silver', 'bronze', 'brass', 'copper']);
const COUNT_WORDS = new Set(['one', 'single', 'two', 'three', 'four', 'five', 'pair', 'dual', 'twin']);
const RELATION_WORDS = new Set(['above', 'over', 'under', 'inside', 'beside', 'near', 'with', 'through']);

export function reduceIntentGraph(text, opts = {}) {
  const concepts = opts.concepts || [];
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const lower = String(text || '').toLowerCase();
  const reductions = [];
  const matches = [];
  const coverageSpans = [];
  const cacheContext = buildCacheContext({
    concepts,
    semanticHints: opts.semanticHints || [],
    cacheContext: opts.cacheContext || null,
  });

  for (const trace of TEACHER_GRAPH_REDUCTIONS) {
    const evidence = selectTraceEvidence(trace, lower);
    if (!evidence.fired) continue;
    reductions.push({
      id: trace.id,
      label: trace.label,
      confidence: evidence.confidence,
      anchors: evidence.anchors.map(exportSpan),
      supports: evidence.supports.map(exportSpan),
      reductions: trace.reductions || [],
      targetConceptIds: trace.targetConceptIds || [],
    });
    coverageSpans.push(...evidence.anchors, ...evidence.supports);
    for (const conceptId of trace.targetConceptIds || []) {
      const concept = byId.get(conceptId);
      if (!concept) continue;
      const primary = evidence.anchors[0] || evidence.supports[0];
      matches.push({
        concept,
        phrase: primary?.text || trace.label,
        canonicalPhrase: trace.label,
        index: primary?.start ?? 0,
        weight: 2.7 + evidence.confidence,
        matchedPhrases: [...new Set([...evidence.anchors, ...evidence.supports].map((s) => s.text))],
        matchKind: 'reduction',
        similarity: Number(evidence.confidence.toFixed(3)),
        reductionId: trace.id,
      });
    }
  }

  const shapeSignature = buildShapeSignature(lower, reductions, opts.semanticHints || []);
  const shapeHash = hashShape(`${cacheContext.contextHash}|${shapeSignature}`);
  const cached = readSubgraph(shapeHash, cacheContext, shapeSignature);
  const subgraph = {
    shapeHash,
    shapeSignature,
    reductionIds: reductions.map((r) => r.id),
    conceptIds: [...new Set(matches.map((m) => m.concept.id))],
  };
  if (!cached) writeSubgraph(shapeHash, makeEnvelope(subgraph, cacheContext));

  return {
    matches,
    reductions,
    coverage: computeCoverage(lower, coverageSpans),
    shapeHash,
    shapeSignature,
    cacheContext,
    cacheHit: !!cached,
    cachedSubgraph: cached?.subgraph || null,
  };
}

export function getReductionCacheSnapshot() {
  return [...MEMORY_CACHE.entries()].map(([shapeHash, value]) => ({
    shapeHash,
    schemaVersion: value.schemaVersion,
    reducerVersion: value.reducerVersion,
    contextHash: value.context?.contextHash || null,
    shapeSignature: value.shapeSignature,
    subgraph: value.subgraph,
  }));
}

export function clearReductionCache() {
  MEMORY_CACHE.clear();
  if (typeof localStorage === 'undefined') return;
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(CACHE_PREFIX)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {}
}

function selectTraceEvidence(trace, lower) {
  const anchors = chooseSpans(findSpans(lower, trace.anchors || [], 'anchor'));
  const supports = chooseSpans(findSpans(lower, trace.supports || [], 'support'));
  let fired = anchors.length > 0;
  if (fired && trace.requireSupportFor?.length) {
    const requiresSupport = anchors.some((a) => trace.requireSupportFor.some((term) => a.text.includes(term)));
    if (requiresSupport) fired = supports.length > 0;
  }
  if (!fired) return { fired: false, anchors: [], supports: [], confidence: 0 };
  const anchorScore = Math.min(1, anchors.reduce((sum, s) => sum + s.weight, 0) / 3.5);
  const supportScore = Math.min(1, supports.reduce((sum, s) => sum + s.weight, 0) / 4.5);
  return {
    fired: true,
    anchors,
    supports,
    confidence: Math.min(1, 0.62 + anchorScore * 0.26 + supportScore * 0.18),
  };
}

function findSpans(lower, phrases, kind) {
  const spans = [];
  for (const phrase of phrases) {
    const re = new RegExp(`\\b${escapeRe(phrase)}\\b`, 'g');
    let m;
    while ((m = re.exec(lower))) {
      const tokenCount = meaningfulTokens(phrase).length || 1;
      spans.push({
        kind,
        text: m[0],
        start: m.index,
        end: m.index + m[0].length,
        weight: tokenCount + phrase.length / 18 + (kind === 'anchor' ? 0.8 : 0.3),
      });
    }
  }
  return spans.sort((a, b) => a.end - b.end || a.start - b.start);
}

function chooseSpans(spans) {
  if (!spans.length) return [];
  const p = spans.map((s, i) => {
    let j = i - 1;
    while (j >= 0 && spans[j].end > s.start) j--;
    return j;
  });
  const dp = new Array(spans.length).fill(0);
  for (let i = 0; i < spans.length; i++) {
    const take = spans[i].weight + (p[i] >= 0 ? dp[p[i]] : 0);
    const skip = i > 0 ? dp[i - 1] : 0;
    dp[i] = Math.max(take, skip);
  }
  const out = [];
  for (let i = spans.length - 1; i >= 0;) {
    const take = spans[i].weight + (p[i] >= 0 ? dp[p[i]] : 0);
    const skip = i > 0 ? dp[i - 1] : 0;
    if (take >= skip) {
      out.push(spans[i]);
      i = p[i];
    } else {
      i--;
    }
  }
  return out.reverse();
}

function buildShapeSignature(lower, reductions, semanticHints) {
  const slots = [];
  const conceptClasses = [];
  for (const token of meaningfulTokens(lower)) {
    if (COLOR_WORDS.has(token)) slots.push('COLOR');
    else if (COUNT_WORDS.has(token) || /^[0-9]+$/.test(token)) slots.push('COUNT');
    else if (RELATION_WORDS.has(token)) slots.push('REL');
    else conceptClasses.push(abstractToken(token));
  }
  const reductionPart = reductions.map((r) => r.id).sort().join('+') || 'no-reduction';
  const hintPart = (semanticHints || []).slice(0, 4).map((h) => h.conceptId).sort().join('+') || 'no-rank';
  const slotPart = [...new Set(slots)].sort().join('+') || 'no-slots';
  const conceptPart = conceptClasses.slice(0, 8).join('+') || 'no-terms';
  return `${reductionPart}|${hintPart}|${slotPart}|${conceptPart}`;
}

function computeCoverage(lower, spans) {
  const tokens = meaningfulTokens(lower);
  if (!tokens.length) return { ratio: 0, coveredTerms: [], totalTerms: 0 };
  const covered = new Set();
  for (const span of spans) {
    for (const token of meaningfulTokens(span.text)) covered.add(token);
  }
  return {
    ratio: Number((covered.size / tokens.length).toFixed(3)),
    coveredTerms: [...covered].sort(),
    uncoveredTerms: tokens.filter((t) => !covered.has(t)),
    totalTerms: tokens.length,
  };
}

function readSubgraph(shapeHash, cacheContext, shapeSignature) {
  if (MEMORY_CACHE.has(shapeHash)) {
    const value = MEMORY_CACHE.get(shapeHash);
    return isUsableEnvelope(value, cacheContext, shapeSignature) ? value : null;
  }
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + shapeHash);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!isUsableEnvelope(value, cacheContext, shapeSignature)) return null;
    MEMORY_CACHE.set(shapeHash, value);
    return value;
  } catch {
    return null;
  }
}

function writeSubgraph(shapeHash, value) {
  MEMORY_CACHE.set(shapeHash, value);
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CACHE_PREFIX + shapeHash, JSON.stringify(value));
  } catch {}
}

function hashShape(shapeSignature) {
  return `sgr_${fnv1a32(shapeSignature).toString(16).padStart(8, '0')}`;
}

function makeEnvelope(subgraph, context) {
  return {
    schemaVersion: CACHE_SCHEMA_VERSION,
    reducerVersion: SEMANTIC_GRAPH_REDUCER_VERSION,
    context,
    shapeHash: subgraph.shapeHash,
    shapeSignature: subgraph.shapeSignature,
    subgraph,
    createdAt: new Date().toISOString(),
  };
}

function isUsableEnvelope(value, cacheContext, shapeSignature) {
  return value?.schemaVersion === CACHE_SCHEMA_VERSION
    && value?.reducerVersion === SEMANTIC_GRAPH_REDUCER_VERSION
    && value?.context?.contextHash === cacheContext.contextHash
    && value?.shapeSignature === shapeSignature
    && value?.subgraph?.shapeHash === value.shapeHash;
}

function buildCacheContext({ concepts, semanticHints, cacheContext }) {
  const context = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    reducerVersion: SEMANTIC_GRAPH_REDUCER_VERSION,
    traceHash: hashStable(TEACHER_GRAPH_REDUCTIONS.map((t) => ({
      id: t.id,
      targetConceptIds: t.targetConceptIds || [],
      anchors: t.anchors || [],
      supports: t.supports || [],
      reductions: t.reductions || [],
    }))),
    conceptHash: hashStable((concepts || []).map((c) => ({
      id: c.id,
      phrases: c.phrases || [],
      componentId: c.componentId || null,
      objectType: c.objectType || null,
      assembly: c.assembly || null,
      biome: c.biome || null,
      biomeHint: c.biomeHint || null,
      features: c.features || [],
    }))),
    hintHash: hashStable((semanticHints || []).slice(0, 8).map((h) => ({
      conceptId: h.conceptId,
      modelId: h.modelId || null,
      scoreBucket: Math.round((Number(h.score) || 0) * 100),
    }))),
    modelIds: [...new Set((semanticHints || []).map((h) => h.modelId).filter(Boolean))].sort(),
    extra: cacheContext || null,
  };
  context.contextHash = hashStable(context);
  return context;
}

function hashStable(value) {
  return fnv1a32(stableStringify(value)).toString(16).padStart(8, '0');
}

function stableStringify(value) {
  if (value == null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function abstractToken(token) {
  if (/^[0-9]+$/.test(token)) return 'N';
  if (token.endsWith('ing')) return 'VING';
  if (token.endsWith('ed')) return 'VED';
  if (token.endsWith('s') && token.length > 4) return `${token.slice(0, 4)}*`;
  return token.length <= 5 ? token : `${token.slice(0, 3)}_${token.slice(-2)}`;
}

function exportSpan(span) {
  return { text: span.text, start: span.start, end: span.end, kind: span.kind };
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}
