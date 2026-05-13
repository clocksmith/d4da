export function buildTerrain(size = 100, segments = 64, heightFn = () => 0) {
  const stride = segments + 1;
  const half = size / 2;
  const positions = new Float32Array(stride * stride * 3);
  for (let z = 0; z <= segments; z++) {
    for (let x = 0; x <= segments; x++) {
      const px = -half + (x / segments) * size;
      const pz = -half + (z / segments) * size;
      const py = heightFn(px, pz);
      const i = (z * stride + x) * 3;
      positions[i] = px; positions[i + 1] = py; positions[i + 2] = pz;
    }
  }
  const getY = (x, z) => positions[(z * stride + x) * 3 + 1];
  const verts = new Float32Array(stride * stride * 8);
  const step = size / segments;
  for (let z = 0; z <= segments; z++) {
    for (let x = 0; x <= segments; x++) {
      const xL = Math.max(x - 1, 0), xR = Math.min(x + 1, segments);
      const zL = Math.max(z - 1, 0), zR = Math.min(z + 1, segments);
      const dyx = (getY(xR, z) - getY(xL, z)) / ((xR - xL) * step || 1);
      const dyz = (getY(x, zR) - getY(x, zL)) / ((zR - zL) * step || 1);
      let nx = -dyx, ny = 1, nz = -dyz;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const pi = (z * stride + x) * 3;
      const vi = (z * stride + x) * 8;
      verts[vi]     = positions[pi];
      verts[vi + 1] = positions[pi + 1];
      verts[vi + 2] = positions[pi + 2];
      verts[vi + 3] = nx;
      verts[vi + 4] = ny;
      verts[vi + 5] = nz;
      verts[vi + 6] = x / segments;
      verts[vi + 7] = z / segments;
    }
  }
  const idx = new Uint32Array(segments * segments * 6);
  let k = 0;
  for (let z = 0; z < segments; z++) {
    for (let x = 0; x < segments; x++) {
      const a = z * stride + x;
      const b = a + stride;
      idx[k++] = a; idx[k++] = b;     idx[k++] = a + 1;
      idx[k++] = b; idx[k++] = b + 1; idx[k++] = a + 1;
    }
  }
  return { vertices: verts, indices: idx };
}
