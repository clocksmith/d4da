import { Geometry } from './geometry.js';
import { Mesh } from './mesh.js';
import { Material } from './material.js';
import { computeTangents } from './tangent.js';

export function instantiateGLBAsset(scene, entry, opts = {}) {
  const parsed = entry._gltf;
  if (!parsed) {
    console.warn(`asset ${entry.id} has no parsed glb yet; call ensureGLBAsset first`);
    return [];
  }
  const transformPos = opts.position || [0, 0, 0];
  const yaw = Array.isArray(opts.rotation) ? (opts.rotation[1] || 0) : 0;
  const scale = typeof opts.scale === 'number' ? opts.scale : 1;
  const baseMaterial = opts.material || null;
  const placed = [];
  for (const m of parsed.meshes) {
    for (const prim of m.primitives) {
      const geom = new Geometry(scene.device, prim.vertices, prim.indices);
      if (geom.vertexBuffer && computeTangents) {
        try {
          const tangents = computeTangents(prim.vertices, prim.indices);
          geom.uploadTangents?.(scene.device, tangents);
        } catch {}
      }
      const matRecord = parsed.materials[prim.material] || null;
      const material = baseMaterial instanceof Material
        ? baseMaterial
        : new Material({
            id: matRecord?.name ? `${entry.id}_${matRecord.name}` : `${entry.id}_default`,
            baseColor: matRecord?.baseColor || [0.7, 0.7, 0.7],
            metallic: matRecord?.metallic ?? 0,
            roughness: matRecord?.roughness ?? 0.85,
            emissiveStrength: (matRecord?.emissive?.[0] ?? 0) > 0 ? 1 : 0,
          });
      const mesh = new Mesh(geom, {
        position: transformPos,
        rotation: [0, yaw, 0],
        scale,
        material,
      });
      scene.add(mesh);
      placed.push(mesh);
    }
  }
  return placed;
}

export function bboxFromGLB(parsed) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const m of parsed.meshes) {
    for (const prim of m.primitives) {
      const v = prim.vertices;
      for (let i = 0; i < v.length; i += 8) {
        if (v[i]     < minX) minX = v[i];
        if (v[i + 1] < minY) minY = v[i + 1];
        if (v[i + 2] < minZ) minZ = v[i + 2];
        if (v[i]     > maxX) maxX = v[i];
        if (v[i + 1] > maxY) maxY = v[i + 1];
        if (v[i + 2] > maxZ) maxZ = v[i + 2];
      }
    }
  }
  if (!Number.isFinite(minX)) return [-1, 0, -1, 1, 1, 1];
  return [minX, minY, minZ, maxX, maxY, maxZ];
}
