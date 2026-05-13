import { meaningfulTokens } from './util.js';

export const INTENT_CLASSIFIER_VERSION = 'grid.intent-state-classifiers.v1';

const STAGE_DEFS = {
  domain: [
    def('outdoor_natural', 'outdoor natural scene', {
      tokens: ['forest', 'woods', 'meadow', 'field', 'mountain', 'ridge', 'hill', 'desert', 'coast', 'beach', 'snow', 'cave', 'valley', 'canyon'],
      biomes: ['forest', 'meadow', 'mountain', 'desert', 'coast', 'snow', 'cave'],
      conceptPaths: ['place.landform', 'nature'],
      traits: { defaultOutdoorScatter: true },
    }),
    def('built_urban', 'built urban scene', {
      tokens: ['city', 'urban', 'street', 'alley', 'crossing', 'market', 'station', 'terminal', 'airport', 'runway', 'skyscraper', 'downtown', 'metropolis', 'neon', 'mall', 'shopping', 'atrium', 'hotel', 'school', 'stadium', 'arena', 'london', 'berlin', 'paris', 'tokyo', 'nyc'],
      biomes: ['city'],
      tags: ['urban'],
      features: ['hasRoad', 'hasCrossing', 'hasNeon'],
      objectKinds: ['station', 'airport', 'market', 'factory', 'gas_station', 'city_blocks', 'building'],
      traits: { biomeVotes: ['city'], defaultOutdoorScatter: false },
    }),
    def('interior_room', 'interior room scene', {
      tokens: ['room', 'interior', 'inside', 'hallway', 'corridor', 'bedroom', 'kitchen', 'library', 'classroom', 'cafe', 'office', 'gallery', 'theater', 'clinic', 'courtroom', 'court'],
      biomes: ['room'],
      tags: ['interior', 'public-room'],
      conceptPaths: ['interior'],
      assemblies: ['room_set', 'corridor', 'lab', 'kitchen'],
      traits: { biomeVotes: ['room'], components: ['scene/world-objects'], defaultOutdoorScatter: false },
    }),
    def('abstract_void', 'abstract void scene', {
      tokens: ['void', 'nothingness', 'empty', 'liminal'],
      biomes: ['void'],
      features: ['hasVoid'],
      objectKinds: ['door'],
      reductionIds: ['minimal_void'],
      traits: { biomeVotes: ['void'], timeVotes: ['overcast'], defaultOutdoorScatter: false },
    }),
    def('underwater', 'underwater scene', {
      tokens: ['underwater', 'submerged', 'sunken', 'reef', 'coral', 'ocean', 'seafloor', 'submarine', 'fish'],
      biomes: ['underwater'],
      features: ['hasUnderwater', 'hasCoral', 'hasFish', 'hasSubmarine'],
      objectKinds: ['submarine', 'ship'],
      reductionIds: ['underwater_ruins'],
      traits: { biomeVotes: ['underwater'], components: ['scene/coral-reef', 'scene/fish'], defaultOutdoorScatter: false },
    }),
    def('sky', 'skyborne scene', {
      tokens: ['floating', 'flying', 'islands', 'airship'],
      biomes: ['sky'],
      features: ['hasFlyingIslands'],
      objectKinds: ['airplane'],
      traits: { biomeVotes: ['sky'], components: ['scene/flying-islands'], defaultOutdoorScatter: false },
    }),
    def('offworld', 'offworld scene', {
      tokens: ['mars', 'lunar', 'moon', 'moons', 'planet', 'space', 'outpost', 'rover', 'airlock'],
      objectKinds: ['research_base', 'spacecraft', 'vehicle'],
      features: ['hasMoon', 'hasTwoMoons'],
      reductionIds: ['lunar_outpost'],
      traits: { biomeVotes: ['volcanic'], components: ['scene/celestial'], moods: ['futuristic'] },
    }),
    def('industrial', 'industrial scene', {
      tokens: ['factory', 'warehouse', 'refinery', 'smokestack', 'chimney', 'plant', 'machinery'],
      tags: ['industrial'],
      objectKinds: ['factory', 'machine'],
      conceptPaths: ['structure.industrial', 'machine'],
      traits: { biomeVotes: ['city'], components: ['scene/world-objects'], moods: ['austere'] },
    }),
    def('transport', 'transport scene', {
      tokens: ['train', 'station', 'terminal', 'airport', 'platform', 'tracks', 'road', 'highway', 'ship', 'harbor', 'subway', 'metro'],
      tags: ['transport', 'vehicle'],
      objectKinds: ['station', 'airport', 'train', 'vehicle', 'ship', 'airplane', 'submarine', 'spacecraft'],
      conceptPaths: ['vehicle', 'structure.transportHub'],
      reductionIds: ['rail_station'],
      traits: { components: ['scene/road', 'scene/world-objects'], defaultOutdoorScatter: false },
    }),
    def('science', 'science scene', {
      tokens: ['lab', 'laboratory', 'observatory', 'telescope', 'research', 'experiment', 'reactor', 'chemistry', 'glass', 'tubes'],
      tags: ['science'],
      objectKinds: ['lab', 'observatory', 'research_base', 'machine'],
      conceptPaths: ['interior.room.laboratory', 'structure.observatory', 'machine'],
      reductionIds: ['experiment_lab', 'mountain_observatory', 'lunar_outpost'],
      traits: { components: ['scene/world-objects'], moods: ['futuristic'] },
    }),
  ],
  sceneFunction: [
    def('dwelling', 'dwelling or shelter', {
      tokens: ['home', 'house', 'cabin', 'bedroom', 'kitchen', 'residence', 'lodge', 'hut', 'palace', 'manor'],
      objectKinds: ['house', 'kitchen'],
      componentIds: ['scene/cabin', 'scene/bedroom'],
      reductionIds: ['fortified_residence', 'kitchen_indirect'],
      traits: { components: ['scene/world-objects'], moods: ['cozy'], defaultObjects: [] },
    }),
    def('fortification', 'defense or fortification', {
      tokens: ['defend', 'defense', 'defensive', 'fortress', 'citadel', 'keep', 'castle', 'ramparts', 'battlements', 'moat', 'drawbridge'],
      objectKinds: ['castle', 'wall', 'moat', 'drawbridge', 'gate'],
      reductionIds: ['fortified_residence', 'defended_keep'],
      traits: {
        components: ['scene/world-objects'],
        moods: ['medieval', 'epic'],
        layoutMode: 'landmark_high',
        defaultObjects: [
          slot('castle', 'fortified', 'landmark', 1),
        ],
      },
    }),
    def('transport', 'transport and arrival', {
      tokens: ['station', 'terminal', 'platform', 'tracks', 'train', 'subway', 'road', 'harbor', 'airport', 'vehicle'],
      tags: ['transport', 'vehicle'],
      objectKinds: ['station', 'airport', 'train', 'vehicle', 'ship', 'airplane', 'submarine'],
      reductionIds: ['rail_station'],
      traits: { components: ['scene/road', 'scene/world-objects'], features: ['hasRoad'], layoutMode: 'corridor_axis' },
    }),
    def('learning', 'learning or teaching', {
      tokens: ['learn', 'learning', 'school', 'classroom', 'lecture', 'training', 'desk', 'desks', 'chalkboard', 'board'],
      objectKinds: ['classroom'],
      reductionIds: ['learning_room'],
      traits: {
        components: ['scene/world-objects'],
        layoutMode: 'grid_room',
        defaultObjects: [
          slot('classroom', 'room_set', 'room-shell', 1),
          slot('table', 'furniture', 'room-prop', 3),
          slot('chair', 'furniture', 'room-prop', 4),
        ],
      },
    }),
    def('dining', 'dining or service', {
      tokens: ['eat', 'dining', 'restaurant', 'cafe', 'diner', 'counter', 'menu', 'coffee', 'bar'],
      objectKinds: ['restaurant'],
      reductionIds: ['dining_room_public'],
      traits: {
        components: ['scene/world-objects'],
        moods: ['cozy'],
        layoutMode: 'grid_room',
        defaultObjects: [
          slot('restaurant', 'room_set', 'room-shell', 1),
          slot('table', 'furniture', 'room-prop', 3),
          slot('chair', 'furniture', 'room-prop', 4),
        ],
      },
    }),
    def('work', 'work or control', {
      tokens: ['work', 'office', 'desk', 'monitors', 'monitor', 'computer', 'control', 'console', 'conference', 'workspace'],
      objectKinds: ['office', 'machine'],
      reductionIds: ['work_room'],
      traits: {
        components: ['scene/world-objects', 'scene/neon-pillars'],
        features: ['hasNeon'],
        layoutMode: 'grid_room',
        defaultObjects: [
          slot('office', 'room_set', 'room-shell', 1),
          slot('table', 'furniture', 'room-prop', 2),
          slot('machine', 'machine', 'room-prop', 2),
        ],
      },
    }),
    def('display', 'display or exhibition', {
      tokens: ['display', 'gallery', 'museum', 'art', 'painting', 'paintings', 'plinth', 'exhibition'],
      objectKinds: ['museum', 'monument'],
      reductionIds: ['display_gallery'],
      traits: {
        components: ['scene/world-objects'],
        moods: ['austere'],
        layoutMode: 'gallery_wall',
        defaultObjects: [
          slot('museum', 'room_set', 'room-shell', 1),
          slot('monument', 'monument', 'landmark', 2),
        ],
      },
    }),
    def('justice', 'courtroom or civic hearing', {
      tokens: ['courtroom', 'court', 'judge', 'jury', 'bench', 'witness', 'verdict', 'flags'],
      objectKinds: ['courtroom', 'judge'],
      traits: {
        components: ['scene/world-objects'],
        layoutMode: 'grid_room',
        moods: ['austere'],
        defaultObjects: [
          slot('courtroom', 'room_set', 'room-shell', 1),
          slot('table', 'furniture', 'room-prop', 1),
          slot('chair', 'furniture', 'room-prop', 6),
        ],
      },
    }),
    def('research', 'research or experiment', {
      tokens: ['research', 'experiment', 'lab', 'laboratory', 'observatory', 'telescope', 'reactor', 'chemistry', 'airlock'],
      tags: ['science'],
      objectKinds: ['lab', 'observatory', 'research_base', 'machine'],
      reductionIds: ['experiment_lab', 'mountain_observatory', 'lunar_outpost'],
      traits: {
        components: ['scene/world-objects', 'scene/neon-pillars'],
        features: ['hasNeon'],
        moods: ['futuristic'],
        layoutMode: 'object_focus',
        defaultObjects: [slot('lab', 'lab', 'room-shell', 1), slot('machine', 'machine', 'room-prop', 1)],
      },
    }),
    def('ritual', 'ritual or sacred place', {
      tokens: ['temple', 'shrine', 'church', 'cathedral', 'sanctuary', 'altar', 'torii', 'monastery', 'chapel'],
      objectKinds: ['sacred_building', 'shrine_gate', 'ziggurat'],
      features: ['hasTemple'],
      traits: { components: ['scene/temple'], moods: ['ancient'] },
    }),
    def('market', 'market or exchange', {
      tokens: ['market', 'bazaar', 'vendor', 'booths', 'stalls', 'kiosk', 'lanterns'],
      objectKinds: ['market'],
      reductionIds: ['market_street'],
      traits: { components: ['scene/world-objects', 'scene/road', 'scene/scatter-lanterns'], layoutMode: 'street_axis', moods: ['cozy'] },
    }),
    def('navigation', 'navigation or crossing', {
      tokens: ['road', 'path', 'trail', 'bridge', 'drawbridge', 'lighthouse', 'dock', 'harbor', 'canal', 'crossing', 'runway'],
      features: ['hasRoad', 'hasBridge', 'hasDock', 'hasLighthouse'],
      traits: { components: ['scene/road'], layoutMode: 'street_axis' },
    }),
    def('performance', 'performance or audience', {
      tokens: ['theater', 'theatre', 'stage', 'cinema', 'auditorium', 'performance', 'curtain', 'seats'],
      objectKinds: ['theater'],
      traits: {
        components: ['scene/world-objects'],
        layoutMode: 'stage_front',
        moods: ['dramatic'],
        defaultObjects: [slot('theater', 'room_set', 'room-shell', 1), slot('chair', 'furniture', 'room-prop', 8)],
      },
    }),
    def('medical', 'medical or healing', {
      tokens: ['clinic', 'hospital', 'medical', 'exam', 'operating', 'heal', 'patient', 'dentist', 'xray', 'x-ray'],
      objectKinds: ['hospital', 'machine'],
      traits: {
        components: ['scene/world-objects'],
        layoutMode: 'grid_room',
        moods: ['austere'],
        defaultObjects: [slot('hospital', 'room_set', 'room-shell', 1), slot('table', 'furniture', 'room-prop', 1), slot('machine', 'machine', 'room-prop', 1)],
      },
    }),
    def('sports', 'sports venue', {
      tokens: ['stadium', 'arena', 'soccer', 'football', 'field', 'floodlight', 'floodlights', 'scoreboard'],
      objectKinds: ['stadium', 'arena', 'floodlight'],
      traits: {
        components: ['scene/world-objects'],
        layoutMode: 'plaza_cluster',
        moods: ['energetic'],
        defaultObjects: [
          slot('stadium', 'urban_block', 'landmark', 1),
          slot('floodlight', 'machine', 'prop', 4),
        ],
      },
    }),
    def('exploration', 'exploration or discovery', {
      tokens: ['explore', 'exploration', 'lunar', 'mars', 'cave', 'ruins', 'underwater', 'shipwreck', 'outpost', 'rover'],
      reductionIds: ['lunar_outpost', 'underwater_ruins'],
      objectKinds: ['research_base', 'vehicle', 'submarine', 'ship'],
      traits: { components: ['scene/world-objects'], moods: ['epic'] },
    }),
  ],
  spatialForm: [
    def('object_focus', 'single-object focus', {
      tokens: ['single', 'one', 'solo', 'lonely', 'hero', 'central', 'isolated'],
      tags: ['hero', 'landmark'],
      objectKinds: ['door', 'hourglass', 'eclipse', 'castle', 'observatory', 'monument'],
      traits: { layoutMode: 'object_focus', objectFocused: true, defaultOutdoorScatter: false },
    }),
    def('room_shell', 'room shell', {
      tokens: ['room', 'interior', 'inside', 'bedroom', 'kitchen', 'library', 'hall'],
      biomes: ['room'],
      tags: ['interior'],
      conceptPaths: ['interior.room'],
      traits: { layoutMode: 'room_shell', defaultOutdoorScatter: false },
    }),
    def('corridor_axis', 'corridor or platform axis', {
      tokens: ['corridor', 'hallway', 'tunnel', 'platform', 'tracks', 'airlock', 'subway', 'train'],
      assemblies: ['corridor', 'terminal'],
      objectKinds: ['station', 'train', 'spaceship_corridor'],
      traits: { layoutMode: 'corridor_axis', cameraMode: 'firstPerson', defaultOutdoorScatter: false },
    }),
    def('street_axis', 'street axis', {
      tokens: ['street', 'alley', 'road', 'highway', 'crossing', 'market', 'bazaar'],
      features: ['hasRoad', 'hasCrossing'],
      objectKinds: ['market', 'gas_station'],
      traits: { layoutMode: 'street_axis', components: ['scene/road'] },
    }),
    def('plaza_cluster', 'clustered plaza', {
      tokens: ['plaza', 'courtyard', 'village', 'square', 'cluster', 'marketplace', 'around', 'surrounding'],
      objectKinds: ['market', 'house', 'castle', 'fountain'],
      traits: { layoutMode: 'plaza_cluster' },
    }),
    def('landmark_on_high_ground', 'landmark on high ground', {
      tokens: ['hill', 'ridge', 'cliff', 'mountain', 'peak', 'overlook', 'canyon'],
      tags: ['landmark'],
      objectKinds: ['castle', 'observatory', 'tower', 'eiffel_tower', 'moat', 'drawbridge'],
      traits: { layoutMode: 'landmark_high' },
    }),
    def('waterfront_edge', 'waterfront edge', {
      tokens: ['harbor', 'harbour', 'canal', 'river', 'lake', 'ocean', 'coast', 'dock', 'waterfront', 'shore'],
      features: ['hasLake', 'hasDock'],
      objectKinds: ['ship', 'submarine'],
      traits: { layoutMode: 'waterfront_edge', components: ['scene/lake'] },
    }),
    def('floating_vertical', 'floating vertical space', {
      tokens: ['floating', 'above', 'flying', 'sky', 'clouds', 'islands', 'airship'],
      biomes: ['sky'],
      features: ['hasFlyingIslands'],
      traits: { layoutMode: 'floating_vertical', components: ['scene/flying-islands'], defaultOutdoorScatter: false },
    }),
    def('grid_room', 'functional room grid', {
      tokens: ['desks', 'tables', 'chairs', 'rows', 'counter', 'monitors', 'workbench', 'chalkboard'],
      assemblies: ['room_set', 'furniture', 'lab'],
      objectKinds: ['classroom', 'restaurant', 'office', 'hospital', 'table', 'chair'],
      traits: { layoutMode: 'grid_room', defaultOutdoorScatter: false },
    }),
    def('stage_front', 'stage and audience front', {
      tokens: ['perform', 'performance', 'stage', 'curtain', 'curtains', 'audience', 'theater', 'theatre', 'cinema', 'seats'],
      objectKinds: ['theater'],
      traits: { layoutMode: 'stage_front', cameraMode: 'wide', defaultOutdoorScatter: false },
    }),
    def('gallery_wall', 'gallery wall display', {
      tokens: ['gallery', 'museum', 'paintings', 'art', 'plinths', 'exhibition', 'display'],
      objectKinds: ['museum', 'monument'],
      traits: { layoutMode: 'gallery_wall', cameraMode: 'wide', defaultOutdoorScatter: false },
    }),
  ],
  renderTone: [
    def('cozy', 'cozy warm tone', {
      tokens: ['cozy', 'warm', 'lantern', 'candle', 'cafe', 'cabin', 'home'],
      moods: ['cozy'],
      traits: { moods: ['cozy'], features: ['hasFireflies'] },
    }),
    def('austere', 'austere restrained tone', {
      tokens: ['austere', 'empty', 'white', 'minimal', 'clinical', 'cold', 'observatory'],
      moods: ['austere'],
      traits: { moods: ['austere'] },
    }),
    def('eerie', 'eerie haunted tone', {
      tokens: ['eerie', 'haunted', 'ghostly', 'foggy', 'abandoned', 'storm', 'grave'],
      moods: ['eerie'],
      traits: { moods: ['eerie'] },
    }),
    def('epic', 'epic scale tone', {
      tokens: ['giant', 'massive', 'towering', 'vast', 'imperial', 'dragon', 'citadel', 'castle'],
      tags: ['landmark'],
      traits: { moods: ['epic'] },
    }),
    def('futuristic', 'futuristic luminous tone', {
      tokens: ['futuristic', 'sci', 'neon', 'cyberpunk', 'spaceship', 'reactor', 'lunar', 'robot'],
      moods: ['futuristic'],
      features: ['hasNeon'],
      traits: { moods: ['futuristic'], features: ['hasNeon'], components: ['scene/neon-pillars'] },
    }),
    def('ancient', 'ancient weathered tone', {
      tokens: ['ancient', 'ruins', 'ruined', 'crumbling', 'temple', 'ziggurat', 'stone'],
      moods: ['ancient'],
      features: ['hasRuins', 'hasTemple'],
      traits: { moods: ['ancient'] },
    }),
    def('magical', 'magical luminous tone', {
      tokens: ['magical', 'enchanted', 'glowing', 'fireflies', 'aurora', 'portal', 'mushrooms'],
      moods: ['magical'],
      features: ['hasFireflies', 'hasAurora'],
      traits: { moods: ['magical'] },
    }),
    def('vibrant', 'vibrant colorful tone', {
      tokens: ['vibrant', 'colorful', 'rainbow', 'festival', 'market', 'neon'],
      traits: { moods: ['vibrant'] },
    }),
    def('peaceful', 'peaceful quiet tone', {
      tokens: ['peaceful', 'quiet', 'calm', 'soft', 'gentle', 'meadow', 'lake'],
      traits: { moods: ['peaceful'] },
    }),
    def('storm', 'storm and weather tone', {
      tokens: ['storm', 'stormy', 'thunder', 'lightning', 'rain', 'rainy', 'downpour'],
      traits: { weather: 'storm' },
    }),
    def('dramatic', 'dramatic performance tone', {
      tokens: ['dramatic', 'theater', 'stage', 'spotlight', 'curtain'],
      moods: ['dramatic'],
      traits: { moods: ['dramatic'] },
    }),
  ],
  material: [
    def('stone', 'stone and masonry', {
      tokens: ['stone', 'castle', 'ruins', 'temple', 'ziggurat', 'monument', 'plinth', 'wall', 'walls', 'ramparts'],
      objectKinds: ['castle', 'ziggurat', 'monument', 'tower', 'sacred_building', 'wall', 'fountain'],
      traits: { materialBiases: ['stone'] },
    }),
    def('wood', 'wood and warm furniture', {
      tokens: ['wood', 'wooden', 'cabin', 'table', 'desk', 'shelves', 'ship', 'market', 'drawbridge', 'bed', 'toy'],
      objectKinds: ['table', 'shelves', 'ship', 'market', 'kitchen', 'chair', 'drawbridge', 'bed', 'toy'],
      traits: { materialBiases: ['wood'] },
    }),
    def('metal', 'metal and machinery', {
      tokens: ['metal', 'steel', 'iron', 'robot', 'machine', 'train', 'station', 'spaceship', 'reactor'],
      objectKinds: ['robot', 'machine', 'train', 'station', 'spacecraft', 'submarine'],
      traits: { materialBiases: ['metal'] },
    }),
    def('glass', 'glass and optics', {
      tokens: ['glass', 'window', 'telescope', 'lens', 'tube', 'dome', 'greenhouse'],
      objectKinds: ['observatory', 'lab', 'greenhouse', 'hourglass'],
      traits: { materialBiases: ['glass'] },
    }),
    def('concrete', 'concrete and asphalt', {
      tokens: ['concrete', 'asphalt', 'street', 'platform', 'city', 'station', 'factory'],
      biomes: ['city'],
      objectKinds: ['station', 'factory'],
      traits: { materialBiases: ['concrete'] },
    }),
    def('fabric', 'fabric and cloth', {
      tokens: ['cloth', 'curtain', 'banner', 'flag', 'sail', 'awning', 'seat'],
      objectKinds: ['theater', 'ship', 'market'],
      traits: { materialBiases: ['fabric'] },
    }),
    def('foliage', 'foliage and plants', {
      tokens: ['forest', 'tree', 'plants', 'greenhouse', 'garden', 'hedge', 'palm', 'bamboo'],
      objectKinds: ['tree', 'garden', 'palm_tree', 'bamboo', 'greenhouse'],
      traits: { materialBiases: ['foliage'] },
    }),
    def('water', 'water and wet surfaces', {
      tokens: ['water', 'lake', 'river', 'ocean', 'harbor', 'rain', 'underwater', 'reef', 'moat', 'fountain'],
      biomes: ['coast', 'underwater'],
      features: ['hasLake', 'hasUnderwater', 'hasFountain'],
      traits: { materialBiases: ['water'] },
    }),
    def('snow', 'snow and ice', {
      tokens: ['snow', 'snowy', 'ice', 'icy', 'frozen', 'arctic', 'lunar'],
      biomes: ['snow'],
      traits: { materialBiases: ['snow'] },
    }),
    def('sand', 'sand and dust', {
      tokens: ['sand', 'desert', 'beach', 'dune', 'mars', 'volcanic'],
      biomes: ['desert', 'volcanic'],
      traits: { materialBiases: ['sand'] },
    }),
    def('neon', 'neon and emissive surfaces', {
      tokens: ['neon', 'glowing', 'portal', 'reactor', 'warning', 'cyberpunk', 'bioluminescent'],
      features: ['hasNeon', 'hasFireflies', 'hasFish'],
      objectKinds: ['portal', 'machine', 'robot'],
      traits: { materialBiases: ['neon'], features: ['hasNeon'] },
    }),
  ],
};

