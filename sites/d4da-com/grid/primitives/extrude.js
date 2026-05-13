export function buildExtrudedPolygon(points, height = 1) {
  if (!Array.isArray(points) || points.length < 3) {
    throw new Error('buildExtrudedPolygon requires at least 3 points');
  }
  const verts = [];
  const idx = [];
  const n = points.length;
  const halfH = height / 2;

  for (let i = 0; i < n; i++) {
    const [x, z] = points[i];
    verts.push(x, halfH, z, 0, 1, 0, x * 0.05 + 0.5, z * 0.05 + 0.5);
  }
  for (let i = 0; i < n; i++) {
    const [x, z] = points[i];
    verts.push(x, -halfH, z, 0, -1, 0, x * 0.05 + 0.5, z * 0.05 + 0.5);
  }

  const triangles = earClipTriangulation(points);
  for (const [a, b, c] of triangles) {
    idx.push(a, b, c);
  }
  for (const [a, b, c] of triangles) {
    idx.push(n + a, n + c, n + b);
  }

  const sideStart = verts.length / 8;
  for (let i = 0; i < n; i++) {
    const cur = points[i];
    const next = points[(i + 1) % n];
    const dx = next[0] - cur[0];
    const dz = next[1] - cur[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = dz / len;
    const nz = -dx / len;
    verts.push(cur[0],   halfH, cur[1],  nx, 0, nz, 0, 0);
    verts.push(next[0],  halfH, next[1], nx, 0, nz, 1, 0);
    verts.push(next[0], -halfH, next[1], nx, 0, nz, 1, 1);
    verts.push(cur[0],  -halfH, cur[1],  nx, 0, nz, 0, 1);
    const base = sideStart + i * 4;
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}

function earClipTriangulation(points) {
  const n = points.length;
  if (n < 3) return [];
  const indices = [];
  for (let i = 0; i < n; i++) indices.push(i);
  const triangles = [];
  let guard = 0;
  while (indices.length > 3 && guard++ < n * n) {
    let earFound = false;
    for (let i = 0; i < indices.length; i++) {
      const a = indices[(i - 1 + indices.length) % indices.length];
      const b = indices[i];
      const c = indices[(i + 1) % indices.length];
      const pa = points[a], pb = points[b], pc = points[c];
      if (cross2(pa, pb, pc) <= 0) continue;
      let bad = false;
      for (let j = 0; j < indices.length; j++) {
        const k = indices[j];
        if (k === a || k === b || k === c) continue;
        if (pointInTriangle(points[k], pa, pb, pc)) { bad = true; break; }
      }
      if (bad) continue;
      triangles.push([a, b, c]);
      indices.splice(i, 1);
      earFound = true;
      break;
    }
    if (!earFound) break;
  }
  if (indices.length === 3) triangles.push([indices[0], indices[1], indices[2]]);
  return triangles;
}

function cross2(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function pointInTriangle(p, a, b, c) {
  const d1 = cross2(p, a, b);
  const d2 = cross2(p, b, c);
  const d3 = cross2(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}
