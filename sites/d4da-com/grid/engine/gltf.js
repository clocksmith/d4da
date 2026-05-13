const GLB_MAGIC = 0x46546c67;
const COMPONENT_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

export async function loadGLB(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`glb fetch ${res.status}`);
  const buffer = await res.arrayBuffer();
  return parseGLB(buffer);
}

export function parseGLB(buffer) {
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) throw new Error('not a glb file');
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error(`glb version ${version} unsupported`);
  const total = view.getUint32(8, true);
  if (total > buffer.byteLength) throw new Error('glb truncated');

  let off = 12;
  let json = null;
  const buffers = [];
  while (off < total) {
    const chunkLen = view.getUint32(off, true);
    const chunkType = view.getUint32(off + 4, true);
    const data = new Uint8Array(buffer, off + 8, chunkLen);
    if (chunkType === 0x4e4f534a) {
      json = JSON.parse(new TextDecoder().decode(data));
    } else if (chunkType === 0x004e4942) {
      buffers.push(data);
    }
    off += 8 + chunkLen;
  }
  if (!json) throw new Error('glb missing json chunk');

  const meshes = [];
  for (const m of json.meshes || []) {
    const prims = [];
    for (const p of m.primitives || []) {
      const positions = readAccessor(json, buffers, p.attributes.POSITION);
      const normals = p.attributes.NORMAL != null ? readAccessor(json, buffers, p.attributes.NORMAL) : computeNormalsFromPositions(positions);
      const uvs = p.attributes.TEXCOORD_0 != null ? readAccessor(json, buffers, p.attributes.TEXCOORD_0) : new Float32Array(positions.length / 3 * 2);
      const indices = p.indices != null ? readAccessor(json, buffers, p.indices) : impliedIndices(positions.length / 3);
      const interleaved = interleave(positions, normals, uvs);
      prims.push({
        vertices: interleaved,
        indices: indices instanceof Uint32Array ? indices : new Uint32Array(indices),
        material: p.material ?? null,
      });
    }
    meshes.push({ name: m.name || null, primitives: prims });
  }

  const materials = (json.materials || []).map((m) => ({
    name: m.name || null,
    baseColor: m.pbrMetallicRoughness?.baseColorFactor?.slice(0, 3) || [1, 1, 1],
    metallic: m.pbrMetallicRoughness?.metallicFactor ?? 1,
    roughness: m.pbrMetallicRoughness?.roughnessFactor ?? 1,
    emissive: m.emissiveFactor || [0, 0, 0],
    alphaMode: m.alphaMode || 'OPAQUE',
    alphaCutoff: m.alphaCutoff ?? 0.5,
    doubleSided: !!m.doubleSided,
  }));

  return { json, meshes, materials, buffers };
}

function readAccessor(json, buffers, accessorIndex) {
  const accessor = json.accessors[accessorIndex];
  const view = json.bufferViews[accessor.bufferView];
  const buf = buffers[view.buffer];
  const componentSize = COMPONENT_SIZE[accessor.componentType];
  const components = TYPE_COUNT[accessor.type];
  const stride = view.byteStride || componentSize * components;
  const byteOffset = (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const count = accessor.count;
  const out = createTypedArray(accessor.componentType, count * components);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = 0; i < count; i++) {
    const base = byteOffset + stride * i;
    for (let c = 0; c < components; c++) {
      out[i * components + c] = readComponent(dv, base + c * componentSize, accessor.componentType);
    }
  }
  return out;
}

function createTypedArray(componentType, length) {
  switch (componentType) {
    case 5120: return new Int8Array(length);
    case 5121: return new Uint8Array(length);
    case 5122: return new Int16Array(length);
    case 5123: return new Uint16Array(length);
    case 5125: return new Uint32Array(length);
    case 5126: return new Float32Array(length);
    default: throw new Error(`bad componentType ${componentType}`);
  }
}

function readComponent(dv, offset, componentType) {
  switch (componentType) {
    case 5120: return dv.getInt8(offset);
    case 5121: return dv.getUint8(offset);
    case 5122: return dv.getInt16(offset, true);
    case 5123: return dv.getUint16(offset, true);
    case 5125: return dv.getUint32(offset, true);
    case 5126: return dv.getFloat32(offset, true);
    default: throw new Error(`bad componentType ${componentType}`);
  }
}

function computeNormalsFromPositions(positions) {
  const n = positions.length / 3;
  const out = new Float32Array(positions.length);
  for (let i = 0; i < n; i += 3) {
    const ax = positions[i * 3 + 3] - positions[i * 3];
    const ay = positions[i * 3 + 4] - positions[i * 3 + 1];
    const az = positions[i * 3 + 5] - positions[i * 3 + 2];
    const bx = positions[i * 3 + 6] - positions[i * 3];
    const by = positions[i * 3 + 7] - positions[i * 3 + 1];
    const bz = positions[i * 3 + 8] - positions[i * 3 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    for (let k = 0; k < 3; k++) {
      out[i * 3 + k * 3]     = nx / len;
      out[i * 3 + k * 3 + 1] = ny / len;
      out[i * 3 + k * 3 + 2] = nz / len;
    }
  }
  return out;
}

function impliedIndices(count) {
  const idx = new Uint32Array(count);
  for (let i = 0; i < count; i++) idx[i] = i;
  return idx;
}

function interleave(positions, normals, uvs) {
  const vCount = positions.length / 3;
  const out = new Float32Array(vCount * 8);
  for (let i = 0; i < vCount; i++) {
    out[i * 8]     = positions[i * 3];
    out[i * 8 + 1] = positions[i * 3 + 1];
    out[i * 8 + 2] = positions[i * 3 + 2];
    out[i * 8 + 3] = normals[i * 3];
    out[i * 8 + 4] = normals[i * 3 + 1];
    out[i * 8 + 5] = normals[i * 3 + 2];
    out[i * 8 + 6] = uvs[i * 2];
    out[i * 8 + 7] = uvs[i * 2 + 1];
  }
  return out;
}
