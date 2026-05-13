// Deterministic JSON for hashing/receipts/goldens.
// - Objects: keys sorted lexicographically
// - Arrays: preserved order
// - No support for cycles
export function stableStringify(value) {
  return JSON.stringify(stableNormalize(value));
}

export function stableNormalize(value) {
  if (value === null) return null;
  const t = typeof value;
  if (t === "number" || t === "string" || t === "boolean") return value;
  if (Array.isArray(value)) return value.map(stableNormalize);
  if (t === "object") {
    const out = {};
    const keys = Object.keys(value).sort();
    for (const k of keys) out[k] = stableNormalize(value[k]);
    return out;
  }
  // undefined, bigint, symbol, function: not representable
  return null;
}

