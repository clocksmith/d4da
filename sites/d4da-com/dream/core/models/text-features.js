function hash32FNV1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function safeDim(dim, fallback = 256) {
  const n = Number(dim);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(8, Math.min(4096, Math.floor(n)));
}

export function buildHashedTextFeatures(text, {
  dim = 256,
  includeBigrams = true,
  l2Normalize = true
} = {}) {
  const featureDim = safeDim(dim, 256);
  const vec = new Float64Array(featureDim);
  const tokens = tokenize(text);
  if (!tokens.length) return Array.from(vec);

  for (const token of tokens) {
    const idx = hash32FNV1a(`u:${token}`) % featureDim;
    vec[idx] += 1;
  }
  if (includeBigrams) {
    for (let i = 0; i + 1 < tokens.length; i++) {
      const idx = hash32FNV1a(`b:${tokens[i]}|${tokens[i + 1]}`) % featureDim;
      vec[idx] += 1;
    }
  }

  if (l2Normalize) {
    let normSq = 0;
    for (let i = 0; i < vec.length; i++) normSq += vec[i] * vec[i];
    const norm = Math.sqrt(normSq);
    if (norm > 0) {
      for (let i = 0; i < vec.length; i++) vec[i] /= norm;
    }
  }

  return Array.from(vec);
}

export function validateTextFeatureSpec(spec) {
  const s = (spec && typeof spec === "object") ? spec : {};
  return {
    kind: "hash_bow",
    dim: safeDim(s.dim, 256),
    includeBigrams: s.includeBigrams !== false,
    l2Normalize: s.l2Normalize !== false
  };
}
