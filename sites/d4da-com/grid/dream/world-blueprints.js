export const WORLD_BLUEPRINTS_VERSION = 'grid.world-blueprints.v1';

export const WORLD_BLUEPRINTS = {
  fortified: blueprint('fortified landmark', [
    required('keep', 'tower', { role: 'mass' }),
    required('curtain_wall', 'wall', { role: 'boundary' }),
    required('gatehouse', 'gate', { role: 'threshold' }),
    required('battlements', 'repeating_blocks', { role: 'silhouette' }),
    optional('courtyard', 'void', { role: 'negative-space' }),
    optional('banner', 'cloth', { role: 'identity', detail: detail('plane', 'accent', [0, 4.6, 0.66], { size: [0.46, 0.92], rotation: [Math.PI / 2, 0, 0] }) }),
    optional('torchline', 'light_points', { role: 'atmosphere', detail: detail('sphere', 'glow', [-1.35, 2.0, 0.72], { radius: 0.12 }) }),
  ]),
  urban_block: blueprint('urban block', [
    required('street_grid', 'path_network', { role: 'circulation' }),
    required('building_cluster', 'stacked_boxes', { role: 'mass' }),
    required('window_rhythm', 'emissive_grid', { role: 'readability' }),
    optional('shop_sign', 'emissive_panel', { role: 'identity', detail: detail('box', 'glow', [0, 2.2, 2.04], { size: [1.8, 0.32, 0.08] }) }),
    optional('roof_plant', 'machine', { role: 'skyline', detail: detail('cylinder', 'trim', [1.2, 7.0, -0.9], { radius: 0.06, height: 1.5 }) }),
    optional('transit_shelter', 'canopy', { role: 'scale-cue', detail: detail('box', 'glass', [-2.2, 0.9, 2.2], { size: [1.8, 1.1, 0.08] }) }),
  ]),
  terminal: blueprint('transport terminal', [
    required('arrival_hall', 'wide_hall', { role: 'mass' }),
    required('glass_front', 'transparent_wall', { role: 'identity' }),
    required('platform_or_runway', 'linear_path', { role: 'circulation' }),
    optional('control_tower', 'tower', { role: 'landmark' }),
    optional('gate_marker', 'emissive_panel', { role: 'wayfinding', detail: detail('box', 'glow', [-3.2, 2.6, 3.12], { size: [0.9, 0.42, 0.08] }) }),
    optional('beacon', 'light_point', { role: 'safety', detail: detail('sphere', 'glow', [3.8, 4.15, -1.9], { radius: 0.18 }) }),
  ]),
  room_set: blueprint('functional room', [
    required('floor_plate', 'box', { role: 'support' }),
    required('back_wall', 'wall', { role: 'enclosure' }),
    required('focal_zone', 'panel', { role: 'purpose' }),
    optional('task_lights', 'light_points', { role: 'atmosphere', detail: detail('sphere', 'glow', [-2.4, 3.25, -3.6], { radius: 0.14 }) }),
    optional('wall_marker', 'panel', { role: 'identity', detail: detail('box', 'accent', [2.8, 2.3, -4.9], { size: [1.35, 0.72, 0.06] }) }),
  ]),
  lab: blueprint('laboratory', [
    required('workbench', 'table', { role: 'work-surface' }),
    required('glassware', 'cylinders', { role: 'identity' }),
    required('instrument', 'machine', { role: 'purpose' }),
    optional('hazard_glow', 'emissive_panel', { role: 'atmosphere', detail: detail('box', 'glow', [2.7, 2.0, -3.9], { size: [1.3, 0.55, 0.08] }) }),
    optional('cable_run', 'line', { role: 'detail', detail: detail('cylinder', 'trim', [0.0, 0.22, 0.5], { radius: 0.035, height: 3.2, rotation: [Math.PI / 2, 0, Math.PI / 2] }) }),
  ]),
  corridor: blueprint('axis corridor', [
    required('floor_axis', 'linear_floor', { role: 'path' }),
    required('side_walls', 'parallel_walls', { role: 'enclosure' }),
    required('ceiling_strips', 'emissive_lines', { role: 'wayfinding' }),
    optional('warning_panel', 'emissive_panel', { role: 'state', detail: detail('box', 'glow', [3.95, 2.3, -1.4], { size: [0.08, 0.72, 1.2] }) }),
  ]),
  creature: blueprint('articulated creature', [
    required('body', 'capsule', { role: 'mass' }),
    required('head', 'sphere', { role: 'identity' }),
    required('limbs', 'cylinders', { role: 'pose' }),
    optional('eyes', 'emissive_points', { role: 'attention' }),
    optional('tail', 'capsule', { role: 'species-cue', detail: detail('capsule', 'trim', [-1.45, 0.95, 0], { radius: 0.12, length: 1.5, rotation: [0, Math.PI / 2, -0.25] }) }),
    optional('crest', 'cones', { role: 'silhouette', detail: detail('cone', 'accent', [0.82, 1.72, 0], { radius: 0.18, height: 0.45, radialSegments: 3 }) }),
  ]),
  vehicle: blueprint('vehicle', [
    required('hull', 'capsule_or_box', { role: 'mass' }),
    required('cockpit_or_cabin', 'glass_volume', { role: 'identity' }),
    required('motion_surface', 'wheels_wings_or_tracks', { role: 'affordance' }),
    optional('running_light', 'emissive_point', { role: 'state', detail: detail('sphere', 'glow', [1.9, 1.18, 0.0], { radius: 0.11 }) }),
    optional('stripe', 'paint_band', { role: 'identity', detail: detail('box', 'accent', [0.0, 1.25, 0.98], { size: [2.8, 0.12, 0.08] }) }),
  ]),
  ship: blueprint('water vehicle', [
    required('hull', 'capsule', { role: 'mass' }),
    required('deck', 'platform', { role: 'function' }),
    optional('mast', 'cylinder', { role: 'silhouette' }),
    optional('sail_or_stack', 'panel', { role: 'identity', detail: detail('plane', 'accent', [0.3, 3.25, 0.2], { size: [1.3, 1.8], rotation: [0, Math.PI / 2, 0] }) }),
  ]),
  machine: blueprint('machine', [
    required('housing', 'box', { role: 'mass' }),
    required('interface', 'emissive_panel', { role: 'purpose' }),
    optional('lens', 'glass_cylinder', { role: 'sensor' }),
    optional('cable', 'cylinder', { role: 'connection', detail: detail('cylinder', 'trim', [0.0, 0.16, -0.8], { radius: 0.035, height: 2.4, rotation: [Math.PI / 2, 0, Math.PI / 2] }) }),
    optional('status_light', 'emissive_point', { role: 'state', detail: detail('sphere', 'glow', [0.8, 2.1, 0.88], { radius: 0.11 }) }),
  ]),
  tower: blueprint('vertical landmark', [
    required('shaft', 'tapered_cylinder', { role: 'mass' }),
    required('cap', 'cone_or_box', { role: 'silhouette' }),
    optional('beacon', 'emissive_point', { role: 'identity', detail: detail('sphere', 'glow', [0, 8.4, 0], { radius: 0.18 }) }),
    optional('banding', 'rings', { role: 'scale-cue', detail: detail('torus', 'trim', [0, 4.8, 0], { majorRadius: 0.82, minorRadius: 0.035 }) }),
  ]),
  house: blueprint('dwelling', [
    required('body', 'box', { role: 'mass' }),
    required('roof', 'cone_or_prism', { role: 'identity' }),
    required('door', 'threshold', { role: 'entry' }),
    optional('warm_window', 'emissive_panel', { role: 'life', detail: detail('box', 'glow', [-1.1, 1.7, 1.86], { size: [0.58, 0.42, 0.06] }) }),
    optional('chimney', 'box', { role: 'silhouette', detail: detail('box', 'trim', [1.35, 3.65, -0.6], { size: [0.38, 1.1, 0.38] }) }),
  ]),
  sacred: blueprint('sacred structure', [
    required('hall', 'box', { role: 'mass' }),
    required('vertical_marker', 'spire', { role: 'sacred-axis' }),
    required('threshold', 'gate', { role: 'entry' }),
    optional('stained_glass', 'emissive_panel', { role: 'identity', detail: detail('box', 'glow', [0, 2.4, 4.42], { size: [1.0, 1.45, 0.08] }) }),
  ]),
  industrial: blueprint('industrial site', [
    required('shed', 'wide_box', { role: 'mass' }),
    required('stack', 'cylinder', { role: 'identity' }),
    optional('warning_light', 'emissive_point', { role: 'state', detail: detail('sphere', 'glow', [-2.6, 5.6, -2.0], { radius: 0.14 }) }),
    optional('pipe_run', 'cylinder', { role: 'detail', detail: detail('cylinder', 'trim', [0.0, 2.1, 2.6], { radius: 0.08, height: 4.4, rotation: [Math.PI / 2, 0, Math.PI / 2] }) }),
  ]),
  furniture: blueprint('furniture', [
    required('support', 'legs_or_base', { role: 'support' }),
    required('surface', 'seat_or_tabletop', { role: 'function' }),
    optional('cushion_or_trim', 'accent_panel', { role: 'comfort', detail: detail('box', 'accent', [0, 1.05, 0.0], { size: [1.1, 0.12, 0.85] }) }),
  ]),
  tree: blueprint('tree', [
    required('trunk', 'cylinder', { role: 'support' }),
    required('canopy', 'sphere_or_cone', { role: 'identity' }),
    optional('root_flare', 'low_ring', { role: 'grounding', detail: detail('torus', 'trim', [0, 0.12, 0], { majorRadius: 0.38, minorRadius: 0.045 }) }),
  ]),
  plant: blueprint('plant cluster', [
    required('stems', 'thin_cylinders', { role: 'support' }),
    required('blooms_or_leaves', 'small_spheres', { role: 'identity' }),
    optional('glow_pollen', 'emissive_points', { role: 'atmosphere', detail: detail('sphere', 'glow', [0.35, 1.05, 0.25], { radius: 0.055 }) }),
  ]),
  gate: blueprint('threshold gate', [
    required('uprights', 'paired_supports', { role: 'support' }),
    required('lintel', 'top_beam', { role: 'threshold' }),
    optional('arch_curve', 'torus', { role: 'identity' }),
    optional('entry_glow', 'emissive_marker', { role: 'invitation', detail: detail('sphere', 'glow', [0.0, 2.1, 0.32], { radius: 0.16 }) }),
    optional('name_plate', 'accent_panel', { role: 'identity', detail: detail('box', 'accent', [0.0, 3.15, 0.36], { size: [1.15, 0.22, 0.08] }) }),
  ]),
  wall: blueprint('linear wall', [
    required('span', 'repeating_blocks', { role: 'boundary' }),
    required('end_posts', 'supports', { role: 'structure' }),
    optional('capstones', 'top_blocks', { role: 'silhouette' }),
    optional('damage_gap', 'broken_edge', { role: 'history', detail: detail('box', 'dark', [1.4, 1.45, 0.55], { size: [0.5, 0.35, 0.1], rotation: [0, 0, 0.18] }) }),
  ]),
  bridge: blueprint('crossing bridge', [
    required('deck', 'linear_platform', { role: 'path' }),
    required('supports', 'piers_or_chains', { role: 'structure' }),
    optional('rails', 'side_lines', { role: 'safety' }),
    optional('guide_lights', 'emissive_points', { role: 'wayfinding', detail: detail('sphere', 'glow', [-1.25, 0.82, 1.9], { radius: 0.1 }) }),
  ]),
  stairs: blueprint('stair path', [
    required('steps', 'stacked_boxes', { role: 'path' }),
    required('rise', 'height_gradient', { role: 'motion' }),
    optional('handrail', 'cylinder', { role: 'safety', detail: detail('cylinder', 'trim', [1.65, 1.0, 0.0], { radius: 0.045, height: 3.2, rotation: [0.85, 0, 0] }) }),
    optional('step_light', 'emissive_strip', { role: 'wayfinding', detail: detail('box', 'glow', [0.0, 0.42, 1.1], { size: [1.6, 0.05, 0.08] }) }),
  ]),
  monument: blueprint('monument', [
    required('plinth', 'stacked_base', { role: 'support' }),
    required('marker', 'vertical_mass', { role: 'memory' }),
    optional('inscription_panel', 'accent_panel', { role: 'identity', detail: detail('box', 'accent', [0, 1.2, 0.72], { size: [0.9, 0.34, 0.06] }) }),
    optional('offering_light', 'emissive_point', { role: 'atmosphere', detail: detail('sphere', 'glow', [-0.85, 0.58, 0.82], { radius: 0.1 }) }),
  ]),
  market: blueprint('market cluster', [
    required('stalls', 'repeated_booths', { role: 'commerce' }),
    required('canopies', 'cloth_roofs', { role: 'identity' }),
    optional('hanging_lights', 'emissive_points', { role: 'atmosphere', detail: detail('sphere', 'glow', [0.0, 2.1, 0.0], { radius: 0.11 }) }),
    optional('counter_goods', 'small_boxes', { role: 'scale-cue', detail: detail('box', 'accent', [-0.7, 1.1, 0.38], { size: [0.42, 0.18, 0.24] }) }),
  ]),
  water_ring: blueprint('water boundary', [
    required('water_loop', 'ring_channel', { role: 'boundary' }),
    required('banks', 'edge_strips', { role: 'grounding' }),
    optional('wet_highlight', 'specular_strip', { role: 'material', detail: detail('box', 'glow', [0, 0.18, 3.8], { size: [2.8, 0.04, 0.08] }) }),
  ]),
  prop: blueprint('object prop', [
    required('primary_volume', 'geometric_core', { role: 'mass' }),
    optional('secondary_volume', 'contrast_shape', { role: 'identity' }),
    optional('accent', 'material_cue', { role: 'readability', detail: detail('box', 'accent', [0, 1.34, 0.45], { size: [0.88, 0.14, 0.08] }) }),
  ]),
};

