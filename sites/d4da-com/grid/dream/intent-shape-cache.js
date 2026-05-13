import { fnv1a32 } from './semantic-features.js';
import { stableStringify } from './util.js';

export const INTENT_SHAPE_CACHE_VERSION = 'grid.intent-shape-cache.v1';

const CACHE_PREFIX = `${INTENT_SHAPE_CACHE_VERSION}:`;
const MEMORY_CACHE = new Map();

export function updateIntentShapeCache({ intentState, objects = [], components = [], relations = [], compositionFrames = [], coverage = null } = {}) {
  const shapeSignature = buildIntentShapeSignature({ intentState, objects, components, relations, compositionFrames });
  const shapeKey = `isc_${fnv1a32(shapeSignature).toString(16).padStart(8, '0')}`;
  const cached = readShape(shapeKey, shapeSignature);
  const skeleton = buildSkeleton({ intentState, objects, components, relations, compositionFrames, coverage });
  if (!cached) writeShape(shapeKey, shapeSignature, skeleton);
  return {
    version: 1,
    cacheVersion: INTENT_SHAPE_CACHE_VERSION,
    shapeKey,
    shapeSignature,
    cacheHit: !!cached,
    skeleton,
    cachedSkeleton: cached?.skeleton || null,
  };
}

export function clearIntentShapeCache() {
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

export function getIntentShapeCacheSnapshot() {
  return [...MEMORY_CACHE.entries()].map(([shapeKey, value]) => ({ shapeKey, ...value }));
}

function buildIntentShapeSignature({ intentState, objects, components, relations, compositionFrames }) {
  const slots = (intentState?.typedProgram?.slots || intentState?.objectSlots || [])
    .map((s) => `${s.role || 'slot'}:${s.kind || 'unknown'}:${s.assembly || 'none'}:${countBucket(s.count)}`)
    .sort();
  const objectKinds = [...new Set((objects || []).map((o) => `${o.kind}:${o.assembly || 'none'}:${countBucket(o.count)}`))].sort();
  const componentIds = [...new Set((components || []).map((c) => c.componentId).filter(Boolean))].sort();
  const relationKinds = [...new Set((relations || []).map((r) => r.kind).filter(Boolean))].sort();
  const frameIds = [...new Set((compositionFrames || []).map((f) => f.id).filter(Boolean))].sort();
  const frameSlots = [...new Set((compositionFrames || []).flatMap((f) => (f.slots || []).map((s) => `${f.id}:${s.role || 'slot'}:${s.kind}:${s.assembly || 'none'}`)))].sort();
  return stableStringify({
    domain: intentState?.domain?.id || null,
    desire: intentState?.sceneFunction?.id || null,
    spatialForm: intentState?.spatialForm?.id || null,
    renderTone: intentState?.renderTone?.id || null,
    layoutMode: intentState?.compositionDirectives?.layoutMode || null,
    slots,
    objectKinds,
    componentIds,
    relationKinds,
    frameIds,
    frameSlots,
  });
}

function buildSkeleton({ intentState, objects, components, relations, compositionFrames, coverage }) {
  return {
    domain: intentState?.domain?.id || null,
    desire: intentState?.sceneFunction?.id || null,
    spatialForm: intentState?.spatialForm?.id || null,
    renderTone: intentState?.renderTone?.id || null,
    layoutMode: intentState?.compositionDirectives?.layoutMode || null,
    typedSignature: intentState?.typedProgram?.signature || null,
    slots: (intentState?.typedProgram?.slots || intentState?.objectSlots || []).map((s) => ({
      slotId: s.slotId || null,
      kind: s.kind || null,
      assembly: s.assembly || null,
      role: s.role || null,
      count: s.count || 1,
      signature: s.signature || null,
    })),
    objectKinds: [...new Set((objects || []).map((o) => o.kind).filter(Boolean))],
    componentIds: [...new Set((components || []).map((c) => c.componentId).filter(Boolean))],
    relationKinds: [...new Set((relations || []).map((r) => r.kind).filter(Boolean))],
    frameIds: [...new Set((compositionFrames || []).map((f) => f.id).filter(Boolean))],
    frames: (compositionFrames || []).map((f) => ({
      id: f.id,
      slots: (f.slots || []).map((s) => ({ kind: s.kind, assembly: s.assembly || null, role: s.role || null, required: !!s.required })),
      edges: (f.edges || []).map((e) => ({ kind: e.kind, from: e.from, to: e.to, required: !!e.required })),
    })),
    deterministicRatio: coverage?.deterministicRatio ?? null,
  };
}

function readShape(shapeKey, shapeSignature) {
  if (MEMORY_CACHE.has(shapeKey)) {
    const value = MEMORY_CACHE.get(shapeKey);
    return value?.shapeSignature === shapeSignature ? value : null;
  }
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + shapeKey);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value?.shapeSignature !== shapeSignature) return null;
    MEMORY_CACHE.set(shapeKey, value);
    return value;
  } catch {
    return null;
  }
}

function writeShape(shapeKey, shapeSignature, skeleton) {
  const value = {
    cacheVersion: INTENT_SHAPE_CACHE_VERSION,
    shapeSignature,
    skeleton,
    createdAt: new Date().toISOString(),
  };
  MEMORY_CACHE.set(shapeKey, value);
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CACHE_PREFIX + shapeKey, JSON.stringify(value));
  } catch {}
}

function countBucket(count) {
  const n = Number(count) || 1;
  if (n <= 1) return 'one';
  if (n <= 3) return 'few';
  if (n <= 8) return 'group';
  return 'many';
}
