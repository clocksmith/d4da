export const OPEN_OBJECT_RULES_VERSION = 'grid.open-object-rules.v1';

export const OPEN_OBJECT_ASSEMBLY_RULES = [
  rule('creature', ['creature', 'animal'], [
    'animal', 'creature', 'person', 'people', 'human', 'figure', 'crowd', 'child',
    'dog', 'cat', 'wolf', 'fox', 'bear', 'deer', 'elk', 'moose', 'horse',
    'cow', 'bull', 'sheep', 'goat', 'pig', 'boar', 'kangaroo', 'koala',
    'panda', 'lion', 'tiger', 'leopard', 'cheetah', 'jaguar', 'elephant',
    'rhino', 'rhinoceros', 'hippo', 'giraffe', 'zebra', 'gorilla', 'ape',
    'monkey', 'lemur', 'rabbit', 'hare', 'squirrel', 'raccoon', 'otter',
    'beaver', 'seal', 'walrus', 'penguin', 'bird', 'eagle', 'hawk', 'owl',
    'crow', 'raven', 'duck', 'goose', 'swan', 'chicken', 'rooster',
    'dinosaur', 'dragon', 'wyvern', 'fish', 'shark', 'whale', 'dolphin',
    'octopus', 'squid', 'jellyfish', 'crab', 'lobster', 'spider', 'insect',
    'butterfly', 'moth', 'bee', 'ant', 'snake', 'lizard', 'frog', 'toad',
    'customer', 'customers', 'visitor', 'visitors', 'passenger', 'passengers',
    'judge', 'dentist', 'doctor', 'nurse', 'pilot', 'worker', 'chef', 'waiter',
    'waitress', 'guard', 'soldier', 'teacher', 'student', 'artist', 'musician',
    'audience', 'crowd',
  ], { suffixes: ['saur', 'raptor', 'ist'] }),
  rule('terminal', ['transport', 'structure'], [
    'airport', 'airfield', 'runway', 'terminal', 'hangar', 'depot',
    'station', 'platform', 'garage', 'dock', 'pier', 'port', 'harbor',
  ]),
  rule('urban_block', ['urban', 'structure'], [
    'building', 'skyscraper', 'towerblock', 'block', 'mall', 'store',
    'shop', 'hotel', 'school', 'university', 'college', 'campus', 'bank',
    'stadium', 'arena', 'warehouse', 'supermarket', 'marketplace',
    'museum', 'atrium', 'lobby', 'gallery', 'cinema', 'theater', 'theatre',
    'courthouse',
  ], { suffixes: ['plex'] }),
  rule('house', ['dwelling', 'structure'], [
    'house', 'home', 'cottage', 'cabin', 'hut', 'lodge', 'villa',
    'mansion', 'palace', 'manor', 'barn', 'greenhouse',
  ]),
  rule('industrial', ['industrial', 'structure'], [
    'factory', 'plant', 'refinery', 'mill', 'workshop', 'smokestack',
    'smokestacks', 'silo', 'silos', 'crane', 'mine', 'quarry', 'forge',
  ]),
  rule('sacred', ['sacred', 'structure'], [
    'temple', 'cathedral', 'church', 'chapel', 'mosque', 'synagogue',
    'shrine', 'pagoda', 'monastery', 'sanctuary', 'stupa', 'ziggurat',
  ]),
  rule('tower', ['structure', 'landmark'], [
    'tower', 'spire', 'mast', 'antenna', 'minaret', 'obelisk', 'column',
    'pillar', 'turbine', 'windmill', 'lighthouse', 'beacon',
  ], { suffixes: ['tower'] }),
  rule('gate', ['threshold', 'structure'], [
    'gate', 'gateway', 'portal', 'door', 'doorway', 'arch', 'entrance',
    'exit', 'torii',
  ]),
  rule('wall', ['structure'], [
    'wall', 'rampart', 'ramparts', 'fence', 'barrier', 'fortification',
    'battlement', 'battlements',
  ]),
  rule('bridge', ['structure', 'path'], [
    'bridge', 'drawbridge', 'overpass', 'viaduct', 'aqueduct', 'walkway',
    'causeway',
  ]),
  rule('stairs', ['structure', 'path'], [
    'stair', 'stairs', 'staircase', 'steps', 'escalator', 'ladder',
  ]),
  rule('monument', ['landmark', 'art'], [
    'statue', 'sculpture', 'monument', 'memorial', 'idol', 'plinth',
    'fountain', 'totem', 'marker',
  ]),
  rule('room_set', ['interior', 'room'], [
    'bedroom', 'kitchen', 'library', 'classroom', 'office', 'restaurant',
    'cafe', 'diner', 'hospital', 'laboratory', 'lab', 'nursery', 'studio',
    'bathroom', 'hallway', 'corridor', 'atrium', 'chamber', 'courtroom',
    'court', 'ward', 'clinic', 'salon', 'lounge',
  ]),
  rule('furniture', ['interior', 'furniture'], [
    'chair', 'chairs', 'table', 'desk', 'bench', 'bed', 'sofa', 'couch',
    'stool', 'shelf', 'shelves', 'cabinet', 'dresser', 'wardrobe',
    'counter', 'lamp', 'throne', 'seat', 'seats',
  ]),
  rule('machine', ['device', 'machine'], [
    'machine', 'engine', 'reactor', 'generator', 'computer', 'server',
    'console', 'screen', 'monitor', 'camera', 'printer', 'pump', 'motor',
    'microscope', 'telescope', 'instrument', 'device', 'apparatus',
    'robot', 'drone', 'satellite', 'radar', 'projector', 'elevator',
    'escalator', 'loom', 'press', 'xray', 'x-ray', 'scanner', 'floodlight',
    'floodlights', 'spotlight', 'spotlights', 'streetlight', 'streetlights',
    'lamp', 'lamps', 'lightbar',
  ], { suffixes: ['scope', 'meter', 'phone', 'bot', 'tron', 'light'] }),
  rule('vehicle', ['vehicle', 'transport'], [
    'vehicle', 'car', 'truck', 'bus', 'bicycle', 'bike', 'motorcycle',
    'tram', 'train', 'subway', 'rover', 'cart', 'wagon', 'taxi', 'van',
    'airplane', 'plane', 'aircraft', 'jet', 'helicopter', 'balloon',
    'rocket', 'spaceship', 'starship', 'spacecraft', 'airship', 'zeppelin',
    'blimp',
  ], { suffixes: ['craft', 'mobile'] }),
  rule('ship', ['vehicle', 'water'], [
    'ship', 'boat', 'yacht', 'canoe', 'kayak', 'submarine', 'submersible',
    'barge', 'ferry', 'sailboat',
  ], { suffixes: ['ship', 'boat'] }),
  rule('tree', ['vegetation'], [
    'tree', 'oak', 'pine', 'palm', 'redwood', 'birch', 'willow', 'bamboo',
    'sapling',
  ], { suffixes: ['tree'] }),
  rule('plant', ['vegetation'], [
    'plant', 'flower', 'flowers', 'fern', 'bush', 'shrub', 'hedge',
    'grass', 'vine', 'cactus', 'cacti', 'mushroom', 'mushrooms', 'coral',
    'kelp', 'reed', 'reeds',
  ]),
  rule('water_ring', ['water', 'terrain'], ['moat', 'ditch', 'canal']),
  rule('market', ['urban', 'public'], ['market', 'stall', 'stalls', 'booth', 'booths', 'kiosk']),
];


function rule(assembly, tags, words, opts = {}) {
  return {
    assembly,
    tags,
    words: new Set(words.map(normalizeHead)),
    suffixes: opts.suffixes || [],
  };
}

function normalizeHead(token) {
  const t = String(token || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!t) return '';
  if (t.endsWith('ies') && t.length > 4) return `${t.slice(0, -3)}y`;
  if (/(ches|shes|xes|zes|sses)$/.test(t) && t.length > 5) return t.slice(0, -2);
  if (t.endsWith('s') && t.length > 3 && !/(ss|us|is)$/.test(t)) return t.slice(0, -1);
  return t;
}
