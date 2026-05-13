import { meaningfulTokens } from './util.js';

const NGRAM_WEIGHT = 0.4;
const NGRAM_SIZES = [3, 4];
const MIN_TOKEN_LEN_FOR_NGRAMS = 3;

function addFeature(v, key, w) {
  v.set(key, (v.get(key) || 0) + w);
}

export function buildBagVector(text) {
  const tokens = meaningfulTokens(text);
  const v = new Map();
  for (const t of tokens) {
    addFeature(v, `w:${t}`, 1);
    if (t.length >= MIN_TOKEN_LEN_FOR_NGRAMS) {
      const padded = `^${t}$`;
      for (const n of NGRAM_SIZES) {
        if (padded.length < n) continue;
        for (let i = 0; i <= padded.length - n; i++) {
          addFeature(v, `g:${padded.slice(i, i + n)}`, NGRAM_WEIGHT);
        }
      }
    }
  }
  return v;
}

export function vectorScore(intentVec, candidateVec) {
  let dot = 0, normA = 0, normB = 0;
  for (const [k, w] of intentVec) {
    normA += w * w;
    if (candidateVec.has(k)) dot += w * candidateVec.get(k);
  }
  for (const [, w] of candidateVec) normB += w * w;
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function buildIdfMap(documents) {
  const df = new Map();
  for (const doc of documents) {
    const seen = new Set();
    const tokens = meaningfulTokens(doc);
    for (const t of tokens) {
      const k = `w:${t}`;
      if (seen.has(k)) continue;
      seen.add(k);
      df.set(k, (df.get(k) || 0) + 1);
    }
  }
  const idf = new Map();
  const N = documents.length || 1;
  for (const [k, c] of df) idf.set(k, Math.log((N + 1) / (c + 1)) + 1);
  return idf;
}

export function applyIdf(vector, idf) {
  if (!idf || !idf.size) return vector;
  const out = new Map();
  for (const [k, w] of vector) {
    const weight = idf.get(k);
    out.set(k, weight ? w * weight : w);
  }
  return out;
}

export function makeEmbedProvider(corpus = []) {
  const idf = corpus.length ? buildIdfMap(corpus) : null;
  return {
    encode(text) {
      const v = buildBagVector(text);
      return idf ? applyIdf(v, idf) : v;
    },
    score(a, b) { return vectorScore(a, b); },
  };
}
