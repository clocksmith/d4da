/**
 * Intent Search — Free-Text to Dataset Mapping
 *
 * Tier 1: Hashed Bag-of-Words with FNV-1a (ported from Dream's text-features.js).
 * Maps natural language queries like "oil prices vs inflation" to DataSourceDef
 * objects by computing cosine similarity against pre-computed feed feature vectors.
 *
 * No model loading, no GPU, no dependencies. Instant.
 *
 * Architecture: Dream's pattern (FNV-1a → 256-dim BoW → cosine similarity → top-k),
 * adapted to D4DA's bootstrap feed catalog.
 */

// =============================================================================
// FNV-1a Hashing (from Dream core/models/text-features.js)
// =============================================================================

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function hash32FNV1a(str: string): number {
  let h = FNV_OFFSET;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

// =============================================================================
// Alias Map — synonyms, abbreviations, ticker symbols
// =============================================================================

const ALIASES: Record<string, string> = {
  // Crypto
  btc: 'bitcoin', eth: 'ethereum', sol: 'solana', ada: 'cardano', doge: 'dogecoin',
  // Finance
  equities: 'stocks', equity: 'stocks', sp500: 'sp 500', 'sp&p': 'sp 500',
  fx: 'forex', forex: 'exchange rate currency', rates: 'interest rate',
  fed: 'federal reserve', cpi: 'consumer price index inflation',
  wti: 'crude oil', brent: 'crude oil', gold: 'gold price',
  dxy: 'dollar index', usd: 'dollar', eur: 'euro', jpy: 'yen',
  // Tech
  ai: 'artificial intelligence', ml: 'machine learning',
  npm: 'npm downloads', github: 'github development commits',
  // Domains
  defi: 'decentralized finance tvl', tvl: 'total value locked',
  nft: 'non fungible token', quake: 'earthquake', quakes: 'earthquakes',
  temp: 'temperature', weather: 'temperature climate',
  wiki: 'wikipedia', pageviews: 'wikipedia views interest',
};

function expandAliases(tokens: string[]): string[] {
  const out: string[] = [];
  for (const t of tokens) {
    out.push(t);
    const alias = ALIASES[t];
    if (alias) {
      for (const a of alias.split(/\s+/)) {
        if (a && a !== t) out.push(a);
      }
    }
  }
  return out;
}

// =============================================================================
// Minimal Porter Stemmer (~1KB)
// =============================================================================

function stem(word: string): string {
  if (word.length < 4) return word;
  // Step 1: plurals + past tense
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
  if (word.endsWith('sses')) return word.slice(0, -2);
  if (word.endsWith('ness')) return word.slice(0, -4);
  if (word.endsWith('ment')) return word.slice(0, -4) || word;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('tion')) return word.slice(0, -4) + 't';
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('ly') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('er') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

// =============================================================================
// Tokenization
// =============================================================================

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .map(t => t.trim())
    .filter(Boolean);

  // Expand aliases, then stem
  const expanded = expandAliases(raw);
  return expanded.map(stem);
}

// =============================================================================
// Edit-Distance Typo Correction
// =============================================================================

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3; // early exit
  const m = a.length, n = b.length;
  // Optimized 2-row DP
  let prev = new Uint8Array(n + 1);
  let curr = new Uint8Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n]!;
}

/**
 * For each query token that has no exact match in the corpus vocabulary,
 * find the closest token within edit distance <= 2.
 */
function correctTypos(queryTokens: string[], vocabulary: Set<string>): string[] {
  return queryTokens.map(t => {
    if (t.length < 4) return t; // too short to correct reliably
    if (vocabulary.has(t)) return t;
    let best = t;
    let bestDist = 3; // threshold: only accept distance <= 2
    for (const v of vocabulary) {
      const d = editDistance(t, v);
      if (d < bestDist) { bestDist = d; best = v; }
      if (d === 1) break; // distance 1 is good enough
    }
    return best;
  });
}

// =============================================================================
// Hashed BoW Feature Vector
// =============================================================================

const DEFAULT_DIM = 256;

/**
 * Build a hashed bag-of-words feature vector.
 * Unigrams hashed with `u:` prefix, bigrams with `b:` prefix.
 * L2-normalized.
 */
