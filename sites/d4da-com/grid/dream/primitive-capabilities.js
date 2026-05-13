import { WORLD_PART_VOCABULARY } from './world-blueprints.js';

export const PRIMITIVE_CAPABILITY_REGISTRY_VERSION = 'grid.primitive-capabilities.v1';

const KIND_BY_PART_TYPE = {
  tower: ['cylinder', 'cone', 'box', 'torus'],
  wall: ['box'],
  gate: ['box', 'torus'],
  repeating_blocks: ['box'],
  void: ['space'],
  cloth: ['plane'],
  light_points: ['sphere'],
  light_point: ['sphere'],
  emissive_point: ['sphere'],
  emissive_points: ['sphere'],
  emissive_marker: ['sphere'],
  path_network: ['box'],
  stacked_boxes: ['box'],
  emissive_grid: ['box'],
  emissive_panel: ['box'],
  wide_hall: ['box'],
  transparent_wall: ['box'],
  linear_path: ['box'],
  box: ['box'],
  panel: ['box', 'plane'],
  table: ['box', 'cylinder'],
  cylinders: ['cylinder'],
  cylinder: ['cylinder'],
  line: ['cylinder'],
  parallel_walls: ['box'],
  linear_floor: ['box'],
  emissive_lines: ['box'],
  capsule: ['capsule'],
  sphere: ['sphere'],
  cones: ['cone'],
  capsule_or_box: ['capsule', 'box'],
  glass_volume: ['sphere', 'box'],
  wheels_wings_or_tracks: ['torus', 'box', 'cone'],
  platform: ['box'],
  tapered_cylinder: ['cylinder'],
  cone_or_box: ['cone', 'box'],
  rings: ['torus'],
  cone_or_prism: ['cone', 'box'],
  threshold: ['box', 'torus'],
  spire: ['cone', 'cylinder'],
  wide_box: ['box'],
  legs_or_base: ['box', 'cylinder'],
  seat_or_tabletop: ['box'],
  accent_panel: ['box'],
  sphere_or_cone: ['sphere', 'cone'],
  low_ring: ['torus'],
  thin_cylinders: ['cylinder'],
  small_spheres: ['sphere'],
  paired_supports: ['box', 'cylinder'],
  top_beam: ['box'],
  torus: ['torus'],
  supports: ['box', 'cylinder'],
  top_blocks: ['box'],
  broken_edge: ['box'],
  linear_platform: ['box'],
  piers_or_chains: ['box', 'cylinder'],
  side_lines: ['cylinder', 'box'],
  height_gradient: ['box'],
  stacked_base: ['box'],
  vertical_mass: ['box', 'cylinder'],
  repeated_booths: ['box'],
  cloth_roofs: ['box', 'plane'],
  small_boxes: ['box'],
  ring_channel: ['torus', 'box'],
  edge_strips: ['box'],
  specular_strip: ['box'],
  geometric_core: ['box', 'sphere', 'cylinder', 'capsule'],
  contrast_shape: ['box', 'sphere', 'torus', 'cone'],
  material_cue: ['box', 'sphere'],
  missing_edges: ['box'],
  foliage_cling: ['sphere'],
  accent_surface: ['box'],
  paired_planes: ['cone', 'plane'],
};

export const PRIMITIVE_CAPABILITIES = Object.freeze(Object.fromEntries(
  Object.entries(KIND_BY_PART_TYPE).map(([partType, primitives]) => [
    partType,
    {
      partType,
      primitives,
      supportsMaterial: true,
      supportsTransform: true,
      quality: primitives.includes('space') ? 'semantic' : 'renderable',
    },
  ])
));

export const PRIMITIVE_PART_COVERAGE = Object.freeze(Object.fromEntries(
  WORLD_PART_VOCABULARY.map((part) => [
    part.partId,
    capabilityForPart(part),
  ])
));

export function capabilityForPart(part) {
  const type = typeof part === 'string' ? part : part?.type;
  const cap = PRIMITIVE_CAPABILITIES[type];
  return cap || {
    partType: type || 'unknown',
    primitives: ['box'],
    supportsMaterial: true,
    supportsTransform: true,
    quality: 'fallback',
  };
}

export function coverageForConceptNode(node) {
  const parts = Array.isArray(node?.parts) ? node.parts : [];
  const required = parts.filter((part) => part.required);
  const coveredRequired = required.filter((part) => capabilityForPart(part).quality !== 'fallback');
  const fallbackParts = parts
    .filter((part) => capabilityForPart(part).quality === 'fallback')
    .map((part) => part.id);
  return {
    registryVersion: PRIMITIVE_CAPABILITY_REGISTRY_VERSION,
    requiredPartCount: required.length,
    coveredRequiredParts: coveredRequired.length,
    coveredRequiredRatio: required.length ? Number((coveredRequired.length / required.length).toFixed(3)) : 1,
    fallbackParts,
  };
}

export function primitiveProgramMetadataForNode(node) {
  return {
    registryVersion: PRIMITIVE_CAPABILITY_REGISTRY_VERSION,
    blueprintId: node?.blueprintId || null,
    capabilities: (node?.parts || []).map((part) => ({
      partId: part.id,
      partType: part.type,
      required: !!part.required,
      primitives: capabilityForPart(part).primitives,
      quality: capabilityForPart(part).quality,
    })),
  };
}
