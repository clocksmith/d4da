// Replace placeholder strings (e.g. "${ORIGIN}") in JSON-compatible objects.

export function materializePlaceholders(value, replacements) {
  const rep = (replacements && typeof replacements === "object") ? replacements : {};

  function walk(v) {
    if (typeof v === "string") {
      let out = v;
      for (const [k, r] of Object.entries(rep)) {
        out = out.replaceAll(String(k), String(r));
      }
      return out;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const o = {};
      for (const [k, vv] of Object.entries(v)) o[k] = walk(vv);
      return o;
    }
    return v;
  }

  return walk(value);
}

