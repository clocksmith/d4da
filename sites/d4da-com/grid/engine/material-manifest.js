import { Material } from './material.js';

export async function loadMaterialManifest(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`material manifest fetch failed: ${url} (${res.status})`);
  const manifest = await res.json();
  if (!manifest || typeof manifest !== 'object') throw new Error('material manifest must be an object');
  if (!Array.isArray(manifest.materials)) throw new Error('material manifest must have "materials" array');
  return manifest;
}

export function applyMaterialManifestToScene(scene, manifest) {
  if (!manifest || !Array.isArray(manifest.materials)) return 0;
  let count = 0;
  for (const spec of manifest.materials) {
    if (!spec?.id) continue;
    if (scene.materials.byId.has(spec.id)) continue;
    scene.registerMaterial(spec);
    count++;
  }
  return count;
}

export function manifestFromMaterials(scene) {
  const materials = [];
  for (const m of scene.materials.byId.values()) {
    materials.push(serializeMaterial(m));
  }
  return { version: 1, materials };
}

function serializeMaterial(m) {
  const out = { id: m.id, baseColor: m.baseColor };
  if (m.roughness != null) out.roughness = m.roughness;
  if (m.metallic != null) out.metallic = m.metallic;
  if (m.ao != null) out.ao = m.ao;
  if (m.specular != null) out.specular = m.specular;
  if (m.clearcoat) out.clearcoat = m.clearcoat;
  if (m.sheen) out.sheen = m.sheen;
  if (m.subsurface) out.subsurface = m.subsurface;
  if (m.anisotropy) out.anisotropy = m.anisotropy;
  if (m.transmission) out.transmission = m.transmission;
  if (m.iridescence) out.iridescence = m.iridescence;
  if (m.emissiveStrength) out.emissiveStrength = m.emissiveStrength;
  if (m.textureId) out.textureId = m.textureId;
  if (m.normalTextureId) out.normalTextureId = m.normalTextureId;
  if (m.uvScale && (m.uvScale[0] !== 1 || m.uvScale[1] !== 1)) out.uvScale = m.uvScale;
  if (m.uvOffset && (m.uvOffset[0] !== 0 || m.uvOffset[1] !== 0)) out.uvOffset = m.uvOffset;
  if (m.fogStrength != null && m.fogStrength !== 1) out.fogStrength = m.fogStrength;
  if (m.triplanar) out.triplanar = true;
  if (m.triplanarScale != null) out.triplanarScale = m.triplanarScale;
  if (m.normalStrength != null && m.normalStrength !== 1) out.normalStrength = m.normalStrength;
  return out;
}
