import { compose } from './compose.js';
import { compileToSpec } from './compile.js';
import { validateSpec } from './validate.js';
import { synthesizeV3 } from './synthesize-v3.js';
import { scoreSpec } from './quality-scorer.js';

export const KNOWN_GOOD_INTENTS = [
  {
    id: 'snowy_forest_dusk_cabin',
    intent: 'snowy pine forest at dusk with a warm-lit cabin and fireflies',
    seed: 1,
    expected: {
      biome: 'snow',
      time: 'dusk',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/cabin', 'scene/scatter-fireflies', 'scene/scatter-trees'],
      minMeshes: 3,
      minScatters: 2,
      materials: ['ground_snow', 'pine_needles', 'cabin_wood', 'window_warm', 'firefly'],
    },
  },
  {
    id: 'cyberpunk_midnight_city',
    intent: 'cyberpunk metropolis at midnight with skyscraper window lights',
    seed: 2,
    expected: {
      biome: 'city',
      time: 'midnight',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/neon-pillars', 'scene/tower-ring', 'scene/scatter-citylights'],
      minMeshes: 8,
      minScatters: 0,
      materials: ['ground_concrete', 'neon_green', 'neon_pink', 'tower_metal', 'window_warm'],
    },
  },
  {
    id: 'volcanic_mars_towers',
    intent: 'volcanic mars with lava and obsidian towers',
    seed: 3,
    expected: {
      biome: 'volcanic',
      time: 'dusk',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/scatter-fire', 'scene/tower-ring', 'scene/scatter-trees'],
      minMeshes: 4,
      minScatters: 2,
      materials: ['ground_volcanic', 'charred_wood', 'fire'],
    },
  },
  {
    id: 'overcast_coast_dawn_lake',
    intent: 'overcast coast at dawn with palm trees and a quiet lake',
    seed: 4,
    expected: {
      biome: 'coast',
      time: 'dawn',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/lake', 'scene/scatter-trees'],
      minMeshes: 1,
      minScatters: 1,
      materials: ['ground_sand', 'palm_bark', 'lake_water'],
    },
  },
  {
    id: 'alpine_noon_stone_circle',
    intent: 'alpine mountain ridge at noon with a stone circle',
    seed: 5,
    expected: {
      biome: 'mountain',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/stone-circle', 'scene/scatter-trees'],
      minMeshes: 12,
      minScatters: 1,
      materials: ['ground_rock', 'alpine_needles'],
    },
  },
  {
    id: 'desert_sunset_arch',
    intent: 'desert at sunset with a torus arch',
    seed: 6,
    expected: {
      biome: 'desert',
      time: 'dusk',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/arch', 'scene/scatter-trees'],
      minMeshes: 1,
      minScatters: 1,
      materials: ['ground_sand', 'palm_bark'],
    },
  },
  {
    id: 'foggy_meadow_dawn_fireflies',
    intent: 'foggy meadow at dawn with magical fireflies',
    seed: 7,
    expected: {
      biome: 'meadow',
      time: 'dawn',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/scatter-fireflies', 'scene/scatter-trees'],
      minMeshes: 0,
      minScatters: 2,
      materials: ['ground_grass', 'flower', 'firefly'],
    },
  },
  {
    id: 'cave_underground_dungeon',
    intent: 'underground dungeon cave',
    seed: 8,
    expected: {
      biome: 'cave',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera'],
      minMeshes: 0,
      minScatters: 0,
      materials: ['ground_rock'],
    },
  },
  {
    id: 'eiffel_tower_dawn',
    intent: 'Eiffel tower at dawn in Paris',
    seed: 9,
    expected: {
      biome: 'city',
      time: 'dawn',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/eiffel-tower', 'scene/scatter-citylights'],
      minMeshes: 12,
      minScatters: 0,
      materials: ['ground_concrete', 'eiffel_iron', 'eiffel_lamps'],
    },
  },
  {
    id: 'tokyo_shibuya_rain',
    intent: 'Tokyo Shibuya crossing in the rain',
    seed: 10,
    expected: {
      biome: 'city',
      time: 'night',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/crossing', 'scene/scatter-citylights'],
      minMeshes: 20,
      minScatters: 0,
      materials: ['ground_concrete', 'road_asphalt', 'crosswalk_paint', 'traffic_signal'],
    },
  },
  {
    id: 'mars_two_moons',
    intent: 'Mars red rocky landscape with two moons',
    seed: 11,
    expected: {
      biome: 'volcanic',
      time: 'dusk',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/celestial'],
      minMeshes: 2,
      minScatters: 1,
      materials: ['ground_volcanic', 'moon_disc'],
    },
  },
  {
    id: 'ghibli_flying_islands',
    intent: 'Studio Ghibli flying islands with soft clouds',
    seed: 12,
    expected: {
      biome: 'sky',
      time: 'overcast',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/flying-islands'],
      minMeshes: 8,
      minScatters: 0,
      materials: ['ground_clouds', 'island_earth', 'island_grass', 'cloud_soft'],
    },
  },
  {
    id: 'child_bedroom_toys',
    intent: "child's bedroom with toys",
    seed: 13,
    expected: {
      biome: 'room',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/bedroom'],
      minMeshes: 12,
      minScatters: 0,
      materials: ['ground_wood_floor', 'room_wall', 'bed_blanket', 'toy_red'],
    },
  },
  {
    id: 'relational_bedroom_bed_window_toys',
    intent: "child's bedroom with bed by the window and toys",
    seed: 53,
    expected: {
      biome: 'room',
      time: 'noon',
      intentState: { domain: 'interior_room', sceneFunction: 'dwelling', spatialForm: 'room_shell', layoutMode: 'room_shell', typedIncludes: 'window:wall_feature' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/bedroom', 'scene/world-objects'],
      objectKinds: ['bed', 'window', 'toy'],
      objectLayouts: [
        { kind: 'bed', anchorIncludes: 'beside:window' },
      ],
      maxUnresolvedTerms: 0,
      minDeterministicRatio: 0.95,
      maxResidualTerms: 0,
      minIntentFidelity: 98,
      frameIds: ['lived_in_bedroom'],
      minQuality: 98,
      minMeshes: 24,
      materials: ['ground_wood_floor', 'room_wall', 'bed_blanket', 'semantic_bed_blanket', 'semantic_window_glow', 'semantic_toy_red'],
    },
  },
  {
    id: 'underwater_coral_fish',
    intent: 'underwater coral reef with bioluminescent fish',
    seed: 14,
    expected: {
      biome: 'underwater',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/coral-reef', 'scene/fish'],
      minMeshes: 25,
      minScatters: 1,
      materials: ['ground_seafloor', 'coral_pink', 'coral_blue', 'fish_glow'],
    },
  },
  {
    id: 'white_void_red_door',
    intent: 'endless white void with a single red door',
    seed: 15,
    expected: {
      biome: 'void',
      time: 'overcast',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/red-door'],
      minMeshes: 5,
      minScatters: 0,
      materials: ['ground_void_white', 'door_red'],
    },
  },
  {
    id: 'rusted_submarine_shallow_water',
    intent: 'rusted submarine sunken in shallow water',
    seed: 16,
    expected: {
      biome: 'underwater',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/submarine', 'scene/coral-reef'],
      minMeshes: 8,
      minScatters: 1,
      materials: ['ground_seafloor', 'rusted_metal', 'submarine_glass'],
    },
  },
  {
    id: 'clocktower_lightning',
    intent: 'gothic clock tower struck by lightning in a thunderstorm',
    seed: 17,
    expected: {
      biome: 'forest',
      time: 'overcast',
      weather: 'storm',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/clocktower', 'scene/scatter-trees'],
      minMeshes: 6,
      minScatters: 1,
      materials: ['ground_grass', 'clocktower_stone', 'clock_face'],
    },
  },
  {
    id: 'snowman_flag',
    intent: 'snowman beside a flag in a snowy field',
    seed: 18,
    expected: {
      biome: 'snow',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/snowman', 'scene/flag', 'scene/scatter-trees'],
      minMeshes: 8,
      minScatters: 1,
      materials: ['ground_snow', 'snowman_snow', 'flag_cloth'],
    },
  },
  {
    id: 'starry_godrays_cabin',
    intent: 'starry sky with god rays over a cabin',
    seed: 19,
    expected: {
      biome: 'forest',
      time: 'night',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/cabin', 'scene/stars', 'scene/godrays', 'scene/celestial'],
      minMeshes: 70,
      minScatters: 1,
      materials: ['ground_grass', 'cabin_wood', 'star_glow', 'godray_glow'],
    },
  },
  {
    id: 'low_camera_void_door',
    intent: "ant's view in an endless white void with a single red door",
    seed: 20,
    expected: {
      biome: 'void',
      time: 'overcast',
      cameraIntent: 'low',
      maxCameraY: 1.2,
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/red-door'],
      minMeshes: 5,
      minScatters: 0,
      materials: ['ground_void_white', 'door_red'],
    },
  },
  {
    id: 'semantic_hourglass_eclipse',
    intent: 'giant glass hourglass in a black desert under a green eclipse',
    seed: 21,
    expected: {
      biome: 'desert',
      time: 'dusk',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/celestial'],
      objectKinds: ['hourglass', 'eclipse'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 10,
      materials: ['ground_sand', 'hourglass_frame', 'hourglass_glass', 'eclipse_corona'],
    },
  },
  {
    id: 'semantic_robot_portal_alley',
    intent: 'broken robot beside a glowing portal in a rainy alley',
    seed: 22,
    expected: {
      biome: 'city',
      time: 'overcast',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/arch', 'scene/road'],
      objectKinds: ['robot', 'portal'],
      objectLayouts: [
        { kind: 'robot', nearKind: 'portal', maxDistance: 4.5 },
      ],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 14,
      materials: ['ground_concrete', 'robot_body', 'robot_eye_glow', 'semantic_portal_glow'],
    },
  },
  {
    id: 'semantic_three_doors_ocean',
    intent: 'three red doors floating above a white ocean',
    seed: 23,
    expected: {
      biome: 'coast',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/lake'],
      notComponentIds: ['scene/red-door'],
      objectKinds: ['door'],
      objectLayouts: [
        { kind: 'door', minY: 1.0, anchorIncludes: 'floating' },
      ],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 8,
      materials: ['ground_sand', 'lake_water', 'semantic_door_red'],
    },
  },
  {
    id: 'semantic_kitchen_moonlight',
    intent: 'cozy kitchen interior with a wooden table and moonlight through the window',
    seed: 24,
    expected: {
      biome: 'room',
      time: 'night',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/celestial'],
      objectKinds: ['kitchen', 'table'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 10,
      materials: ['ground_wood_floor', 'kitchen_wall', 'kitchen_wood', 'semantic_table_wood'],
    },
  },
  {
    id: 'semantic_ziggurat_torches',
    intent: 'ancient ziggurat with stairs and torches at sunset',
    seed: 25,
    expected: {
      biome: 'desert',
      time: 'dusk',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/scatter-fire', 'scene/temple'],
      objectKinds: ['ziggurat'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 10,
      materials: ['ground_sand', 'ziggurat_stone', 'fire'],
    },
  },
  {
    id: 'semantic_spaceship_corridor',
    intent: 'first person inside a spaceship corridor with blue warning lights',
    seed: 26,
    expected: {
      biome: 'room',
      time: 'night',
      cameraIntent: 'firstPerson',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/neon-pillars'],
      objectKinds: ['spaceship_corridor'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 10,
      materials: ['ground_wood_floor', 'spaceship_hull', 'warning_blue'],
    },
  },
  {
    id: 'semantic_library_candles',
    intent: 'haunted library with candles and floating books',
    seed: 27,
    expected: {
      biome: 'room',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/scatter-fire'],
      objectKinds: ['library', 'candles'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 20,
      materials: ['ground_wood_floor', 'library_shelf', 'book_red', 'candle_wax'],
    },
  },
  {
    id: 'semantic_research_base_aurora',
    intent: 'arctic research base with satellite dishes and aurora',
    seed: 28,
    expected: {
      biome: 'snow',
      time: 'night',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/aurora'],
      objectKinds: ['research_base'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 8,
      materials: ['ground_snow', 'base_wall', 'satellite_dish', 'aurora_curtain'],
    },
  },
  {
    id: 'typo_castle_hill',
    intent: 'astlee on a hill',
    seed: 29,
    expected: {
      biome: 'mountain',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['castle'],
      objectLayouts: [
        { kind: 'castle', minY: 0.8, anchorIncludes: 'high-ground' },
      ],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 10,
      materials: ['ground_rock', 'castle_stone'],
    },
  },
  {
    id: 'typo_castle_transposition',
    intent: 'caslte on a ridge',
    seed: 30,
    expected: {
      biome: 'mountain',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      notComponentIds: ['scene/bridge'],
      objectKinds: ['castle'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 10,
      materials: ['ground_rock', 'castle_stone'],
    },
  },
  {
    id: 'typo_castle_with_synonym',
    intent: 'castel fortress on a cliff',
    seed: 31,
    expected: {
      biome: 'mountain',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['castle'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 10,
      materials: ['ground_rock', 'castle_stone'],
    },
  },
  {
    id: 'relational_castle_moat_drawbridge',
    intent: 'castle with a moat and drawbridge on a hill',
    seed: 52,
    expected: {
      biome: 'mountain',
      time: 'noon',
      intentState: { domain: 'outdoor_natural', sceneFunction: 'fortification', spatialForm: 'landmark_on_high_ground', layoutMode: 'landmark_high', typedIncludes: 'moat:water_ring' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['castle', 'moat', 'drawbridge'],
      objectLayouts: [
        { kind: 'castle', minY: 0.8, anchorIncludes: 'high-ground' },
        { kind: 'moat', anchorIncludes: 'around:castle' },
        { kind: 'drawbridge', anchorIncludes: 'front:castle' },
      ],
      maxUnresolvedTerms: 0,
      minDeterministicRatio: 0.95,
      maxResidualTerms: 0,
      minIntentFidelity: 98,
      frameIds: ['defended_landmark'],
      minQuality: 98,
      minMeshes: 24,
      materials: ['ground_rock', 'castle_stone', 'semantic_moat_water', 'semantic_drawbridge_wood'],
    },
  },
  {
    id: 'tree_citadel_ramparts',
    intent: 'crumbling citadel with ramparts on a ridge',
    seed: 32,
    expected: {
      biome: 'mountain',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/ruins'],
      objectKinds: ['castle'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 20,
      materials: ['ground_rock', 'castle_stone', 'ruin_stone'],
    },
  },
  {
    id: 'tree_factory_canal',
    intent: 'factory with smokestacks beside a canal',
    seed: 33,
    expected: {
      biome: 'city',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/lake'],
      objectKinds: ['factory'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 20,
      materials: ['ground_concrete', 'semantic_factory_wall', 'semantic_factory_metal', 'lake_water'],
    },
  },
  {
    id: 'tree_dragon_obelisk_canyon',
    intent: 'dragon circling an obelisk in a canyon',
    seed: 34,
    expected: {
      biome: 'mountain',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/scatter-rocks'],
      objectKinds: ['creature', 'tower'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 18,
      materials: ['ground_rock', 'semantic_creature_body', 'semantic_tower_stone'],
    },
  },
  {
    id: 'tree_pirate_ship_harbor',
    intent: 'pirate ship in a foggy harbor',
    seed: 35,
    expected: {
      biome: 'coast',
      time: 'overcast',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/lake', 'scene/dock'],
      objectKinds: ['ship'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 12,
      materials: ['ground_sand', 'semantic_ship_wood', 'semantic_ship_sail', 'lake_water'],
    },
  },
  {
    id: 'tree_throne_reactor_room',
    intent: 'throne room with shelves and a glowing reactor',
    seed: 36,
    expected: {
      biome: 'room',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/neon-pillars'],
      objectKinds: ['chair', 'shelves', 'machine'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 12,
      materials: ['ground_wood_floor', 'semantic_furniture_wood', 'semantic_machine_metal', 'semantic_machine_glow'],
    },
  },
  {
    id: 'tree_market_lanterns_rain',
    intent: 'market stalls and lanterns on a rainy street',
    seed: 37,
    expected: {
      biome: 'city',
      time: 'overcast',
      weather: 'rain',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/road', 'scene/scatter-lanterns'],
      objectKinds: ['market'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 18,
      materials: ['ground_concrete', 'semantic_market_wood', 'semantic_market_cloth', 'lantern_glow'],
    },
  },
  {
    id: 'relational_market_around_fountain',
    intent: 'market around a fountain at night',
    seed: 54,
    expected: {
      biome: 'city',
      time: 'night',
      intentState: { domain: 'built_urban', sceneFunction: 'market', spatialForm: 'plaza_cluster', layoutMode: 'plaza_cluster', typedIncludes: 'fountain:fountain' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/road', 'scene/scatter-lanterns', 'scene/fountain'],
      objectKinds: ['market', 'fountain'],
      objectLayouts: [
        { kind: 'market', anchorIncludes: 'around:fountain' },
      ],
      maxUnresolvedTerms: 0,
      minDeterministicRatio: 0.95,
      maxResidualTerms: 0,
      minIntentFidelity: 98,
      frameIds: ['market_plaza'],
      minQuality: 98,
      minMeshes: 20,
      materials: ['ground_concrete', 'semantic_market_wood', 'semantic_market_cloth', 'fountain_water', 'fountain_stone'],
    },
  },
  {
    id: 'reduction_fortified_residence',
    intent: 'imperial residence with towers and a courtyard',
    seed: 38,
    expected: {
      biome: 'mountain',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['castle'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 20,
      materials: ['ground_rock', 'castle_stone'],
    },
  },
  {
    id: 'reduction_airlock_corridor',
    intent: 'airlock hallway with blue warning lights',
    seed: 39,
    expected: {
      biome: 'room',
      time: 'night',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/neon-pillars'],
      objectKinds: ['spaceship_corridor'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 12,
      materials: ['ground_wood_floor', 'spaceship_hull', 'warning_blue', 'neon_blue'],
    },
  },
  {
    id: 'reduction_indirect_kitchen',
    intent: 'place to cook with cabinets and a work surface',
    seed: 40,
    expected: {
      biome: 'room',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['kitchen', 'table', 'shelves'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 14,
      materials: ['ground_wood_floor', 'kitchen_wall', 'kitchen_wood', 'semantic_table_wood', 'semantic_furniture_wood'],
    },
  },
  {
    id: 'reduction_minimal_void',
    intent: 'white nothingness with one red door',
    seed: 41,
    expected: {
      biome: 'void',
      time: 'overcast',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/red-door'],
      objectKinds: ['door'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 5,
      materials: ['ground_void_white', 'door_red'],
    },
  },
  {
    id: 'reduction_market_street',
    intent: 'vendor booths and lanterns on a rainy street',
    seed: 42,
    expected: {
      biome: 'city',
      time: 'overcast',
      weather: 'rain',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/road', 'scene/scatter-lanterns'],
      objectKinds: ['market'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 18,
      materials: ['ground_concrete', 'semantic_market_wood', 'semantic_market_cloth', 'lantern_glow'],
    },
  },
  {
    id: 'reduction_rail_station',
    intent: 'rainy train station platform at night with benches and a clock',
    seed: 43,
    expected: {
      biome: 'city',
      time: 'night',
      weather: 'rain',
      intentState: { domain: 'transport', sceneFunction: 'transport', spatialForm: 'corridor_axis', layoutMode: 'corridor_axis' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/subway', 'scene/road'],
      objectKinds: ['station', 'train', 'chair'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 25,
      materials: ['ground_concrete', 'semantic_station_concrete', 'semantic_station_steel', 'rail_steel', 'semantic_furniture_wood'],
    },
  },
  {
    id: 'reduction_mountain_observatory',
    intent: 'observatory dome with telescope on a snowy ridge',
    seed: 44,
    expected: {
      biome: 'snow',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/scatter-trees'],
      objectKinds: ['observatory'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 8,
      minScatters: 1,
      materials: ['ground_snow', 'observatory_wall', 'observatory_dome', 'observatory_lens'],
    },
  },
  {
    id: 'reduction_experiment_lab',
    intent: 'experiment room with glass tubes and a glowing reactor',
    seed: 45,
    expected: {
      biome: 'room',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/neon-pillars'],
      objectKinds: ['lab', 'machine'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 15,
      materials: ['ground_wood_floor', 'lab_wall', 'lab_glass', 'lab_fluid_glow', 'semantic_machine_glow'],
    },
  },
  {
    id: 'reduction_lunar_outpost',
    intent: 'lunar research outpost with airlocks and a rover under two moons',
    seed: 46,
    expected: {
      biome: 'volcanic',
      time: 'night',
      intentState: { domain: 'offworld', sceneFunction: 'exploration', renderTone: 'futuristic' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/celestial', 'scene/neon-pillars'],
      objectKinds: ['research_base', 'vehicle', 'spacecraft'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 12,
      materials: ['ground_volcanic', 'base_wall', 'satellite_dish', 'semantic_vehicle_body', 'moon_disc'],
    },
  },
  {
    id: 'reduction_learning_room',
    intent: 'place to learn with desks and a chalkboard',
    seed: 47,
    expected: {
      biome: 'room',
      time: 'noon',
      intentState: { domain: 'interior_room', sceneFunction: 'learning', spatialForm: 'grid_room', layoutMode: 'grid_room' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['classroom', 'table', 'chair'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 28,
      materials: ['ground_wood_floor', 'roomset_wall', 'classroom_board', 'classroom_desk'],
    },
  },
  {
    id: 'reduction_dining_room_public',
    intent: 'small cafe with a counter and menu board',
    seed: 48,
    expected: {
      biome: 'room',
      time: 'noon',
      intentState: { domain: 'interior_room', sceneFunction: 'dining', spatialForm: 'grid_room', layoutMode: 'grid_room' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['restaurant', 'table', 'chair'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 18,
      materials: ['ground_wood_floor', 'roomset_wall', 'restaurant_table', 'restaurant_warm_light'],
    },
  },
  {
    id: 'reduction_work_room',
    intent: 'place to work with desks and monitors',
    seed: 49,
    expected: {
      biome: 'room',
      time: 'noon',
      intentState: { domain: 'interior_room', sceneFunction: 'work', spatialForm: 'grid_room', renderTone: 'futuristic', layoutMode: 'grid_room' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/neon-pillars'],
      objectKinds: ['office', 'table', 'machine'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 22,
      materials: ['ground_wood_floor', 'roomset_wall', 'office_desk', 'office_monitor', 'semantic_machine_glow'],
    },
  },
  {
    id: 'reduction_display_gallery',
    intent: 'place to display art with paintings and plinths',
    seed: 50,
    expected: {
      biome: 'room',
      time: 'noon',
      intentState: { domain: 'interior_room', sceneFunction: 'display', spatialForm: 'gallery_wall', layoutMode: 'gallery_wall' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['museum', 'monument'],
      maxUnresolvedTerms: 0,
      minQuality: 98,
      minMeshes: 14,
      materials: ['ground_wood_floor', 'roomset_wall', 'museum_frame', 'museum_plinth'],
    },
  },
  {
    id: 'classifier_theater_stage',
    intent: 'small theater stage with rows of seats and red curtains',
    seed: 51,
    expected: {
      biome: 'room',
      time: 'noon',
      intentState: { domain: 'interior_room', sceneFunction: 'performance', spatialForm: 'stage_front', renderTone: 'dramatic', layoutMode: 'stage_front', typedIncludes: 'stage_front(' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['theater', 'chair'],
      maxUnresolvedTerms: 0,
      minDeterministicRatio: 0.92,
      maxResidualTerms: 0,
      minIntentFidelity: 98,
      minQuality: 98,
      minMeshes: 12,
      materials: ['ground_wood_floor', 'roomset_wall', 'theater_curtain', 'theater_seat', 'theater_stage'],
    },
  },
  {
    id: 'london_city_blocks',
    intent: 'London street with old buildings and buses',
    seed: 81,
    expected: {
      biome: 'city',
      time: 'noon',
      intentState: { domain: 'built_urban', spatialForm: 'street_axis', layoutMode: 'street_axis' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/road', 'scene/scatter-citylights'],
      objectKinds: ['city_blocks', 'building', 'vehicle'],
      maxResidualTerms: 0,
      minIntentFidelity: 94,
      minQuality: 94,
      minMeshes: 40,
      materials: ['ground_concrete', 'semantic_city_building', 'semantic_vehicle_body', 'road_asphalt'],
    },
  },
  {
    id: 'berlin_airport_terminal',
    intent: 'Berlin airport terminal with airplanes on the runway',
    seed: 82,
    expected: {
      biome: 'city',
      time: 'noon',
      intentState: { domain: 'built_urban', sceneFunction: 'transport', layoutMode: 'corridor_axis' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/road', 'scene/scatter-citylights'],
      objectKinds: ['city_blocks', 'airport', 'airplane'],
      maxResidualTerms: 0,
      minIntentFidelity: 94,
      minQuality: 94,
      minMeshes: 35,
      materials: ['ground_concrete', 'semantic_station_concrete', 'airplane_metal', 'road_asphalt'],
    },
  },
  {
    id: 'animal_building_composition',
    intent: 'wolf outside a ruined building',
    seed: 83,
    expected: {
      biome: 'city',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/road', 'scene/ruins'],
      objectKinds: ['creature', 'building'],
      maxResidualTerms: 0,
      minIntentFidelity: 94,
      minQuality: 94,
      minMeshes: 18,
      materials: ['ground_concrete', 'semantic_creature_body', 'semantic_city_building'],
    },
  },
  {
    id: 'open_kangaroo_wind_turbine',
    intent: 'kangaroo near a wind turbine',
    seed: 84,
    expected: {
      biome: 'forest',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['kangaroo', 'turbine'],
      objectLayouts: [
        { kind: 'kangaroo', nearKind: 'turbine', maxDistance: 4.5 },
      ],
      maxResidualTerms: 0,
      minIntentFidelity: 92,
      minQuality: 92,
      minMeshes: 8,
      materials: ['ground_grass', 'semantic_creature_body', 'semantic_tower_stone', 'semantic_turbine_blade'],
    },
  },
  {
    id: 'open_microscope_staircase_museum',
    intent: 'microscope beside a spiral staircase in a museum',
    seed: 85,
    expected: {
      biome: 'room',
      time: 'noon',
      intentState: { domain: 'interior_room' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['museum', 'microscope', 'staircase'],
      objectLayouts: [
        { kind: 'microscope', nearKind: 'staircase', maxDistance: 4.5 },
      ],
      maxResidualTerms: 0,
      minIntentFidelity: 92,
      minQuality: 92,
      minMeshes: 18,
      materials: ['ground_wood_floor', 'roomset_wall', 'semantic_machine_metal', 'semantic_stair_stone'],
    },
  },
  {
    id: 'open_mall_escalator_atrium',
    intent: 'shopping mall with escalators and glass atrium',
    seed: 86,
    expected: {
      biome: 'city',
      time: 'noon',
      intentState: { domain: 'built_urban' },
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['mall', 'escalator', 'atrium'],
      maxResidualTerms: 0,
      minIntentFidelity: 92,
      minQuality: 92,
      minMeshes: 20,
      materials: ['ground_concrete', 'semantic_city_building', 'semantic_stair_stone'],
    },
  },
  {
    id: 'contract_dynamic_violin_on_chair',
    intent: 'silver violin on a wooden chair',
    seed: 87,
    expected: {
      biome: 'room',
      time: 'noon',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects'],
      objectKinds: ['violin', 'chair'],
      objectLayouts: [
        { kind: 'violin', anchorIncludes: 'on:chair', nearKind: 'chair', maxDistance: 2.0 },
      ],
      maxResidualTerms: 0,
      minIntentFidelity: 98,
      minQuality: 92,
      minMeshes: 40,
      materials: ['ground_wood_floor', 'semantic_furniture_wood', 'semantic_program_violin_body', 'semantic_program_violin_dark'],
      modelSlotKinds: ['object_shape'],
    },
  },
  {
    id: 'contract_style_action_dragon_robot',
    intent: 'Studio Ghibli dragon chasing a robot while lightning strikes',
    seed: 88,
    expected: {
      biome: 'sky',
      time: 'overcast',
      componentIds: ['scene/sky', 'scene/ambient', 'scene/light', 'scene/ground', 'scene/camera', 'scene/world-objects', 'scene/flying-islands'],
      objectKinds: ['creature', 'robot'],
      objectLayouts: [
        { kind: 'creature', anchorIncludes: 'near:robot', nearKind: 'robot', maxDistance: 4.5 },
      ],
      contractActions: ['pursuit', 'lightning_strike'],
      contractStyles: ['studio_ghibli'],
      maxResidualTerms: 0,
      minIntentFidelity: 92,
      minQuality: 88,
      minMeshes: 24,
      materials: ['ground_clouds', 'semantic_creature_body', 'robot_body'],
      modelSlotKinds: ['proper_noun_grounding'],
    },
  },
];

export const SCORER_NEGATIVE_CASES = [
  {
    id: 'eiffel_fallback_penalty',
    intent: 'Eiffel tower at dawn',
    maxScore: 80,
    expectedReasons: ['unmatched intent: eiffel tower', 'proper noun unresolved: eiffel/paris'],
    spec: {
      version: 3,
      style: 'Eiffel tower at dawn',
      sky: { top: [0.4, 0.55, 0.85], bottom: [0.98, 0.78, 0.55] },
      ambient: [0.18, 0.2, 0.26],
      light: { direction: [0.6, -0.3, 0.3], color: [1, 0.85, 0.6], intensity: 1.1 },
      fog: { color: [0.85, 0.78, 0.66], density: 0.006 },
      materials: {
        ground_grass: { baseColor: [0.32, 0.45, 0.26], roughness: 0.88 },
        pine_needles: { baseColor: [0.22, 0.42, 0.22], roughness: 0.88 },
      },
      ground: { kind: 'terrain', materialId: 'ground_grass' },
      meshes: [{ kind: 'box', size: [1, 1, 1], position: [0, 0.5, 0], materialId: 'pine_needles' }],
      scatters: [],
      camera: { position: [14, 5, 17], lookAt: [0, 1.4, 0], fov: 52 },
      environment: { time: 'dawn', biome: 'forest' },
      render: { taa: true, exposure: 1, bloomIntensity: 0.28 },
    },
  },
];

export function evaluateIntent(intentText, seed = 1) {
  const cg = compose({ intentText, seed });
  const compiled = compileToSpec(cg);
  synthesizeV3(compiled, cg.provenance);
  const decision = validateSpec(compiled);
  return { cg, spec: decision.kind === 'accept' ? decision.spec : compiled, decision };
}

export function checkExample(example) {
  const { cg, spec, decision } = evaluateIntent(example.intent, example.seed);
  const failures = [];

  if (decision.kind === 'reject') failures.push(`reject: ${decision.summary}`);

  const e = example.expected;
  if (e.biome && cg.provenance.biome !== e.biome) failures.push(`biome ${cg.provenance.biome} != ${e.biome}`);
  if (e.time && cg.provenance.time !== e.time) failures.push(`time ${cg.provenance.time} != ${e.time}`);
  if (e.cameraIntent && cg.provenance.cameraIntent !== e.cameraIntent) failures.push(`cameraIntent ${cg.provenance.cameraIntent} != ${e.cameraIntent}`);
  if (e.weather && spec.environment?.weather !== e.weather) failures.push(`weather ${spec.environment?.weather} != ${e.weather}`);
  if (e.intentState) {
    const state = cg.provenance.worldPlan?.intentState;
    if (!state) {
      failures.push('missing intentState');
    } else {
      if (e.intentState.domain && state.domain?.id !== e.intentState.domain) failures.push(`intent domain ${state.domain?.id} != ${e.intentState.domain}`);
      if (e.intentState.sceneFunction && state.sceneFunction?.id !== e.intentState.sceneFunction) failures.push(`intent function ${state.sceneFunction?.id} != ${e.intentState.sceneFunction}`);
      if (e.intentState.spatialForm && state.spatialForm?.id !== e.intentState.spatialForm) failures.push(`intent spatial ${state.spatialForm?.id} != ${e.intentState.spatialForm}`);
      if (e.intentState.renderTone && state.renderTone?.id !== e.intentState.renderTone) failures.push(`intent tone ${state.renderTone?.id} != ${e.intentState.renderTone}`);
      if (e.intentState.layoutMode && state.compositionDirectives?.layoutMode !== e.intentState.layoutMode) failures.push(`intent layout ${state.compositionDirectives?.layoutMode} != ${e.intentState.layoutMode}`);
      if (e.intentState.typedIncludes && !String(state.typedProgram?.signature || '').includes(e.intentState.typedIncludes)) {
        failures.push(`typed signature ${state.typedProgram?.signature} missing ${e.intentState.typedIncludes}`);
      }
    }
  }

  if (e.minDeterministicRatio != null) {
    const ratio = cg.provenance.worldPlan?.coverage?.deterministicRatio ?? 0;
    if (ratio < e.minDeterministicRatio) failures.push(`deterministic ratio ${ratio} < ${e.minDeterministicRatio}`);
  }
  if (e.maxResidualTerms != null) {
    const residuals = cg.provenance.worldPlan?.coverage?.residualTerms || [];
    if (residuals.length > e.maxResidualTerms) failures.push(`residual terms ${residuals.length} > ${e.maxResidualTerms}: ${residuals.join(', ')}`);
  }
  if (e.minIntentFidelity != null) {
    const fidelity = cg.provenance.worldPlan?.intentFidelity?.score ?? 0;
    if (fidelity < e.minIntentFidelity) failures.push(`intent fidelity ${fidelity} < ${e.minIntentFidelity}: ${(cg.provenance.worldPlan?.intentFidelity?.reasons || []).join('; ')}`);
  }
  if (e.frameIds) {
    const frameIds = new Set((cg.provenance.worldPlan?.compositionFrames || []).map((f) => f.id));
    for (const frameId of e.frameIds) {
      if (!frameIds.has(frameId)) failures.push(`missing composition frame ${frameId}`);
    }
  }

  if (e.contractActions || e.contractStyles || e.modelSlotKinds) {
    const contract = cg.provenance.worldPlan?.intentContract || null;
    if (!contract) {
      failures.push('missing intent contract');
    } else {
      const actions = new Set((contract.actionFrames || []).map((a) => a.id));
      for (const id of e.contractActions || []) {
        if (!actions.has(id)) failures.push(`missing contract action ${id}`);
      }
      const styles = new Set([
        ...(contract.styles || []).map((s) => s.id),
        ...(contract.metaphors || []).map((m) => m.id),
      ]);
      for (const id of e.contractStyles || []) {
        if (!styles.has(id)) failures.push(`missing contract style ${id}`);
      }
      const slots = new Set((contract.modelSlots || []).map((s) => s.kind));
      for (const kind of e.modelSlotKinds || []) {
        if (!slots.has(kind)) failures.push(`missing contract model slot ${kind}`);
      }
    }
  }

  if (e.componentIds) {
    const have = new Set(cg.nodes.map((n) => n.componentId));
    for (const id of e.componentIds) {
      if (!have.has(id)) failures.push(`missing component ${id}`);
    }
    for (const id of e.notComponentIds || []) {
      if (have.has(id)) failures.push(`unexpected component ${id}`);
    }
  }

  if (e.minMeshes != null && spec.meshes.length < e.minMeshes) {
    failures.push(`meshes ${spec.meshes.length} < ${e.minMeshes}`);
  }
  if (e.minScatters != null && spec.scatters.length < e.minScatters) {
    failures.push(`scatters ${spec.scatters.length} < ${e.minScatters}`);
  }

  if (e.materials) {
    for (const id of e.materials) {
      if (!spec.materials[id]) failures.push(`missing material ${id}`);
    }
  }

  if (e.objectKinds) {
    const haveObjects = new Set((cg.provenance.worldPlan?.objects || []).map((o) => o.kind));
    for (const kind of e.objectKinds) {
      if (!haveObjects.has(kind)) failures.push(`missing world object ${kind}`);
    }
  }

  if (e.objectLayouts) {
    const objects = cg.provenance.worldPlan?.objects || [];
    for (const rule of e.objectLayouts) {
      const obj = objects.find((o) => o.kind === rule.kind);
      if (!obj) {
        failures.push(`missing layout object ${rule.kind}`);
        continue;
      }
      const pos = obj.layout?.position || [];
      if (rule.minY != null && !(pos[1] >= rule.minY)) failures.push(`layout ${rule.kind} y ${pos[1]} < ${rule.minY}`);
      if (rule.maxY != null && !(pos[1] <= rule.maxY)) failures.push(`layout ${rule.kind} y ${pos[1]} > ${rule.maxY}`);
      if (rule.anchorIncludes && !String(obj.layout?.anchor || '').includes(rule.anchorIncludes)) {
        failures.push(`layout ${rule.kind} anchor ${obj.layout?.anchor} missing ${rule.anchorIncludes}`);
      }
      if (rule.nearKind) {
        const other = objects.find((o) => o.kind === rule.nearKind);
        const otherPos = other?.layout?.position || [];
        const dx = (pos[0] ?? 0) - (otherPos[0] ?? 0);
        const dz = (pos[2] ?? 0) - (otherPos[2] ?? 0);
        const d = Math.hypot(dx, dz);
        if (!other) failures.push(`layout ${rule.kind} missing near object ${rule.nearKind}`);
        else if (rule.maxDistance != null && d > rule.maxDistance) failures.push(`layout ${rule.kind} distance ${d.toFixed(2)} > ${rule.maxDistance} from ${rule.nearKind}`);
        else if (rule.minDistance != null && d < rule.minDistance) failures.push(`layout ${rule.kind} distance ${d.toFixed(2)} < ${rule.minDistance} from ${rule.nearKind}`);
      }
    }
  }

  if (e.maxUnresolvedTerms != null) {
    const count = cg.provenance.worldPlan?.unresolvedTerms?.length || 0;
    if (count > e.maxUnresolvedTerms) failures.push(`unresolved terms ${count} > ${e.maxUnresolvedTerms}: ${cg.provenance.worldPlan.unresolvedTerms.join(', ')}`);
  }

  if (e.minQuality != null) {
    const quality = scoreSpec(spec, { intentText: example.intent, provenance: cg.provenance, nodes: cg.nodes });
    if (quality.score < e.minQuality) failures.push(`quality ${quality.score} < ${e.minQuality}: ${quality.reasons.join('; ')}`);
  }

  if (e.maxCameraY != null && (spec.camera?.position?.[1] == null || spec.camera.position[1] > e.maxCameraY)) {
    failures.push(`camera y ${spec.camera?.position?.[1]} > ${e.maxCameraY}`);
  }
  if (e.minCameraY != null && (spec.camera?.position?.[1] == null || spec.camera.position[1] < e.minCameraY)) {
    failures.push(`camera y ${spec.camera?.position?.[1]} < ${e.minCameraY}`);
  }

  return { id: example.id, intent: example.intent, ok: !failures.length, failures, cg, spec, decision };
}

export function checkAll(examples = KNOWN_GOOD_INTENTS) {
  return examples.map(checkExample);
}

export function checkScorerCases(cases = SCORER_NEGATIVE_CASES) {
  return cases.map((c) => {
    const quality = scoreSpec(c.spec, { intentText: c.intent });
    const failures = [];
    if (quality.score > c.maxScore) failures.push(`score ${quality.score} > ${c.maxScore}`);
    for (const reason of c.expectedReasons || []) {
      if (!quality.reasons.some((r) => r.includes(reason))) failures.push(`missing scorer reason ${reason}`);
    }
    return { id: c.id, intent: c.intent, ok: !failures.length, failures, quality };
  });
}
