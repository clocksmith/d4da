export class Runtime {
  async runIntent(_packet, _ctx) {
    throw new Error('Runtime.runIntent not implemented');
  }
}

export class HeuristicRuntime extends Runtime {
  async runIntent(packet, ctx) {
    const onStatus = ctx?.onStatus || (() => {});
    const isAborted = ctx?.isAborted || (() => false);

    const enriched = enrichPacket(packet);
    if (!enriched) return { error: 'empty intent.' };

    onStatus('encoding intent…', 'info');
    await sleep(40);
    if (isAborted()) return { aborted: true };

    onStatus('selecting priors…', 'info');
    await sleep(60);
    if (isAborted()) return { aborted: true };

    onStatus('composing scene…', 'info');
    await sleep(80);
    if (isAborted()) return { aborted: true };

    const spec = textToSpec(enriched, packet.seed || 1);
    return { spec, summary: `composed (${spec.style || 'scene'}; ${spec.meshes.length} meshes, ${spec.scatters.length} scatters)` };
  }
}

function enrichPacket(packet) {
  const parts = [];
  if (packet.text) parts.push(packet.text);
  for (const att of packet.attachments || []) {
    if (!att) continue;
    if (att.type === 'text' && att.value) parts.push(att.value.slice(0, 2000));
    else if (att.type === 'image') parts.push(`[reference image: ${(att.name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.]+/g, ' ').toLowerCase()}]`);
    else if (att.type === 'audio') parts.push(`[audio reference: ${(att.name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.]+/g, ' ').toLowerCase()}]`);
  }
  return parts.join('\n').trim();
}

const TIME = {
  midnight: { keys: ['midnight', 'pitch black'], sky: { top: [0.02, 0.03, 0.07], bottom: [0.06, 0.05, 0.12] }, ambient: [0.04, 0.05, 0.1], light: { direction: [-0.3, -0.6, -0.4], color: [0.5, 0.55, 0.85], intensity: 0.45 }, fog: { color: [0.05, 0.06, 0.12], density: 0.012 }, label: 'midnight' },
  night: { keys: ['night', 'starry', 'moonlit', 'moonlight'], sky: { top: [0.04, 0.06, 0.14], bottom: [0.1, 0.12, 0.22] }, ambient: [0.07, 0.09, 0.14], light: { direction: [-0.2, -0.7, -0.4], color: [0.65, 0.72, 0.95], intensity: 0.6 }, fog: { color: [0.1, 0.12, 0.2], density: 0.01 }, label: 'night' },
  dusk: { keys: ['dusk', 'sunset', 'twilight', 'evening'], sky: { top: [0.18, 0.16, 0.32], bottom: [0.92, 0.45, 0.32] }, ambient: [0.18, 0.16, 0.22], light: { direction: [-0.7, -0.4, -0.3], color: [1, 0.55, 0.32], intensity: 1.05 }, fog: { color: [0.65, 0.4, 0.3], density: 0.008 }, label: 'dusk' },
  dawn: { keys: ['dawn', 'sunrise', 'morning'], sky: { top: [0.4, 0.55, 0.85], bottom: [0.98, 0.78, 0.55] }, ambient: [0.18, 0.2, 0.26], light: { direction: [0.6, -0.3, 0.3], color: [1, 0.85, 0.6], intensity: 1.1 }, fog: { color: [0.85, 0.78, 0.66], density: 0.006 }, label: 'dawn' },
  noon: { keys: ['noon', 'midday', 'bright', 'sunny'], sky: { top: [0.36, 0.6, 0.95], bottom: [0.85, 0.92, 1] }, ambient: [0.28, 0.3, 0.35], light: { direction: [-0.3, -1, -0.2], color: [1, 0.98, 0.92], intensity: 1.4 }, fog: { color: [0.78, 0.85, 0.95], density: 0.003 }, label: 'noon' },
  overcast: { keys: ['overcast', 'cloudy', 'foggy', 'misty', 'fog'], sky: { top: [0.52, 0.55, 0.6], bottom: [0.7, 0.72, 0.75] }, ambient: [0.32, 0.33, 0.36], light: { direction: [-0.2, -1, -0.2], color: [0.9, 0.92, 0.95], intensity: 0.75 }, fog: { color: [0.7, 0.72, 0.75], density: 0.025 }, label: 'overcast' },
};

