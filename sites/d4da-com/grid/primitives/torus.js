export function buildTorus(majorRadius = 1, minorRadius = 0.3, radialSegments = 32, tubularSegments = 16) {
  const verts = [];
  const idx = [];

  for (let i = 0; i <= radialSegments; i++) {
    const u = i / radialSegments;
    const phi = u * Math.PI * 2;
    const cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
    for (let j = 0; j <= tubularSegments; j++) {
      const v = j / tubularSegments;
      const theta = v * Math.PI * 2;
      const cosTheta = Math.cos(theta), sinTheta = Math.sin(theta);
      const r = majorRadius + minorRadius * cosTheta;
      const x = r * cosPhi;
      const y = minorRadius * sinTheta;
      const z = r * sinPhi;
      const nx = cosPhi * cosTheta;
      const ny = sinTheta;
      const nz = sinPhi * cosTheta;
      verts.push(x, y, z, nx, ny, nz, u, v);
    }
  }

  const stride = tubularSegments + 1;
  for (let i = 0; i < radialSegments; i++) {
    for (let j = 0; j < tubularSegments; j++) {
      const a = i * stride + j;
      const b = a + stride;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }

  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}
