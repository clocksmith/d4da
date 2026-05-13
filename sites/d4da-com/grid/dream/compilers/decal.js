export function compileDecal(node, spec) {
  spec.decals = spec.decals || [];
  spec.decals.push({
    id: node.params.id || `decal_${spec.decals.length}`,
    position: node.params.position || [0, 0, 0],
    normal: node.params.normal || [0, 1, 0],
    tangent: node.params.tangent || [1, 0, 0],
    size: node.params.size || [1, 1, 1],
    materialId: node.params.materialId || node.params.material,
    tint: node.params.tint || [1, 1, 1, 1],
    opacity: node.params.opacity ?? 1,
  });
}
