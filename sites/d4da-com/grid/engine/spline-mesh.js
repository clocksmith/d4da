import { catmullRom } from './spline.js';

export function buildSplineRibbon({ points, width = 1, segments = 64, height = 0.05, heightFn = null }) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new Error('buildSplineRibbon requires at least 2 control points');
  }
  const verts = [];
  const idx = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = catmullRom(points, t);
    const aheadT = Math.min(1, t + 0.001);
    const ahead = catmullRom(points, aheadT);
    const dx = ahead[0] - center[0];
    const dz = ahead[2] - center[2];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    const nx = tz;
    const nz = -tx;
    const groundY = heightFn ? heightFn(center[0], center[2]) : (center[1] || 0);
    const y = groundY + height;
    const left = [center[0] + nx * width / 2, y, center[2] + nz * width / 2];
    const right = [center[0] - nx * width / 2, y, center[2] - nz * width / 2];
    verts.push(left[0], left[1], left[2], 0, 1, 0, 0, t);
    verts.push(right[0], right[1], right[2], 0, 1, 0, 1, t);
    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}
