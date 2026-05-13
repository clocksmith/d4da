export function nowIso() { return new Date().toISOString(); }

export function clone(v) { return JSON.parse(JSON.stringify(v)); }

export function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

export function mergeDefaults(target, defaults) {
  if (!isObj(defaults)) return target;
  const out = isObj(target) ? { ...target } : {};
  for (const k of Object.keys(defaults)) {
    if (out[k] === undefined) out[k] = clone(defaults[k]);
    else if (isObj(out[k]) && isObj(defaults[k])) out[k] = mergeDefaults(out[k], defaults[k]);
  }
  return out;
}

export function stableStringify(value) {
  return JSON.stringify(value, (key, v) => {
    if (isObj(v)) {
      const sorted = {};
      for (const k of Object.keys(v).sort()) sorted[k] = v[k];
      return sorted;
    }
    return v;
  });
}

export async function sha256Hex(value) {
  const text = typeof value === 'string' ? value : stableStringify(value);
  const buf = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function mulberry32(seed) {
  let t = (seed >>> 0) || 1;
  return () => {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), 1 | x);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

const STOPWORDS = new Set(['the', 'a', 'an', 'and', 'or', 'with', 'of', 'in', 'on', 'at', 'to', 'for', 'is', 'are', 'be', 'by', 'as', 'this', 'that', 'has']);
export function meaningfulTokens(text) {
  return tokenize(text).filter((t) => !STOPWORDS.has(t));
}
