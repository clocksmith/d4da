export function buildPlane(sizeX = 1, sizeZ = 1, segX = 1, segZ = 1) {
  const verts = [];
  const idx = [];
  const hx = sizeX / 2, hz = sizeZ / 2;
  for (let z = 0; z <= segZ; z++) {
    for (let x = 0; x <= segX; x++) {
      const px = -hx + (x / segX) * sizeX;
      const pz = -hz + (z / segZ) * sizeZ;
      verts.push(px, 0, pz, 0, 1, 0, x / segX, z / segZ);
    }
  }
  for (let z = 0; z < segZ; z++) {
    for (let x = 0; x < segX; x++) {
      const a = z * (segX + 1) + x;
      const b = a + segX + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}
