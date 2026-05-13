export function buildCylinder(radiusTop = 1, radiusBottom = 1, height = 1, radialSegments = 24, heightSegments = 1, openEnded = false) {
  const verts = [];
  const idx = [];
  const halfH = height / 2;
  const slope = (radiusBottom - radiusTop) / height;

  let vIndex = 0;

  for (let y = 0; y <= heightSegments; y++) {
    const v = y / heightSegments;
    const radius = radiusTop + (radiusBottom - radiusTop) * v;
    const py = halfH - v * height;
    for (let x = 0; x <= radialSegments; x++) {
      const u = x / radialSegments;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta), cosT = Math.cos(theta);
      const px = radius * cosT;
      const pz = radius * sinT;
      let nx = cosT, ny = slope, nz = sinT;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      verts.push(px, py, pz, nx, ny, nz, u, v);
    }
  }

  const ringStride = radialSegments + 1;
  for (let y = 0; y < heightSegments; y++) {
    for (let x = 0; x < radialSegments; x++) {
      const a = vIndex + y * ringStride + x;
      const b = a + ringStride;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  vIndex += (heightSegments + 1) * ringStride;

  if (!openEnded) {
    if (radiusTop > 0) {
      const centerStart = vIndex;
      verts.push(0, halfH, 0, 0, 1, 0, 0.5, 0.5);
      vIndex += 1;
      const ringStart = vIndex;
      for (let x = 0; x <= radialSegments; x++) {
        const u = x / radialSegments;
        const theta = u * Math.PI * 2;
        const sinT = Math.sin(theta), cosT = Math.cos(theta);
        verts.push(radiusTop * cosT, halfH, radiusTop * sinT, 0, 1, 0, 0.5 + cosT * 0.5, 0.5 + sinT * 0.5);
      }
      vIndex += radialSegments + 1;
      for (let x = 0; x < radialSegments; x++) {
        idx.push(centerStart, ringStart + x, ringStart + x + 1);
      }
    }
    if (radiusBottom > 0) {
      const centerStart = vIndex;
      verts.push(0, -halfH, 0, 0, -1, 0, 0.5, 0.5);
      vIndex += 1;
      const ringStart = vIndex;
      for (let x = 0; x <= radialSegments; x++) {
        const u = x / radialSegments;
        const theta = u * Math.PI * 2;
        const sinT = Math.sin(theta), cosT = Math.cos(theta);
        verts.push(radiusBottom * cosT, -halfH, radiusBottom * sinT, 0, -1, 0, 0.5 + cosT * 0.5, 0.5 - sinT * 0.5);
      }
      vIndex += radialSegments + 1;
      for (let x = 0; x < radialSegments; x++) {
        idx.push(centerStart, ringStart + x + 1, ringStart + x);
      }
    }
  }

  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}