const BIOMES = {
  snow: {
    keys: ['snow', 'snowy', 'arctic', 'tundra', 'glacier', 'ice'],
    label: 'snowy',
    materials: {
      ground: { id: 'ground_snow', baseColor: [0.92, 0.95, 1], roughness: 0.65, texture: 'snow', uvScale: [12, 12] },
      tree: { id: 'pine_bark', baseColor: [0.28, 0.16, 0.08], roughness: 0.92, texture: 'bark', uvScale: [3, 3] },
      foliage: { id: 'pine_needles', baseColor: [0.18, 0.32, 0.22], roughness: 0.9, texture: 'leaves', uvScale: [4, 4] },
    },
    ground: { height: { kind: 'hills', amp: 4, scale: 0.05 } },
    tree: { shape: 'cone', count: 220, treeRange: [1.5, 3.5], material: 'pine_needles' },
  },
  desert: {
    keys: ['desert', 'dune', 'sand', 'sahara'],
    label: 'desert',
    materials: {
      ground: { id: 'ground_sand', baseColor: [0.94, 0.82, 0.55], roughness: 0.78, texture: 'sand', uvScale: [10, 10] },
      tree: { id: 'palm_bark', baseColor: [0.55, 0.36, 0.18], roughness: 0.9, texture: 'bark', uvScale: [2, 4] },
    },
    ground: { height: { kind: 'sines', amp: 3, fx: 0.04, fz: 0.04 } },
    tree: { shape: 'cylinder', count: 30, treeRange: [1.5, 2.5], material: 'palm_bark' },
  },
  forest: {
    keys: ['forest', 'pine', 'woods', 'jungle', 'tropical', 'taiga'],
    label: 'forest',
    materials: {
      ground: { id: 'ground_grass', baseColor: [0.32, 0.45, 0.26], roughness: 0.88, texture: 'grass', uvScale: [16, 16] },
      tree: { id: 'pine_bark', baseColor: [0.28, 0.18, 0.1], roughness: 0.92, texture: 'bark', uvScale: [3, 5] },
      foliage: { id: 'pine_needles', baseColor: [0.22, 0.42, 0.22], roughness: 0.88, texture: 'leaves', uvScale: [4, 4] },
    },
    ground: { height: { kind: 'hills', amp: 5, scale: 0.05 } },
    tree: { shape: 'cone', count: 600, treeRange: [2, 4.5], material: 'pine_needles' },
  },
  coast: {
    keys: ['ocean', 'beach', 'coast', 'shore', 'sea', 'lagoon'],
    label: 'coast',
    materials: {
      ground: { id: 'ground_sand', baseColor: [0.86, 0.8, 0.62], roughness: 0.78, texture: 'sand', uvScale: [12, 12] },
      water: { id: 'ocean_water', baseColor: [0.18, 0.32, 0.42], roughness: 0.4, texture: 'water', uvScale: [8, 8], emissiveStrength: 0.3, fogStrength: 0.7 },
      tree: { id: 'palm_bark', baseColor: [0.5, 0.36, 0.2], roughness: 0.88, texture: 'bark', uvScale: [2, 4] },
    },
    ground: { height: { kind: 'sines', amp: 1.2, fx: 0.05, fz: 0.05 } },
    tree: { shape: 'cylinder', count: 40, treeRange: [3, 5], material: 'palm_bark' },
    accent: 'lake',
  },
  mountain: {
    keys: ['mountain', 'alpine', 'peak', 'summit', 'rocky'],
    label: 'mountain',
    materials: {
      ground: { id: 'ground_rock', baseColor: [0.5, 0.5, 0.55], roughness: 0.95, texture: 'rock', uvScale: [10, 10] },
      tree: { id: 'pine_bark', baseColor: [0.22, 0.14, 0.08], roughness: 0.92, texture: 'bark', uvScale: [3, 5] },
      foliage: { id: 'alpine_needles', baseColor: [0.2, 0.35, 0.22], roughness: 0.9, texture: 'leaves', uvScale: [3, 3] },
    },
    ground: { height: { kind: 'ridge', amp: 16, width: 18 } },
    tree: { shape: 'cone', count: 150, treeRange: [1.5, 3], material: 'alpine_needles' },
  },
  volcanic: {
    keys: ['volcanic', 'lava', 'magma', 'inferno', 'mars'],
    label: 'volcanic',
    materials: {
      ground: { id: 'ground_volcanic', baseColor: [0.32, 0.16, 0.14], roughness: 0.95, texture: 'rock', uvScale: [8, 8] },
      tree: { id: 'charred_wood', baseColor: [0.22, 0.14, 0.1], roughness: 0.95, texture: 'bark', uvScale: [2, 4] },
      lava: { id: 'lava', baseColor: [1, 0.45, 0.18], emissiveStrength: 3, texture: 'water', uvScale: [4, 4], fogStrength: 0.3 },
    },
    ground: { height: { kind: 'hills', amp: 8, scale: 0.06 } },
    tree: { shape: 'cone', count: 80, treeRange: [1, 2], material: 'charred_wood' },
    accent: 'fire',
  },
  city: {
    keys: ['city', 'urban', 'cyberpunk', 'metropolis', 'skyscraper', 'downtown'],
    label: 'city',
    materials: {
      ground: { id: 'ground_concrete', baseColor: [0.18, 0.18, 0.2], roughness: 0.7, texture: 'concrete', uvScale: [12, 12] },
      tower: { id: 'tower_metal', baseColor: [0.32, 0.34, 0.4], roughness: 0.5, texture: 'metal', uvScale: [4, 6] },
      neon: { id: 'neon_panel', baseColor: [0.3, 0.85, 1], emissiveStrength: 2.4, texture: 'neon', uvScale: [2, 2], fogStrength: 0.4 },
      window: { id: 'window_warm', baseColor: [1, 0.85, 0.5], emissiveStrength: 2.4, fogStrength: 0.4 },
    },
    ground: { height: { kind: 'flat' } },
    tree: { shape: 'box', count: 120, treeRange: [4, 14], material: 'tower_metal' },
    accent: 'citylights',
  },
  meadow: {
    keys: ['meadow', 'field', 'grassland', 'plains', 'pasture'],
    label: 'meadow',
    materials: {
      ground: { id: 'ground_grass', baseColor: [0.4, 0.55, 0.28], roughness: 0.88, texture: 'grass', uvScale: [20, 20] },
      flower: { id: 'flower', baseColor: [0.95, 0.85, 0.4], roughness: 0.7 },
    },
    ground: { height: { kind: 'hills', amp: 1.5, scale: 0.04 } },
    tree: { shape: 'sphere', count: 400, treeRange: [0.2, 0.4], material: 'flower' },
  },
  cave: {
    keys: ['cave', 'underground', 'dungeon'],
    label: 'cave',
    materials: {
      ground: { id: 'ground_rock', baseColor: [0.18, 0.18, 0.2], roughness: 0.95, texture: 'rock', uvScale: [8, 8] },
      stalagmite: { id: 'stalagmite', baseColor: [0.18, 0.16, 0.16], roughness: 0.95, texture: 'rock', uvScale: [3, 5] },
    },
    ground: { height: { kind: 'flat' } },
    tree: { shape: 'cone', count: 30, treeRange: [3, 7], material: 'stalagmite' },
  },
};

