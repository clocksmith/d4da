import {
  detectBiome,
  detectCameraIntent,
  detectFeatures,
  detectTimeOfDay,
} from './sceneprops.js';
import { scoreIntentFidelity as scorePlanIntentFidelity } from './intent-fidelity.js';
import { buildWorldPlan } from './intent-world.js';

const FEATURE_EXPECTATIONS = [
  ['hasEiffelTower', 'eiffel tower', ['scene/eiffel-tower'], ['eiffel_iron']],
  ['hasCrossing', 'street crossing', ['scene/crossing'], ['crosswalk_paint', 'traffic_signal']],
  ['hasMars', 'mars', [], ['ground_volcanic']],
  ['hasTwoMoons', 'two moons', ['scene/celestial'], ['moon_disc'], (ctx) => ctx.countMeshesByMaterial('moon_disc') >= 2],
  ['hasFlyingIslands', 'flying islands', ['scene/flying-islands'], ['island_earth', 'island_grass']],
  ['hasBedroom', 'bedroom', ['scene/bedroom'], ['bed_blanket', 'toy_red', 'room_wall']],
  ['hasUnderwater', 'underwater', ['scene/coral-reef'], ['ground_seafloor', 'coral_pink', 'kelp_green']],
  ['hasCoral', 'coral reef', ['scene/coral-reef'], ['coral_pink', 'coral_blue']],
  ['hasFish', 'fish', ['scene/fish'], ['fish_glow']],
  ['hasSubmarine', 'submarine', ['scene/submarine'], ['rusted_metal']],
  ['hasVoid', 'void', [], ['ground_void_white', 'void_white']],
  ['hasDoor', 'door', ['scene/red-door'], ['door_red', 'semantic_door_red']],
  ['hasVillage', 'village', ['scene/village'], ['village_roof']],
  ['hasSubway', 'subway', ['scene/subway'], ['subway_concrete', 'rail_steel']],
  ['hasClockTower', 'clock tower', ['scene/clocktower'], ['clocktower_stone', 'clock_face']],
  ['hasCabin', 'cabin', ['scene/cabin'], ['cabin_wood', 'window_warm']],
  ['hasLake', 'water body', ['scene/lake'], ['lake_water']],
  ['hasMoon', 'moon', ['scene/celestial'], ['moon_disc']],
  ['hasSunBody', 'sun', ['scene/celestial'], ['sun_disc']],
  ['hasFire', 'fire', ['scene/scatter-fire'], ['fire', 'lava_glow']],
  ['hasFireflies', 'fireflies', ['scene/scatter-fireflies'], ['firefly']],
  ['hasTowers', 'towers', ['scene/tower-ring'], ['tower_metal', 'obsidian_black']],
  ['hasArch', 'arch', ['scene/arch'], ['arch_stone']],
  ['hasRing', 'stone circle', ['scene/stone-circle'], ['ground_rock']],
  ['hasNeon', 'neon', ['scene/neon-pillars', 'scene/scatter-citylights'], ['neon_green', 'neon_pink', 'neon_blue']],
  ['hasRain', 'rain', [], [], (ctx) => ctx.weather === 'rain' || ctx.weather === 'storm' || ctx.hasParticle('rain')],
  ['hasSnowfall', 'snowfall', [], [], (ctx) => ctx.weather === 'snow' || ctx.hasParticle('snow')],
  ['hasTemple', 'temple', ['scene/temple'], ['temple_stone']],
  ['hasLighthouse', 'lighthouse', ['scene/lighthouse'], ['lighthouse_stone', 'lighthouse_beacon']],
  ['hasWindmill', 'windmill', ['scene/windmill'], ['windmill_wood', 'windmill_sail']],
  ['hasRuins', 'ruins', ['scene/ruins'], ['ruin_stone']],
  ['hasStatue', 'statue', ['scene/statue'], ['statue_stone']],
  ['hasBridge', 'bridge', ['scene/bridge'], ['bridge_stone']],
  ['hasFountain', 'fountain', ['scene/fountain'], ['fountain_water', 'fountain_stone']],
  ['hasDock', 'dock', ['scene/dock'], ['dock_wood']],
  ['hasBoat', 'boat', ['scene/boat'], ['boat_wood']],
  ['hasDeadTrees', 'dead trees', ['scene/scatter-deadtrees'], ['dead_wood']],
  ['hasCherryBlossom', 'cherry blossom', ['scene/scatter-cherryblossom'], ['cherry_blossom']],
  ['hasMushrooms', 'mushrooms', ['scene/scatter-mushrooms'], ['mushroom_cap']],
  ['hasWaterfall', 'waterfall', ['scene/waterfall'], ['waterfall_water']],
  ['hasAurora', 'aurora', ['scene/aurora'], ['aurora_curtain']],
  ['hasLightning', 'lightning', [], [], (ctx) => ctx.weather === 'storm' && ctx.hasLightSource('lightning')],
  ['hasCrystals', 'crystals', ['scene/scatter-crystals'], ['crystal_blue']],
  ['hasGodRays', 'god rays', ['scene/godrays'], ['godray_glow']],
  ['hasStars', 'stars', ['scene/stars'], ['star_glow']],
  ['hasLanterns', 'lanterns', ['scene/scatter-lanterns'], ['lantern_glow']],
  ['hasGraves', 'graves', ['scene/scatter-graves'], ['grave_stone']],
  ['hasSnowman', 'snowman', ['scene/snowman'], ['snowman_snow']],
  ['hasFlag', 'flag', ['scene/flag'], ['flag_cloth']],
  ['hasRoad', 'road', ['scene/road', 'scene/crossing'], ['road_dirt', 'road_asphalt']],
];