export function classifyIntentState(intentText, context = {}) {
  const evidence = collectEvidence(intentText, context);
  const stages = {};
  for (const [stageName, defs] of Object.entries(STAGE_DEFS)) {
    stages[stageName] = scoreStage(stageName, defs, evidence);
  }

  const domain = topResult(stages.domain, fallbackResult('outdoor_natural', 'outdoor natural scene'));
  const sceneFunction = topResult(stages.sceneFunction, fallbackResult('scenic', 'scenic composition'));
  const spatialForm = topResult(stages.spatialForm, fallbackResult(defaultSpatialForm(domain, sceneFunction), 'default spatial composition'));
  const renderTone = topResult(stages.renderTone, fallbackResult('neutral', 'neutral tone'));
  const materialBiases = stages.material.slice(0, 4);
  const objectSlots = buildObjectSlots(evidence, { domain, sceneFunction, spatialForm });
  const typedProgram = buildTypedProgram({ domain, sceneFunction, spatialForm, renderTone, materialBiases, objectSlots });
  const compositionDirectives = buildCompositionDirectives({
    domain,
    sceneFunction,
    spatialForm,
    renderTone,
    materialBiases,
    objectSlots,
    typedProgram,
  });

  return {
    version: 1,
    classifierVersion: INTENT_CLASSIFIER_VERSION,
    domain,
    desire: sceneFunction,
    sceneFunction,
    spatialForm,
    renderTone,
    materialBiases,
    objectSlots,
    typedProgram,
    compositionDirectives,
    stages,
    provenance: {
      classifierVersion: INTENT_CLASSIFIER_VERSION,
      tokens: evidence.tokens,
      conceptIds: [...evidence.conceptIds],
      reductionIds: [...evidence.reductionIds],
      coverage: context.graphReduction?.coverage || null,
    },
  };
}