export const WORLD_BLUEPRINT_OVERRIDES = {
  castle: 'fortified',
  city_blocks: 'urban_block',
  building: 'urban_block',
  airport: 'terminal',
  station: 'terminal',
  train: 'vehicle',
  airplane: 'vehicle',
  spacecraft: 'vehicle',
  submarine: 'ship',
  robot: 'machine',
  door: 'gate',
  portal: 'gate',
  shrine_gate: 'gate',
  wall: 'wall',
  moat: 'water_ring',
  drawbridge: 'bridge',
  fountain: 'monument',
  classroom: 'room_set',
  restaurant: 'room_set',
  office: 'room_set',
  museum: 'room_set',
  theater: 'room_set',
  hospital: 'room_set',
};

export const WORLD_PART_VOCABULARY = Object.freeze(Object.entries(WORLD_BLUEPRINTS).flatMap(([blueprintId, bp]) => (
  bp.parts.map((part) => ({
    partId: `${blueprintId}:${part.id}`,
    localPartId: part.id,
    blueprintId,
    type: part.type,
    role: part.role || 'detail',
    required: !!part.required,
  }))
)));

export function blueprint(label, parts) {
  return { label, parts };
}

export function required(id, type, opts = {}) {
  return { id, type, required: true, ...opts };
}

export function optional(id, type, opts = {}) {
  return { id, type, required: false, ...opts };
}

export function detail(kind, materialRole, position, opts = {}) {
  return { kind, materialRole, position, ...opts };
}
