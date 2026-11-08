// Pure scale helpers shared by the SVG and WebGL2 renderers and by the Node tests.
// One scale module is the parity guarantee: both renderers ask it for coordinates.
export function linear(domain, range) {
  const [d0, d1] = domain; const [r0, r1] = range;
  const span = d1 - d0 || 1;
  const fn = v => r0 + ((v - d0) / span) * (r1 - r0);
  fn.invert = p => d0 + ((p - r0) / (r1 - r0 || 1)) * span;
  fn.domain = domain; fn.range = range; fn.type = 'linear';
  fn.ticks = (n = 5) => niceTicks(d0, d1, n);
  return fn;
}

export function log10(domain, range) {
  const lo = Math.max(domain[0], Number.MIN_VALUE); const hi = Math.max(domain[1], lo * 10);
  const inner = linear([Math.log10(lo), Math.log10(hi)], range);
  const fn = v => (v > 0 ? inner(Math.log10(v)) : range[0]);
  fn.invert = p => 10 ** inner.invert(p);
  fn.domain = [lo, hi]; fn.range = range; fn.type = 'log';
  fn.ticks = () => {
    const ticks = [];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) ticks.push(10 ** e);
    return ticks.filter(t => t >= lo / 1.0001 && t <= hi * 1.0001);
  };
  return fn;
}

export function band(categories, range, { padding = 0.1 } = {}) {
  const n = Math.max(categories.length, 1);
  const step = (range[1] - range[0]) / n;
  const width = step * (1 - padding);
  const index = new Map(categories.map((c, i) => [c, i]));
  const fn = c => (index.has(c) ? range[0] + index.get(c) * step + (step - width) / 2 : null);
  fn.bandwidth = width; fn.step = step; fn.domain = categories; fn.range = range; fn.type = 'band';
  fn.center = c => (fn(c) === null ? null : fn(c) + width / 2);
  return fn;
}

export function extent(values) {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) if (typeof v === 'number' && Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo === Infinity) return null;
  if (lo === hi) return [lo === 0 ? 0 : lo * 0.9, lo === 0 ? 1 : hi * 1.1];
  return [lo, hi];
}

export function niceTicks(lo, hi, count = 5) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / Math.max(count - 1, 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag;
  const start = Math.ceil(lo / step) * step;
  const ticks = [];
  for (let t = start; t <= hi + step * 1e-9 && ticks.length < 50; t += step) ticks.push(Number(t.toPrecision(12)));
  return ticks;
}

// Deterministic jitter so the same row lands in the same place on every render and
// on both renderers (hash of the id, not Math.random).
export function jitter(id, amplitude) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) { hash ^= id.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  const unit = ((hash >>> 0) % 10000) / 10000;
  return (unit - 0.5) * 2 * amplitude;
}

export function formatTick(value, type) {
  if (type === 'log') {
    if (value >= 1000) return `${value / 1000}k`;
    return value < 1 ? value.toPrecision(1) : String(value);
  }
  if (Math.abs(value) >= 1000) return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return Number.isInteger(value) ? String(value) : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