const ACCENT_FIRE = { id: 'fire', baseColor: [1, 0.55, 0.2], emissiveStrength: 3.5, fogStrength: 0.3 };
const ACCENT_FIREFLY = { id: 'firefly', baseColor: [1, 0.92, 0.55], emissiveStrength: 3, fogStrength: 0.2 };
const ACCENT_WATER = { id: 'lake_water', baseColor: [0.16, 0.3, 0.42], roughness: 0.3, texture: 'water', uvScale: [6, 6], emissiveStrength: 0.3, fogStrength: 0.7 };
const ACCENT_WINDOW = { id: 'window_warm', baseColor: [1, 0.85, 0.5], emissiveStrength: 2.4, fogStrength: 0.4 };
const ACCENT_MOON = { id: 'moon_disc', baseColor: [0.92, 0.94, 1], emissiveStrength: 1.6, fogStrength: 0 };
const ACCENT_SUN = { id: 'sun_disc', baseColor: [1, 0.85, 0.55], emissiveStrength: 2.5, fogStrength: 0 };
const WOOD_MATERIAL = { id: 'cabin_wood', baseColor: [0.45, 0.28, 0.18], roughness: 0.88, texture: 'bark', uvScale: [2, 2] };
const NEON_GREEN = { id: 'neon_green', baseColor: [0.3, 1, 0.55], emissiveStrength: 2.6, texture: 'neon', uvScale: [2, 2], fogStrength: 0.4 };
const NEON_PINK = { id: 'neon_pink', baseColor: [1, 0.4, 0.85], emissiveStrength: 2.6, texture: 'neon', uvScale: [2, 2], fogStrength: 0.4 };