export function buildFeatureVector(text: string, dim: number = DEFAULT_DIM): Float32Array {
  const vec = new Float32Array(dim);
  const tokens = tokenize(text);

  // Unigrams
  for (const token of tokens) {
    const idx = hash32FNV1a(`u:${token}`) % dim;
    vec[idx] += 1;
  }

  // Bigrams
  for (let i = 0; i + 1 < tokens.length; i++) {
    const idx = hash32FNV1a(`b:${tokens[i]}|${tokens[i + 1]}`) % dim;
    vec[idx] += 1;
  }

  // L2 normalize
  let normSq = 0;
  for (let i = 0; i < dim; i++) normSq += vec[i]! * vec[i]!;
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < dim; i++) vec[i] /= norm;
  }

  return vec;
}

// =============================================================================
// Cosine Similarity
// =============================================================================

function cosineSim(a: Float32Array, b: Float32Array): number {
  // Both vectors are L2-normalized, so dot product = cosine similarity.
  let dot = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) dot += a[i]! * b[i]!;
  return dot;
}

// =============================================================================
// Catalog Entry
// =============================================================================

export interface CatalogEntry {
  /** DataSourceDef id */
  id: string;
  /** Human-readable label */
  label: string;
  /** Provider key (fred, coinbase, etc.) */
  provider: string;
  /** Fetch params */
  params: Record<string, unknown>;
  /** Pre-computed feature vector */
  features: Float32Array;
  /** Lexical tokens for hybrid matching */
  tokens: Set<string>;
}

export interface SearchResult {
  entry: CatalogEntry;
  score: number;
  /** Breakdown: embedding (BoW cosine) + lexical (token overlap) */
  embedScore: number;
  lexicalScore: number;
}

// =============================================================================
// Intent Search Index
// =============================================================================

const EMBED_WEIGHT = 0.7;
const LEXICAL_WEIGHT = 0.3;

export class IntentSearchIndex {
  private entries: CatalogEntry[] = [];
  private dim: number;
  /** Corpus vocabulary — union of all feed tokens, for typo correction. */
  private vocabulary: Set<string> = new Set();

  constructor(dim: number = DEFAULT_DIM) {
    this.dim = dim;
  }

  /**
   * Add a data source to the index.
   * Call once per bootstrap feed at startup.
   */
  addEntry(
    id: string,
    label: string,
    provider: string,
    params: Record<string, unknown>,
    description: string,
    tags: string[] = [],
  ): void {
    // Build rich text for feature extraction: combine label + description + tags
    const fullText = `${label} ${description} ${tags.join(' ')}`;
    const features = buildFeatureVector(fullText, this.dim);
    const tokens = new Set(tokenize(fullText));

    // Add to corpus vocabulary
    for (const t of tokens) this.vocabulary.add(t);

    this.entries.push({ id, label, provider, params, features, tokens });
  }

  /**
   * Search for datasets matching a free-text query.
   * Returns top-k results ranked by hybrid similarity (BoW cosine + lexical overlap).
   */
  search(query: string, k: number = 5): SearchResult[] {
    if (this.entries.length === 0 || !query.trim()) return [];

    // Tokenize → alias expand → stem → typo correct, then rebuild features
    const rawTokens = tokenize(query);
    const corrected = correctTypos(rawTokens, this.vocabulary);
    const correctedQuery = corrected.join(' ');
    const queryFeatures = buildFeatureVector(correctedQuery, this.dim);
    const queryTokens = new Set(corrected);

    const scored: SearchResult[] = [];

    for (const entry of this.entries) {
      const embedScore = cosineSim(queryFeatures, entry.features);
      const lexicalScore = lexicalOverlap(queryTokens, entry.tokens);
      const score = EMBED_WEIGHT * embedScore + LEXICAL_WEIGHT * lexicalScore;

      scored.push({ entry, score, embedScore, lexicalScore });
    }

    // Sort descending by score, break ties alphabetically
    scored.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));

    return scored.slice(0, k);
  }

  /**
   * Find datasets for a correlation query (expects 2+ datasets).
   * Parses "X vs Y" patterns and searches for each part.
   */
  searchCorrelation(query: string, topPerSide: number = 3): SearchResult[] {
    // Strip trailing/leading separator words ("oil vs" → "oil", "vs inflation" → "inflation")
    const cleaned = query.replace(/^(?:vs\.?|versus|and|compared\s+to|against)\s+/i, '')
                         .replace(/\s+(?:vs\.?|versus|and|compared\s+to|against)$/i, '');

    // Split on "vs", "versus", "and", "compared to", "against"
    const parts = cleaned.split(/\s+(?:vs\.?|versus|and|compared\s+to|against)\s+/i);

    if (parts.length >= 2) {
      // Search each side independently, deduplicate
      const seen = new Set<string>();
      const results: SearchResult[] = [];

      for (const part of parts) {
        const partResults = this.search(part.trim(), topPerSide);
        for (const r of partResults) {
          if (!seen.has(r.entry.id)) {
            seen.add(r.entry.id);
            results.push(r);
          }
        }
      }

      return results;
    }

    // Fallback: single search
    return this.search(cleaned, topPerSide * 2);
  }

  /** Number of indexed entries. */
  get size(): number {
    return this.entries.length;
  }
}

