const TOKEN_RE = /[a-z0-9][a-z0-9'-]*/g;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'with', 'of', 'in', 'on', 'at', 'to', 'for',
  'is', 'are', 'be', 'by', 'as', 'this', 'that', 'has', 'have', 'having',
]);

export function semanticTokens(text) {
  const out = [];
  const t = String(text || '').toLowerCase();
  let m;
  while ((m = TOKEN_RE.exec(t))) {
    const token = m[0].replace(/'/g, '');
    if (!token || STOPWORDS.has(token)) continue;
    out.push(token);
  }
  return out;
}

export function buildSemanticFeatureVector(text, spec = {}) {
  const dim = spec.dim || 512;
  const includeBigrams = spec.includeBigrams !== false;
  const includeCharNgrams = spec.includeCharNgrams !== false;
  const out = new Float32Array(dim);
  const tokens = semanticTokens(text);

  for (const token of tokens) {
    addFeature(out, `w:${token}`, 1.0);
    if (includeCharNgrams) addCharNgrams(out, token);
  }
  if (includeBigrams) {
    for (let i = 0; i < tokens.length - 1; i++) addFeature(out, `b:${tokens[i]}_${tokens[i + 1]}`, 1.35);
  }

  if (spec.l2Normalize !== false) normalizeInPlace(out);
  return out;
}

export function hashFeature(feature, dim) {
  const hash = fnv1a32(feature);
  return { index: hash % dim, sign: (hash & 0x80000000) ? -1 : 1 };
}

export function addFeature(out, feature, value = 1) {
  const { index, sign } = hashFeature(feature, out.length);
  out[index] += value * sign;
}

export function dotDense(a, b, offset = 0, length = a.length) {
  let sum = 0;
  for (let i = 0; i < length; i++) sum += a[i] * b[offset + i];
  return sum;
}

export function normalizeInPlace(v) {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm);
  if (!norm) return v;
  for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

export function fnv1a32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function addCharNgrams(out, token) {
  const padded = `^${token}$`;
  for (let n = 3; n <= 4; n++) {
    if (padded.length < n) continue;
    for (let i = 0; i <= padded.length - n; i++) addFeature(out, `c${n}:${padded.slice(i, i + n)}`, 0.45);
  }
}