const PROPER_NOUN_PATTERNS = [
  ['eiffel/paris', /\b(eiffel|paris)\b/, ['hasEiffelTower']],
  ['tokyo/shibuya', /\b(tokyo|shibuya)\b/, ['hasCrossing']],
  ['mars', /\b(mars|martian|red planet)\b/, ['hasMars']],
  ['ghibli', /\b(ghibli)\b/, ['hasFlyingIslands']],
];

const TREELESS_BIOMES = new Set(['city', 'cave', 'room', 'void', 'underwater', 'sky']);

const WORLD_OBJECT_MATERIALS = {
  hourglass: ['hourglass_frame', 'hourglass_glass'],
  eclipse: ['eclipse_corona', 'eclipse_black'],
  robot: ['robot_body', 'robot_eye_glow'],
  portal: ['semantic_portal_glow'],
  door: ['semantic_door_red', 'door_red'],
  kitchen: ['kitchen_wall', 'kitchen_wood'],
  table: ['semantic_table_wood', 'kitchen_wood'],
  library: ['library_shelf', 'book_red', 'book_blue'],
  candles: ['candle_wax', 'fire'],
  spaceship_corridor: ['spaceship_hull', 'warning_blue'],
  ziggurat: ['ziggurat_stone'],
  gas_station: ['gas_concrete', 'gas_sign_glow'],
  city_blocks: ['semantic_city_building', 'semantic_city_window_warm'],
  building: ['semantic_city_building', 'semantic_city_window_warm'],
  castle: ['castle_stone'],
  moat: ['semantic_moat_water', 'semantic_moat_bank'],
  drawbridge: ['semantic_drawbridge_wood', 'semantic_drawbridge_chain', 'bridge_stone'],
  fountain: ['fountain_stone', 'fountain_water'],
  maze: ['maze_hedge'],
  garden: ['maze_hedge'],
  station: ['semantic_station_concrete', 'semantic_station_steel'],
  airport: ['semantic_station_concrete', 'semantic_station_steel', 'road_asphalt'],
  observatory: ['observatory_wall', 'observatory_dome', 'observatory_lens'],
  lab: ['lab_wall', 'lab_glass', 'lab_fluid_glow'],
  greenhouse: ['lab_glass', 'semantic_plant_green'],
  classroom: ['roomset_wall', 'classroom_board', 'classroom_desk'],
  restaurant: ['roomset_wall', 'restaurant_table', 'restaurant_warm_light'],
  office: ['roomset_wall', 'office_desk', 'office_monitor'],
  museum: ['roomset_wall', 'museum_frame', 'museum_plinth'],
  theater: ['roomset_wall', 'theater_curtain', 'theater_stage'],
  hospital: ['roomset_wall', 'hospital_bed', 'hospital_monitor'],
  island: ['semantic_island_sand', 'lake_water'],
  palm_tree: ['semantic_palm_bark', 'semantic_palm_frond'],
  airplane: ['airplane_metal'],
  research_base: ['base_wall', 'satellite_dish'],
  shrine_gate: ['torii_red', 'torii_dark'],
  bamboo: ['bamboo_green'],
  tower: ['semantic_tower_stone'],
  house: ['semantic_house_wall', 'semantic_house_roof'],
  barn: ['semantic_house_wall', 'semantic_house_roof'],
  factory: ['semantic_factory_wall', 'semantic_factory_metal'],
  sacred_building: ['semantic_sacred_stone'],
  monument: ['semantic_monument_stone'],
  gate: ['semantic_gate_stone'],
  wall: ['semantic_wall_stone'],
  market: ['semantic_market_wood', 'semantic_market_cloth'],
  chair: ['semantic_furniture_wood'],
  bed: ['semantic_bed_blanket', 'bed_blanket'],
  window: ['semantic_window_glow', 'window_warm', 'moon_window_glow'],
  toy: ['semantic_toy_red', 'toy_red'],
  shelves: ['semantic_furniture_wood'],
  ship: ['semantic_ship_wood', 'semantic_ship_sail'],
  vehicle: ['semantic_vehicle_body'],
  train: ['semantic_vehicle_body'],
  spacecraft: ['semantic_vehicle_body'],
  machine: ['semantic_machine_metal', 'semantic_machine_glow'],
  tree: ['semantic_tree_bark', 'semantic_tree_leaves'],
  flower: ['semantic_plant_green', 'semantic_flower_bloom'],
  rock_formation: ['semantic_tower_stone', 'ground_rock'],
  creature: ['semantic_creature_body'],
};

