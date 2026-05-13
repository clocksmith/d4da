import { SEMANTIC_RANKER_V0 } from './models/semantic-ranker-v0.js';
import { buildSemanticFeatureVector, dotDense } from './semantic-features.js';

const CACHE = new WeakMap();

export function rankSemanticConcepts(text, opts = {}) {
  const model = opts.model || SEMANTIC_RANKER_V0;
  const topK = opts.topK ?? 8;
  const minScore = opts.minScore ?? model.thresholds?.concept ?? 0.42;
  const compiled = compileModel(model);
  if (!compiled.labels.length) return [];

  const features = buildSemanticFeatureVector(text, model.featureSpec);
  const rows = [];
  for (let labelIndex = 0; labelIndex < compiled.labels.length; labelIndex++) {
    const raw = dotDense(features, compiled.weights, labelIndex * compiled.dim, compiled.dim) + compiled.bias[labelIndex];
    const score = 1 / (1 + Math.exp(-raw * 3.2));
    if (score < minScore) continue;
    rows.push({
      conceptId: compiled.labels[labelIndex].id,
      label: compiled.labels[labelIndex].label,
      labelIndex,
      score: Number(score.toFixed(4)),
      rawScore: Number(raw.toFixed(4)),
      modelId: model.modelId,
    });
  }
  rows.sort((a, b) => b.score - a.score || a.conceptId.localeCompare(b.conceptId));
  return rows.slice(0, topK);
}

export function compileModel(model = SEMANTIC_RANKER_V0) {
  if (CACHE.has(model)) return CACHE.get(model);
  const dim = model.featureSpec?.dim || 512;
  const labels = model.labels || [];
  const weights = new Float32Array(labels.length * dim);
  const bias = new Float32Array(labels.length);
  for (let i = 0; i < labels.length; i++) {
    const row = model.weights?.[i] || [];
    if (Array.isArray(row)) {
      for (let j = 0; j < Math.min(dim, row.length); j++) weights[i * dim + j] = row[j];
    } else if (row.indices && row.values) {
      for (let j = 0; j < Math.min(row.indices.length, row.values.length); j++) {
        const col = row.indices[j];
        if (col >= 0 && col < dim) weights[i * dim + col] = row.values[j];
      }
    }
    bias[i] = model.bias?.[i] || 0;
  }
  const compiled = { dim, labels, weights, bias };
  CACHE.set(model, compiled);
  return compiled;
}

export { SEMANTIC_RANKER_V0 };
