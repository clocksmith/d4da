function lerp(a, b, t) { return a + (b - a) * t; }
function lerp3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

export function catmullRom(points, t, tension = 0.5) {
  const n = points.length;
  if (n < 2) return points[0]?.slice() ?? [0, 0, 0];
  const seg = Math.max(0, Math.min(n - 2, Math.floor(t * (n - 1))));
  const localT = t * (n - 1) - seg;
  const p0 = points[Math.max(0, seg - 1)];
  const p1 = points[seg];
  const p2 = points[seg + 1];
  const p3 = points[Math.min(n - 1, seg + 2)];

  const t2 = localT * localT;
  const t3 = t2 * localT;
  const k = (1 - tension) * 0.5;

  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const m1 = k * (p2[i] - p0[i]);
    const m2 = k * (p3[i] - p1[i]);
    out[i] = (2 * t3 - 3 * t2 + 1) * p1[i]
      + (t3 - 2 * t2 + localT) * m1
      + (-2 * t3 + 3 * t2) * p2[i]
      + (t3 - t2) * m2;
  }
  return out;
}

export function bezierCubic(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    out[i] = u * u * u * p0[i]
      + 3 * u * u * t * p1[i]
      + 3 * u * t * t * p2[i]
      + t * t * t * p3[i];
  }
  return out;
}

export function arcLength(curveFn, samples = 64) {
  let total = 0;
  let prev = curveFn(0);
  const lengths = [0];
  for (let i = 1; i <= samples; i++) {
    const cur = curveFn(i / samples);
    const dx = cur[0] - prev[0], dy = cur[1] - prev[1], dz = cur[2] - prev[2];
    total += Math.hypot(dx, dy, dz);
    lengths.push(total);
    prev = cur;
  }
  return { total, lengths };
}

export function tangentOf(curveFn, t, eps = 1e-3) {
  const a = curveFn(Math.max(0, t - eps));
  const b = curveFn(Math.min(1, t + eps));
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  return [dx / l, dy / l, dz / l];
}

export class CameraPath {
  constructor({ positions = [], targets = null, duration = 8, easing = (x) => x } = {}) {
    this.positions = positions;
    this.targets = targets || positions.map((p, i) => positions[Math.min(positions.length - 1, i + 1)]);
    this.duration = duration;
    this.easing = easing;
    this._elapsed = 0;
    this.playing = false;
  }
  start() { this._elapsed = 0; this.playing = true; }
  stop() { this.playing = false; }
  update(dt) {
    if (!this.playing) return null;
    this._elapsed += dt;
    const t = Math.min(1, this._elapsed / this.duration);
    const eased = this.easing(t);
    const position = catmullRom(this.positions, eased);
    const target = catmullRom(this.targets, eased);
    if (t >= 1) this.playing = false;
    return { position, target };
  }
}

export const Easing = {
  linear: (t) => t,
  inOutCubic: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  inOutQuad: (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
};
