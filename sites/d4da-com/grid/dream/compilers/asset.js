export function compileAssetReference(node, spec, registry) {
  const id = node.params.assetId || node.assetId;
  if (!id) return;
  const entry = registry?.get?.(id);
  if (!entry) return;
  spec.assets = spec.assets || [];
  spec.assets.push({
    id,
    url: entry.url,
    tags: entry.tags,
    bbox: entry.bbox,
    lods: entry.lods,
  });
  spec.meshes.push({
    kind: 'asset',
    assetId: id,
    position: node.params.position || [0, 0, 0],
    rotation: node.params.rotation || [0, 0, 0],
    scale: node.params.scale ?? 1,
  });
}
