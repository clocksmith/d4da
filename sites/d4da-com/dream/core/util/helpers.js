export function isObj(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

export function toFinite(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function clamp01(v) {
  return Math.max(0, Math.min(1, toFinite(v, 0)));
}

export function cloneJSON(value) {
  return JSON.parse(JSON.stringify(value));
}