function collectEvidence(intentText, context = {}) {
  const text = String(intentText || '');
  const lower = text.toLowerCase();
  const tokens = meaningfulTokens(text);
  const tokenSet = new Set(tokens);
  const matches = context.matches || [];
  const conceptIds = new Set();
  const conceptLabels = new Set();
  const conceptPaths = new Set();
  const tags = new Set();
  const features = new Set();
  const moods = new Set();
  const biomes = new Set();
  const biomeHints = new Set();
  const assemblies = new Set();
  const objectKinds = new Set();
  const componentIds = new Set();
  const modelConcepts = new Set();

  for (const match of matches) {
    const c = match.concept || {};
    addSet(conceptIds, c.id);
    addSet(conceptLabels, c.label);
    addSet(assemblies, c.assembly);
    addSet(objectKinds, c.objectType);
    addSet(componentIds, c.componentId);
    addSet(biomes, c.biome);
    addSet(biomeHints, c.biomeHint);
    for (const id of c.components || []) addSet(componentIds, id);
    for (const tag of c.tags || []) addSet(tags, tag);
    for (const feature of c.features || []) addSet(features, feature);
    for (const mood of c.moods || []) addSet(moods, mood);
    const path = c.conceptPath || [];
    for (let i = 1; i <= path.length; i++) addSet(conceptPaths, path.slice(0, i).join('.'));
    if (match.matchKind === 'model') addSet(modelConcepts, c.id);
  }

  const graphReduction = context.graphReduction || {};
  const reductionIds = new Set((graphReduction.reductions || []).map((r) => r.id));
  for (const reduction of graphReduction.reductions || []) {
    for (const conceptId of reduction.conceptIds || []) addSet(conceptIds, conceptId);
  }

  for (const rank of context.modelRanks || []) {
    if (rank.score >= 0.62) addSet(modelConcepts, rank.conceptId);
  }

  return {
    text,
    lower,
    tokens,
    tokenSet,
    matches,
    conceptIds,
    conceptLabels,
    conceptPaths,
    tags,
    features,
    moods,
    biomes,
    biomeHints,
    assemblies,
    objectKinds,
    componentIds,
    modelConcepts,
    reductionIds,
  };
}