function pickTime(text) {
  const t = text.toLowerCase();
  for (const [k, v] of Object.entries(TIME)) if (v.keys.some((kk) => t.includes(kk))) return v;
  return TIME.dawn;
}

function pickBiome(text) {
  const t = text.toLowerCase();
  for (const [k, v] of Object.entries(BIOMES)) if (v.keys.some((kk) => t.includes(kk))) return v;
  return BIOMES.forest;
}

function detectFeatures(text) {
  const t = text.toLowerCase();
  return {
    hasCabin: /\b(cabin|house|hut|cottage|tent|shed|lodge)\b/.test(t),
    hasLake: /\b(lake|pond|water|river)\b/.test(t),
    hasMoon: /\b(moon|moonlit)\b/.test(t),
    hasSun: /\b(sun)\b/.test(t) && !/\bsunny\b/.test(t) && !/\bsunset\b/.test(t) && !/\bsunrise\b/.test(t),
    hasFire: /\b(fire|flame|campfire|bonfire|torch|lava|magma)\b/.test(t),
    hasFireflies: /\b(firefly|fireflies|spark|glowing|magical)\b/.test(t),
    hasTowers: /\b(tower|skyscraper|spire|monolith|obelisk)\b/.test(t),
    hasArch: /\b(arch|gateway|portal)\b/.test(t),
    hasRing: /\b(ring|circle|stone circle|henge)\b/.test(t),
    hasMountains: /\b(mountain|alpine|peak)\b/.test(t),
    hasFog: /\b(fog|mist|haze)\b/.test(t),
    hasNeon: /\b(neon|cyber|cyberpunk)\b/.test(t),
    hasRain: /\b(rain|rainy|stormy|wet)\b/.test(t),
  };
}

function mulberry32(seed) {
  let t = (seed >>> 0) || 1;
  return () => {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), 1 | x);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function fireScatter(rng) {
  return {
    shape: 'sphere',
    materialId: 'fire',
    scaleRange: [0.4, 0.8],
    layout: { kind: 'cluster', count: 12, radius: 5, y: 0.4, seed: (rng() * 999) | 0 },
  };
}
function fireflyScatter(rng) {
  return {
    shape: 'sphere',
    materialId: 'firefly',
    scaleRange: [0.05, 0.12],
    layout: { kind: 'random', count: 80, width: 50, depth: 50, y: 2, seed: (rng() * 999) | 0 },
  };
}
function cityLightsScatter(rng) {
  return {
    shape: 'box',
    materialId: 'window_warm',
    scaleRange: [0.4, 0.8],
    heightRange: [0.4, 0.8],
    layout: { kind: 'random', count: 100, width: 50, depth: 50, y: 4, seed: (rng() * 999) | 0 },
  };
}
function lakeMesh() {
  return {
    kind: 'plane',
    size: [40, 40],
    position: [-12, 0.05, -8],
    materialId: 'lake_water',
  };
}

