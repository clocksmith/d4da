import { TREE_CONCEPTS } from './concept-tree.js';

export const WORLD_CONCEPT_RULES_VERSION = 'grid.world-concepts.v1';

export const WORLD_CONCEPTS = [
  concept('eiffel_tower', 'eiffel tower', ['eiffel tower', 'eiffel', 'paris tower'], {
    componentId: 'scene/eiffel-tower', biome: 'city', features: ['hasEiffelTower'], tags: ['landmark'],
  }),
  concept('shibuya_crossing', 'shibuya crossing', ['shibuya crossing', 'shibuya', 'scramble crossing', 'zebra crossing', 'crosswalk', 'intersection'], {
    componentId: 'scene/crossing', biome: 'city', time: 'night', features: ['hasCrossing', 'hasRoad'], tags: ['urban'],
  }),
  concept('flying_islands', 'flying islands', ['flying islands', 'floating islands', 'sky islands', 'ghibli'], {
    componentId: 'scene/flying-islands', biome: 'sky', features: ['hasFlyingIslands'], moods: ['magical'],
  }),
  concept('bedroom', 'bedroom', ['child bedroom', "child's bedroom", 'kids room', 'toy room', 'bedroom', 'nursery', 'playroom'], {
    componentId: 'scene/bedroom', biome: 'room', features: ['hasBedroom'],
  }),
  concept('kitchen', 'kitchen', ['kitchen', 'wooden table', 'dining table', 'countertop'], {
    objectType: 'kitchen', biome: 'room', tags: ['interior'],
  }),
  concept('library', 'library', ['haunted library', 'library', 'bookshelf', 'bookshelves', 'floating books', 'books'], {
    objectType: 'library', biome: 'room', moods: ['eerie'], tags: ['interior'],
  }),
  concept('subway', 'subway', ['subway platform', 'subway station', 'metro station', 'subway', 'metro tunnel', 'train tunnel'], {
    componentId: 'scene/subway', biome: 'room', time: 'night', features: ['hasSubway', 'hasNeon'],
  }),
  concept('train_station', 'train station', ['train station', 'railway station', 'station platform', 'rail platform', 'terminal hall'], {
    objectType: 'station', assembly: 'terminal', componentId: 'scene/subway', biome: 'city', time: 'night', features: ['hasRoad', 'hasSubway'], tags: ['transport'],
  }),
  concept('spaceship_corridor', 'spaceship corridor', ['spaceship corridor', 'space ship corridor', 'starship corridor', 'sci fi corridor', 'warning lights'], {
    objectType: 'spaceship_corridor', assembly: 'corridor', biome: 'room', time: 'night', moods: ['futuristic'], features: ['hasNeon'],
  }),
  concept('laboratory', 'laboratory', ['laboratory', 'lab', 'experiment room', 'research lab', 'chemistry lab', 'test tubes', 'glass tubes'], {
    objectType: 'lab', assembly: 'lab', biome: 'room', moods: ['futuristic'], features: ['hasNeon'], tags: ['science'],
  }),
  concept('coral_reef', 'coral reef', ['coral reef', 'reef', 'coral', 'kelp', 'anemone'], {
    componentId: 'scene/coral-reef', biome: 'underwater', features: ['hasUnderwater', 'hasCoral'],
  }),
  concept('fish', 'fish', ['bioluminescent fish', 'jellyfish', 'fish', 'manta', 'shark'], {
    componentId: 'scene/fish', biome: 'underwater', features: ['hasFish'],
  }),
  concept('submarine', 'submarine', ['rusted submarine', 'sunken submarine', 'submarine', 'submersible'], {
    componentId: 'scene/submarine', biome: 'underwater', features: ['hasUnderwater', 'hasSubmarine'],
  }),
  concept('underwater', 'underwater', ['underwater', 'ocean floor', 'sunken', 'submerged'], {
    biome: 'underwater', features: ['hasUnderwater'],
  }),
  concept('void', 'void', ['white void', 'endless white', 'empty white', 'void', 'liminal space'], {
    biome: 'void', features: ['hasVoid'],
  }),
  concept('red_door', 'red door', ['single red door', 'red door', 'doorway', 'door'], {
    componentId: 'scene/red-door', objectType: 'door', biomeHint: 'void', features: ['hasDoor'],
  }),
  concept('doors', 'doors', ['red doors', 'doors'], {
    objectType: 'door', biomeHint: 'void', features: ['hasDoor'],
  }),
  concept('village', 'village', ['village', 'hamlet', 'small town', 'rooftops', 'houses'], {
    componentId: 'scene/village', features: ['hasVillage'],
  }),
  concept('castle', 'castle', ['medieval castle', 'castle', 'fortress', 'keep', 'battlements'], {
    objectType: 'castle', biomeHint: 'mountain', moods: ['medieval'], tags: ['landmark'],
  }),
  concept('hill', 'hill', ['hill', 'hillside', 'grassy hill', 'ridge'], {
    biome: 'mountain',
  }),
  concept('cave', 'cave', ['mushroom cave', 'cave', 'cavern', 'grotto', 'underground'], {
    biome: 'cave',
  }),
  concept('clocktower', 'clock tower', ['clock tower', 'clocktower', 'bell tower'], {
    componentId: 'scene/clocktower', features: ['hasClockTower'],
  }),
  concept('shrine_gate', 'shrine gate', ['shrine gate', 'torii gate', 'torii', 'samurai shrine', 'shrine'], {
    objectType: 'shrine_gate', componentId: 'scene/temple', biome: 'forest', time: 'dawn', features: ['hasTemple'],
  }),
  concept('ziggurat', 'ziggurat', ['ziggurat', 'stepped pyramid', 'ancient stairs'], {
    objectType: 'ziggurat', biome: 'desert', moods: ['ancient'], features: ['hasTemple'],
  }),
  concept('temple', 'temple', ['temple', 'pagoda', 'monastery', 'cathedral', 'chapel', 'sanctuary'], {
    componentId: 'scene/temple', features: ['hasTemple'],
  }),
  concept('bridge', 'bridge', ['stone bridge', 'footbridge', 'bridge', 'aqueduct', 'viaduct'], {
    componentId: 'scene/bridge', features: ['hasBridge'],
  }),
  concept('mushrooms', 'mushrooms', ['bioluminescent mushroom', 'mushroom', 'mushrooms', 'toadstool', 'toadstools'], {
    componentId: 'scene/scatter-mushrooms', features: ['hasMushrooms'],
  }),
  concept('fountain', 'fountain', ['fountain', 'well', 'cistern'], {
    componentId: 'scene/fountain', features: ['hasFountain'],
  }),
  concept('lake', 'water body', ['lake', 'pond', 'river', 'stream', 'creek', 'lagoon', 'ocean', 'sea', 'white ocean'], {
    componentId: 'scene/lake', biomeHint: 'coast', features: ['hasLake'],
  }),
  concept('road', 'road', ['desert highway', 'highway', 'road', 'path', 'trail', 'walkway', 'cobblestone'], {
    componentId: 'scene/road', features: ['hasRoad'],
  }),
  concept('alley', 'alley', ['rainy alley', 'alleyway', 'alley'], {
    componentId: 'scene/road', biome: 'city', features: ['hasRoad'],
  }),
  concept('gas_station', 'gas station', ['gas station', 'petrol station', 'fuel pump', 'neon sign'], {
    objectType: 'gas_station', biomeHint: 'desert', time: 'midnight', features: ['hasRoad', 'hasNeon'],
  }),
  concept('island', 'island', ['tiny island', 'small island', 'island', 'tropical island'], {
    objectType: 'island', biome: 'coast',
  }),
  concept('palm_tree', 'palm tree', ['palm tree', 'palm'], {
    objectType: 'palm_tree', biomeHint: 'coast',
  }),
  concept('airplane', 'airplane', ['crashed airplane', 'airplane wreck', 'airplane', 'plane wreck', 'aircraft'], {
    objectType: 'airplane',
  }),
  concept('hourglass', 'hourglass', ['glass hourglass', 'hourglass'], {
    objectType: 'hourglass', tags: ['hero'],
  }),
  concept('eclipse', 'eclipse', ['green eclipse', 'eclipse', 'black sun'], {
    objectType: 'eclipse', time: 'dusk', features: ['hasSunBody'],
  }),
  concept('cliff', 'cliff', ['on a cliff', 'cliff edge', 'cliff'], {
    biome: 'mountain',
  }),
  concept('robot', 'robot', ['broken robot', 'rusted robot', 'robot', 'android'], {
    objectType: 'robot', moods: ['futuristic'],
  }),
  concept('portal', 'portal', ['glowing portal', 'portal', 'gateway'], {
    componentId: 'scene/arch', objectType: 'portal', features: ['hasArch', 'hasFireflies'],
  }),
  concept('maze', 'maze', ['maze garden', 'garden maze', 'hedge maze', 'maze'], {
    objectType: 'maze', biome: 'meadow',
  }),
  concept('garden', 'garden', ['garden', 'hedge', 'hedges'], {
    objectType: 'garden', biomeHint: 'meadow',
  }),
  concept('snowman', 'snowman', ['snowman', 'snowmen'], {
    componentId: 'scene/snowman', biome: 'snow', features: ['hasSnowman'],
  }),
  concept('flag', 'flag', ['flag', 'banner', 'pennant'], {
    componentId: 'scene/flag', features: ['hasFlag'],
  }),
  concept('stars', 'stars', ['starry sky', 'starlit', 'stars', 'galaxy', 'nebula'], {
    componentId: 'scene/stars', time: 'night', features: ['hasStars'],
  }),
  concept('godrays', 'god rays', ['god rays', 'shafts of light', 'rays of light', 'sun rays', 'light beams'], {
    componentId: 'scene/godrays', features: ['hasGodRays'],
  }),
  concept('research_base', 'research base', ['research base', 'arctic base', 'polar base', 'satellite dish', 'satellite dishes'], {
    objectType: 'research_base', biome: 'snow',
  }),
  concept('lunar_outpost', 'lunar outpost', ['lunar research outpost', 'lunar outpost', 'moon base', 'lunar base', 'moon habitat', 'lunar habitat'], {
    objectType: 'research_base', biome: 'volcanic', time: 'night', moods: ['futuristic'], features: ['hasMoon'],
  }),
  concept('observatory', 'observatory', ['observatory', 'telescope dome', 'radio telescope', 'astronomy dome', 'telescope array'], {
    objectType: 'observatory', assembly: 'observatory', biomeHint: 'mountain', moods: ['austere'], tags: ['science', 'landmark'],
  }),
  concept('aurora', 'aurora', ['aurora', 'northern lights', 'southern lights', 'borealis'], {
    componentId: 'scene/aurora', time: 'night', features: ['hasAurora'],
  }),
  concept('ruins', 'ruins', ['temple ruins', 'ruins', 'ruined', 'crumbling ruins'], {
    componentId: 'scene/ruins', moods: ['ancient'], features: ['hasRuins'],
  }),
  concept('bamboo', 'bamboo', ['bamboo forest', 'bamboo grove', 'bamboo'], {
    objectType: 'bamboo', biome: 'forest',
  }),
  concept('candles', 'candles', ['candles', 'candlelight', 'candle'], {
    objectType: 'candles', features: ['hasFire'],
  }),
  concept('table', 'table', ['wooden table', 'table'], {
    objectType: 'table', biomeHint: 'room',
  }),
  ...TREE_CONCEPTS,
];



function concept(id, label, phrases, opts = {}) {
  return { id, label, phrases, ...opts };
}