const WORLD_ASSEMBLY_MATERIALS = {
  fortified: ['castle_stone'],
  tower: ['semantic_tower_stone'],
  house: ['semantic_house_wall', 'semantic_house_roof'],
  industrial: ['semantic_factory_wall', 'semantic_factory_metal'],
  sacred: ['semantic_sacred_stone'],
  monument: ['semantic_monument_stone'],
  gate: ['semantic_gate_stone'],
  wall: ['semantic_wall_stone'],
  urban_block: ['semantic_city_building', 'semantic_city_window_warm'],
  market: ['semantic_market_wood', 'semantic_market_cloth'],
  terminal: ['semantic_station_concrete', 'semantic_station_steel'],
  observatory: ['observatory_wall', 'observatory_dome', 'observatory_lens'],
  lab: ['lab_wall', 'lab_glass', 'lab_fluid_glow'],
  room_set: ['roomset_wall'],
  furniture: ['semantic_furniture_wood'],
  corridor: ['spaceship_hull'],
  water_ring: ['semantic_moat_water', 'semantic_moat_bank'],
  bridge: ['semantic_drawbridge_wood', 'bridge_stone'],
  stairs: ['semantic_stair_stone'],
  fountain: ['fountain_stone', 'fountain_water'],
  wall_feature: ['semantic_window_glow', 'window_warm'],
  toy: ['semantic_toy_red', 'toy_red'],
  ship: ['semantic_ship_wood', 'semantic_ship_sail'],
  vehicle: ['semantic_vehicle_body'],
  machine: ['semantic_machine_metal', 'semantic_machine_glow'],
  tree: ['semantic_tree_bark', 'semantic_tree_leaves'],
  plant: ['semantic_plant_green', 'semantic_flower_bloom'],
  creature: ['semantic_creature_body'],
  prop: [],
};