function textToSpec(text, seed) {
  const rng = mulberry32(seed);
  const tod = pickTime(text);
  const biome = pickBiome(text);
  const features = detectFeatures(text);

  const materials = { ...biome.materials };
  if (features.hasFire || biome.accent === 'fire') materials.fire = ACCENT_FIRE;
  if (features.hasFireflies) materials.firefly = ACCENT_FIREFLY;
  if (features.hasLake || biome.accent === 'lake') materials.lake_water = ACCENT_WATER;
  if (features.hasCabin) {
    materials.cabin_wood = WOOD_MATERIAL;
    materials.window_warm = ACCENT_WINDOW;
  }
  if (features.hasMoon) materials.moon_disc = ACCENT_MOON;
  if (features.hasSun) materials.sun_disc = ACCENT_SUN;
  if (features.hasNeon || biome.label === 'city') {
    materials.neon_green = NEON_GREEN;
    materials.neon_pink = NEON_PINK;
  }
  if (biome.accent === 'citylights') materials.window_warm = ACCENT_WINDOW;

  const groundMaterial = biome.materials.ground;
  const fog = { ...tod.fog };
  if (features.hasFog) fog.density *= 3;
  if (features.hasRain) fog.density = Math.max(fog.density, 0.018);

  const styleParts = [biome.label, tod.label];
  if (features.hasFog) styleParts.push('fog');
  if (features.hasRain) styleParts.push('rain');
  if (features.hasNeon) styleParts.push('neon');
  if (features.hasFire) styleParts.push('fire');

  const spec = {
    version: 2,
    style: styleParts.join(' '),
    sky: tod.sky,
    ambient: tod.ambient,
    light: tod.light,
    fog,
    materials,
    ground: {
      kind: 'terrain',
      size: 240,
      segments: 96,
      materialId: groundMaterial.id,
      height: biome.ground.height,
    },
    meshes: [],
    scatters: [],
    camera: { position: [16, 8, 22], lookAt: [0, 1, 0] },
  };

  if (features.hasMountains) {
    spec.ground.height = { kind: 'ridge', amp: 16, width: 20, dir: rng() * Math.PI };
  }

  if (biome.tree.count > 0) {
    spec.scatters.push({
      shape: biome.tree.shape,
      radius: 1, height: 1, size: 1,
      scaleRange: [0.35, 0.65],
      heightRange: biome.tree.treeRange,
      materialId: biome.tree.material,
      layout: { kind: 'random', count: biome.tree.count, width: 100, depth: 100, randomYaw: true, seed: (rng() * 999) | 0 },
    });
  }

  if (biome.accent === 'citylights') spec.scatters.push(cityLightsScatter(rng));
  if (biome.accent === 'fire') spec.scatters.push(fireScatter(rng));
  if (biome.accent === 'lake') spec.meshes.push(lakeMesh());

  if (features.hasFire) spec.scatters.push(fireScatter(rng));
  if (features.hasFireflies) spec.scatters.push(fireflyScatter(rng));
  if (features.hasLake) spec.meshes.push(lakeMesh());

  if (features.hasCabin) {
    spec.meshes.push({ kind: 'box', size: [3, 2.4, 4], position: [4, 1.2, 4], materialId: 'cabin_wood' });
    spec.meshes.push({ kind: 'box', size: [3.4, 0.4, 4.4], position: [4, 2.6, 4], materialId: 'cabin_wood' });
    spec.meshes.push({ kind: 'sphere', radius: 0.18, position: [4.5, 1.4, 6], materialId: 'window_warm' });
  }

  if (features.hasMoon) spec.meshes.push({ kind: 'sphere', radius: 4, position: [60, 70, -120], materialId: 'moon_disc' });
  else if (features.hasSun) spec.meshes.push({ kind: 'sphere', radius: 5, position: [-90, 60, -90], materialId: 'sun_disc' });

  if (features.hasTowers) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rng();
      const r = 18 + rng() * 6;
      spec.meshes.push({
        kind: 'cylinder',
        radius: 1 + rng() * 0.6,
        height: 8 + rng() * 12,
        position: [Math.cos(a) * r, 0, Math.sin(a) * r],
        materialId: biome.materials.tower?.id || biome.tree.material,
      });
    }
  }
  if (features.hasArch) {
    spec.meshes.push({ kind: 'torus', majorRadius: 3, minorRadius: 0.4, rotation: [Math.PI / 2, 0, 0], position: [0, 3, 0], materialId: biome.tree.material });
  }
  if (features.hasRing) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      spec.meshes.push({ kind: 'box', size: [1, 3, 0.6], position: [Math.cos(a) * 7, 1.5, Math.sin(a) * 7], rotation: [0, -a, 0], materialId: biome.materials.ground.id });
    }
  }
  if (features.hasNeon) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      spec.meshes.push({ kind: 'box', size: [0.4, 6, 0.4], position: [Math.cos(a) * 12, 3, Math.sin(a) * 12], materialId: i % 2 === 0 ? 'neon_green' : 'neon_pink' });
    }
  }

  return spec;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
