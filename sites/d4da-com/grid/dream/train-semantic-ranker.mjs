#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WORLD_CONCEPTS } from './intent-world.js';
import { buildSemanticFeatureVector, normalizeInPlace } from './semantic-features.js';
import { teacherReductionTrainingExamples } from './semantic-reduction-traces.js';

const OUT_PATH = fileURLToPath(new URL('./models/semantic-ranker-v0.js', import.meta.url));
const FEATURE_SPEC = { dim: 512, includeBigrams: true, includeCharNgrams: true, l2Normalize: true };
const MAX_WEIGHTS_PER_LABEL = 96;

const rows = buildTrainingRows();
const byConcept = new Map();
for (const row of rows) {
  if (!byConcept.has(row.conceptId)) byConcept.set(row.conceptId, []);
  byConcept.get(row.conceptId).push(row);
}

const labels = WORLD_CONCEPTS
  .filter((concept) => byConcept.has(concept.id))
  .map((concept) => ({
    id: concept.id,
    label: concept.label,
    objectType: concept.objectType || null,
    assembly: concept.assembly || null,
    componentId: concept.componentId || null,
    conceptPath: concept.conceptPath || [],
  }));

const weights = labels.map((label) => sparseCentroid(byConcept.get(label.id)));
const bias = labels.map(() => -0.08);

const model = {
  schemaVersion: 'grid.semantic-ranker.v0',
  modelId: 'grid-semantic-ranker-v0',
  featureSpec: FEATURE_SPEC,
  labels,
  weights,
  bias,
  thresholds: { concept: 0.42, strong: 0.62 },
  training: {
    rowCount: rows.length,
    labelCount: labels.length,
    maxWeightsPerLabel: MAX_WEIGHTS_PER_LABEL,
    sources: [...new Set(rows.map((r) => r.source))].sort(),
  },
};

writeFileSync(OUT_PATH, `export const SEMANTIC_RANKER_V0 = ${JSON.stringify(model, null, 2)};\n`);
console.log(`semantic ranker labels: ${labels.length}`);
console.log(`semantic ranker rows: ${rows.length}`);
console.log(`wrote ${OUT_PATH}`);

function buildTrainingRows() {
  const out = [];
  for (const concept of WORLD_CONCEPTS) {
    const phrases = new Set([concept.label, ...(concept.phrases || [])].filter(Boolean));
    if (concept.objectType) phrases.add(concept.objectType.replace(/_/g, ' '));
    if (concept.assembly) phrases.add(concept.assembly.replace(/_/g, ' '));
    if (concept.componentId) phrases.add(concept.componentId.replace(/^scene\//, '').replace(/-/g, ' '));
    if (concept.conceptPath?.length) phrases.add(concept.conceptPath.join(' '));
    for (const phrase of phrases) {
      add(out, concept.id, phrase, 'concept');
      add(out, concept.id, `scene with ${phrase}`, 'concept-template');
      add(out, concept.id, `${phrase} in the world`, 'concept-template');
    }
  }
  for (const row of teacherReductionTrainingExamples()) add(out, row.conceptId, row.text, row.source);
  return dedupeRows(out);
}

function add(out, conceptId, text, source) {
  if (!conceptId || !text) return;
  if (!WORLD_CONCEPTS.some((c) => c.id === conceptId)) return;
  out.push({ conceptId, text: String(text).toLowerCase(), source });
}

function dedupeRows(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = `${row.conceptId}\0${row.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

function sparseCentroid(rows) {
  const acc = new Float32Array(FEATURE_SPEC.dim);
  for (const row of rows || []) {
    const v = buildSemanticFeatureVector(row.text, FEATURE_SPEC);
    for (let i = 0; i < acc.length; i++) acc[i] += v[i];
  }
  if (rows?.length) for (let i = 0; i < acc.length; i++) acc[i] /= rows.length;
  normalizeInPlace(acc);

  const entries = [];
  for (let i = 0; i < acc.length; i++) {
    if (acc[i] !== 0) entries.push([i, acc[i]]);
  }
  entries.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const kept = entries.slice(0, MAX_WEIGHTS_PER_LABEL).sort((a, b) => a[0] - b[0]);
  return {
    indices: kept.map((e) => e[0]),
    values: kept.map((e) => Number(e[1].toFixed(5))),
  };
}
