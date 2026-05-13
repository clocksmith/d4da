export function detectTimeOfDay(text) {
  const t = (text || '').toLowerCase();
  if (/\b(midnight|pitch black|witching hour)\b/.test(t)) return 'midnight';
  if (/\b(night|moonlit|moonlight|starry|nocturnal)\b/.test(t)) return 'night';
  if (/\b(dusk|sunset|twilight|evening|golden hour)\b/.test(t)) return 'dusk';
  if (/\b(dawn|sunrise|morning|first light|daybreak)\b/.test(t)) return 'dawn';
  if (/\b(overcast|cloudy|fog|foggy|misty|gloomy|gray sky)\b/.test(t)) return 'overcast';
  if (/\b(tokyo|shibuya|cyberpunk|neon|subway|night market|downtown|metropolis|times square|hong kong|dubai|singapore)\b/.test(t)) return 'night';
  if (/\b(mars|martian|volcanic|lava|magma|red planet)\b/.test(t)) return 'dusk';
  if (/\b(void|white room|white void|white nothingness|empty seamless space|minimal white|gallery space|studio)\b/.test(t)) return 'overcast';
  return 'noon';
}

export function detectBiome(text) {
  const t = (text || '').toLowerCase();
  if (/\b(underwater|coral reef|reef|ocean floor|sunken|submarine|kelp|bioluminescent fish)\b/.test(t)) return 'underwater';
  if (/\b(bedroom|room|nursery|playroom|interior|inside|toy room|white room)\b/.test(t)) return 'room';
  if (/\b(void|white void|white nothingness|empty white|endless white|empty seamless space|minimal white|minimal space|liminal)\b/.test(t)) return 'void';
  if (/\b(floating island|floating islands|flying island|flying islands|sky island|sky islands|airship|hot air balloon|ghibli)\b/.test(t)) return 'sky';
  if (/\b(volcanic|lava|magma|inferno|mars|martian|red planet|hellscape|ashen)\b/.test(t)) return 'volcanic';
  if (/\b(city|urban|cyberpunk|metropolis|skyscraper|downtown|alleyway|rooftops|tokyo|shibuya|crossing|subway|street|eiffel|paris|train station|railway station|terminal|airport|runway|london|berlin|new york|nyc|manhattan|brooklyn|chicago|los angeles|san francisco|seattle|boston|miami|toronto|montreal|vancouver|mexico city|sao paulo|rio|buenos aires|madrid|barcelona|rome|milan|venice|vienna|prague|amsterdam|rotterdam|brussels|copenhagen|stockholm|oslo|helsinki|warsaw|budapest|athens|istanbul|dubai|doha|singapore|hong kong|shanghai|beijing|seoul|osaka|kyoto|mumbai|delhi|bangkok|cairo|lagos|nairobi|cape town|sydney|melbourne)\b/.test(t)) return 'city';
  if (/\b(lunar|moon base|lunar base|moon habitat|lunar habitat)\b/.test(t)) return 'volcanic';
  if (/\b(snow|snowy|arctic|tundra|glacier|ice|icy|frozen|blizzard)\b/.test(t)) return 'snow';
  if (/\b(desert|dune|sand|sahara|wasteland|arid)\b/.test(t)) return 'desert';
  if (/\b(forest|pine|woods|jungle|tropical|taiga|grove|woodland)\b/.test(t)) return 'forest';
  if (/\b(ocean|beach|coast|shore|sea|lagoon|tropical island|seaside)\b/.test(t)) return 'coast';
  if (/\b(mountain|alpine|peak|summit|rocky|cliff|crag|highland)\b/.test(t)) return 'mountain';
  if (/\b(meadow|field|grassland|plains|pasture|prairie|savanna)\b/.test(t)) return 'meadow';
  if (/\b(cave|underground|dungeon|catacomb|grotto|subterranean)\b/.test(t)) return 'cave';
  if (/\b(swamp|marsh|bog|fen|wetland|bayou)\b/.test(t)) return 'swamp';
  return 'forest';
}

