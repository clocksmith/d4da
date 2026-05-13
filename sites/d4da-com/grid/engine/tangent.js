const FLOATS_PER_VERTEX = 8;

export function computeTangents(vertices, indices) {
  const vCount = vertices.length / FLOATS_PER_VERTEX;
  const tangents = new Float32Array(vCount * 4);
  const tan1 = new Float32Array(vCount * 3);
  const tan2 = new Float32Array(vCount * 3);

  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t], i1 = indices[t + 1], i2 = indices[t + 2];

    const o0 = i0 * FLOATS_PER_VERTEX, o1 = i1 * FLOATS_PER_VERTEX, o2 = i2 * FLOATS_PER_VERTEX;
    const p0x = vertices[o0],     p0y = vertices[o0 + 1], p0z = vertices[o0 + 2];
    const p1x = vertices[o1],     p1y = vertices[o1 + 1], p1z = vertices[o1 + 2];
    const p2x = vertices[o2],     p2y = vertices[o2 + 1], p2z = vertices[o2 + 2];
    const u0  = vertices[o0 + 6], v0  = vertices[o0 + 7];
    const u1  = vertices[o1 + 6], v1  = vertices[o1 + 7];
    const u2  = vertices[o2 + 6], v2  = vertices[o2 + 7];

    const dx1 = p1x - p0x, dy1 = p1y - p0y, dz1 = p1z - p0z;
    const dx2 = p2x - p0x, dy2 = p2y - p0y, dz2 = p2z - p0z;
    const du1 = u1 - u0, dv1 = v1 - v0;
    const du2 = u2 - u0, dv2 = v2 - v0;

    const denom = du1 * dv2 - du2 * dv1;
    const r = denom !== 0 ? 1 / denom : 0;

    const sx = (dv2 * dx1 - dv1 * dx2) * r;
    const sy = (dv2 * dy1 - dv1 * dy2) * r;
    const sz = (dv2 * dz1 - dv1 * dz2) * r;
    const tx = (du1 * dx2 - du2 * dx1) * r;
    const ty = (du1 * dy2 - du2 * dy1) * r;
    const tz = (du1 * dz2 - du2 * dz1) * r;

    for (const i of [i0, i1, i2]) {
      tan1[i * 3] += sx; tan1[i * 3 + 1] += sy; tan1[i * 3 + 2] += sz;
      tan2[i * 3] += tx; tan2[i * 3 + 1] += ty; tan2[i * 3 + 2] += tz;
    }
  }

  for (let i = 0; i < vCount; i++) {
    const o = i * FLOATS_PER_VERTEX;
    const nx = vertices[o + 3], ny = vertices[o + 4], nz = vertices[o + 5];
    const tx = tan1[i * 3], ty = tan1[i * 3 + 1], tz = tan1[i * 3 + 2];
    const ndt = nx * tx + ny * ty + nz * tz;
    let ox = tx - nx * ndt, oy = ty - ny * ndt, oz = tz - nz * ndt;
    const len = Math.hypot(ox, oy, oz) || 1;
    ox /= len; oy /= len; oz /= len;
    const cx = ny * tz - nz * ty;
    const cy = nz * tx - nx * tz;
    const cz = nx * ty - ny * tx;
    const handedness = (cx * tan2[i * 3] + cy * tan2[i * 3 + 1] + cz * tan2[i * 3 + 2]) < 0 ? -1 : 1;
    tangents[i * 4]     = ox;
    tangents[i * 4 + 1] = oy;
    tangents[i * 4 + 2] = oz;
    tangents[i * 4 + 3] = handedness;
  }

  return tangents;
}

export function uploadTangentBuffer(device, tangents) {
  const buffer = device.createBuffer({
    size: tangents.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    mappedAtCreation: true,
  });
  new Float32Array(buffer.getMappedRange()).set(tangents);
  buffer.unmap();
  return buffer;
}