function scoreStage(stageName, defs, evidence) {
  const scored = [];
  for (const d of defs) {
    const score = { value: 0, evidence: [] };
    scorePhrases(score, d, evidence);
    scoreList(score, 'token', d.tokens, evidence.tokenSet, 1.15);
    scoreList(score, 'biome', d.biomes, evidence.biomes, 2.3);
    scoreList(score, 'biomeHint', d.biomes, evidence.biomeHints, 1.1);
    scoreList(score, 'tag', d.tags, evidence.tags, 1.9);
    scoreList(score, 'feature', d.features, evidence.features, 1.7);
    scoreList(score, 'mood', d.moods, evidence.moods, 1.4);
    scoreList(score, 'assembly', d.assemblies, evidence.assemblies, 1.7);
    scoreList(score, 'object', d.objectKinds, evidence.objectKinds, 2.4);
    scoreList(score, 'component', d.componentIds, evidence.componentIds, 1.4);
    scoreList(score, 'path', d.conceptPaths, evidence.conceptPaths, 1.9, startsWithHit);
    scoreList(score, 'reduction', d.reductionIds, evidence.reductionIds, 2.6);
    scoreList(score, 'model', d.conceptIds, evidence.modelConcepts, 0.9);
    if (score.value <= 0) continue;
    scored.push(toResult(stageName, d, score));
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return scored;
}

function scorePhrases(score, defn, evidence) {
  for (const phrase of defn.phrases || []) {
    if (!phrase) continue;
    const re = new RegExp(`\\b${escapeRe(phrase)}\\b`);
    if (re.test(evidence.lower)) addScore(score, 2.4 + phrase.length / 30, `phrase:${phrase}`);
  }
}

function scoreList(score, kind, wanted = [], actualSet, weight, hitFn = exactHit) {
  if (!wanted?.length || !actualSet?.size) return;
  for (const item of wanted) {
    if (!item) continue;
    const hit = hitFn(item, actualSet);
    if (hit) addScore(score, weight, `${kind}:${hit}`);
  }
}

function exactHit(item, actualSet) {
  return actualSet.has(item) ? item : null;
}

function startsWithHit(item, actualSet) {
  for (const actual of actualSet) {
    if (actual === item || actual.startsWith(`${item}.`)) return actual;
  }
  return null;
}

function toResult(stageName, defn, score) {
  return {
    stage: stageName,
    id: defn.id,
    label: defn.label,
    score: Number(score.value.toFixed(3)),
    confidence: Number(Math.min(1, score.value / 9).toFixed(3)),
    evidence: score.evidence.slice(0, 12),
    traits: cloneTraits(defn.traits || {}),
  };
}

function topResult(results, fallback) {
  return results[0] || fallback;
}

function fallbackResult(id, label) {
  return { stage: 'fallback', id, label, score: 0, confidence: 0, evidence: ['fallback'], traits: {} };
}

function buildObjectSlots(evidence, top) {
  const slots = [];
  const seen = new Set();
  for (const match of evidence.matches) {
    const c = match.concept || {};
    if (!c.objectType) continue;
    pushSlot(slots, seen, {
      kind: c.objectType,
      assembly: c.assembly || null,
      role: roleFromConcept(c),
      count: 1,
      source: `concept:${c.id}`,
      confidence: Math.min(1, 0.55 + (match.weight || 1) / 8),
      materialize: false,
    });
  }

  for (const source of [top.sceneFunction, top.spatialForm, top.domain]) {
    for (const s of source.traits?.defaultObjects || []) {
      pushSlot(slots, seen, { ...s, source: `${source.stage}:${source.id}`, materialize: true, confidence: Math.max(0.72, source.confidence || 0) });
    }
  }
  return slots.slice(0, 16);
}

function roleFromConcept(c) {
  if (c.tags?.includes('landmark')) return 'landmark';
  if (c.tags?.includes('vehicle')) return 'vehicle';
  if (c.tags?.includes('interior') || c.tags?.includes('public-room')) return c.assembly === 'room_set' ? 'room-shell' : 'room-prop';
  if (c.tags?.includes('structure')) return 'structure';
  if (c.tags?.includes('creature')) return 'actor';
  if (c.tags?.includes('vegetation')) return 'vegetation';
  return 'prop';
}

function buildCompositionDirectives(ctx) {
  const traits = mergeStageTraits([ctx.domain, ctx.sceneFunction, ctx.spatialForm, ctx.renderTone, ...ctx.materialBiases]);
  const layoutMode = traits.layoutMode || ctx.spatialForm.traits?.layoutMode || defaultSpatialForm(ctx.domain, ctx.sceneFunction);
  const defaultOutdoorScatter = traits.defaultOutdoorScatter ?? !['interior_room', 'abstract_void', 'underwater', 'sky', 'transport'].includes(ctx.domain.id);
  const objectFocused = !!(traits.objectFocused || layoutMode === 'object_focus');
  return {
    layoutMode,
    cameraMode: traits.cameraMode || null,
    defaultOutdoorScatter,
    objectFocused,
    preferWorldObjects: ctx.objectSlots.length > 0 || hasTraitList(traits, 'defaultObjects'),
    componentBoosts: scoreBoosts(traits.components),
    featureBoosts: boolMap(traits.features),
    moodBoosts: [...new Set(traits.moods || [])],
    biomeVotes: scoreBoosts(traits.biomeVotes),
    timeVotes: scoreBoosts(traits.timeVotes),
    materialBiases: [...new Set(traits.materialBiases || [])],
    weather: traits.weather || null,
    typedSignature: ctx.typedProgram?.signature || null,
  };
}

function buildTypedProgram({ domain, sceneFunction, spatialForm, renderTone, materialBiases, objectSlots }) {
  const form = spatialForm?.traits?.layoutMode || spatialForm?.id || 'object_focus';
  const slots = objectSlots.map((slotDef, index) => typedSlot(slotDef, index));
  const signature = `${form}(${slots.map((s) => s.signature).join(',')})`;
  return {
    version: 1,
    form,
    signature,
    stages: {
      domain: domain?.id || null,
      desire: sceneFunction?.id || null,
      spatialForm: spatialForm?.id || null,
      renderTone: renderTone?.id || null,
      materialBiases: (materialBiases || []).map((m) => m.id),
    },
    slots,
  };
}

function typedSlot(slotDef, index) {
  const role = slotDef.role || 'prop';
  const kind = slotDef.kind || 'object';
  const assembly = slotDef.assembly || 'none';
  const count = Math.max(1, slotDef.count || 1);
  const slotId = `${role}:${kind}:${index}`;
  return {
    ...slotDef,
    slotId,
    signature: `${role}<${kind}:${assembly}>[count=${count}]`,
    required: !!slotDef.materialize || (slotDef.confidence || 0) >= 0.82,
    constraints: {
      role,
      kind,
      assembly,
      countMin: count,
      countMax: Math.max(count, count + (count > 1 ? 2 : 0)),
      materialize: !!slotDef.materialize,
    },
    fills: {
      source: slotDef.source || 'intent_state',
      confidence: slotDef.confidence ?? 0,
    },
  };
}

function mergeStageTraits(results) {
  const out = {};
  for (const result of results) {
    const traits = result?.traits || {};
    for (const [key, value] of Object.entries(traits)) {
      if (Array.isArray(value)) out[key] = [...new Set([...(out[key] || []), ...value])];
      else if (value !== undefined) out[key] = value;
    }
  }
  return out;
}

function scoreBoosts(values = []) {
  return [...new Set(values || [])].map((id, index) => ({
    id,
    weight: Number((2.1 - index * 0.16).toFixed(2)),
    reason: 'intent_state',
  }));
}

function boolMap(values = []) {
  const out = {};
  for (const key of values || []) out[key] = true;
  return out;
}

function defaultSpatialForm(domain, sceneFunction) {
  if (sceneFunction?.traits?.layoutMode) return sceneFunction.traits.layoutMode;
  if (domain?.id === 'interior_room') return 'room_shell';
  if (domain?.id === 'abstract_void') return 'object_focus';
  if (domain?.id === 'transport') return 'corridor_axis';
  if (domain?.id === 'built_urban') return 'street_axis';
  if (domain?.id === 'underwater') return 'waterfront_edge';
  if (domain?.id === 'sky') return 'floating_vertical';
  return 'object_focus';
}

function pushSlot(slots, seen, slotDef) {
  const key = `${slotDef.kind}:${slotDef.assembly || ''}:${slotDef.role || ''}`;
  if (seen.has(key)) {
    const existing = slots.find((s) => `${s.kind}:${s.assembly || ''}:${s.role || ''}` === key);
    if (!existing) return;
    existing.count = Math.max(existing.count || 1, slotDef.count || 1);
    existing.confidence = Number(Math.max(existing.confidence || 0, slotDef.confidence || 0).toFixed(3));
    existing.materialize = !!existing.materialize || !!slotDef.materialize;
    existing.source = [...new Set(String(existing.source || '').split('+').concat(slotDef.source || 'intent_state').filter(Boolean))].join('+');
    return;
  }
  const slot = {
    slotId: null,
    kind: slotDef.kind,
    assembly: slotDef.assembly || null,
    role: slotDef.role || 'prop',
    count: Math.max(1, Math.min(24, slotDef.count || 1)),
    source: slotDef.source || 'intent_state',
    confidence: Number(Math.min(1, slotDef.confidence ?? 0.72).toFixed(3)),
    materialize: !!slotDef.materialize,
  };
  seen.add(key);
  slots.push(slot);
}

function slot(kind, assembly, role, count = 1) {
  return { kind, assembly, role, count };
}

function def(id, label, opts = {}) {
  return {
    id,
    label,
    phrases: opts.phrases || opts.tokens || [],
    tokens: opts.tokens || [],
    conceptIds: opts.conceptIds || [],
    conceptPaths: opts.conceptPaths || [],
    reductionIds: opts.reductionIds || [],
    tags: opts.tags || [],
    features: opts.features || [],
    moods: opts.moods || [],
    biomes: opts.biomes || [],
    assemblies: opts.assemblies || [],
    objectKinds: opts.objectKinds || [],
    componentIds: opts.componentIds || [],
    traits: opts.traits || {},
  };
}

function addScore(score, value, evidence) {
  score.value += value;
  score.evidence.push(evidence);
}

function addSet(set, value) {
  if (value) set.add(value);
}

function hasTraitList(traits, key) {
  return Array.isArray(traits[key]) && traits[key].length > 0;
}

function cloneTraits(v) {
  return JSON.parse(JSON.stringify(v));
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}