// Secondary biome lets "snowy pine forest" carry both snow ground + forest density.
export function detectSecondaryBiome(text, primary) {
  const t = (text || '').toLowerCase();
  const candidates = [];
  if (/\b(snow|snowy|frozen|icy)\b/.test(t)) candidates.push('snow');
  if (/\b(forest|pine|woods|jungle|grove)\b/.test(t)) candidates.push('forest');
  if (/\b(meadow|grassland|prairie)\b/.test(t)) candidates.push('meadow');
  if (/\b(mountain|alpine|peak)\b/.test(t)) candidates.push('mountain');
  if (/\b(desert|sand|dune)\b/.test(t)) candidates.push('desert');
  if (/\b(coast|beach|ocean)\b/.test(t)) candidates.push('coast');
  if (/\b(city|tokyo|street|eiffel|paris|london|berlin|new york|nyc|airport)\b/.test(t)) candidates.push('city');
  if (/\b(room|bedroom|interior|laboratory|lab|experiment room)\b/.test(t)) candidates.push('room');
  for (const c of candidates) if (c !== primary) return c;
  return null;
}

export function detectMood(text) {
  const t = (text || '').toLowerCase();
  const moods = new Set();
  if (/\b(eerie|spooky|haunted|ominous|sinister|creepy|unsettling)\b/.test(t)) moods.add('eerie');
  if (/\b(peaceful|serene|tranquil|calm|quiet|gentle|soft)\b/.test(t)) moods.add('peaceful');
  if (/\b(epic|grand|monumental|vast|sweeping|cinematic|dramatic)\b/.test(t)) moods.add('epic');
  if (/\b(magical|enchanted|mystical|fae|fairy|otherworldly|surreal)\b/.test(t)) moods.add('magical');
  if (/\b(cozy|warm|inviting|homely|comforting|intimate)\b/.test(t)) moods.add('cozy');
  if (/\b(ancient|old|forgotten|ruined|primordial|weathered|crumbling)\b/.test(t)) moods.add('ancient');
  if (/\b(futuristic|sci-fi|sci fi|hi-tech|hightech|alien|otherworld|cyberpunk|cyber|vaporwave|neon)\b/.test(t)) moods.add('futuristic');
  if (/\b(medieval|gothic|fantasy|baroque|cathedral)\b/.test(t)) moods.add('medieval');
  if (/\b(post-apocalyptic|apocalypse|wasteland|ruined|dystopian)\b/.test(t)) moods.add('apocalyptic');
  if (/\b(vibrant|saturated|vivid|colorful|psychedelic)\b/.test(t)) moods.add('vibrant');
  if (/\b(monochrome|noir|grayscale|stark|minimal|austere)\b/.test(t)) moods.add('austere');
  return [...moods];
}

export function detectDensity(text) {
  const t = (text || '').toLowerCase();
  if (/\b(dense|thick|crowded|packed|teeming|swarming|hundreds of|thousands of)\b/.test(t)) return 'dense';
  if (/\b(sparse|few|scattered|barren|lonely|deserted|minimal|minimalist|empty landscape|empty field|empty plain)\b/.test(t)) return 'sparse';
  return 'normal';
}

const COLOR_WORDS = {
  red: [1.0, 0.32, 0.28],
  crimson: [0.95, 0.18, 0.22],
  pink: [1.0, 0.6, 0.78],
  magenta: [1.0, 0.25, 0.85],
  purple: [0.62, 0.32, 0.98],
  lavender: [0.58, 0.46, 0.86],
  violet: [0.6, 0.4, 0.95],
  indigo: [0.32, 0.32, 0.78],
  blue: [0.32, 0.55, 1.0],
  cyan: [0.3, 0.95, 1.0],
  teal: [0.18, 0.72, 0.72],
  green: [0.32, 0.85, 0.4],
  emerald: [0.18, 0.78, 0.38],
  yellow: [1.0, 0.92, 0.32],
  golden: [1.0, 0.78, 0.28],
  gold: [1.0, 0.78, 0.28],
  amber: [1.0, 0.65, 0.18],
  orange: [1.0, 0.55, 0.2],
  white: [0.95, 0.95, 0.98],
  silver: [0.78, 0.82, 0.88],
  black: [0.05, 0.05, 0.07],
  bronze: [0.72, 0.45, 0.22],
  brass: [0.78, 0.55, 0.22],
  copper: [0.78, 0.42, 0.2],
};

