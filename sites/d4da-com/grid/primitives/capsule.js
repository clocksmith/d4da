export function buildCapsule(radius = 0.5, length = 1, radialSegments = 24, capSegments = 12) {
  const verts = [];
  const idx = [];
  const halfL = length / 2;
  const ringStride = radialSegments + 1;

  let totalRings = 0;

  for (let lat = 0; lat <= capSegments; lat++) {
    const theta = (Math.PI / 2) * (1 - lat / capSegments);
    const sinT = Math.sin(theta), cosT = Math.cos(theta);
    const py = halfL + radius * sinT;
    const r = radius * cosT;
    for (let lon = 0; lon <= radialSegments; lon++) {
      const phi = (lon / radialSegments) * Math.PI * 2;
      const cosP = Math.cos(phi), sinP = Math.sin(phi);
      const x = r * cosP, z = r * sinP;
      const nx = cosT * cosP, ny = sinT, nz = cosT * sinP;
      verts.push(x, py, z, nx, ny, nz, lon / radialSegments, (lat / capSegments) * 0.5);
    }
    totalRings++;
  }

  for (let lat = 0; lat <= capSegments; lat++) {
    const theta = (Math.PI / 2) * (lat / capSegments);
    const sinT = Math.sin(theta), cosT = Math.cos(theta);
    const py = -halfL - radius * sinT;
    const r = radius * cosT;
    for (let lon = 0; lon <= radialSegments; lon++) {
      const phi = (lon / radialSegments) * Math.PI * 2;
      const cosP = Math.cos(phi), sinP = Math.sin(phi);
      const x = r * cosP, z = r * sinP;
      const nx = cosT * cosP, ny = -sinT, nz = cosT * sinP;
      verts.push(x, py, z, nx, ny, nz, lon / radialSegments, 0.5 + (lat / capSegments) * 0.5);
    }
    totalRings++;
  }

  for (let lat = 0; lat < totalRings - 1; lat++) {
    for (let lon = 0; lon < radialSegments; lon++) {
      const a = lat * ringStride + lon;
      const b = a + ringStride;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}
