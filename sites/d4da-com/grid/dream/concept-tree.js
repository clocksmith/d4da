const MERGE_KEYS = ['features', 'moods', 'tags', 'components'];

export const TREE_IGNORE_NOUNS = [
  'structure', 'structures', 'object', 'objects',
  'thing', 'things', 'large', 'small', 'old', 'new', 'broken', 'ruined',
  'abandoned', 'busy', 'quiet', 'central', 'courtyard', 'plaza', 'street',
  'roadside', 'medieval', 'modern', 'futuristic', 'fantasy', 'sci', 'fi',
  'place',
];

const TREE_NODES = [
  node('place.landform.hill', 'hill', ['hill', 'hillside', 'ridge', 'rise', 'mound', 'bluff'], {
    biome: 'mountain',
  }),
  node('place.landform.valley', 'valley', ['valley', 'canyon', 'ravine', 'gorge'], {
    biome: 'mountain',
    components: ['scene/scatter-rocks'],
  }),
  node('place.landform.coast', 'coast', ['coastline', 'shoreline', 'beachfront', 'seaside'], {
    biome: 'coast',
    components: ['scene/lake'],
    features: ['hasLake'],
  }),
  node('place.landform.water', 'water', ['canal', 'harbor', 'harbour', 'marina', 'bay', 'estuary'], {
    biomeHint: 'coast',
    components: ['scene/lake'],
    features: ['hasLake'],
  }),
  node('place.landform.forest', 'forest', ['woods', 'woodland', 'grove', 'jungle', 'taiga'], {
    biome: 'forest',
  }),
  node('place.landform.cave', 'cave', ['caverns', 'catacombs', 'mineshaft', 'mine shaft'], {
    biome: 'cave',
  }),
  node('place.city.global', 'global city', [
    'london', 'berlin', 'paris', 'tokyo', 'shibuya', 'new york', 'nyc',
    'manhattan', 'brooklyn', 'chicago', 'los angeles', 'san francisco',
    'seattle', 'boston', 'miami', 'toronto', 'montreal', 'vancouver',
    'mexico city', 'sao paulo', 'rio', 'buenos aires', 'madrid',
    'barcelona', 'rome', 'milan', 'venice', 'vienna', 'prague',
    'amsterdam', 'rotterdam', 'brussels', 'copenhagen', 'stockholm',
    'oslo', 'helsinki', 'warsaw', 'budapest', 'athens', 'istanbul',
    'dubai', 'doha', 'singapore', 'hong kong', 'shanghai', 'beijing',
    'seoul', 'osaka', 'kyoto', 'mumbai', 'delhi', 'bangkok',
    'cairo', 'lagos', 'nairobi', 'cape town', 'sydney', 'melbourne',
  ], {
    objectType: 'city_blocks',
    assembly: 'urban_block',
    biome: 'city',
    components: ['scene/road', 'scene/scatter-citylights'],
    features: ['hasRoad'],
    tags: ['urban'],
  }),

  node('structure.fortified', 'fortified structure', ['citadel', 'stronghold', 'keep', 'defensive keep', 'fortress keep', 'ramparts', 'rampart', 'fortified building', 'bastion', 'donjon'], {
    objectType: 'castle',
    assembly: 'fortified',
    biomeHint: 'mountain',
    moods: ['medieval'],
    tags: ['landmark', 'structure'],
  }),
  node('structure.tower', 'tower', ['watchtower', 'guard tower', 'spire', 'minaret', 'obelisk', 'column', 'pylon', 'antenna mast', 'radio mast'], {
    objectType: 'tower',
    assembly: 'tower',
    tags: ['landmark', 'structure'],
  }),
  node('structure.house', 'house', ['house', 'home', 'dwelling', 'mansion', 'palace', 'villa', 'manor', 'apartment block'], {
    objectType: 'house',
    assembly: 'house',
    biomeHint: 'meadow',
    tags: ['structure'],
  }),
  node('structure.generic', 'building', ['building', 'buildings', 'office building', 'apartment building', 'high rise', 'highrise', 'block', 'tower block', 'skyscraper block'], {
    objectType: 'building',
    assembly: 'urban_block',
    biomeHint: 'city',
    components: ['scene/road'],
    features: ['hasRoad'],
    tags: ['structure', 'urban'],
  }),
  node('structure.rural', 'rural building', ['barn', 'stable', 'silo', 'farmhouse', 'farm house', 'granary'], {
    objectType: 'barn',
    assembly: 'house',
    biomeHint: 'meadow',
    components: ['scene/windmill'],
    tags: ['structure', 'rural'],
  }),
  node('structure.industrial', 'industrial building', ['factory', 'warehouse', 'refinery', 'power plant', 'plant', 'smokestack', 'smokestacks', 'chimney stack'], {
    objectType: 'factory',
    assembly: 'industrial',
    biomeHint: 'city',
    moods: ['austere'],
    features: ['hasNeon'],
    tags: ['structure', 'industrial'],
  }),
  node('structure.sacred', 'sacred building', ['church', 'cathedral', 'mosque', 'synagogue', 'basilica', 'abbey', 'chapel', 'sanctuary', 'stupa'], {
    componentId: 'scene/temple',
    objectType: 'sacred_building',
    assembly: 'sacred',
    moods: ['ancient'],
    features: ['hasTemple'],
    tags: ['structure', 'monumental'],
  }),
  node('structure.memorial', 'memorial', ['memorial', 'monument', 'mausoleum', 'obelisk monument', 'tomb', 'crypt'], {
    componentId: 'scene/statue',
    objectType: 'monument',
    assembly: 'monument',
    moods: ['ancient'],
    tags: ['structure', 'landmark'],
  }),
  node('structure.gate', 'gate', ['gate', 'gateway', 'archway', 'city gate', 'ruined gate', 'portcullis'], {
    objectType: 'gate',
    assembly: 'gate',
    tags: ['structure'],
  }),
  node('structure.wall', 'wall', ['wall', 'walls', 'barrier', 'fence', 'palisade'], {
    objectType: 'wall',
    assembly: 'wall',
    tags: ['structure'],
  }),
  node('structure.defense.moat', 'moat', ['moat', 'water moat', 'defensive ditch', 'ditch'], {
    objectType: 'moat',
    assembly: 'water_ring',
    biomeHint: 'mountain',
    tags: ['structure', 'water'],
  }),
  node('structure.defense.drawbridge', 'drawbridge', ['drawbridge', 'wooden drawbridge', 'lowered bridge', 'bridge gate'], {
    objectType: 'drawbridge',
    assembly: 'bridge',
    features: ['hasBridge'],
    tags: ['structure', 'threshold'],
  }),
  node('structure.civic.fountain', 'fountain', ['fountain', 'well', 'cistern', 'water basin'], {
    componentId: 'scene/fountain',
    objectType: 'fountain',
    assembly: 'fountain',
    features: ['hasFountain'],
    tags: ['structure', 'landmark', 'water'],
  }),
  node('structure.market', 'market', ['market', 'bazaar', 'marketplace', 'stalls', 'street stalls', 'kiosk', 'vendor stalls'], {
    objectType: 'market',
    assembly: 'market',
    biomeHint: 'city',
    components: ['scene/road', 'scene/scatter-lanterns'],
    moods: ['cozy'],
    tags: ['structure', 'urban'],
  }),
  node('structure.transportHub', 'transport hub', ['train station', 'railway station', 'station platform', 'terminal', 'bus terminal', 'transit hall'], {
    objectType: 'station',
    assembly: 'terminal',
    biomeHint: 'city',
    components: ['scene/road'],
    features: ['hasRoad'],
    tags: ['structure', 'urban', 'transport'],
  }),
  node('structure.transport.airport', 'airport', ['airport', 'airport terminal', 'runway', 'control tower', 'hangar', 'airfield'], {
    objectType: 'airport',
    assembly: 'terminal',
    biome: 'city',
    components: ['scene/road'],
    features: ['hasRoad'],
    tags: ['structure', 'urban', 'transport', 'landmark'],
  }),
  node('structure.observatory', 'observatory', ['observatory', 'telescope dome', 'radio telescope', 'telescope array', 'astronomy dome'], {
    objectType: 'observatory',
    assembly: 'observatory',
    biomeHint: 'mountain',
    moods: ['austere'],
    tags: ['structure', 'science', 'landmark'],
  }),
  node('structure.greenhouse', 'greenhouse', ['greenhouse', 'glasshouse', 'botanical dome', 'conservatory'], {
    objectType: 'greenhouse',
    assembly: 'lab',
    biomeHint: 'meadow',
    tags: ['structure', 'science'],
  }),

  node('interior.furniture.table', 'table', ['desk', 'workbench', 'counter', 'altar', 'bench'], {
    objectType: 'table',
    assembly: 'furniture',
    biomeHint: 'room',
    tags: ['interior'],
  }),
  node('interior.furniture.bed', 'bed', ['bed', 'bunk bed', 'crib', 'mattress'], {
    objectType: 'bed',
    assembly: 'furniture',
    biomeHint: 'room',
    tags: ['interior'],
  }),
  node('interior.furniture.seating', 'chair', ['chair', 'chairs', 'stool', 'seat', 'seats', 'rows of seats', 'throne', 'sofa', 'couch'], {
    objectType: 'chair',
    assembly: 'furniture',
    biomeHint: 'room',
    tags: ['interior'],
  }),
  node('interior.feature.window', 'window', ['window', 'windows', 'moonlit window', 'bedroom window'], {
    objectType: 'window',
    assembly: 'wall_feature',
    biomeHint: 'room',
    tags: ['interior'],
  }),
  node('interior.prop.toy', 'toy', ['toy', 'toys', 'toy blocks', 'blocks', 'stuffed toy'], {
    objectType: 'toy',
    assembly: 'toy',
    biomeHint: 'room',
    tags: ['interior'],
  }),
  node('interior.furniture.storage', 'shelves', ['shelf', 'shelves', 'cabinet', 'cupboard', 'locker', 'crate', 'crates', 'bookshelf'], {
    objectType: 'shelves',
    assembly: 'furniture',
    biomeHint: 'room',
    tags: ['interior'],
  }),
  node('interior.room.corridor', 'corridor', ['corridor', 'hallway', 'hall', 'tunnel passage', 'passageway'], {
    objectType: 'spaceship_corridor',
    assembly: 'corridor',
    biome: 'room',
    tags: ['interior'],
  }),
  node('interior.room.laboratory', 'laboratory', ['laboratory', 'lab', 'experiment room', 'research lab', 'chemistry lab', 'glass tubes', 'test tubes'], {
    objectType: 'lab',
    assembly: 'lab',
    biome: 'room',
    components: ['scene/neon-pillars'],
    features: ['hasNeon'],
    moods: ['futuristic'],
    tags: ['interior', 'science'],
  }),
  node('interior.room.classroom', 'classroom', ['classroom', 'school room', 'lecture room', 'training room', 'chalkboard room', 'place to learn'], {
    objectType: 'classroom',
    assembly: 'room_set',
    biome: 'room',
    tags: ['interior', 'public-room'],
  }),
  node('interior.room.restaurant', 'restaurant', ['restaurant', 'cafe', 'diner', 'canteen', 'place to eat', 'dining room', 'coffee shop'], {
    objectType: 'restaurant',
    assembly: 'room_set',
    biome: 'room',
    moods: ['cozy'],
    tags: ['interior', 'public-room'],
  }),
  node('interior.room.office', 'office', ['office', 'workspace', 'cubicle farm', 'conference room', 'control room', 'place to work'], {
    objectType: 'office',
    assembly: 'room_set',
    biome: 'room',
    features: ['hasNeon'],
    tags: ['interior', 'public-room'],
  }),
  node('interior.room.gallery', 'museum gallery', ['museum', 'gallery', 'art gallery', 'exhibition hall', 'white gallery', 'place to display art'], {
    objectType: 'museum',
    assembly: 'room_set',
    biome: 'room',
    moods: ['austere'],
    tags: ['interior', 'public-room'],
  }),
  node('interior.room.theater', 'theater', ['theater', 'theatre', 'stage', 'curtain', 'curtains', 'red curtains', 'cinema', 'auditorium', 'performance hall'], {
    objectType: 'theater',
    assembly: 'room_set',
    biome: 'room',
    moods: ['dramatic'],
    tags: ['interior', 'public-room'],
  }),
  node('interior.room.clinic', 'clinic', ['hospital room', 'clinic', 'medical room', 'exam room', 'operating room', 'place to heal'], {
    objectType: 'hospital',
    assembly: 'room_set',
    biome: 'room',
    moods: ['austere'],
    tags: ['interior', 'public-room'],
  }),

  node('vehicle.ship', 'ship', ['ship', 'pirate ship', 'sailing ship', 'sailboat', 'galleon', 'boat wreck', 'shipwreck'], {
    objectType: 'ship',
    assembly: 'ship',
    biomeHint: 'coast',
    components: ['scene/lake'],
    features: ['hasLake'],
    tags: ['vehicle', 'water'],
  }),
  node('vehicle.land', 'land vehicle', ['car', 'cars', 'truck', 'trucks', 'bus', 'buses', 'wagon', 'cart', 'motorcycle', 'motorcycles', 'tank'], {
    objectType: 'vehicle',
    assembly: 'vehicle',
    components: ['scene/road'],
    features: ['hasRoad'],
    tags: ['vehicle'],
  }),
  node('vehicle.rail', 'train', ['train', 'locomotive', 'railcar', 'tram', 'streetcar'], {
    objectType: 'train',
    assembly: 'vehicle',
    componentId: 'scene/subway',
    features: ['hasSubway'],
    tags: ['vehicle'],
  }),
  node('vehicle.air', 'air vehicle', ['airplane', 'plane', 'aircraft', 'jet', 'helicopter', 'airship', 'drone', 'biplane', 'glider'], {
    objectType: 'airplane',
    assembly: 'vehicle',
    tags: ['vehicle'],
  }),
  node('vehicle.space', 'space vehicle', ['rocket', 'shuttle', 'spacecraft', 'spaceship hangar', 'hangar'], {
    objectType: 'spacecraft',
    assembly: 'vehicle',
    biomeHint: 'room',
    moods: ['futuristic'],
    features: ['hasNeon'],
    tags: ['vehicle'],
  }),
  node('vehicle.rover', 'rover', ['rover', 'moon rover', 'mars rover', 'lunar rover', 'buggy'], {
    objectType: 'vehicle',
    assembly: 'vehicle',
    biomeHint: 'volcanic',
    features: ['hasRoad'],
    tags: ['vehicle'],
  }),

  node('machine.general', 'machine', ['machine', 'engine', 'generator', 'reactor', 'computer', 'terminal', 'console', 'server rack'], {
    objectType: 'machine',
    assembly: 'machine',
    biomeHint: 'room',
    features: ['hasNeon'],
    tags: ['machine'],
  }),
  node('machine.construction', 'construction machine', ['crane', 'excavator', 'bulldozer', 'forklift'], {
    objectType: 'machine',
    assembly: 'machine',
    biomeHint: 'city',
    tags: ['machine'],
  }),

  node('nature.plant.tree', 'tree', ['tree', 'oak', 'pine', 'willow', 'cypress', 'dead tree', 'giant tree'], {
    objectType: 'tree',
    assembly: 'tree',
    tags: ['vegetation'],
  }),
  node('nature.plant.flower', 'flower', ['flower', 'flowers', 'rose', 'lotus', 'sunflower', 'lavender'], {
    objectType: 'flower',
    assembly: 'plant',
    biomeHint: 'meadow',
    tags: ['vegetation'],
  }),
  node('nature.rock', 'rock formation', ['boulder', 'boulders', 'standing stone', 'menhir', 'monolith', 'stone pillar'], {
    componentId: 'scene/stone-circle',
    objectType: 'rock_formation',
    assembly: 'tower',
    components: ['scene/scatter-rocks'],
    tags: ['nature'],
  }),

  node('creature.animal', 'animal', [
    'animal', 'horse', 'wolf', 'dog', 'cat', 'bird', 'raven', 'deer',
    'lion', 'tiger', 'leopard', 'panther', 'bear', 'fox', 'coyote',
    'elephant', 'rhino', 'rhinoceros', 'giraffe', 'zebra', 'antelope',
    'moose', 'elk', 'cow', 'bull', 'sheep', 'goat', 'pig', 'boar',
    'rabbit', 'hare', 'squirrel', 'mouse', 'rat', 'bat', 'owl', 'eagle',
    'hawk', 'falcon', 'crow', 'swan', 'duck', 'goose', 'penguin',
    'snake', 'lizard', 'crocodile', 'alligator', 'turtle', 'frog',
    'whale', 'dolphin', 'octopus', 'squid', 'crab', 'lobster',
  ], {
    objectType: 'creature',
    assembly: 'creature',
    tags: ['creature'],
  }),
  node('creature.fantasy', 'fantasy creature', ['dragon', 'griffin', 'golem', 'giant', 'monster'], {
    objectType: 'creature',
    assembly: 'creature',
    moods: ['magical'],
    tags: ['creature', 'fantasy'],
  }),
];

export const TREE_CONCEPTS = buildTreeConcepts(TREE_NODES);

function node(id, label, phrases, traits = {}, parent = null) {
  return { id, label, phrases, traits, parent };
}

function buildTreeConcepts(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return nodes.map((n) => {
    const traits = inheritedTraits(n, byId);
    const concept = {
      id: `tree:${n.id}`,
      label: n.label,
      phrases: n.phrases,
      conceptPath: n.id.split('.'),
      conceptTreeId: n.id,
      ...traits,
    };
    if (traits.components?.length && !concept.componentId) concept.componentId = traits.components[0];
    return concept;
  });
}

function inheritedTraits(nodeDef, byId) {
  const chain = [];
  let cur = nodeDef;
  while (cur) {
    chain.unshift(cur);
    cur = cur.parent ? byId.get(cur.parent) : null;
  }
  const out = {};
  for (const n of chain) mergeTraits(out, n.traits || {});
  return out;
}

function mergeTraits(out, traits) {
  for (const [key, value] of Object.entries(traits)) {
    if (MERGE_KEYS.includes(key)) {
      out[key] = [...new Set([...(out[key] || []), ...value])];
    } else {
      out[key] = value;
    }
  }
}