export function detectColor(text) {
  const t = (text || '').toLowerCase();
  for (const [word, color] of Object.entries(COLOR_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(t)) return { word, color };
  }
  return null;
}

export const TIME_PROPS = {
  midnight: { sky: { top: [0.02, 0.03, 0.07], bottom: [0.06, 0.05, 0.12] }, ambient: [0.04, 0.05, 0.1], light: { direction: [-0.3, -0.6, -0.4], color: [0.5, 0.55, 0.85], intensity: 0.45 }, fog: { color: [0.05, 0.06, 0.12], density: 0.012 }, celestial: 'moon' },
  night:    { sky: { top: [0.04, 0.06, 0.14], bottom: [0.1, 0.12, 0.22] }, ambient: [0.07, 0.09, 0.14], light: { direction: [-0.2, -0.7, -0.4], color: [0.65, 0.72, 0.95], intensity: 0.6 }, fog: { color: [0.1, 0.12, 0.2], density: 0.01 }, celestial: 'moon' },
  dusk:     { sky: { top: [0.18, 0.16, 0.32], bottom: [0.92, 0.45, 0.32] }, ambient: [0.18, 0.16, 0.22], light: { direction: [-0.7, -0.4, -0.3], color: [1, 0.55, 0.32], intensity: 1.05 }, fog: { color: [0.65, 0.4, 0.3], density: 0.008 }, celestial: 'sun' },
  dawn:     { sky: { top: [0.4, 0.55, 0.85], bottom: [0.98, 0.78, 0.55] }, ambient: [0.18, 0.2, 0.26], light: { direction: [0.6, -0.3, 0.3], color: [1, 0.85, 0.6], intensity: 1.1 }, fog: { color: [0.85, 0.78, 0.66], density: 0.006 }, celestial: 'sun' },
  noon:     { sky: { top: [0.36, 0.6, 0.95], bottom: [0.85, 0.92, 1] }, ambient: [0.28, 0.3, 0.35], light: { direction: [-0.3, -1, -0.2], color: [1, 0.98, 0.92], intensity: 1.4 }, fog: { color: [0.78, 0.85, 0.95], density: 0.003 }, celestial: 'none' },
  overcast: { sky: { top: [0.52, 0.55, 0.6], bottom: [0.7, 0.72, 0.75] }, ambient: [0.32, 0.33, 0.36], light: { direction: [-0.2, -1, -0.2], color: [0.9, 0.92, 0.95], intensity: 0.75 }, fog: { color: [0.7, 0.72, 0.75], density: 0.025 }, celestial: 'none' },
};