// =============================================================================
// Lexical Overlap (from Dream's select-priors.js)
// =============================================================================

function lexicalOverlap(queryTokens: Set<string>, candidateTokens: Set<string>): number {
  if (queryTokens.size === 0 || candidateTokens.size === 0) return 0;

  let overlap = 0;
  for (const t of queryTokens) {
    if (candidateTokens.has(t)) overlap++;
  }

  if (overlap <= 0) return 0;
  // Normalize by geometric mean of set sizes (Jaccard-like)
  return overlap / Math.sqrt(queryTokens.size * candidateTokens.size);
}

// =============================================================================
// Convenience: Build index from bootstrap feeds
// =============================================================================

import type { FeedMetadata } from '../catalog/types';

/**
 * Build an IntentSearchIndex from bootstrap feeds.
 * Uses the same ID generation as controller.ts buildDataSources().
 */
export function buildSearchIndex(feeds: FeedMetadata[]): IntentSearchIndex {
  const index = new IntentSearchIndex();

  for (const feed of feeds) {
    const provider = feed.source.provider?.toLowerCase() ?? 'unknown';
    const meta = (feed.source.metadata ?? {}) as Record<string, unknown>;
    const id = feed.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 30);

    // Extract provider-specific params (mirrors controller.ts buildDataSources)
    let params: Record<string, unknown> = {};
    if (provider.includes('fred') || provider.includes('federal reserve economic data')) {
      const urlMatch = feed.source.url?.match(/\/series\/([A-Z0-9]+)/);
      params = { seriesId: (meta.seriesId as string) ?? urlMatch?.[1] ?? 'DFF' };
    } else if (provider.includes('coinbase')) {
      const urlMatch = feed.source.url?.match(/\/products\/([^/]+)\/candles/i);
      params = { productId: meta.productId ?? urlMatch?.[1] ?? 'BTC-USD', days: meta.days ?? 365 };
    } else if (provider.includes('npm')) {
      params = { packageName: meta.packageName };
    } else if (provider.includes('wikipedia') || provider.includes('wikimedia')) {
      params = { article: meta.article ?? 'Bitcoin', days: meta.days ?? 90 };
    } else if (provider.includes('github')) {
      params = { repoPath: meta.repoPath ?? 'bitcoin/bitcoin' };
    }

    // Normalize provider key
    let providerKey = 'unknown';
    if (provider.includes('fred') || provider.includes('federal reserve economic data')) providerKey = 'fred';
    else if (provider.includes('coinbase')) providerKey = 'coinbase';
    else if (provider.includes('coingecko')) providerKey = 'coingecko';
    else if (provider.includes('npm')) providerKey = 'npm';
    else if (provider.includes('wikipedia') || provider.includes('wikimedia')) providerKey = 'wikipedia';
    else if (provider.includes('github')) providerKey = 'github';
    else if (provider === 'noaa ncei' || provider.includes('noaa')) providerKey = 'noaa';
    else if (provider.includes('open-meteo') || provider.includes('openmeteo')) providerKey = 'openmeteo';
    else if (provider.includes('alternative.me')) providerKey = 'feargreed';
    else if (provider.includes('defi llama') || provider.includes('defillama')) providerKey = 'defillama';
    else if (provider.includes('frankfurter') || provider.includes('ecb')) providerKey = 'frankfurter';
    else if (provider.includes('usgs')) providerKey = 'usgs';
    else if (provider === 'cdc') providerKey = 'cdc';
    else if (provider.includes('epa') || provider.includes('airnow')) providerKey = 'epa';
    else if (provider.includes('bls')) providerKey = 'bls';
    else if (provider.includes('world bank')) providerKey = 'worldbank';
    else if (provider.includes('manifold')) providerKey = 'manifold';
    else if (provider.includes('polymarket')) providerKey = 'polymarket';

    index.addEntry(
      id,
      feed.name,
      providerKey,
      params,
      feed.description,
      feed.tags ?? [],
    );
  }

  return index;
}
