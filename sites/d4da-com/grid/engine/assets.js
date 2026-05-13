export class AssetRegistry {
  constructor() {
    this.byId = new Map();
    this.tags = new Map();
  }

  register(entry) {
    if (!entry?.id) throw new Error('asset entry requires id');
    this.byId.set(entry.id, entry);
    for (const tag of entry.tags || []) {
      if (!this.tags.has(tag)) this.tags.set(tag, new Set());
      this.tags.get(tag).add(entry.id);
    }
    return entry;
  }

  get(id) { return this.byId.get(id) || null; }

  byTag(tag) {
    const ids = this.tags.get(tag);
    return ids ? [...ids].map((id) => this.byId.get(id)) : [];
  }

  has(id) { return this.byId.has(id); }

  ids() { return [...this.byId.keys()]; }

  selectLOD(entry, projectedSize) {
    if (!entry?.lods?.length) return entry;
    let best = entry.lods[0];
    for (const lod of entry.lods) {
      if (projectedSize >= (lod.minSize ?? 0) && projectedSize < (lod.maxSize ?? Infinity)) {
        best = lod;
      }
    }
    return best;
  }
}

export const ASSET_MANIFEST_FIELDS = [
  'id', 'url', 'tags', 'kind', 'bbox', 'lods', 'materials', 'license', 'source', 'author', 'createdAt', 'hash',
];

export function validateAssetEntry(entry) {
  const errors = [];
  if (!entry || typeof entry !== 'object') return ['not_object'];
  if (!entry.id) errors.push('missing_id');
  if (!entry.url && !entry.lods?.length) errors.push('missing_url_or_lods');
  if (entry.tags && !Array.isArray(entry.tags)) errors.push('tags_not_array');
  if (entry.bbox && (!Array.isArray(entry.bbox) || entry.bbox.length !== 6)) errors.push('bad_bbox');
  return errors;
}

export async function loadManifest(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`manifest fetch failed: ${res.status}`);
  return res.json();
}

export function projectedScreenSize(bboxRadius, distance, fovY, screenHeight) {
  if (distance <= 0) return screenHeight;
  return (bboxRadius / distance) * (screenHeight / (2 * Math.tan(fovY / 2)));
}