export const BIOME_PROPS = {
  snow:     { groundMaterial: { id: 'ground_snow', baseColor: [0.92, 0.95, 1], roughness: 0.65, texture: 'snow', uvScale: [12, 12], triplanar: true, triplanarScale: 0.08 }, height: { kind: 'hills', amp: 4, scale: 0.05 }, treeShape: 'cone', treeRange: [1.5, 3.5], treeMat: { id: 'pine_needles', baseColor: [0.18, 0.32, 0.22], roughness: 0.9, texture: 'leaves', uvScale: [4, 4] }, treeCount: 220 },
  desert:   { groundMaterial: { id: 'ground_sand', baseColor: [0.94, 0.82, 0.55], roughness: 0.78, texture: 'sand', uvScale: [10, 10], triplanar: true, triplanarScale: 0.08 }, height: { kind: 'sines', amp: 3, fx: 0.04, fz: 0.04 }, treeShape: 'cylinder', treeRange: [1.5, 2.5], treeMat: { id: 'palm_bark', baseColor: [0.55, 0.36, 0.18], roughness: 0.9, texture: 'bark', uvScale: [2, 4] }, treeCount: 30 },
  forest:   { groundMaterial: { id: 'ground_grass', baseColor: [0.32, 0.45, 0.26], roughness: 0.88, texture: 'grass', uvScale: [16, 16], triplanar: true, triplanarScale: 0.09 }, height: { kind: 'hills', amp: 5, scale: 0.05 }, treeShape: 'cone', treeRange: [2, 4.5], treeMat: { id: 'pine_needles', baseColor: [0.22, 0.42, 0.22], roughness: 0.88, texture: 'leaves', uvScale: [4, 4] }, treeCount: 600 },
  coast:    { groundMaterial: { id: 'ground_sand', baseColor: [0.86, 0.8, 0.62], roughness: 0.78, texture: 'sand', uvScale: [12, 12], triplanar: true, triplanarScale: 0.085 }, height: { kind: 'sines', amp: 1.2, fx: 0.05, fz: 0.05 }, treeShape: 'cylinder', treeRange: [3, 5], treeMat: { id: 'palm_bark', baseColor: [0.5, 0.36, 0.2], roughness: 0.88, texture: 'bark', uvScale: [2, 4] }, treeCount: 40, includeLake: true },
  mountain: { groundMaterial: { id: 'ground_rock', baseColor: [0.5, 0.5, 0.55], roughness: 0.95, texture: 'rock', uvScale: [10, 10], triplanar: true, triplanarScale: 0.075 }, height: { kind: 'ridge', amp: 16, width: 18 }, treeShape: 'cone', treeRange: [1.5, 3], treeMat: { id: 'alpine_needles', baseColor: [0.2, 0.35, 0.22], roughness: 0.9, texture: 'leaves', uvScale: [3, 3] }, treeCount: 150 },
  volcanic: { groundMaterial: { id: 'ground_volcanic', baseColor: [0.32, 0.16, 0.14], roughness: 0.95, texture: 'rock', uvScale: [8, 8], triplanar: true, triplanarScale: 0.075 }, height: { kind: 'hills', amp: 8, scale: 0.06 }, treeShape: 'cone', treeRange: [1, 2], treeMat: { id: 'charred_wood', baseColor: [0.22, 0.14, 0.1], roughness: 0.95, texture: 'bark', uvScale: [2, 4] }, treeCount: 80, includeFire: true },
  city:     { groundMaterial: { id: 'ground_concrete', baseColor: [0.18, 0.18, 0.2], roughness: 0.7, texture: 'concrete', uvScale: [12, 12], triplanar: true, triplanarScale: 0.08 }, height: { kind: 'flat' }, treeShape: 'box', treeRange: [4, 14], treeMat: { id: 'tower_metal', baseColor: [0.32, 0.34, 0.4], roughness: 0.5, texture: 'metal', uvScale: [4, 6] }, treeCount: 120, includeCityLights: true },
  meadow:   { groundMaterial: { id: 'ground_grass', baseColor: [0.4, 0.55, 0.28], roughness: 0.88, texture: 'grass', uvScale: [20, 20], triplanar: true, triplanarScale: 0.1 }, height: { kind: 'hills', amp: 1.5, scale: 0.04 }, treeShape: 'sphere', treeRange: [0.2, 0.4], treeMat: { id: 'flower', baseColor: [0.95, 0.85, 0.4], roughness: 0.7 }, treeCount: 400 },
  cave:     { groundMaterial: { id: 'ground_rock', baseColor: [0.18, 0.18, 0.2], roughness: 0.95, texture: 'rock', uvScale: [8, 8], triplanar: true, triplanarScale: 0.075 }, height: { kind: 'flat' }, treeShape: 'cone', treeRange: [3, 7], treeMat: { id: 'stalagmite', baseColor: [0.18, 0.16, 0.16], roughness: 0.95, texture: 'rock', uvScale: [3, 5] }, treeCount: 30 },
  swamp:    { groundMaterial: { id: 'ground_swamp', baseColor: [0.22, 0.28, 0.18], roughness: 0.95, texture: 'grass', uvScale: [10, 10], triplanar: true, triplanarScale: 0.08 }, height: { kind: 'hills', amp: 0.8, scale: 0.05 }, treeShape: 'cylinder', treeRange: [2, 4], treeMat: { id: 'swamp_bark', baseColor: [0.18, 0.16, 0.14], roughness: 0.95, texture: 'bark', uvScale: [2, 5] }, treeCount: 220, includeLake: true, includeFog: true },
  underwater: { groundMaterial: { id: 'ground_seafloor', baseColor: [0.18, 0.34, 0.34], roughness: 0.92, texture: 'sand', uvScale: [14, 14], triplanar: true, triplanarScale: 0.08 }, height: { kind: 'sines', amp: 1.6, fx: 0.045, fz: 0.06 }, treeShape: 'sphere', treeRange: [0.4, 1.2], treeMat: { id: 'kelp_green', baseColor: [0.08, 0.38, 0.25], roughness: 0.8, texture: 'leaves', uvScale: [2, 6] }, treeCount: 0, includeFog: true },
  room:     { groundMaterial: { id: 'ground_wood_floor', baseColor: [0.55, 0.36, 0.22], roughness: 0.82, texture: 'bark', uvScale: [10, 3], triplanar: true, triplanarScale: 0.08 }, height: { kind: 'flat' }, treeShape: 'box', treeRange: [1, 1], treeMat: { id: 'room_wall', baseColor: [0.82, 0.78, 0.72], roughness: 0.9, texture: 'concrete', uvScale: [8, 5] }, treeCount: 0 },
  void:     { groundMaterial: { id: 'ground_void_white', baseColor: [0.96, 0.96, 0.94], roughness: 0.72, texture: 'concrete', uvScale: [20, 20], triplanar: true, triplanarScale: 0.08 }, height: { kind: 'flat' }, treeShape: 'box', treeRange: [1, 1], treeMat: { id: 'void_white', baseColor: [0.96, 0.96, 0.94], roughness: 0.72 }, treeCount: 0 },
  sky:      { groundMaterial: { id: 'ground_clouds', baseColor: [0.72, 0.78, 0.86], roughness: 0.65, texture: 'snow', uvScale: [18, 18], triplanar: true, triplanarScale: 0.06 }, height: { kind: 'flat' }, treeShape: 'sphere', treeRange: [0.5, 1.0], treeMat: { id: 'sky_island_grass', baseColor: [0.34, 0.5, 0.28], roughness: 0.84, texture: 'grass', uvScale: [8, 8] }, treeCount: 0 },
};

