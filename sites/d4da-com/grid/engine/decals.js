import { mat4 } from './math.js';

export class DecalSystem {
  constructor(device) {
    this.device = device;
    this.decals = [];
    this.dirty = true;
    this.gpuBuffer = null;
    this.gpuCapacity = 0;
  }

  add(decal) {
    this.decals.push({
      id: decal.id || `decal_${this.decals.length}`,
      position: decal.position || [0, 0, 0],
      normal: decal.normal || [0, 1, 0],
      tangent: decal.tangent || [1, 0, 0],
      size: decal.size || [1, 1, 1],
      materialId: decal.materialId || decal.material || null,
      tint: decal.tint || [1, 1, 1, 1],
      opacity: decal.opacity ?? 1,
    });
    this.dirty = true;
  }

  clear() {
    this.decals.length = 0;
    this.dirty = true;
  }

  buildMatrices() {
    return this.decals.map((d) => buildDecalMatrix(d));
  }
}

function buildDecalMatrix(d) {
  const out = mat4.create();
  const z = normalize(d.normal);
  const x = normalize(d.tangent);
  const y = cross(z, x);
  out[0] = x[0] * d.size[0]; out[1] = x[1] * d.size[0]; out[2] = x[2] * d.size[0];
  out[4] = y[0] * d.size[1]; out[5] = y[1] * d.size[1]; out[6] = y[2] * d.size[1];
  out[8] = z[0] * d.size[2]; out[9] = z[1] * d.size[2]; out[10] = z[2] * d.size[2];
  out[12] = d.position[0]; out[13] = d.position[1]; out[14] = d.position[2]; out[15] = 1;
  return out;
}

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
