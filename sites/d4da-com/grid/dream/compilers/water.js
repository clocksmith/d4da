export function compileWater(node, spec) {
  spec.water = spec.water || {};
  spec.water.enabled = true;
  spec.water.position = node.params.position || [-12, 0.05, -8];
  spec.water.size = node.params.size || [60, 60];
  spec.water.color = node.params.color || [0.16, 0.32, 0.42];
  spec.water.windAlignment = node.params.windAlignment ?? 0.65;
  spec.water.foam = node.params.foam ?? true;
  spec.water.caustics = node.params.caustics ?? true;
}