export function scoreSpec(spec, context = {}) {
  if (!spec || typeof spec !== 'object') {
    return { score: 0, reasons: ['no spec'] };
  }
  const reasons = [];
  let score = 100;

  if (!spec.sky) { score -= 20; reasons.push('missing sky'); }
  if (!spec.light) { score -= 20; reasons.push('missing light'); }
  if (!spec.ground) { score -= 25; reasons.push('missing ground'); }
  if (!spec.camera) { score -= 5; reasons.push('missing camera'); }

  const meshes = Array.isArray(spec.meshes) ? spec.meshes.length : 0;
  const scatters = Array.isArray(spec.scatters) ? spec.scatters.length : 0;
  const assetMeshes = Array.isArray(spec.meshes) ? spec.meshes.filter((m) => m.kind === 'asset').length : 0;
  if (meshes + scatters === 0) { score -= 15; reasons.push('no meshes or scatters'); }
  if (meshes + scatters > 0 && meshes + scatters < 2) { score -= 5; reasons.push('low element count'); }
  const intentionalMinimal = spec.environment?.biome === 'void';
  if (!intentionalMinimal && assetMeshes === 0 && meshes + scatters < 6) { score -= 5; reasons.push('no hero assets'); }

  const materials = spec.materials && typeof spec.materials === 'object' ? Object.keys(spec.materials).length : 0;
  if (materials < 2) { score -= 5; reasons.push('few materials'); }

  const fogIntended = spec.environment?.weather === 'fog';
  const fogLimit = fogIntended ? 0.12 : 0.05;
  if (spec.fog && spec.fog.density > fogLimit) { score -= 5; reasons.push('fog density may be too high'); }

  if (spec.environment) {
    if (!spec.environment.time) { score -= 3; reasons.push('environment missing time'); }
    if (!spec.environment.biome) { score -= 3; reasons.push('environment missing biome'); }
  } else {
    score -= 4; reasons.push('no environment block');
  }

  const lights = Array.isArray(spec.lights) ? spec.lights.length : 0;
  if (spec.environment?.time === 'night' && lights === 0) { score -= 8; reasons.push('night scene with no lights'); }
  if ((spec.environment?.time === 'dusk' || spec.environment?.time === 'midnight') && spec.render?.bloomIntensity < 0.25) {
    score -= 4; reasons.push('low-light scene without bloom');
  }
  if (!spec.render?.taa) { score -= 3; reasons.push('taa disabled'); }
  if ((spec.environment?.weather === 'snow' || spec.environment?.weather === 'rain' || spec.environment?.weather === 'storm' || spec.environment?.weather === 'fog') && (!Array.isArray(spec.particles) || spec.particles.length === 0)) {
    score -= 4; reasons.push('weather without particles');
  }

  if (spec.render?.exposure != null && (spec.render.exposure <= 0.05 || spec.render.exposure >= 8)) {
    score -= 4; reasons.push('exposure out of practical range');
  }

  if (Array.isArray(spec.scatters)) {
    for (const s of spec.scatters) {
      if (s.layout?.count > 4000) { score -= 3; reasons.push('scatter count near max'); break; }
    }
  }

  const intentText = context.intentText || spec.style || '';
  if (intentText) {
    const fidelity = scoreIntentFidelity(spec, context, intentText);
    score -= fidelity.penalty;
    reasons.push(...fidelity.reasons);
    const planFidelity = scorePlanIntentFidelity({
      intentText,
      worldPlan: context.provenance?.worldPlan || null,
      spec,
      nodes: context.nodes || [],
    });
    if (planFidelity.score < 92) {
      const penalty = Math.ceil((92 - planFidelity.score) / 5);
      score -= penalty;
      reasons.push(`intent fidelity ${planFidelity.score}: ${planFidelity.reasons.slice(0, 3).join('; ')}`);
    }
  }

  return { score: Math.max(0, Math.round(score)), reasons };
}

