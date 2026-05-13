export function compilePointLight(node, spec) {
  spec.lights = spec.lights || [];
  spec.lights.push({
    type: 'point',
    position: node.params.position || [0, 1, 0],
    color: node.params.color || [1, 0.85, 0.5],
    intensity: node.params.intensity ?? 12,
    range: node.params.range ?? 8,
    castShadows: node.params.castShadows ?? false,
  });
}

export function compileSpotLight(node, spec) {
  spec.lights = spec.lights || [];
  spec.lights.push({
    type: 'spot',
    position: node.params.position || [0, 4, 0],
    direction: node.params.direction || [0, -1, 0],
    color: node.params.color || [1, 0.95, 0.85],
    intensity: node.params.intensity ?? 18,
    range: node.params.range ?? 18,
    innerCone: node.params.innerCone ?? 0.6,
    outerCone: node.params.outerCone ?? 0.85,
    cookie: node.params.cookie || null,
    castShadows: node.params.castShadows ?? true,
  });
}

export function compileAreaLight(node, spec) {
  spec.lights = spec.lights || [];
  spec.lights.push({
    type: node.params.shape === 'tube' ? 'tube' : 'rect',
    position: node.params.position || [0, 3, 0],
    direction: node.params.direction || [0, -1, 0],
    width: node.params.width ?? 4,
    height: node.params.height ?? 1,
    color: node.params.color || [1, 0.92, 0.8],
    intensity: node.params.intensity ?? 6,
  });
}
