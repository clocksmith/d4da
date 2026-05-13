export const DOPPLER_GRAPH_DELTA_VERSION = 'grid.doppler-graph-delta.v1';

const ALLOWED_DELTA_RELATIONS = new Set([
  'near',
  'beside',
  'with',
  'on',
  'above',
  'over',
  'under',
  'below',
  'inside',
  'around',
  'behind',
  'in_front_of',
  'chasing',
  'strikes',
  'waiting_at',
]);

export function normalizeDopplerGraphDelta(raw) {
  const delta = {
    schemaVersion: DOPPLER_GRAPH_DELTA_VERSION,
    objects: normalizeObjects(raw?.objects),
    relations: normalizeRelations(raw?.relations),
    features: normalizeFeatures(raw?.features),
    components: normalizeComponents(raw?.components),
    moods: normalizeStrings(raw?.moods, 8),
    confidence: clamp01(raw?.confidence ?? 0.68),
  };
  const validation = validateDopplerGraphDelta(delta);
  if (!validation.ok) {
    const error = new Error(`Rejected malformed Doppler graph delta: ${validation.errors.join('; ')}`);
    error.validation = validation;
    throw error;
  }
  return delta;
}

export function validateDopplerGraphDelta(delta) {
  const errors = [];
  if (!delta || typeof delta !== 'object') return { ok: false, errors: ['delta must be an object'] };
  if (delta.schemaVersion !== DOPPLER_GRAPH_DELTA_VERSION) errors.push(`schemaVersion must be ${DOPPLER_GRAPH_DELTA_VERSION}`);
  if (!Array.isArray(delta.objects)) errors.push('objects must be an array');
  if (!Array.isArray(delta.relations)) errors.push('relations must be an array');
  if (!Array.isArray(delta.features)) errors.push('features must be an array');
  if (!Array.isArray(delta.components)) errors.push('components must be an array');
  const objectKinds = new Set();
  for (const [index, obj] of (delta.objects || []).entries()) {
    if (!obj.kind) errors.push(`objects[${index}].kind missing`);
    if (!obj.assembly) errors.push(`objects[${index}].assembly missing`);
    objectKinds.add(obj.kind);
  }
  for (const [index, rel] of (delta.relations || []).entries()) {
    if (!ALLOWED_DELTA_RELATIONS.has(rel.kind)) errors.push(`relations[${index}].kind invalid: ${rel.kind}`);
    if (!rel.from || !rel.to) errors.push(`relations[${index}] must have from/to`);
    if (rel.from === rel.to) errors.push(`relations[${index}] from/to must differ`);
    if (rel.from && rel.to && objectKinds.size && !objectKinds.has(rel.from) && !objectKinds.has(rel.to)) {
      errors.push(`relations[${index}] does not reference emitted objects`);
    }
  }
  if (!Number.isFinite(delta.confidence) || delta.confidence < 0 || delta.confidence > 1) errors.push('confidence must be 0..1');
  return { ok: errors.length === 0, errors };
}

function normalizeObjects(objects) {
  if (!Array.isArray(objects)) return [];
  return objects
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      kind: normalizeId(item.kind || item.noun || item.name),
      assembly: normalizeId(item.assembly || 'prop') || 'prop',
      phrase: normalizePhrase(item.phrase || item.label || item.kind),
      label: normalizePhrase(item.label || item.phrase || item.kind),
      color: normalizeId(item.color) || null,
      modifiers: normalizeStrings(item.modifiers, 8),
      count: normalizeCount(item.count),
      confidence: clamp01(item.confidence ?? 0.7),
    }))
    .filter((item) => item.kind)
    .slice(0, 12);
}

function normalizeRelations(relations) {
  if (!Array.isArray(relations)) return [];
  return relations
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      kind: normalizeId(item.kind),
      from: normalizeId(item.from),
      to: normalizeId(item.to),
      inferred: true,
      sourceFrame: 'doppler:graph_delta',
    }))
    .filter((item) => item.kind && item.from && item.to)
    .slice(0, 12);
}

function normalizeFeatures(features) {
  if (!Array.isArray(features)) return [];
  return [...new Set(features.map((id) => String(id || '').trim()).filter((id) => /^has[A-Z][A-Za-z0-9]*$/.test(id)))].slice(0, 20);
}

function normalizeComponents(components) {
  if (!Array.isArray(components)) return [];
  return [...new Set(components.map((id) => String(id || '').trim()).filter((id) => id.startsWith('scene/')))].slice(0, 12);
}

function normalizeStrings(value, limit) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((v) => normalizePhrase(v)).filter(Boolean))].slice(0, limit);
}

function normalizeId(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function normalizePhrase(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

function normalizeCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(12, Math.floor(n)));
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}