export function detectFeatures(text) {
  const t = (text || '').toLowerCase();
  const f = {
    hasEiffelTower: /\b(eiffel|paris tower)\b/.test(t),
    hasCrossing: /\b(shibuya|scramble crossing|crosswalk|zebra crossing|street crossing|intersection)\b/.test(t),
    hasMars: /\b(mars|martian|red planet)\b/.test(t),
    hasTwoMoons: /\b(two moons|dual moons|twin moons|2 moons)\b/.test(t),
    hasFlyingIslands: /\b(floating island|floating islands|flying island|flying islands|sky island|sky islands|ghibli)\b/.test(t),
    hasBedroom: /\b(bedroom|nursery|playroom|child's room|kids room|toy room|toys)\b/.test(t),
    hasUnderwater: /\b(underwater|ocean floor|submerged|sunken)\b/.test(t),
    hasCoral: /\b(coral|reef|anemone|kelp)\b/.test(t),
    hasFish: /\b(fish|bioluminescent fish|jellyfish|manta|shark)\b/.test(t),
    hasSubmarine: /\b(submarine|submersible|rusted submarine|sunken submarine)\b/.test(t),
    hasVoid: /\b(void|white void|endless white|empty white|liminal)\b/.test(t),
    hasDoor: /\b(door|doors|doorway|doorways|red door|red doors)\b/.test(t),
    hasVillage: /\b(village|town|hamlet|houses|rooftops)\b/.test(t),
    hasSubway: /\b(subway|metro tunnel|train tunnel|underground station|platform|train station|railway station|rail platform)\b/.test(t),
    hasClockTower: /\b(clock tower|clocktower|bell tower)\b/.test(t),
    hasCabin: /\b(cabin|house|hut|cottage|tent|shed|lodge|farmhouse)\b/.test(t),
    hasLake: /\b(lake|pond|water|river|ocean|beach|coast|sea|lagoon|shore|stream|creek|reservoir)\b/.test(t),
    hasMoon: /\b(moon|moonlit|moonlight)\b/.test(t),
    hasSunBody: /\b(sun)\b/.test(t) && !/\bsunny\b/.test(t) && !/\bsunset\b/.test(t) && !/\bsunrise\b/.test(t),
    hasFire: /\b(fire|flame|campfire|bonfire|torch|lava|magma|ember)\b/.test(t),
    hasFireflies: /\b(firefly|fireflies|spark|glowing|magical|fae|will-o-wisp|wisp)\b/.test(t),
    hasTowers: /\b(tower|towers|skyscraper|skyscrapers|spire|spires|monolith|monoliths|obelisk|obelisks|watchtower|watchtowers)\b/.test(t),
    hasArch: /\b(arch|gateway|portal|doorway|threshold)\b/.test(t),
    hasRing: /\b(ring|circle|stone circle|henge|standing stones)\b/.test(t),
    hasMountains: /\b(mountain|alpine|peak|cliff|crag|range)\b/.test(t),
    hasFog: /\b(fog|mist|haze|smog)\b/.test(t),
    hasNeon: /\b(neon|cyber|cyberpunk|vaporwave|holographic)\b/.test(t),
    hasRain: /\b(rain|rainy|stormy|wet|drizzle|downpour|thunderstorm)\b/.test(t),
    hasSnowfall: /\b(snowfall|snowing|snowflakes|blizzard|flurry|flurries)\b/.test(t),
    hasTemple: /\b(temple|shrine|pagoda|monastery|cathedral|chapel|sanctuary)\b/.test(t),
    hasLighthouse: /\b(lighthouse|beacon)\b/.test(t),
    hasWindmill: /\b(windmill|wind mill|turbine|turbines)\b/.test(t),
    hasRuins: /\b(ruin|ruins|crumbling|decayed|abandoned|derelict|broken|crashed|wrecked)\b/.test(t),
    hasStatue: /\b(statue|sculpture|monument|effigy|bust)\b/.test(t),
    hasBridge: /\b(bridge|aqueduct|viaduct|footbridge)\b/.test(t),
    hasFountain: /\b(fountain|well|cistern)\b/.test(t),
    hasDock: /\b(dock|pier|jetty|wharf|harbor|harbour|marina)\b/.test(t),
    hasBoat: /\b(boat|rowboat|canoe|skiff|raft|ship|sailboat)\b/.test(t),
    hasDeadTrees: /\b(dead tree|dead trees|leafless|barren tree|skeletal tree)\b/.test(t),
    hasCherryBlossom: /\b(cherry blossom|cherry blossoms|sakura|cherry tree|cherry trees)\b/.test(t),
    hasMushrooms: /\b(mushroom|mushrooms|fungi|toadstool|toadstools)\b/.test(t),
    hasWaterfall: /\b(waterfall|waterfalls|cascade|cascades)\b/.test(t),
    hasAurora: /\b(aurora|northern lights|southern lights|borealis)\b/.test(t),
    hasLightning: /\b(lightning|thunderbolt|storm flash)\b/.test(t),
    hasCrystals: /\b(crystal|crystals|gem|gems|geode|geodes|quartz)\b/.test(t),
    hasGodRays: /\b(god ray|god rays|sun ray|sun rays|shafts of light|rays of light|light beams)\b/.test(t),
    hasStars: /\b(star|stars|starry|starlit|cosmic|galaxy|nebula|milky way)\b/.test(t),
    hasLanterns: /\b(lantern|lanterns|paper lantern|hanging lights|string lights|fairy lights)\b/.test(t),
    hasGraves: /\b(grave|graves|graveyard|cemetery|tombstone|tomb|crypt|sarcophagus)\b/.test(t),
    hasSnowman: /\b(snowman|snowmen)\b/.test(t),
    hasCampfire: /\b(campfire|bonfire|firepit)\b/.test(t),
    hasFlag: /\b(flag|banner|pennant)\b/.test(t),
    hasRoad: /\b(road|path|trail|footpath|walkway|cobblestone|runway|rail|railway|tracks|train station|terminal|airport|street|avenue|boulevard|bridge)\b/.test(t),
  };
  if (f.hasTwoMoons) f.hasMoon = true;
  if (f.hasMars) f.hasFire = f.hasFire || /\b(lava|magma|volcanic|red planet)\b/.test(t);
  if (f.hasEiffelTower && !/\b(towers|skyscraper|skyscrapers|monolith|monoliths|obelisk|obelisks|spire|spires|watchtower|watchtowers)\b/.test(t)) {
    f.hasTowers = false;
  }
  if (f.hasClockTower && !/\b(towers|skyscraper|skyscrapers|monolith|monoliths|obelisk|obelisks|spire|spires|watchtower|watchtowers)\b/.test(t)) {
    f.hasTowers = false;
  }
  if (f.hasCrossing) f.hasRoad = true;
  if (f.hasSubway) f.hasNeon = true;
  if (f.hasUnderwater || f.hasCoral || f.hasFish || f.hasSubmarine) f.hasLake = false;
  if (f.hasBedroom) f.hasCabin = false;
  if (f.hasVoid) f.hasLake = false;
  return f;
}

export function detectCameraIntent(text) {
  const t = (text || '').toLowerCase();
  if (/\b(ant view|ant's view|worm's eye|low angle|ground level)\b/.test(t)) return 'low';
  if (/\b(looking down|top down|overhead|bird's eye|birdseye|aerial|hot air balloon|from above)\b/.test(t)) return 'overhead';
  if (/\b(first person|fpv|point of view|pov|inside|walkthrough)\b/.test(t)) return 'firstPerson';
  if (/\b(close up|close-up|macro|near view)\b/.test(t)) return 'close';
  if (/\b(wide|panorama|panoramic|establishing|sweeping)\b/.test(t)) return 'wide';
  return 'hero';
}

export function densityScale(density, baseCount) {
  if (density === 'dense') return Math.round(baseCount * 1.6);
  if (density === 'sparse') return Math.max(2, Math.round(baseCount * 0.3));
  return baseCount;
}

export const MOOD_RENDER = {
  eerie:        { exposure: 0.85, vignette: 0.45, filmGrain: 0.05, chromaticAberration: 0.0035, bloomIntensity: 0.32, fogBoost: 1.6 },
  peaceful:     { exposure: 1.05, vignette: 0.18, filmGrain: 0.015, chromaticAberration: 0.0008, bloomIntensity: 0.28, fogBoost: 0.8 },
  epic:         { exposure: 1.1,  vignette: 0.36, filmGrain: 0.02,  chromaticAberration: 0.002,  bloomIntensity: 0.5,  fogBoost: 1.2 },
  magical:      { exposure: 1.05, vignette: 0.25, filmGrain: 0.018, chromaticAberration: 0.003,  bloomIntensity: 0.55, fogBoost: 1.0 },
  cozy:         { exposure: 1.05, vignette: 0.32, filmGrain: 0.022, chromaticAberration: 0.001,  bloomIntensity: 0.4,  fogBoost: 0.9 },
  ancient:      { exposure: 0.95, vignette: 0.35, filmGrain: 0.04,  chromaticAberration: 0.0015, bloomIntensity: 0.3,  fogBoost: 1.5 },
  futuristic:   { exposure: 1.15, vignette: 0.2,  filmGrain: 0.005, chromaticAberration: 0.005,  bloomIntensity: 0.55, fogBoost: 0.7 },
  medieval:     { exposure: 0.95, vignette: 0.32, filmGrain: 0.03,  chromaticAberration: 0.001,  bloomIntensity: 0.32, fogBoost: 1.3 },
  apocalyptic:  { exposure: 0.85, vignette: 0.5,  filmGrain: 0.06,  chromaticAberration: 0.004,  bloomIntensity: 0.4,  fogBoost: 1.8 },
  vibrant:      { exposure: 1.2,  vignette: 0.12, filmGrain: 0.008, chromaticAberration: 0.003,  bloomIntensity: 0.5,  fogBoost: 0.7 },
  austere:      { exposure: 0.95, vignette: 0.4,  filmGrain: 0.05,  chromaticAberration: 0.0005, bloomIntensity: 0.2,  fogBoost: 1.0 },
};

export function applyMoodToRender(spec, moods) {
  if (!moods?.length) return;
  spec.render = spec.render || {};
  let exposure = spec.render.exposure ?? 1;
  for (const mood of moods) {
    const m = MOOD_RENDER[mood];
    if (!m) continue;
    exposure *= m.exposure ?? 1;
    spec.render.vignette = Math.max(spec.render.vignette ?? 0, m.vignette ?? 0);
    spec.render.filmGrain = Math.max(spec.render.filmGrain ?? 0, m.filmGrain ?? 0);
    spec.render.chromaticAberration = Math.max(spec.render.chromaticAberration ?? 0, m.chromaticAberration ?? 0);
    spec.render.bloomIntensity = Math.max(spec.render.bloomIntensity ?? 0, m.bloomIntensity ?? 0);
    if (spec.fog && m.fogBoost) spec.fog.density = (spec.fog.density ?? 0) * m.fogBoost;
  }
  spec.render.exposure = Math.min(Math.max(exposure, 0.4), 2.0);
  applyMoodToMaterials(spec, moods);
}

export function applyColorToScene(spec, colorHit) {
  if (!colorHit || !spec) return;
  const c = colorHit.color;
  if (spec.sky) {
    spec.sky.bottom = mixColor(spec.sky.bottom || [0.8, 0.8, 0.8], c, 0.55);
    spec.sky.top = mixColor(spec.sky.top || [0.4, 0.5, 0.7], c, 0.32);
  }
  if (spec.light) {
    spec.light.color = mixColor(spec.light.color || [1, 1, 1], c, 0.45);
  }
  if (spec.fog) {
    spec.fog.color = mixColor(spec.fog.color || [0.7, 0.75, 0.82], c, 0.4);
  }
  if (spec.materials) {
    for (const [id, m] of Object.entries(spec.materials)) {
      if (!m?.baseColor || m.emissiveStrength > 2) continue;
      const amount = /ground|rock|stone|sand|snow|volcanic|water|wall|void/.test(id) ? 0.24 : 0.12;
      m.baseColor = mixColor(m.baseColor, c, amount);
    }
  }
}

function mixColor(a, b, t) {
  return [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, a[2] * (1 - t) + b[2] * t];
}

function applyMoodToMaterials(spec, moods) {
  if (!spec.materials) return;
  const hasAustere = moods.includes('austere');
  const hasCozy = moods.includes('cozy');
  const hasEerie = moods.includes('eerie');
  const hasVibrant = moods.includes('vibrant') || moods.includes('magical');
  for (const m of Object.values(spec.materials)) {
    if (!m?.baseColor || m.emissiveStrength > 2) continue;
    if (hasAustere) {
      const grey = (m.baseColor[0] + m.baseColor[1] + m.baseColor[2]) / 3;
      m.baseColor = mixColor(m.baseColor, [grey, grey, grey], 0.65);
      m.roughness = Math.min(1, (m.roughness ?? 0.7) + 0.1);
    }
    if (hasCozy) m.baseColor = mixColor(m.baseColor, [1, 0.68, 0.4], 0.18);
    if (hasEerie) m.baseColor = mixColor(m.baseColor, [0.28, 0.35, 0.46], 0.22);
    if (hasVibrant) {
      const max = Math.max(...m.baseColor, 0.001);
      m.baseColor = m.baseColor.map((v) => Math.min(1, v + (max - v) * 0.2));
    }
  }
}
