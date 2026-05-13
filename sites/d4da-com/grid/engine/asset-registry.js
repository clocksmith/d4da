import { AssetRegistry } from './assets.js';
import { loadGLB } from './gltf.js';

let _default = null;

export function getDefaultAssetRegistry() {
  if (!_default) _default = new AssetRegistry();
  return _default;
}

export function registerAsset(entry) {
  return getDefaultAssetRegistry().register(entry);
}

export function getAsset(id) {
  return getDefaultAssetRegistry().get(id);
}

export function hasAsset(id) {
  return getDefaultAssetRegistry().has(id);
}

const _glbPromises = new Map();

export async function ensureGLBAsset(entry) {
  if (!entry?.url) return entry;
  if (entry._gltf) return entry;
  let p = _glbPromises.get(entry.url);
  if (!p) {
    p = loadGLB(entry.url).then((parsed) => {
      entry._gltf = parsed;
      return entry;
    }).catch((err) => {
      console.warn(`asset ${entry.id} failed to load (${entry.url}):`, err);
      entry._gltfError = err;
      return entry;
    });
    _glbPromises.set(entry.url, p);
  }
  return p;
}

export async function loadAssetManifest(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`asset manifest fetch failed: ${url} (${res.status})`);
  const manifest = await res.json();
  if (!Array.isArray(manifest.assets)) throw new Error('asset manifest must have "assets" array');
  for (const entry of manifest.assets) {
    registerAsset(entry);
  }
  return manifest;
}

export { AssetRegistry } from './assets.js';