function scoreIntentFidelity(spec, context, intentText) {
  const reasons = [];
  let penalty = 0;
  const provenance = context.provenance || {
    biome: spec.environment?.biome || detectBiome(intentText),
    time: spec.environment?.time || detectTimeOfDay(intentText),
    cameraIntent: detectCameraIntent(intentText),
    features: detectFeatures(intentText),
  };
  const worldPlan = provenance.worldPlan || buildWorldPlan(intentText);
  const features = provenance.features || detectFeatures(intentText);
  const nodeIds = new Set((context.nodes || []).map((n) => typeof n === 'string' ? n : n.componentId));
  const materialIds = new Set(Object.keys(spec.materials || {}));
  const ctx = buildEvidenceContext(spec, nodeIds, materialIds);

  const expectedBiome = worldPlan.biome || detectBiome(intentText);
  if (expectedBiome && provenance.biome && expectedBiome !== provenance.biome) {
    penalty += 8;
    reasons.push(`biome mismatch: ${provenance.biome} != ${expectedBiome}`);
  }

  const expectedTime = worldPlan.time || detectTimeOfDay(intentText);
  if (expectedTime && provenance.time && expectedTime !== provenance.time) {
    penalty += 6;
    reasons.push(`time mismatch: ${provenance.time} != ${expectedTime}`);
  }

  if (TREELESS_BIOMES.has(provenance.biome) && (nodeIds.has('scene/scatter-trees') || materialIds.has('pine_needles') || materialIds.has('palm_bark'))) {
    penalty += 8;
    reasons.push(`biome ${provenance.biome} should not emit default tree scatter`);
  }

  for (const [key, label, componentIds, materialKeys, custom] of FEATURE_EXPECTATIONS) {
    if (!features[key]) continue;
    const matched = (componentIds || []).some((id) => nodeIds.has(id))
      || (materialKeys || []).some((id) => materialIds.has(id))
      || (typeof custom === 'function' && custom(ctx));
    if (!matched) {
      penalty += key === 'hasTwoMoons' ? 10 : 7;
      reasons.push(`unmatched intent: ${label}`);
    }
  }

  for (const [label, pattern, featureKeys] of PROPER_NOUN_PATTERNS) {
    if (!pattern.test(intentText.toLowerCase())) continue;
    const matched = featureKeys.some((key) => features[key]);
    if (!matched || provenance.biome === 'forest') {
      penalty += 14;
      reasons.push(`proper noun unresolved: ${label}`);
    }
  }

  for (const obj of worldPlan.objects || []) {
    const materialKeys = WORLD_OBJECT_MATERIALS[obj.kind] || WORLD_ASSEMBLY_MATERIALS[obj.assembly] || [];
    if (!materialKeys.length) continue;
    const matched = materialKeys.some((id) => materialIds.has(id));
    if (!matched) {
      penalty += 7;
      reasons.push(`unmatched world object: ${obj.label}`);
    }
  }

  const unresolved = (worldPlan.unresolvedTerms || []).filter((t) => t.length >= 4);
  if (unresolved.length) {
    penalty += Math.min(15, unresolved.length * 3);
    reasons.push(`unresolved intent terms: ${unresolved.slice(0, 5).join(', ')}`);
  }

  const cameraIntent = provenance.cameraIntent || detectCameraIntent(intentText);
  if (cameraIntent && cameraIntent !== 'hero' && spec.camera) {
    const y = Array.isArray(spec.camera.position) ? spec.camera.position[1] : null;
    const fov = spec.camera.fov ?? 52;
    const ok = cameraIntent === 'low'
      ? y != null && y <= 1.2
      : cameraIntent === 'overhead'
        ? y != null && y >= 20
        : cameraIntent === 'firstPerson'
          ? y != null && y >= 1.3 && y <= 2.2
          : cameraIntent === 'close'
            ? fov <= 46
            : cameraIntent === 'wide'
              ? fov >= 56
              : true;
    if (!ok) {
      penalty += 6;
      reasons.push(`camera intent missed: ${cameraIntent}`);
    }
  }

  return { penalty, reasons };
}

function buildEvidenceContext(spec, nodeIds, materialIds) {
  const lights = Array.isArray(spec.lights) ? spec.lights : [];
  const particles = Array.isArray(spec.particles) ? spec.particles : [];
  const meshes = Array.isArray(spec.meshes) ? spec.meshes : [];
  return {
    weather: spec.environment?.weather || null,
    hasNode: (id) => nodeIds.has(id),
    hasMaterial: (id) => materialIds.has(id),
    hasParticle: (preset) => particles.some((p) => p.preset === preset),
    hasLightSource: (needle) => lights.some((l) => String(l.source || '').includes(needle)),
    countMeshesByMaterial: (id) => meshes.filter((m) => m.materialId === id).length,
  };
}
