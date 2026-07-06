import { TIME_PROPS, BIOME_PROPS } from './sceneprops.js';
import { mulberry32 } from './util.js';

const ACCENT_FIRE = { id: 'fire', baseColor: [1, 0.55, 0.2], emissiveStrength: 3.5, fogStrength: 0.3 };
const ACCENT_FIREFLY = { id: 'firefly', baseColor: [1, 0.92, 0.55], emissiveStrength: 3, fogStrength: 0.2 };
const ACCENT_LAKE = { id: 'lake_water', baseColor: [0.16, 0.3, 0.42], roughness: 0.3, texture: 'water', uvScale: [6, 6], emissiveStrength: 0.3, fogStrength: 0.7 };
const ACCENT_WINDOW = { id: 'window_warm', baseColor: [1, 0.85, 0.5], emissiveStrength: 2.4, fogStrength: 0.4 };
const ACCENT_MOON = { id: 'moon_disc', baseColor: [0.92, 0.94, 1], emissiveStrength: 1.6, fogStrength: 0 };
const ACCENT_SUN = { id: 'sun_disc', baseColor: [1, 0.85, 0.55], emissiveStrength: 2.5, fogStrength: 0 };
const NEON_GREEN = { id: 'neon_green', baseColor: [0.3, 1, 0.55], emissiveStrength: 2.6, texture: 'neon', uvScale: [2, 2], fogStrength: 0.4 };
const NEON_PINK = { id: 'neon_pink', baseColor: [1, 0.4, 0.85], emissiveStrength: 2.6, texture: 'neon', uvScale: [2, 2], fogStrength: 0.4 };
const NEON_BLUE = { id: 'neon_blue', baseColor: [0.3, 0.7, 1], emissiveStrength: 2.8, texture: 'neon', uvScale: [2, 2], fogStrength: 0.35 };
const WOOD = { id: 'cabin_wood', baseColor: [0.45, 0.28, 0.18], roughness: 0.88, texture: 'bark', uvScale: [2, 2] };
const PATH_DIRT = { id: 'path_dirt', baseColor: [0.34, 0.25, 0.17], roughness: 0.92, texture: 'dirt_path', uvScale: [5, 2] };
const WET_SAND = { id: 'wet_sand', baseColor: [0.48, 0.42, 0.31], roughness: 0.58, texture: 'sand', uvScale: [8, 8], clearcoat: 0.25 };
const LAVA = { id: 'lava_glow', baseColor: [1, 0.28, 0.05], emissiveStrength: 5.8, texture: 'neon', uvScale: [4, 10], fogStrength: 0.15 };
const OBSIDIAN = { id: 'obsidian_black', baseColor: [0.055, 0.045, 0.05], roughness: 0.34, metallic: 0.1, specular: 0.85, clearcoat: 0.55, texture: 'rock', uvScale: [3, 7] };
const ROAD = { id: 'road_asphalt', baseColor: [0.055, 0.06, 0.075], roughness: 0.82, texture: 'concrete', uvScale: [4, 14], clearcoat: 0.12 };
const WINDOW_COOL = { id: 'window_cool', baseColor: [0.48, 0.72, 1], emissiveStrength: 2.2, fogStrength: 0.35 };
const WHITE_VOID = { id: 'void_white', baseColor: [0.96, 0.96, 0.94], roughness: 0.68, texture: 'concrete', uvScale: [10, 10] };
const DOOR_RED = { id: 'door_red', baseColor: [0.9, 0.08, 0.05], roughness: 0.55, clearcoat: 0.15 };
const CORAL_PINK = { id: 'coral_pink', baseColor: [1.0, 0.35, 0.48], roughness: 0.8, subsurface: 0.35, fogStrength: 0.5 };
const CORAL_BLUE = { id: 'coral_blue', baseColor: [0.25, 0.85, 1], emissiveStrength: 0.6, roughness: 0.7, fogStrength: 0.4 };
const RUST_METAL = { id: 'rusted_metal', baseColor: [0.48, 0.22, 0.12], roughness: 0.92, metallic: 0.45, texture: 'metal', uvScale: [4, 3] };
const STAR_GLOW = { id: 'star_glow', baseColor: [0.88, 0.92, 1.0], emissiveStrength: 3.2, fogStrength: 0 };
const GODRAY_GLOW = { id: 'godray_glow', baseColor: [1.0, 0.9, 0.62], emissiveStrength: 1.2, fogStrength: 0.1 };

function ensureMaterial(spec, mat) {
  if (!mat?.id) return null;
  if (!spec.materials[mat.id]) spec.materials[mat.id] = mat;
  return mat.id;
}

function addAsset(spec, assetId, position, { rotation = [0, 0, 0], scale = 1, variantSeed = 1 } = {}) {
  spec.meshes.push({ kind: 'asset', assetId, position, rotation, scale, variantSeed });
}

function addRibbon(spec, materialId, points, { width = 1, height = 0.04 } = {}) {
  spec.meshes.push({ kind: 'ribbon', materialId, points, width, height, segments: 64 });
}

function addHeroVegetation(spec, biome, seed, features = {}) {
  if (biome === 'city' || biome === 'cave' || biome === 'meadow') return;
  const rng = mulberry32(seed + 91);
  if (biome === 'coast') {
    const palms = [
      [-25, -4, 0.95], [-21, -19, 1.12], [-2, -19, 0.9],
      [4, -7, 1.15], [-31, -13, 0.82], [-18, 10, 0.78],
      [18, 3, 0.82], [15, -12, 0.74],
    ];
    palms.forEach(([x, z, scale], i) => {
      addAsset(spec, 'palm_tree_01', [x, 0, z], {
        rotation: [0, rng() * Math.PI * 2, 0],
        scale,
        variantSeed: seed + i * 31,
      });
    });
    const grasses = [
      [-3, 2], [-6, 4], [-9, 5], [-18, 7], [-25, -1], [1, -12], [-29, -18], [3, 10],
    ];
    grasses.forEach(([x, z], i) => addAsset(spec, 'beach_grass_01', [x, 0, z], {
      rotation: [0, rng() * Math.PI * 2, 0],
      scale: 0.7 + rng() * 0.45,
      variantSeed: seed + 500 + i * 13,
    }));
    return;
  }
  const assetChoices = biome === 'coast' || biome === 'desert'
    ? ['palm_tree_01']
    : biome === 'forest'
      ? ['pine_tree_01', 'oak_tree_01']
      : ['pine_tree_01'];
  const countByBiome = { snow: 14, forest: 18, coast: 12, desert: 7, mountain: 12, volcanic: 7 };
  const count = countByBiome[biome] ?? 10;
  const protectedCenter = features.hasCabin ? [4, 4] : [0, 0];
  const avoid = [
    protectedCenter,
    [11, 13],
    [18, 20],
  ];
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const r = 9 + rng() * 36;
    const x = Math.cos(a) * r + (rng() - 0.5) * 6;
    const z = Math.sin(a) * r + (rng() - 0.5) * 6;
    const dx = x - protectedCenter[0];
    const dz = z - protectedCenter[1];
    if (dx * dx + dz * dz < 42) continue;
    if (avoid.some(([ax, az]) => {
      const adx = x - ax;
      const adz = z - az;
      return adx * adx + adz * adz < 52;
    })) continue;
    const assetId = assetChoices[Math.floor(rng() * assetChoices.length)];
    const scale = biome === 'desert' || biome === 'coast' ? 0.9 + rng() * 0.45 : 0.75 + rng() * 0.7;
    addAsset(spec, assetId, [x, 0, z], { rotation: [0, rng() * Math.PI * 2, 0], scale, variantSeed: seed + i * 17 });
  }
}

function addRockRing(spec, center, radius, seed, count = 18) {
  const rng = mulberry32(seed + 132);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.28;
    const r = radius + (rng() - 0.5) * 2.2;
    addAsset(spec, 'rock_01', [center[0] + Math.cos(a) * r, 0, center[2] + Math.sin(a) * r], {
      rotation: [0, rng() * Math.PI * 2, 0],
      scale: 0.45 + rng() * 0.75,
      variantSeed: seed + i * 29,
    });
  }
}

const NAMED_COLORS = {
  red: [0.95, 0.08, 0.06],
  green: [0.12, 0.82, 0.34],
  blue: [0.16, 0.42, 1.0],
  white: [0.94, 0.94, 0.92],
  black: [0.025, 0.025, 0.03],
  yellow: [1.0, 0.82, 0.22],
  orange: [1.0, 0.46, 0.12],
  purple: [0.52, 0.26, 0.9],
  lavender: [0.58, 0.46, 0.86],
  pink: [1.0, 0.5, 0.72],
  cyan: [0.25, 0.9, 1.0],
  silver: [0.7, 0.74, 0.78],
  gold: [1.0, 0.74, 0.28],
  brass: [0.78, 0.55, 0.22],
};

function semanticMaterial(spec, id, color, opts = {}) {
  const baseColor = Array.isArray(color) ? color : ((typeof color === 'string' ? NAMED_COLORS[color] : color) || [0.62, 0.62, 0.6]);
  return ensureMaterial(spec, { id, baseColor, roughness: opts.roughness ?? 0.72, ...opts });
}

function safeMaterialId(value) {
  return String(value || 'object').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'object';
}

function semanticOffsets(groupIndex, count) {
  const out = [];
  const n = Math.max(1, Math.min(6, count || 1));
  const baseX = ((groupIndex % 3) - 1) * 9;
  const baseZ = (Math.floor(groupIndex / 3) % 3) * 8 - 5;
  for (let i = 0; i < n; i++) {
    const spread = n === 1 ? 0 : 2.6;
    out.push([baseX + (i - (n - 1) / 2) * spread, 0, baseZ + (i % 2) * 1.2]);
  }
  return out;
}

function hasMod(obj, mod) {
  return Array.isArray(obj.modifiers) && obj.modifiers.includes(mod);
}

function objectText(obj) {
  return `${obj?.kind || ''} ${obj?.subkind || ''} ${obj?.label || ''} ${obj?.phrase || ''} ${obj?.assembly || ''}`.toLowerCase();
}

function objectHas(obj, pattern) {
  return pattern.test(objectText(obj));
}

const COMPILERS = {
  'scene/sky': (node, spec) => {
    const t = TIME_PROPS[node.params.time] || TIME_PROPS.noon;
    spec.sky = { top: t.sky.top, bottom: t.sky.bottom };
    spec.fog ??= { ...t.fog };
    if (node.params.biome === 'coast' && !node.params.features?.hasFog) spec.fog.density = Math.min(spec.fog.density, 0.0045);
    if (node.params.features?.hasFog) spec.fog.density = Math.max(spec.fog.density * 3, 0.02);
    if (node.params.features?.hasRain) spec.fog.density = Math.max(spec.fog.density, 0.018);
  },
  'scene/ambient': (node, spec) => {
    const t = TIME_PROPS[node.params.time] || TIME_PROPS.noon;
    spec.ambient = t.ambient;
  },
  'scene/light': (node, spec) => {
    const t = TIME_PROPS[node.params.time] || TIME_PROPS.noon;
    spec.light = t.light;
  },
  'scene/ground': (node, spec) => {
    const b = node.params.biomeProps || BIOME_PROPS[node.params.biome] || BIOME_PROPS.forest;
    ensureMaterial(spec, b.groundMaterial);
    const height = { ...(node.params.features?.hasMountains ? { kind: 'ridge', amp: 16, width: 20 } : b.height) };
    const f = node.params.features || {};
    const hasBuiltForm = f.hasCabin || f.hasTemple || f.hasBridge || f.hasFountain || f.hasVillage || f.hasBedroom || f.hasSubway || f.hasCrossing || f.hasEiffelTower;
    if (hasBuiltForm && (height.kind === 'hills' || height.kind === 'sines')) height.amp = Math.min(height.amp ?? 4, 1.0);
    if (node.params.features?.hasLake && height.kind === 'sines') height.amp = Math.min(height.amp ?? 1.2, 0.8);
    spec.ground = {
      kind: 'terrain',
      size: 240,
      segments: 96,
      materialId: b.groundMaterial.id,
      height,
    };
  },
  'scene/scatter-trees': (node, spec) => {
    const b = node.params.biomeProps || BIOME_PROPS[node.params.biome] || BIOME_PROPS.forest;
    if (b.treeCount <= 0) return;
    ensureMaterial(spec, b.treeMat);
    addHeroVegetation(spec, node.params.biome, node.params.seed, node.params.features);
    if (node.params.biome === 'coast') {
      const grassMat = { id: 'beach_grass_scatter', baseColor: [0.5, 0.56, 0.28], roughness: 0.86, texture: 'leaves', uvScale: [2, 2] };
      ensureMaterial(spec, grassMat);
      spec.scatters.push({
        shape: 'sphere',
        radius: 1,
        materialId: 'beach_grass_scatter',
        scaleRange: [0.045, 0.11],
        layout: { kind: 'random', count: 140, width: 54, depth: 38, center: [-12, 0, -3], y: 0.12, seed: node.params.seed + 22 },
      });
      return;
    }
    spec.scatters.push({
      shape: b.treeShape,
      radius: 1, height: 1, size: 1,
      scaleRange: [0.35, 0.65],
      heightRange: b.treeRange,
      materialId: b.treeMat.id,
      layout: { kind: 'random', count: b.treeCount, width: 100, depth: 100, randomYaw: true, seed: node.params.seed },
    });
  },
  'scene/scatter-rocks': (node, spec) => {
    const b = node.params.biomeProps || BIOME_PROPS[node.params.biome] || BIOME_PROPS.forest;
    const rockMat = { id: 'rock_scatter', baseColor: [0.45, 0.45, 0.5], roughness: 0.95, texture: 'rock', uvScale: [3, 3] };
    ensureMaterial(spec, rockMat);
    addRockRing(spec, [0, 0, 0], node.params.biome === 'mountain' ? 14 : 22, node.params.seed, node.params.biome === 'mountain' ? 18 : 10);
    spec.scatters.push({
      shape: 'sphere',
      materialId: 'rock_scatter',
      scaleRange: [0.4, 1.4],
      layout: { kind: 'random', count: 80, width: 80, depth: 80, seed: node.params.seed + 1 },
    });
  },
  'scene/scatter-grass': (node, spec) => {
    const grassMat = { id: 'grass_tuft', baseColor: [0.5, 0.7, 0.32], roughness: 0.85 };
    ensureMaterial(spec, grassMat);
    spec.scatters.push({
      shape: 'sphere',
      materialId: 'grass_tuft',
      scaleRange: [0.05, 0.12],
      layout: { kind: 'random', count: 800, width: 60, depth: 60, seed: node.params.seed + 2 },
    });
  },
  'scene/scatter-fireflies': (node, spec) => {
    ensureMaterial(spec, ACCENT_FIREFLY);
    spec.scatters.push({
      shape: 'sphere',
      materialId: 'firefly',
      scaleRange: [0.025, 0.055],
      layout: { kind: 'random', count: 34, width: 44, depth: 44, y: 1.8, seed: node.params.seed + 3 },
    });
  },
  'scene/scatter-fire': (node, spec) => {
    ensureMaterial(spec, ACCENT_FIRE);
    if (node.params.biome === 'volcanic') {
      ensureMaterial(spec, LAVA);
      addRibbon(spec, 'lava_glow', [[-28, 0.08, -7], [-14, 0.1, -3], [-5, 0.12, 2], [7, 0.1, 0], [24, 0.08, 8]], { width: 3.4, height: 0.08 });
      addRibbon(spec, 'lava_glow', [[-16, 0.1, 16], [-8, 0.1, 8], [0, 0.11, 4], [12, 0.1, 10]], { width: 1.6, height: 0.07 });
    }
    spec.scatters.push({
      shape: 'sphere',
      materialId: 'fire',
      scaleRange: [0.4, 0.8],
      layout: { kind: 'cluster', count: 12, radius: 5, y: 0.4, seed: node.params.seed + 4 },
    });
  },
  'scene/scatter-citylights': (node, spec) => {
    ensureMaterial(spec, ACCENT_WINDOW);
    ensureMaterial(spec, WINDOW_COOL);
    ensureMaterial(spec, NEON_GREEN);
    ensureMaterial(spec, NEON_PINK);
    ensureMaterial(spec, NEON_BLUE);
    ensureMaterial(spec, ROAD);
    const rng = mulberry32(node.params.seed + 5);
    const buildingMat = BIOME_PROPS.city.treeMat;
    ensureMaterial(spec, buildingMat);
    addRibbon(spec, 'road_asphalt', [[-34, 0.04, 0], [-12, 0.04, 0], [12, 0.04, 0], [34, 0.04, 0]], { width: 3.5, height: 0.04 });
    addRibbon(spec, 'road_asphalt', [[0, 0.05, -30], [0, 0.05, -12], [0, 0.05, 12], [0, 0.05, 30]], { width: 3.2, height: 0.04 });
    for (const [x, z] of [[-12, 3], [8, -4], [18, 10], [-20, -12]]) {
      addAsset(spec, 'lamp_post_01', [x, 0, z], { rotation: [0, rng() * Math.PI * 2, 0], scale: 1, variantSeed: node.params.seed + x * 17 + z * 19 });
    }
    for (let i = 0; i < 16; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = (col - 1.5) * 10 + (rng() - 0.5) * 2.2;
      const z = (row - 1.5) * 9 + (rng() - 0.5) * 2.2;
      const w = 2.8 + rng() * 2.8;
      const d = 2.8 + rng() * 2.8;
      const h = 10 + rng() * 28;
      spec.meshes.push({ kind: 'box', size: [w, h, d], position: [x, h * 0.5, z], materialId: buildingMat.id });
      const windows = Math.min(7, Math.max(3, Math.floor(h / 4)));
      for (let k = 0; k < windows; k++) {
        const y = 2.2 + k * 3.2;
        const wx = x + (rng() - 0.5) * Math.max(0.4, w * 0.45);
        const mat = rng() > 0.45 ? 'window_warm' : 'window_cool';
        spec.meshes.push({ kind: 'box', size: [0.75, 0.38, 0.06], position: [wx, y, z + d * 0.5 + 0.04], materialId: mat });
      }
      if (i % 5 === 0) {
        const mat = i % 10 === 0 ? 'neon_pink' : 'neon_blue';
        spec.meshes.push({ kind: 'box', size: [0.22, Math.min(8, h * 0.45), 0.18], position: [x + w * 0.52, Math.min(h - 1, h * 0.45), z], materialId: mat });
      }
    }
  },
  'scene/cabin': (node, spec) => {
    ensureMaterial(spec, WOOD);
    ensureMaterial(spec, ACCENT_WINDOW);
    ensureMaterial(spec, PATH_DIRT);
    const pos = node.params.features?.hasBridge ? [9, 0, -7] : [4, 0, 4];
    const yaw = node.params.features?.hasBridge ? -0.72 : -0.38;
    addAsset(spec, 'cabin_01', pos, { rotation: [0, yaw, 0], scale: 1.15, variantSeed: node.params.seed + 30 });
    addRibbon(spec, 'path_dirt', node.params.features?.hasBridge
      ? [[8.2, 0.05, -4.8], [6.2, 0.05, -1.2], [3.8, 0.05, 2.8], [1.2, 0.05, 7.2]]
      : [[4.2, 0.05, 6.6], [4.9, 0.05, 9.2], [6.4, 0.05, 12.6], [8.8, 0.05, 16.0]],
      { width: 1.05, height: 0.035 });
    spec.meshes.push({ kind: 'cylinder', radius: 0.16, height: 3.0, radialSegments: 8, rotation: [Math.PI / 2, 0, Math.PI / 2], position: [pos[0] - 2.4, 0.25, pos[2] + 1.8], materialId: 'cabin_wood' });
    spec.meshes.push({ kind: 'cylinder', radius: 0.14, height: 2.5, radialSegments: 8, rotation: [Math.PI / 2, 0, Math.PI / 2], position: [pos[0] + 2.8, 0.25, pos[2] + 1.8], materialId: 'cabin_wood' });
  },
  'scene/lake': (node, spec) => {
    ensureMaterial(spec, ACCENT_LAKE);
    ensureMaterial(spec, WET_SAND);
    spec.meshes.push({ kind: 'cylinder', radius: 16, height: 0.08, radialSegments: 96, scale: [1.35, 1, 0.72], position: [-12, 0.04, -8], materialId: 'lake_water' });
    spec.meshes.push({ kind: 'torus', majorRadius: 16.3, minorRadius: 0.22, radialSegments: 96, tubularSegments: 8, scale: [1.35, 1, 0.72], position: [-12, 0.11, -8], materialId: 'wet_sand' });
    if (node.params.biome === 'coast') {
      spec.meshes.push({ kind: 'cylinder', radius: 72, height: 0.05, radialSegments: 128, scale: [1.8, 1, 0.38], position: [-18, 0.015, -58], materialId: 'lake_water' });
      addAsset(spec, 'dock_01', [-5.5, 0.05, 0.5], { rotation: [0, -0.78, 0], scale: 0.9, variantSeed: node.params.seed + 71 });
      addAsset(spec, 'rowboat_01', [-13.2, 0.16, -8.8], { rotation: [0, 0.75, 0], scale: 1.15, variantSeed: node.params.seed + 72 });
      addAsset(spec, 'beach_grass_01', [2.5, 0, 4.5], { rotation: [0, 0.6, 0], scale: 1.2, variantSeed: node.params.seed + 73 });
      addAsset(spec, 'beach_grass_01', [-1.5, 0, -0.5], { rotation: [0, 2.4, 0], scale: 0.95, variantSeed: node.params.seed + 74 });
    }
    addRockRing(spec, [-12, 0, -8], 17.2, node.params.seed, 20);
  },
  'scene/tower-ring': (node, spec) => {
    const b = node.params.biomeProps || BIOME_PROPS[node.params.biome] || BIOME_PROPS.forest;
    const rng = mulberry32(node.params.seed + 6);
    const mat = node.params.biome === 'volcanic' ? OBSIDIAN : b.treeMat;
    ensureMaterial(spec, mat);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rng();
      const r = 18 + rng() * 6;
      spec.meshes.push({
        kind: 'cylinder',
        radius: 1 + rng() * 0.6,
        height: 8 + rng() * 12,
        position: [Math.cos(a) * r, 0, Math.sin(a) * r],
        radialSegments: node.params.biome === 'volcanic' ? 7 : 16,
        materialId: mat.id,
      });
    }
  },
  'scene/stone-circle': (node, spec) => {
    const b = node.params.biomeProps || BIOME_PROPS[node.params.biome] || BIOME_PROPS.mountain;
    ensureMaterial(spec, b.groundMaterial);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      spec.meshes.push({ kind: 'box', size: [1, 3, 0.6], position: [Math.cos(a) * 7, 1.5, Math.sin(a) * 7], rotation: [0, -a, 0], materialId: b.groundMaterial.id });
    }
  },
  'scene/arch': (node, spec) => {
    const b = node.params.biomeProps || BIOME_PROPS[node.params.biome] || BIOME_PROPS.forest;
    ensureMaterial(spec, b.treeMat);
    spec.meshes.push({ kind: 'torus', majorRadius: 3, minorRadius: 0.4, rotation: [Math.PI / 2, 0, 0], position: [0, 3, 0], materialId: b.treeMat.id });
  },
  'scene/neon-pillars': (node, spec) => {
    ensureMaterial(spec, NEON_GREEN);
    ensureMaterial(spec, NEON_PINK);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      spec.meshes.push({ kind: 'box', size: [0.4, 6, 0.4], position: [Math.cos(a) * 12, 3, Math.sin(a) * 12], materialId: i % 2 === 0 ? 'neon_green' : 'neon_pink' });
    }
  },
  'scene/celestial': (node, spec) => {
    const t = TIME_PROPS[node.params.time] || TIME_PROPS.noon;
    if (node.params.features?.hasMoon || t.celestial === 'moon') {
      ensureMaterial(spec, ACCENT_MOON);
      spec.meshes.push({ kind: 'sphere', radius: 4, position: [60, 70, -120], materialId: 'moon_disc' });
      if (node.params.features?.hasTwoMoons) {
        spec.meshes.push({ kind: 'sphere', radius: 2.4, position: [34, 54, -104], materialId: 'moon_disc' });
      }
    } else {
      ensureMaterial(spec, ACCENT_SUN);
      spec.meshes.push({ kind: 'sphere', radius: 5, position: [-90, 60, -90], materialId: 'sun_disc' });
    }
  },
  'scene/camera': (node, spec) => {
    const p = node.params;
    if (p.cameraIntent === 'low') {
      spec.camera = { position: [7, 0.85, 10], lookAt: [0, 1.1, 0], fov: 58 };
    } else if (p.cameraIntent === 'overhead') {
      spec.camera = { position: [0, 34, 0.1], lookAt: [0, 0, 0], fov: 62 };
    } else if (p.cameraIntent === 'firstPerson') {
      spec.camera = { position: [0, 1.7, 9], lookAt: [0, 1.5, 0], fov: 62 };
    } else if (p.cameraIntent === 'close') {
      spec.camera = { position: [5, 2.3, 7], lookAt: [0, 1.4, 0], fov: 42 };
    } else if (p.cameraIntent === 'wide') {
      spec.camera = { position: [34, 13, 38], lookAt: [0, 3, 0], fov: 60 };
    } else if (p.features?.hasEiffelTower) {
      spec.camera = { position: [16, 8, 22], lookAt: [0, 10, 0], fov: 46 };
    } else if (p.features?.hasBedroom) {
      spec.camera = { position: [6, 2.2, 8], lookAt: [0, 1.4, 0], fov: 58 };
    } else if (p.biome === 'underwater') {
      spec.camera = { position: [13, 4.2, 14], lookAt: [0, 1.6, 0], fov: 56 };
    } else if (p.biome === 'void') {
      spec.camera = { position: [7, 2.2, 10], lookAt: [0, 1.5, 0], fov: 48 };
    } else if (p.biome === 'sky') {
      spec.camera = { position: [24, 12, 28], lookAt: [0, 6, 0], fov: 54 };
    } else if (p.features?.hasCabin) {
      spec.camera = { position: [11, 3.6, 13], lookAt: [4.2, 1.7, 4.8], fov: 46 };
    } else if (p.biome === 'city' || p.features?.hasNeon) {
      spec.camera = { position: [34, 10, 40], lookAt: [0, 9, 0], fov: 45 };
    } else if (p.features?.hasLake || p.biome === 'coast') {
      spec.camera = { position: [10, 4.0, 17], lookAt: [-10.5, 0.8, -7.2], fov: 46 };
    } else if (p.biome === 'volcanic') {
      spec.camera = { position: [24, 8, 22], lookAt: [0, 3.2, 0], fov: 52 };
    } else if (p.features?.hasRing || p.biome === 'mountain') {
      spec.camera = { position: [18, 8, 20], lookAt: [0, 2.6, 0], fov: 50 };
    } else if (p.biome === 'cave') {
      spec.camera = { position: [10, 3.8, 12], lookAt: [0, 1.8, 0], fov: 56 };
    } else {
      spec.camera = { position: [14, 5, 17], lookAt: [0, 1.4, 0], fov: 52 };
    }
  },
  'scene/temple': (node, spec) => {
    const stoneMat = { id: 'temple_stone', baseColor: [0.55, 0.5, 0.42], roughness: 0.92, texture: 'rock', uvScale: [3, 5], triplanar: true, triplanarScale: 0.06 };
    ensureMaterial(spec, stoneMat);
    const cx = -10, cz = 0, baseY = 0;
    spec.meshes.push({ kind: 'box', size: [10, 0.6, 8], position: [cx, baseY + 0.3, cz], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'box', size: [9, 0.4, 7], position: [cx, baseY + 0.7, cz], materialId: stoneMat.id });
    const colSpacing = 1.6;
    for (let i = -2; i <= 2; i++) {
      for (const dz of [-3.2, 3.2]) {
        spec.meshes.push({
          kind: 'cylinder',
          radius: 0.32,
          height: 4.2,
          radialSegments: 12,
          position: [cx + i * colSpacing, baseY + 0.9 + 2.1, cz + dz],
          materialId: stoneMat.id,
        });
      }
    }
    spec.meshes.push({ kind: 'box', size: [9, 0.5, 7.6], position: [cx, baseY + 5.2, cz], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'box', size: [9.4, 0.6, 8.0], position: [cx, baseY + 5.5, cz], rotation: [0, 0, 0], materialId: stoneMat.id });
  },
  'scene/lighthouse': (node, spec) => {
    const stoneMat = { id: 'lighthouse_stone', baseColor: [0.86, 0.84, 0.82], roughness: 0.78, texture: 'concrete', uvScale: [3, 6] };
    const stripeMat = { id: 'lighthouse_stripe', baseColor: [0.85, 0.18, 0.18], roughness: 0.7, texture: 'concrete', uvScale: [3, 6] };
    const beaconMat = { id: 'lighthouse_beacon', baseColor: [1, 0.85, 0.5], emissiveStrength: 4.5, fogStrength: 0.25 };
    ensureMaterial(spec, stoneMat);
    ensureMaterial(spec, stripeMat);
    ensureMaterial(spec, beaconMat);
    const x = -22, z = 14;
    const baseR = 1.3, midR = 1.0, topR = 0.85;
    spec.meshes.push({ kind: 'cylinder', radiusTop: midR, radiusBottom: baseR, height: 4, position: [x, 2, z], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'cylinder', radiusTop: topR, radiusBottom: midR, height: 4, position: [x, 6, z], materialId: stripeMat.id });
    spec.meshes.push({ kind: 'cylinder', radiusTop: topR, radiusBottom: topR, height: 1.4, position: [x, 8.7, z], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.7, position: [x, 9.7, z], materialId: beaconMat.id });
    spec.lights = spec.lights || [];
    spec.lights.push({ type: 'point', position: [x, 9.7, z], color: [1, 0.85, 0.55], intensity: 24, range: 60, source: 'inferred:lighthouse_beacon' });
  },
  'scene/windmill': (node, spec) => {
    const woodMat = { id: 'windmill_wood', baseColor: [0.55, 0.36, 0.18], roughness: 0.92, texture: 'bark', uvScale: [2, 3] };
    const sailMat = { id: 'windmill_sail', baseColor: [0.92, 0.88, 0.78], roughness: 0.85 };
    ensureMaterial(spec, woodMat);
    ensureMaterial(spec, sailMat);
    const x = 12, z = -8;
    spec.meshes.push({ kind: 'cylinder', radiusTop: 1.3, radiusBottom: 1.8, height: 5, position: [x, 2.5, z], materialId: woodMat.id });
    spec.meshes.push({ kind: 'cone', radius: 1.5, height: 1.6, position: [x, 5.8, z], materialId: woodMat.id });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      spec.meshes.push({
        kind: 'box',
        size: [0.18, 3.6, 0.7],
        position: [x + Math.cos(a) * 1.4, 5.8 + Math.sin(a) * 1.4, z + 1.4],
        rotation: [0, 0, a],
        materialId: sailMat.id,
      });
    }
  },
  'scene/ruins': (node, spec) => {
    const ruinMat = { id: 'ruin_stone', baseColor: [0.58, 0.55, 0.5], roughness: 0.95, texture: 'rock', uvScale: [3, 4], triplanar: true, triplanarScale: 0.07 };
    ensureMaterial(spec, ruinMat);
    const rng = mulberry32(node.params.seed + 211);
    for (let i = 0; i < 10; i++) {
      const a = rng() * Math.PI * 2;
      const r = 5 + rng() * 12;
      const h = 0.6 + rng() * 3.2;
      const tilt = (rng() - 0.5) * 0.4;
      spec.meshes.push({
        kind: 'box',
        size: [0.6 + rng() * 0.6, h, 0.6 + rng() * 0.6],
        position: [Math.cos(a) * r, h / 2, Math.sin(a) * r],
        rotation: [0, rng() * Math.PI, tilt],
        materialId: ruinMat.id,
      });
    }
    for (let i = 0; i < 5; i++) {
      const a = rng() * Math.PI * 2;
      const r = 6 + rng() * 8;
      spec.meshes.push({
        kind: 'cylinder',
        radius: 0.3 + rng() * 0.2,
        height: 1.2 + rng() * 1.6,
        radialSegments: 10,
        position: [Math.cos(a) * r, 0.6, Math.sin(a) * r],
        rotation: [0, 0, (rng() - 0.5) * 0.6],
        materialId: ruinMat.id,
      });
    }
  },
  'scene/statue': (node, spec) => {
    const stoneMat = { id: 'statue_stone', baseColor: [0.62, 0.6, 0.58], roughness: 0.55, texture: 'rock', uvScale: [2, 3] };
    ensureMaterial(spec, stoneMat);
    const x = 0, z = -6;
    spec.meshes.push({ kind: 'box', size: [2, 1, 2], position: [x, 0.5, z], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'box', size: [1.4, 0.4, 1.4], position: [x, 1.2, z], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'capsule', radius: 0.45, length: 1.4, position: [x, 2.5, z], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.45, position: [x, 3.7, z], materialId: stoneMat.id });
  },
  'scene/bridge': (node, spec) => {
    const stoneMat = { id: 'bridge_stone', baseColor: [0.55, 0.52, 0.48], roughness: 0.9, texture: 'rock', uvScale: [4, 3], triplanar: true, triplanarScale: 0.06 };
    ensureMaterial(spec, stoneMat);
    const cx = 0, cz = 8, length = 14, width = 2.4;
    spec.meshes.push({ kind: 'box', size: [length, 0.4, width], position: [cx, 1.2, cz], materialId: stoneMat.id });
    for (let i = -length / 2; i <= length / 2; i += length / 4) {
      spec.meshes.push({ kind: 'box', size: [0.4, 1.2, width], position: [cx + i, 0.6, cz], materialId: stoneMat.id });
    }
    for (const side of [-width / 2 - 0.1, width / 2 + 0.1]) {
      spec.meshes.push({ kind: 'box', size: [length, 0.4, 0.2], position: [cx, 1.6, cz + side], materialId: stoneMat.id });
    }
  },
  'scene/fountain': (node, spec) => {
    const stoneMat = { id: 'fountain_stone', baseColor: [0.65, 0.62, 0.58], roughness: 0.7, texture: 'rock', uvScale: [3, 3] };
    const waterMat = { id: 'fountain_water', baseColor: [0.18, 0.42, 0.62], roughness: 0.18, texture: 'water', uvScale: [3, 3], emissiveStrength: 0.15, fogStrength: 0.6 };
    ensureMaterial(spec, stoneMat);
    ensureMaterial(spec, waterMat);
    const x = 6, z = 4;
    spec.meshes.push({ kind: 'cylinder', radiusTop: 1.6, radiusBottom: 1.8, height: 0.4, position: [x, 0.2, z], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'cylinder', radiusTop: 1.4, radiusBottom: 1.5, height: 0.6, position: [x, 0.7, z], materialId: waterMat.id });
    spec.meshes.push({ kind: 'cylinder', radius: 0.3, height: 1.4, position: [x, 1.7, z], materialId: stoneMat.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.5, position: [x, 2.6, z], materialId: stoneMat.id });
  },
  'scene/dock': (node, spec) => {
    const woodMat = { id: 'dock_wood', baseColor: [0.45, 0.32, 0.2], roughness: 0.9, texture: 'bark', uvScale: [2, 4] };
    ensureMaterial(spec, woodMat);
    const x = -12, z = -2, length = 8, width = 1.6;
    spec.meshes.push({ kind: 'box', size: [length, 0.2, width], position: [x, 0.4, z], materialId: woodMat.id });
    for (let i = 0; i < 4; i++) {
      const dx = (i - 1.5) * (length / 4);
      for (const ds of [-width / 2 + 0.1, width / 2 - 0.1]) {
        spec.meshes.push({ kind: 'cylinder', radius: 0.12, height: 1.6, position: [x + dx, 0.0, z + ds], materialId: woodMat.id });
      }
    }
  },
  'scene/boat': (node, spec) => {
    const woodMat = { id: 'boat_wood', baseColor: [0.52, 0.32, 0.18], roughness: 0.92, texture: 'bark', uvScale: [2, 3] };
    ensureMaterial(spec, woodMat);
    const x = -10, z = -2;
    spec.meshes.push({ kind: 'capsule', radius: 0.6, length: 2.4, position: [x, 0.5, z], rotation: [0, 0, Math.PI / 2], materialId: woodMat.id });
  },
  'scene/road': (node, spec) => {
    const roadMat = { id: 'road_dirt', baseColor: [0.34, 0.25, 0.17], roughness: 0.92, texture: 'dirt_path', uvScale: [5, 2] };
    ensureMaterial(spec, roadMat);
    spec.meshes.push({
      kind: 'ribbon',
      points: [[-30, 0.04, -10], [-12, 0.04, -4], [4, 0.04, 2], [16, 0.04, 6], [28, 0.04, 12]],
      width: 2.6,
      height: 0.05,
      segments: 64,
      materialId: roadMat.id,
    });
  },
  'scene/waterfall': (node, spec) => {
    const waterMat = { id: 'waterfall_water', baseColor: [0.62, 0.78, 0.95], roughness: 0.18, texture: 'water', uvScale: [2, 6], emissiveStrength: 0.5, fogStrength: 0.3 };
    ensureMaterial(spec, waterMat);
    const x = -6, z = -10;
    spec.meshes.push({ kind: 'box', size: [3.2, 6.5, 0.4], position: [x, 3.5, z], materialId: waterMat.id });
    spec.meshes.push({ kind: 'cylinder', radius: 2.4, height: 0.4, position: [x, 0.2, z + 2], materialId: waterMat.id });
  },
  'scene/aurora': (node, spec) => {
    const auroraMat = { id: 'aurora_curtain', baseColor: [0.32, 0.92, 0.55], emissiveStrength: 1.6, fogStrength: 0 };
    ensureMaterial(spec, auroraMat);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      spec.meshes.push({
        kind: 'plane',
        size: [80, 30],
        position: [Math.cos(a) * 70, 50, Math.sin(a) * 70],
        rotation: [Math.PI / 2, a, 0],
        materialId: auroraMat.id,
      });
    }
  },
  'scene/scatter-deadtrees': (node, spec) => {
    const woodMat = { id: 'dead_wood', baseColor: [0.22, 0.18, 0.14], roughness: 0.95, texture: 'bark', uvScale: [2, 5] };
    ensureMaterial(spec, woodMat);
    spec.scatters.push({
      shape: 'cylinder',
      radius: 1, height: 1,
      materialId: woodMat.id,
      scaleRange: [0.18, 0.32],
      heightRange: [3, 6],
      layout: { kind: 'random', count: 35, width: 80, depth: 80, randomYaw: true, seed: node.params.seed + 311 },
    });
  },
  'scene/scatter-cherryblossom': (node, spec) => {
    const trunkMat = { id: 'cherry_trunk', baseColor: [0.32, 0.18, 0.14], roughness: 0.92, texture: 'bark', uvScale: [2, 4] };
    const blossomMat = { id: 'cherry_blossom', baseColor: [1, 0.78, 0.85], roughness: 0.7, fogStrength: 0.5 };
    ensureMaterial(spec, trunkMat);
    ensureMaterial(spec, blossomMat);
    const rng = mulberry32(node.params.seed + 401);
    const count = 12;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 6 + rng() * 16;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const trunkH = 1.6 + rng() * 0.8;
      spec.meshes.push({ kind: 'cylinder', radius: 0.18 + rng() * 0.06, height: trunkH, position: [x, trunkH / 2, z], materialId: trunkMat.id });
      spec.meshes.push({ kind: 'sphere', radius: 1.0 + rng() * 0.4, position: [x, trunkH + 0.7, z], materialId: blossomMat.id });
    }
    spec.scatters.push({
      shape: 'sphere',
      materialId: blossomMat.id,
      scaleRange: [0.04, 0.08],
      layout: { kind: 'random', count: 240, width: 70, depth: 70, y: 0.6, seed: node.params.seed + 411 },
    });
  },
  'scene/scatter-mushrooms': (node, spec) => {
    const stalkMat = { id: 'mushroom_stalk', baseColor: [0.9, 0.85, 0.78], roughness: 0.85 };
    const capMat = { id: 'mushroom_cap', baseColor: [0.85, 0.18, 0.18], roughness: 0.65, emissiveStrength: 0.1 };
    ensureMaterial(spec, stalkMat);
    ensureMaterial(spec, capMat);
    spec.scatters.push({
      shape: 'sphere',
      materialId: capMat.id,
      scaleRange: [0.08, 0.18],
      layout: { kind: 'random', count: 80, width: 50, depth: 50, seed: node.params.seed + 421 },
    });
  },
  'scene/scatter-graves': (node, spec) => {
    const stoneMat = { id: 'grave_stone', baseColor: [0.58, 0.56, 0.52], roughness: 0.9, texture: 'rock', uvScale: [2, 3] };
    ensureMaterial(spec, stoneMat);
    const rng = mulberry32(node.params.seed + 431);
    const count = 16;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 4 + rng() * 10;
      const tilt = (rng() - 0.5) * 0.3;
      spec.meshes.push({
        kind: 'box',
        size: [0.6, 1.0 + rng() * 0.4, 0.18],
        position: [Math.cos(a) * r, 0.5 + rng() * 0.2, Math.sin(a) * r],
        rotation: [tilt, rng() * Math.PI * 2, 0],
        materialId: stoneMat.id,
      });
    }
  },
  'scene/scatter-lanterns': (node, spec) => {
    const lanternMat = { id: 'lantern_glow', baseColor: [1, 0.78, 0.5], emissiveStrength: 2.6, fogStrength: 0.4 };
    ensureMaterial(spec, lanternMat);
    const rng = mulberry32(node.params.seed + 441);
    const count = 18;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 5 + rng() * 12;
      const y = 1.6 + rng() * 2.2;
      spec.meshes.push({
        kind: 'sphere',
        radius: 0.18 + rng() * 0.06,
        position: [Math.cos(a) * r, y, Math.sin(a) * r],
        materialId: lanternMat.id,
      });
      spec.lights = spec.lights || [];
      spec.lights.push({
        type: 'point',
        position: [Math.cos(a) * r, y, Math.sin(a) * r],
        color: [1, 0.78, 0.45],
        intensity: 4,
        range: 6,
        source: 'inferred:lantern',
      });
    }
  },
  'scene/scatter-crystals': (node, spec) => {
    const crystalMat = { id: 'crystal_blue', baseColor: [0.42, 0.72, 1], emissiveStrength: 1.4, fogStrength: 0.4, roughness: 0.18, metallic: 0.05 };
    ensureMaterial(spec, crystalMat);
    const rng = mulberry32(node.params.seed + 451);
    const count = 22;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 4 + rng() * 12;
      const h = 0.6 + rng() * 1.4;
      spec.meshes.push({
        kind: 'cone',
        radius: 0.2 + rng() * 0.18,
        height: h,
        position: [Math.cos(a) * r, h / 2, Math.sin(a) * r],
        rotation: [(rng() - 0.5) * 0.4, rng() * Math.PI * 2, (rng() - 0.5) * 0.4],
        materialId: crystalMat.id,
      });
    }
  },
  'scene/eiffel-tower': (node, spec) => {
    const ironMat = { id: 'eiffel_iron', baseColor: [0.34, 0.28, 0.22], roughness: 0.62, metallic: 0.75, texture: 'metal', uvScale: [3, 8] };
    const warmMat = { id: 'eiffel_lamps', baseColor: [1, 0.76, 0.35], emissiveStrength: 2.6, fogStrength: 0.35 };
    ensureMaterial(spec, ironMat);
    ensureMaterial(spec, warmMat);
    ensureMaterial(spec, ROAD);
    const levels = [
      { y: 2.0, span: 9.0, w: 0.38 },
      { y: 6.5, span: 6.2, w: 0.32 },
      { y: 11.0, span: 3.5, w: 0.24 },
      { y: 15.0, span: 1.4, w: 0.18 },
    ];
    for (const level of levels) {
      spec.meshes.push({ kind: 'box', size: [level.span, 0.28, level.w], position: [0, level.y, -level.span * 0.2], materialId: ironMat.id });
      spec.meshes.push({ kind: 'box', size: [level.w, 0.28, level.span], position: [0, level.y, -level.span * 0.2], materialId: ironMat.id });
    }
    for (let i = 0; i < 4; i++) {
      const sx = i < 2 ? -1 : 1;
      const sz = i % 2 === 0 ? -1 : 1;
      spec.meshes.push({
        kind: 'box',
        size: [0.34, 16.0, 0.34],
        position: [sx * 2.6, 7.6, sz * 2.2],
        rotation: [0, 0, sx * 0.17],
        materialId: ironMat.id,
      });
      spec.meshes.push({ kind: 'sphere', radius: 0.22, position: [sx * 4.3, 2.3, sz * 3.9], materialId: warmMat.id });
    }
    spec.meshes.push({ kind: 'cylinder', radius: 0.22, height: 6.5, radialSegments: 8, position: [0, 18.4, -0.2], materialId: ironMat.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.36, position: [0, 21.8, -0.2], materialId: warmMat.id });
    spec.meshes.push({ kind: 'cylinder', radius: 8.5, height: 0.05, radialSegments: 64, scale: [1.5, 1, 0.7], position: [0, 0.03, -1.2], materialId: 'road_asphalt' });
  },
  'scene/crossing': (node, spec) => {
    ensureMaterial(spec, ROAD);
    const stripeMat = { id: 'crosswalk_paint', baseColor: [0.92, 0.92, 0.86], roughness: 0.72, texture: 'concrete', uvScale: [2, 2], clearcoat: node.params.features?.hasRain ? 0.35 : 0.05 };
    const signMat = { id: 'traffic_signal', baseColor: [0.12, 0.14, 0.16], roughness: 0.55, metallic: 0.25 };
    ensureMaterial(spec, stripeMat);
    ensureMaterial(spec, signMat);
    addRibbon(spec, 'road_asphalt', [[-36, 0.05, 0], [-10, 0.05, 0], [10, 0.05, 0], [36, 0.05, 0]], { width: 9.5, height: 0.04 });
    addRibbon(spec, 'road_asphalt', [[0, 0.06, -34], [0, 0.06, -10], [0, 0.06, 10], [0, 0.06, 34]], { width: 8.5, height: 0.04 });
    for (let i = -4; i <= 4; i++) {
      spec.meshes.push({ kind: 'box', size: [0.45, 0.04, 7.5], position: [i * 1.2, 0.13, 0], rotation: [0, Math.PI / 4, 0], materialId: stripeMat.id });
      spec.meshes.push({ kind: 'box', size: [7.5, 0.04, 0.45], position: [0, 0.14, i * 1.2], rotation: [0, -Math.PI / 4, 0], materialId: stripeMat.id });
    }
    for (const [x, z, ry] of [[-6.5, -6.5, 0.2], [6.5, -6.5, -0.2], [-6.5, 6.5, -0.2], [6.5, 6.5, 0.2]]) {
      spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 3.2, radialSegments: 8, position: [x, 1.6, z], materialId: signMat.id });
      spec.meshes.push({ kind: 'box', size: [0.35, 0.75, 0.22], position: [x, 3.35, z], rotation: [0, ry, 0], materialId: signMat.id });
      spec.meshes.push({ kind: 'sphere', radius: 0.11, position: [x, 3.55, z + 0.14], materialId: 'neon_green' });
    }
  },
  'scene/flying-islands': (node, spec) => {
    const islandMat = { id: 'island_earth', baseColor: [0.38, 0.26, 0.18], roughness: 0.92, texture: 'dirt_path', uvScale: [4, 4] };
    const grassMat = { id: 'island_grass', baseColor: [0.35, 0.55, 0.28], roughness: 0.85, texture: 'grass', uvScale: [6, 6] };
    const cloudMat = { id: 'cloud_soft', baseColor: [0.86, 0.9, 0.96], roughness: 0.58, texture: 'snow', uvScale: [8, 8], fogStrength: 0.25 };
    ensureMaterial(spec, islandMat);
    ensureMaterial(spec, grassMat);
    ensureMaterial(spec, cloudMat);
    const islands = [[0, 6, 0, 1.4], [-12, 8, -7, 0.9], [10, 9.5, -10, 0.75], [14, 5.8, 8, 0.7]];
    for (const [x, y, z, s] of islands) {
      spec.meshes.push({ kind: 'cylinder', radiusTop: 4.2 * s, radiusBottom: 1.2 * s, height: 4.5 * s, radialSegments: 24, position: [x, y - 2.0 * s, z], materialId: islandMat.id });
      spec.meshes.push({ kind: 'cylinder', radius: 4.4 * s, height: 0.28, radialSegments: 36, position: [x, y + 0.3, z], materialId: grassMat.id });
      spec.meshes.push({ kind: 'sphere', radius: 1.4 * s, scale: [1.8, 0.38, 0.9], position: [x + 2.0 * s, y - 2.8 * s, z - 1.6 * s], materialId: cloudMat.id });
    }
    ensureMaterial(spec, WOOD);
    spec.meshes.push({ kind: 'box', size: [1.8, 1.25, 1.8], position: [0.8, 7.1, -0.4], materialId: 'cabin_wood' });
    spec.meshes.push({ kind: 'cone', radius: 1.45, height: 1.0, position: [0.8, 8.25, -0.4], materialId: 'cabin_wood' });
  },
  'scene/bedroom': (node, spec) => {
    const wallMat = { id: 'room_wall', baseColor: [0.82, 0.78, 0.72], roughness: 0.9, texture: 'concrete', uvScale: [8, 5] };
    const bedMat = { id: 'bed_blanket', baseColor: [0.35, 0.48, 0.88], roughness: 0.78 };
    const toyRed = { id: 'toy_red', baseColor: [0.9, 0.08, 0.05], roughness: 0.5, clearcoat: 0.2 };
    const toyYellow = { id: 'toy_yellow', baseColor: [1, 0.82, 0.22], roughness: 0.48, clearcoat: 0.2 };
    ensureMaterial(spec, wallMat);
    ensureMaterial(spec, bedMat);
    ensureMaterial(spec, WOOD);
    ensureMaterial(spec, ACCENT_WINDOW);
    ensureMaterial(spec, toyRed);
    ensureMaterial(spec, toyYellow);
    spec.meshes.push({ kind: 'box', size: [16, 5, 0.35], position: [0, 2.5, -6], materialId: wallMat.id });
    spec.meshes.push({ kind: 'box', size: [0.35, 5, 12], position: [-8, 2.5, 0], materialId: wallMat.id });
    spec.meshes.push({ kind: 'box', size: [0.35, 5, 12], position: [8, 2.5, 0], materialId: wallMat.id });
    spec.meshes.push({ kind: 'box', size: [5.2, 0.7, 3.4], position: [-3.5, 0.55, -1.2], materialId: 'cabin_wood' });
    spec.meshes.push({ kind: 'box', size: [4.8, 0.42, 3.0], position: [-3.5, 1.18, -1.2], materialId: bedMat.id });
    spec.meshes.push({ kind: 'box', size: [4.0, 0.65, 0.45], position: [-3.9, 1.45, -2.7], materialId: 'window_warm' });
    for (let i = 0; i < 8; i++) {
      const x = 1.5 + (i % 4) * 1.1;
      const z = 1.2 + Math.floor(i / 4) * 1.1;
      const mat = i % 2 ? toyYellow.id : toyRed.id;
      spec.meshes.push({ kind: i % 3 === 0 ? 'sphere' : 'box', size: [0.5, 0.5, 0.5], radius: 0.32, position: [x, 0.32, z], rotation: [0, i * 0.4, 0], materialId: mat });
    }
  },
  'scene/coral-reef': (node, spec) => {
    ensureMaterial(spec, CORAL_PINK);
    ensureMaterial(spec, CORAL_BLUE);
    const kelpMat = { id: 'kelp_green', baseColor: [0.08, 0.38, 0.25], roughness: 0.82, texture: 'leaves', uvScale: [2, 6], subsurface: 0.4, fogStrength: 0.5 };
    ensureMaterial(spec, kelpMat);
    const rng = mulberry32(node.params.seed + 701);
    for (let i = 0; i < 18; i++) {
      const x = -12 + rng() * 24;
      const z = -10 + rng() * 22;
      const h = 0.6 + rng() * 1.8;
      const mat = i % 3 === 0 ? CORAL_BLUE.id : CORAL_PINK.id;
      spec.meshes.push({ kind: 'cylinder', radiusTop: 0.16 + rng() * 0.12, radiusBottom: 0.28 + rng() * 0.2, height: h, radialSegments: 7, position: [x, h / 2, z], rotation: [(rng() - 0.5) * 0.35, rng() * Math.PI, (rng() - 0.5) * 0.35], materialId: mat });
      if (i % 4 === 0) spec.meshes.push({ kind: 'sphere', radius: 0.55 + rng() * 0.4, scale: [1, 0.45, 1], position: [x + 0.5, 0.35, z - 0.4], materialId: mat });
    }
    spec.scatters.push({
      shape: 'cylinder',
      radius: 1,
      height: 1,
      materialId: kelpMat.id,
      scaleRange: [0.08, 0.16],
      heightRange: [1.0, 3.2],
      layout: { kind: 'random', count: 90, width: 46, depth: 38, randomYaw: true, seed: node.params.seed + 712 },
    });
  },
  'scene/fish': (node, spec) => {
    const fishMat = { id: 'fish_glow', baseColor: [0.42, 0.95, 1], emissiveStrength: 1.8, fogStrength: 0.25, roughness: 0.35 };
    ensureMaterial(spec, fishMat);
    const rng = mulberry32(node.params.seed + 721);
    for (let i = 0; i < 22; i++) {
      const x = -10 + rng() * 20;
      const y = 1.4 + rng() * 4.2;
      const z = -8 + rng() * 16;
      spec.meshes.push({ kind: 'capsule', radius: 0.12 + rng() * 0.05, length: 0.75 + rng() * 0.35, position: [x, y, z], rotation: [0, rng() * Math.PI * 2, Math.PI / 2], materialId: fishMat.id });
    }
  },
  'scene/submarine': (node, spec) => {
    ensureMaterial(spec, RUST_METAL);
    const glassMat = { id: 'submarine_glass', baseColor: [0.32, 0.82, 1], emissiveStrength: 0.8, roughness: 0.18, transmission: 0.4, fogStrength: 0.35 };
    ensureMaterial(spec, glassMat);
    spec.meshes.push({ kind: 'capsule', radius: 1.4, length: 8.0, radialSegments: 24, capSegments: 10, position: [-2, 1.7, -3], rotation: [0, Math.PI / 2, 0], materialId: RUST_METAL.id });
    spec.meshes.push({ kind: 'cylinder', radius: 0.32, height: 2.4, radialSegments: 12, position: [-2, 3.4, -3], materialId: RUST_METAL.id });
    spec.meshes.push({ kind: 'box', size: [1.2, 0.22, 0.55], position: [-2, 4.65, -2.7], materialId: RUST_METAL.id });
    for (let i = -2; i <= 2; i++) {
      spec.meshes.push({ kind: 'sphere', radius: 0.28, position: [-2 + i * 1.2, 1.9, -1.55], materialId: glassMat.id });
    }
    spec.meshes.push({ kind: 'box', size: [2.4, 0.16, 1.2], position: [-6.5, 1.7, -3], materialId: RUST_METAL.id });
  },
  'scene/red-door': (node, spec) => {
    ensureMaterial(spec, WHITE_VOID);
    ensureMaterial(spec, DOOR_RED);
    spec.meshes.push({ kind: 'box', size: [4.0, 4.6, 0.22], position: [0, 2.3, -0.08], materialId: DOOR_RED.id });
    spec.meshes.push({ kind: 'box', size: [4.6, 0.28, 0.28], position: [0, 4.74, -0.02], materialId: WHITE_VOID.id });
    spec.meshes.push({ kind: 'box', size: [0.28, 4.9, 0.28], position: [-2.15, 2.45, -0.02], materialId: WHITE_VOID.id });
    spec.meshes.push({ kind: 'box', size: [0.28, 4.9, 0.28], position: [2.15, 2.45, -0.02], materialId: WHITE_VOID.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.14, position: [1.45, 2.25, 0.08], materialId: WHITE_VOID.id });
  },
  'scene/village': (node, spec) => {
    ensureMaterial(spec, WOOD);
    const roofMat = { id: 'village_roof', baseColor: [0.58, 0.16, 0.1], roughness: 0.86, texture: 'dirt_path', uvScale: [3, 2] };
    ensureMaterial(spec, roofMat);
    for (let i = 0; i < 5; i++) {
      const x = -10 + (i % 3) * 7;
      const z = -6 + Math.floor(i / 3) * 7;
      spec.meshes.push({ kind: 'box', size: [3.0, 2.2, 3.2], position: [x, 1.1, z], materialId: 'cabin_wood' });
      spec.meshes.push({ kind: 'cone', radius: 2.3, height: 1.3, radialSegments: 4, position: [x, 2.85, z], rotation: [0, Math.PI / 4, 0], materialId: roofMat.id });
    }
  },
  'scene/subway': (node, spec) => {
    const concreteMat = { id: 'subway_concrete', baseColor: [0.18, 0.18, 0.2], roughness: 0.86, texture: 'concrete', uvScale: [6, 6] };
    const railMat = { id: 'rail_steel', baseColor: [0.42, 0.44, 0.48], roughness: 0.32, metallic: 0.85, texture: 'metal', uvScale: [2, 12] };
    ensureMaterial(spec, concreteMat);
    ensureMaterial(spec, railMat);
    ensureMaterial(spec, NEON_BLUE);
    spec.meshes.push({ kind: 'box', size: [18, 0.4, 42], position: [0, 0.2, 0], materialId: concreteMat.id });
    spec.meshes.push({ kind: 'box', size: [0.35, 6, 42], position: [-9, 3, 0], materialId: concreteMat.id });
    spec.meshes.push({ kind: 'box', size: [0.35, 6, 42], position: [9, 3, 0], materialId: concreteMat.id });
    spec.meshes.push({ kind: 'box', size: [18, 0.3, 42], position: [0, 6.0, 0], materialId: concreteMat.id });
    for (const x of [-1.6, 1.6]) {
      spec.meshes.push({ kind: 'box', size: [0.18, 0.16, 40], position: [x, 0.52, 0], materialId: railMat.id });
    }
    for (let i = -4; i <= 4; i++) {
      spec.meshes.push({ kind: 'box', size: [5.2, 0.08, 0.32], position: [0, 0.62, i * 4.2], materialId: railMat.id });
      spec.meshes.push({ kind: 'box', size: [4.2, 0.18, 0.16], position: [0, 5.75, i * 4.2], materialId: NEON_BLUE.id });
    }
  },
  'scene/clocktower': (node, spec) => {
    const brickMat = { id: 'clocktower_stone', baseColor: [0.44, 0.38, 0.34], roughness: 0.9, texture: 'rock', uvScale: [4, 8] };
    const faceMat = { id: 'clock_face', baseColor: [0.9, 0.84, 0.68], roughness: 0.55, emissiveStrength: node.params.features?.hasLightning ? 0.8 : 0.15 };
    ensureMaterial(spec, brickMat);
    ensureMaterial(spec, faceMat);
    spec.meshes.push({ kind: 'box', size: [3.4, 12, 3.4], position: [0, 6, -3], materialId: brickMat.id });
    spec.meshes.push({ kind: 'cone', radius: 2.4, height: 3.2, radialSegments: 4, position: [0, 13.6, -3], rotation: [0, Math.PI / 4, 0], materialId: brickMat.id });
    spec.meshes.push({ kind: 'cylinder', radius: 0.9, height: 0.12, radialSegments: 32, position: [0, 9.4, -1.24], rotation: [Math.PI / 2, 0, 0], materialId: faceMat.id });
    spec.meshes.push({ kind: 'box', size: [0.12, 0.7, 0.08], position: [0, 9.48, -1.15], rotation: [0, 0, 0.4], materialId: brickMat.id });
    spec.meshes.push({ kind: 'box', size: [0.08, 0.55, 0.08], position: [0, 9.48, -1.14], rotation: [0, 0, -1.0], materialId: brickMat.id });
  },
  'scene/snowman': (node, spec) => {
    const snowMat = { id: 'snowman_snow', baseColor: [0.94, 0.96, 1], roughness: 0.62, texture: 'snow', uvScale: [3, 3] };
    const coalMat = { id: 'coal_black', baseColor: [0.02, 0.02, 0.025], roughness: 0.7 };
    const carrotMat = { id: 'carrot_orange', baseColor: [1, 0.45, 0.12], roughness: 0.55 };
    ensureMaterial(spec, snowMat);
    ensureMaterial(spec, coalMat);
    ensureMaterial(spec, carrotMat);
    spec.meshes.push({ kind: 'sphere', radius: 1.1, position: [2, 1.1, 2], materialId: snowMat.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.78, position: [2, 2.6, 2], materialId: snowMat.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.48, position: [2, 3.55, 2], materialId: snowMat.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.07, position: [1.86, 3.62, 2.42], materialId: coalMat.id });
    spec.meshes.push({ kind: 'sphere', radius: 0.07, position: [2.14, 3.62, 2.42], materialId: coalMat.id });
    spec.meshes.push({ kind: 'cone', radius: 0.08, height: 0.5, position: [2, 3.52, 2.67], rotation: [Math.PI / 2, 0, 0], materialId: carrotMat.id });
  },
  'scene/flag': (node, spec) => {
    const poleMat = { id: 'flag_pole', baseColor: [0.42, 0.42, 0.46], roughness: 0.35, metallic: 0.8 };
    const flagMat = { id: 'flag_cloth', baseColor: node.params.color?.color || [0.85, 0.1, 0.12], roughness: 0.72, sheen: 0.35 };
    ensureMaterial(spec, poleMat);
    ensureMaterial(spec, flagMat);
    spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 5.6, radialSegments: 8, position: [-5, 2.8, 1.5], materialId: poleMat.id });
    spec.meshes.push({ kind: 'plane', size: [2.4, 1.3], position: [-3.8, 4.5, 1.5], rotation: [0, Math.PI / 2, 0], materialId: flagMat.id });
  },
  'scene/stars': (node, spec) => {
    ensureMaterial(spec, STAR_GLOW);
    const rng = mulberry32(node.params.seed + 751);
    for (let i = 0; i < 70; i++) {
      const a = rng() * Math.PI * 2;
      const r = 90 + rng() * 80;
      const y = 45 + rng() * 50;
      spec.meshes.push({ kind: 'sphere', radius: 0.08 + rng() * 0.06, position: [Math.cos(a) * r, y, Math.sin(a) * r], materialId: STAR_GLOW.id });
    }
  },
  'scene/godrays': (node, spec) => {
    ensureMaterial(spec, GODRAY_GLOW);
    for (let i = 0; i < 5; i++) {
      const x = -10 + i * 5;
      spec.meshes.push({
        kind: 'plane',
        size: [3.0, 22],
        position: [x, 12, -8 - i * 1.5],
        rotation: [Math.PI / 2, 0.28, -0.18],
        materialId: GODRAY_GLOW.id,
      });
    }
  },
  'scene/world-objects': (node, spec) => {
    const objects = node.params.worldPlan?.objects || [];
    if (node.params.biome === 'room' && !objects.some(isRoomShellObject)) {
      drawImplicitRoomShell(spec, node.params);
    }
    objects.slice(0, 14).forEach((obj, groupIndex) => {
      const offsets = semanticObjectPositions(obj, groupIndex);
      offsets.forEach((offset, copyIndex) => drawSemanticObject(spec, obj, offset, node.params, copyIndex));
    });
    drawWorldEvents(spec, node.params.worldPlan);
  },
};

function isRoomShellObject(obj) {
  return obj?.assembly === 'room_set' || obj?.assembly === 'lab' || obj?.assembly === 'corridor' || obj?.kind === 'kitchen' || obj?.kind === 'library';
}

function drawImplicitRoomShell(spec, params = {}) {
  const wall = semanticMaterial(spec, 'implicit_room_wall', [0.68, 0.66, 0.62], { roughness: 0.86, texture: 'concrete', uvScale: [7, 4] });
  const floor = semanticMaterial(spec, 'implicit_room_floor', [0.38, 0.25, 0.15], { roughness: 0.84, texture: 'bark', uvScale: [8, 5] });
  const trim = semanticMaterial(spec, 'implicit_room_trim', [0.18, 0.13, 0.09], { roughness: 0.78, texture: 'bark', uvScale: [4, 2] });
  const warm = semanticMaterial(spec, 'implicit_room_warm_light', [1.0, 0.78, 0.46], { emissiveStrength: params.time === 'night' ? 2.6 : 1.6, fogStrength: 0.32 });
  spec.meshes.push({ kind: 'box', size: [15, 0.12, 11], position: [0, 0.06, 0], materialId: floor });
  spec.meshes.push({ kind: 'box', size: [15, 4.2, 0.24], position: [0, 2.1, -5.4], materialId: wall });
  spec.meshes.push({ kind: 'box', size: [0.24, 4.2, 11], position: [-7.5, 2.1, 0], materialId: wall });
  spec.meshes.push({ kind: 'box', size: [0.24, 4.2, 11], position: [7.5, 2.1, 0], materialId: wall });
  spec.meshes.push({ kind: 'box', size: [15.2, 0.18, 0.22], position: [0, 0.18, -5.25], materialId: trim });
  spec.meshes.push({ kind: 'box', size: [0.22, 0.18, 10.8], position: [-7.35, 0.18, 0], materialId: trim });
  spec.meshes.push({ kind: 'box', size: [0.22, 0.18, 10.8], position: [7.35, 0.18, 0], materialId: trim });
  spec.meshes.push({ kind: 'box', size: [4.0, 1.2, 0.08], position: [2.6, 2.55, -5.24], materialId: warm });
  for (const x of [-5.2, -3.9, 4.2, 5.5]) {
    spec.meshes.push({ kind: 'box', size: [0.72, 1.0, 0.1], position: [x, 2.35, -5.18], materialId: trim });
  }
  for (let i = 0; i < 9; i++) {
    spec.meshes.push({ kind: 'box', size: [0.045, 0.02, 10.4], position: [-6.4 + i * 1.6, 0.15, 0], materialId: trim });
  }
  for (let i = 0; i < 6; i++) {
    spec.meshes.push({ kind: 'box', size: [1.05, 0.12, 0.08], position: [-5.5 + i * 2.2, 3.55, -5.15], materialId: trim });
  }
  for (let i = 0; i < 6; i++) {
    const x = -5.7 + i * 2.25;
    spec.meshes.push({ kind: 'box', size: [0.72, 0.5, 0.07], position: [x, 1.4, -5.16], materialId: wall });
  }
  spec.meshes.push({ kind: 'sphere', radius: 0.22, position: [0, 3.65, -2.4], materialId: warm });
  spec.meshes.push({ kind: 'box', size: [5.2, 0.06, 2.8], position: [-2.1, 0.13, 1.4], materialId: trim });
}

function semanticObjectPositions(obj, groupIndex) {
  const basePositions = Array.isArray(obj.layout?.positions) && obj.layout.positions.length
    ? obj.layout.positions
    : [obj.layout?.position].filter(Array.isArray);
  const n = Math.max(1, Math.min(12, Math.max(obj.count || 1, basePositions.length || 0)));
  if (!basePositions.length) return semanticOffsets(groupIndex, n);

  const out = [];
  const spread = obj.layout?.spread ?? (n === 1 ? 0 : 2.4);
  for (let i = 0; i < n; i++) {
    const base = basePositions[i % basePositions.length];
    const side = i - (n - 1) / 2;
    const vertical = hasMod(obj, 'floating') ? Math.min(i * 0.18, 0.7) : 0;
    out.push([
      base[0] + side * spread,
      base[1] + vertical,
      base[2] + (i % 2) * 0.9,
    ]);
  }
  return out;
}

function drawSemanticObject(spec, obj, pos, params, copyIndex = 0) {
  if (shouldDrawPrimitiveProgram(obj)) {
    drawPrimitiveProgram(spec, obj, pos);
    drawConceptGraphDetails(spec, obj, pos);
    return;
  }
  switch (obj.kind) {
    case 'hourglass': drawHourglass(spec, obj, pos); break;
    case 'eclipse': drawEclipse(spec, obj, pos); break;
    case 'robot': drawRobot(spec, obj, pos); break;
    case 'portal': drawPortal(spec, obj, pos); break;
    case 'door': drawDoorSet(spec, obj, pos, copyIndex); break;
    case 'kitchen': drawKitchen(spec, obj, pos); break;
    case 'table': drawTable(spec, obj, pos); break;
    case 'library': drawLibrary(spec, obj, pos); break;
    case 'candles': drawCandles(spec, obj, pos); break;
    case 'spaceship_corridor': drawSpaceshipCorridor(spec, obj, pos); break;
    case 'ziggurat': drawZiggurat(spec, obj, pos); break;
    case 'gas_station': drawGasStation(spec, obj, pos); break;
    case 'castle': drawCastle(spec, obj, pos); break;
    case 'moat': drawMoatAssembly(spec, obj, pos); break;
    case 'drawbridge': drawDrawbridgeAssembly(spec, obj, pos); break;
    case 'fountain': drawFountainAssembly(spec, obj, pos); break;
    case 'window': drawWindowAssembly(spec, obj, pos); break;
    case 'toy': drawToyAssembly(spec, obj, pos, copyIndex); break;
    case 'maze': drawMaze(spec, obj, pos); break;
    case 'garden': drawGarden(spec, obj, pos); break;
    case 'island': drawIsland(spec, obj, pos); break;
    case 'palm_tree': drawPalm(spec, obj, pos); break;
    case 'airplane': drawAirplane(spec, obj, pos); break;
    case 'research_base': drawResearchBase(spec, obj, pos); break;
    case 'shrine_gate': drawShrineGate(spec, obj, pos); break;
    case 'bamboo': drawBamboo(spec, obj, pos); break;
    case 'city_blocks': drawUrbanBlockAssembly(spec, obj, pos); break;
    case 'building': drawUrbanBlockAssembly(spec, obj, pos); break;
    default: drawAssemblyObject(spec, obj, pos, params); break;
  }
  drawConceptGraphDetails(spec, obj, pos);
}

function shouldDrawPrimitiveProgram(obj) {
  if (!obj?.primitiveProgram) return false;
  if (obj.primitiveProgram.force) return true;
  return false;
}

function drawPrimitiveProgram(spec, obj, [x, y, z]) {
  const program = obj.primitiveProgram;
  const materialIds = {};
  for (const [role, mat] of Object.entries(program.materials || {})) {
    const id = `semantic_program_${safeMaterialId(program.objectKind || obj.kind)}_${safeMaterialId(role)}`;
    materialIds[role] = ensureMaterial(spec, {
      id,
      baseColor: mat.baseColor || [0.58, 0.58, 0.56],
      roughness: mat.roughness ?? 0.72,
      metallic: mat.metallic ?? 0.04,
      emissiveStrength: mat.emissiveStrength ?? 0,
      fogStrength: mat.fogStrength ?? 0.5,
      transmission: mat.transmission ?? 0,
      clearcoat: mat.clearcoat ?? 0,
    });
  }
  ensurePrimitiveCompatibilityMaterials(spec, obj, program);
  const scale = primitiveProgramScale(obj);
  for (const part of program.parts || []) {
    const mesh = primitivePartToMesh(part, [x, y, z], scale, materialIds[part.materialRole] || materialIds.body);
    if (mesh) spec.meshes.push(mesh);
  }

  if (spec.solver) {
    spec.solver.constraints.push({
      targetId: obj.id,
      position: [x, y, z],
      force: program.force || null,
      mass: program.mass || 1.0,
      boundary: program.boundary || 'grid_aligned',
    });
  }
}

function ensurePrimitiveCompatibilityMaterials(spec, obj, program) {
  const assembly = obj?.assembly || program?.assembly || 'prop';
  const kind = obj?.kind || program?.objectKind || 'object';
  const body = program?.materials?.body?.baseColor || [0.58, 0.58, 0.56];
  const dark = program?.materials?.dark?.baseColor || [0.12, 0.12, 0.12];
  const glow = program?.materials?.emissive?.baseColor || [0.3, 0.9, 1.0];
  const aliases = [];
  if (assembly === 'creature' || kind === 'creature') aliases.push(['semantic_creature_body', body, { roughness: 0.72 }]);
  if (assembly === 'tower' || kind === 'tower' || kind === 'turbine') aliases.push(['semantic_tower_stone', body, { roughness: 0.82, texture: 'rock' }]);
  if (kind === 'turbine' || /turbine/.test(String(obj?.phrase || ''))) aliases.push(['semantic_turbine_blade', [0.82, 0.84, 0.82], { roughness: 0.45, metallic: 0.2 }]);
  if (assembly === 'machine') aliases.push(['semantic_machine_metal', dark, { roughness: 0.45, metallic: 0.65 }], ['semantic_machine_glow', glow, { emissiveStrength: 2.4, fogStrength: 0.28 }]);
  if (assembly === 'stairs') aliases.push(['semantic_stair_stone', body, { roughness: 0.84, texture: 'rock' }]);
  if (assembly === 'urban_block') aliases.push(['semantic_city_building', body, { roughness: 0.78, texture: 'concrete' }], ['semantic_city_window_warm', [1.0, 0.78, 0.42], { emissiveStrength: 1.8, fogStrength: 0.35 }]);
  if (assembly === 'terminal') aliases.push(['semantic_station_concrete', body, { roughness: 0.74, texture: 'concrete' }], ['semantic_station_steel', dark, { roughness: 0.38, metallic: 0.62 }]);
  if (assembly === 'furniture') aliases.push(['semantic_furniture_wood', body, { roughness: 0.82, texture: 'bark' }]);
  if (assembly === 'market') aliases.push(['semantic_market_wood', body, { roughness: 0.82, texture: 'bark' }], ['semantic_market_cloth', [0.74, 0.18, 0.16], { roughness: 0.88 }]);
  if (assembly === 'ship') aliases.push(['semantic_ship_wood', body, { roughness: 0.82, texture: 'bark' }], ['semantic_ship_sail', [0.78, 0.74, 0.66], { roughness: 0.9 }]);
  if (assembly === 'vehicle' || kind === 'vehicle') aliases.push(['semantic_vehicle_body', body, { roughness: 0.52, metallic: 0.38 }]);
  if (assembly === 'plant' || assembly === 'tree') aliases.push(['semantic_tree_bark', [0.28, 0.17, 0.1], { roughness: 0.9, texture: 'bark' }], ['semantic_tree_leaves', [0.16, 0.44, 0.18], { roughness: 0.82 }], ['semantic_plant_green', [0.18, 0.48, 0.18], { roughness: 0.82 }]);
  for (const [id, color, opts] of aliases) semanticMaterial(spec, id, color, opts);
}

function drawConceptGraphDetails(spec, obj, [x, y, z]) {
  const program = obj?.conceptProgram;
  const detailParts = Array.isArray(program?.detailParts) ? program.detailParts.slice(0, 8) : [];
  if (!detailParts.length) return;
  const materials = conceptDetailMaterials(spec, obj, program);
  const scale = conceptDetailScale(obj);
  for (const part of detailParts) {
    const materialId = materials[part.materialRole] || materials.accent || materials.trim;
    const mesh = primitivePartToMesh(part, [x, y, z], scale, materialId);
    if (mesh) {
      mesh.semanticPartId = part.partId || null;
      spec.meshes.push(mesh);
    }
  }
}

function drawWorldEvents(spec, worldPlan) {
  const events = worldPlan?.eventGraph?.events || [];
  if (!events.length) return;
  const byKind = new Map((worldPlan.objects || []).map((obj) => [obj.kind, obj]));
  for (const event of events.slice(0, 4)) {
    if (event.action === 'strike') drawStrikeEvent(spec, event, byKind);
    else if (event.action === 'chasing') drawChaseEvent(spec, event, byKind);
    else if (event.action === 'waiting') drawWaitingEvent(spec, event, byKind);
    else if (event.action === 'flying') drawHoverEvent(spec, event, byKind);
    else if (event.action === 'burning') drawBurningEvent(spec, event, byKind);
  }
}

function drawStrikeEvent(spec, event, byKind) {
  const target = eventParticipantObject(event, byKind, 'target');
  const p = target?.layout?.position || [0, 0, -2];
  const bolt = semanticMaterial(spec, 'event_lightning_bolt', [0.72, 0.88, 1.0], { emissiveStrength: 7.0, fogStrength: 0.12, texture: 'neon' });
  const glow = semanticMaterial(spec, 'event_lightning_impact', [0.95, 0.98, 1.0], { emissiveStrength: 5.4, fogStrength: 0.16 });
  for (let i = 0; i < 5; i++) {
    const x = p[0] + (i % 2 ? 0.35 : -0.25);
    const z = p[2] + (i % 2 ? -0.18 : 0.22);
    spec.meshes.push({ kind: 'box', size: [0.08, 1.35, 0.08], position: [x, p[1] + 7.4 - i * 1.15, z], rotation: [0, 0, i % 2 ? 0.34 : -0.32], materialId: bolt });
  }
  spec.meshes.push({ kind: 'sphere', radius: 0.42, position: [p[0], p[1] + 2.2, p[2]], materialId: glow });
}

function drawChaseEvent(spec, event, byKind) {
  const actor = eventParticipantObject(event, byKind, 'actor');
  const target = eventParticipantObject(event, byKind, 'target');
  const ap = actor?.layout?.position || [-3, 0, 1];
  const tp = target?.layout?.position || [2.5, 0, -0.4];
  const trail = semanticMaterial(spec, 'event_chase_trail', [0.62, 0.54, 0.42], { roughness: 0.95, fogStrength: 0.7 });
  const urgency = semanticMaterial(spec, 'event_chase_urgency', [1.0, 0.42, 0.18], { emissiveStrength: 1.8, fogStrength: 0.35 });
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    spec.meshes.push({
      kind: 'sphere',
      radius: 0.08 + i * 0.015,
      position: [
        ap[0] * (1 - t) + tp[0] * t,
        0.16 + i * 0.04,
        ap[2] * (1 - t) + tp[2] * t + Math.sin(i) * 0.18,
      ],
      materialId: i === 5 ? urgency : trail,
    });
  }
}

function drawWaitingEvent(spec, event, byKind) {
  const location = eventParticipantObject(event, byKind, 'location') || eventParticipantObject(event, byKind, 'target');
  const p = location?.layout?.position || [0, 0, -1.5];
  const body = semanticMaterial(spec, 'event_waiting_people', [0.18, 0.2, 0.22], { roughness: 0.78 });
  const head = semanticMaterial(spec, 'event_waiting_faces', [0.62, 0.48, 0.36], { roughness: 0.72 });
  for (let i = 0; i < 5; i++) {
    const x = p[0] - 2.4 + i * 0.75;
    const z = p[2] + 2.4 + (i % 2) * 0.35;
    spec.meshes.push({ kind: 'cylinder', radius: 0.13, height: 0.75, radialSegments: 8, position: [x, 0.48, z], materialId: body });
    spec.meshes.push({ kind: 'sphere', radius: 0.16, position: [x, 0.98, z], materialId: head });
  }
}

function drawHoverEvent(spec, event, byKind) {
  const actor = eventParticipantObject(event, byKind, 'actor');
  if (!actor) return;
  const p = actor.layout?.position || [0, 0, 0];
  const lift = semanticMaterial(spec, 'event_hover_mist', [0.68, 0.82, 1.0], { emissiveStrength: 0.5, fogStrength: 0.2 });
  for (let i = 0; i < 4; i++) {
    spec.meshes.push({ kind: 'torus', majorRadius: 0.6 + i * 0.35, minorRadius: 0.018, position: [p[0], p[1] + 0.16 + i * 0.22, p[2]], materialId: lift });
  }
}

function drawBurningEvent(spec, event, byKind) {
  const target = eventParticipantObject(event, byKind, 'target');
  const p = target?.layout?.position || [0, 0, 0];
  const fire = ensureMaterial(spec, ACCENT_FIRE);
  for (let i = 0; i < 5; i++) {
    spec.meshes.push({ kind: 'cone', radius: 0.18 + i * 0.035, height: 0.7 + i * 0.14, radialSegments: 8, position: [p[0] - 0.8 + i * 0.4, p[1] + 0.48, p[2] + 0.75], materialId: fire });
  }
}

function eventParticipantObject(event, byKind, role) {
  const part = (event.participants || []).find((p) => p.role === role);
  return part?.kind ? byKind.get(part.kind) : null;
}

function conceptDetailMaterials(spec, obj, program) {
  const base = obj.color || materialColorForBias(program?.materialBiases || []) || [0.62, 0.62, 0.58];
  const stem = safeMaterialId(`${program?.blueprintId || obj.kind || 'object'}_${obj.kind || 'object'}`);
  return {
    accent: semanticMaterial(spec, `concept_${stem}_accent`, base, { roughness: 0.58, clearcoat: 0.18 }),
    trim: semanticMaterial(spec, `concept_${stem}_trim`, [0.22, 0.22, 0.22], { roughness: 0.5, metallic: materialHasBias(program, 'metal') ? 0.55 : 0.08, texture: materialHasBias(program, 'metal') ? 'metal' : undefined }),
    dark: semanticMaterial(spec, `concept_${stem}_dark`, [0.055, 0.055, 0.06], { roughness: 0.72 }),
    glow: semanticMaterial(spec, `concept_${stem}_glow`, glowColorFor(obj, program), { emissiveStrength: 2.3, texture: 'neon', fogStrength: 0.28 }),
    glass: semanticMaterial(spec, `concept_${stem}_glass`, [0.52, 0.78, 0.96], { roughness: 0.08, transmission: 0.42, clearcoat: 0.62, fogStrength: 0.24 }),
    foliage: semanticMaterial(spec, `concept_${stem}_foliage`, [0.16, 0.46, 0.2], { roughness: 0.86, texture: 'leaves', subsurface: 0.3 }),
  };
}

function conceptDetailScale(obj) {
  if (hasMod(obj, 'giant')) return 1.35;
  if (hasMod(obj, 'tiny')) return 0.65;
  if (obj.assembly === 'urban_block' || obj.assembly === 'terminal' || obj.assembly === 'fortified') return 1.2;
  return 1.0;
}

function materialColorForBias(biases) {
  const set = new Set(biases || []);
  for (const bias of set) {
    if (String(bias).startsWith('color:')) return String(bias).slice(6);
  }
  if (set.has('stone')) return [0.52, 0.5, 0.46];
  if (set.has('wood')) return [0.42, 0.24, 0.12];
  if (set.has('metal')) return [0.5, 0.52, 0.55];
  if (set.has('glass')) return [0.55, 0.78, 0.92];
  if (set.has('foliage')) return [0.16, 0.46, 0.18];
  if (set.has('neon')) return [0.25, 0.85, 1.0];
  return null;
}

function materialHasBias(program, bias) {
  return Array.isArray(program?.materialBiases) && program.materialBiases.includes(bias);
}

function glowColorFor(obj, program) {
  if (obj?.color) return obj.color;
  if (materialHasBias(program, 'neon')) return [0.28, 0.82, 1.0];
  if (materialHasBias(program, 'wood')) return [1.0, 0.68, 0.32];
  return [1.0, 0.82, 0.42];
}

function primitiveProgramScale(obj) {
  if (hasMod(obj, 'giant')) return 1.8;
  if (hasMod(obj, 'tiny')) return 0.55;
  return obj.assembly === 'prop' ? 0.9 : 1.0;
}

function primitivePartToMesh(part, origin, scale, materialId) {
  if (!part?.kind || !materialId) return null;
  const offset = Array.isArray(part.position) ? part.position : [0, 0, 0];
  const mesh = {
    kind: part.kind,
    position: [
      origin[0] + offset[0] * scale,
      origin[1] + offset[1] * scale,
      origin[2] + offset[2] * scale,
    ],
    materialId,
  };
  if (part.rotation) mesh.rotation = part.rotation;
  if (part.size) mesh.size = scaleVec(part.size, scale);
  for (const key of ['radius', 'radiusTop', 'radiusBottom', 'height', 'length', 'majorRadius', 'minorRadius']) {
    if (part[key] != null) mesh[key] = part[key] * scale;
  }
  for (const key of ['radialSegments', 'tubularSegments']) {
    if (part[key] != null) mesh[key] = part[key];
  }
  if (part.scale) mesh.scale = scaleVec(part.scale, scale);
  return mesh;
}

function scaleVec(value, scale) {
  return Array.isArray(value) ? value.map((v) => v * scale) : value * scale;
}

function drawHourglass(spec, obj, [x, y, z]) {
  const frame = semanticMaterial(spec, 'hourglass_frame', obj.color || 'gold', { roughness: 0.35, metallic: 0.55 });
  const glass = semanticMaterial(spec, 'hourglass_glass', [0.7, 0.9, 1.0], { roughness: 0.08, transmission: 0.55, clearcoat: 0.8, fogStrength: 0.25 });
  const sand = semanticMaterial(spec, 'hourglass_sand', [0.92, 0.72, 0.38], { roughness: 0.9, texture: 'sand', uvScale: [2, 2] });
  const s = hasMod(obj, 'giant') ? 1.6 : 1;
  spec.meshes.push({ kind: 'cylinder', radius: 1.15 * s, height: 0.18 * s, radialSegments: 24, position: [x, y + 0.1 * s, z], materialId: frame });
  spec.meshes.push({ kind: 'cylinder', radius: 1.15 * s, height: 0.18 * s, radialSegments: 24, position: [x, y + 4.7 * s, z], materialId: frame });
  for (const dx of [-0.9, 0.9]) for (const dz of [-0.9, 0.9]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.08 * s, height: 4.6 * s, radialSegments: 8, position: [x + dx * s, y + 2.4 * s, z + dz * s], materialId: frame });
  }
  spec.meshes.push({ kind: 'cone', radius: 0.95 * s, height: 2.0 * s, radialSegments: 32, position: [x, y + 1.45 * s, z], rotation: [Math.PI, 0, 0], materialId: glass });
  spec.meshes.push({ kind: 'cone', radius: 0.95 * s, height: 2.0 * s, radialSegments: 32, position: [x, y + 3.35 * s, z], materialId: glass });
  spec.meshes.push({ kind: 'cone', radius: 0.62 * s, height: 0.7 * s, radialSegments: 24, position: [x, y + 0.62 * s, z], materialId: sand });
  spec.meshes.push({ kind: 'sphere', radius: 0.08 * s, position: [x, y + 2.4 * s, z], materialId: sand });
}

function drawEclipse(spec, obj, [x, y, z]) {
  const corona = semanticMaterial(spec, 'eclipse_corona', obj.color || 'green', { emissiveStrength: 3.2, fogStrength: 0 });
  const occluder = semanticMaterial(spec, 'eclipse_black', 'black', { roughness: 0.4 });
  spec.meshes.push({ kind: 'sphere', radius: 4.2, position: [x - 24, y + 42, z - 84], materialId: corona });
  spec.meshes.push({ kind: 'sphere', radius: 3.2, position: [x - 23.6, y + 42.1, z - 83.5], materialId: occluder });
}

function drawRobot(spec, obj, [x, y, z]) {
  const body = semanticMaterial(spec, 'robot_body', obj.color || (hasMod(obj, 'rusted') ? [0.48, 0.22, 0.12] : 'silver'), { roughness: 0.52, metallic: 0.65, texture: 'metal', uvScale: [2, 2] });
  const glow = semanticMaterial(spec, 'robot_eye_glow', 'cyan', { emissiveStrength: 2.4, fogStrength: 0.3 });
  const tilt = hasMod(obj, 'broken') ? 0.35 : 0;
  spec.meshes.push({ kind: 'box', size: [1.6, 2.2, 0.9], position: [x, y + 1.4, z], rotation: [0, 0, tilt], materialId: body });
  spec.meshes.push({ kind: 'box', size: [1.15, 0.9, 0.85], position: [x, y + 2.95, z], rotation: [0, 0, tilt], materialId: body });
  spec.meshes.push({ kind: 'sphere', radius: 0.1, position: [x - 0.28, y + 3.05, z + 0.46], materialId: glow });
  spec.meshes.push({ kind: 'sphere', radius: 0.1, position: [x + 0.28, y + 3.05, z + 0.46], materialId: glow });
  for (const side of [-1, 1]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.14, height: 1.6, radialSegments: 8, position: [x + side * 1.05, y + 1.3, z], rotation: [0.4, 0, side * 0.15], materialId: body });
    spec.meshes.push({ kind: 'cylinder', radius: 0.16, height: 1.4, radialSegments: 8, position: [x + side * 0.42, y + 0.15, z], rotation: [0.12, 0, side * 0.08], materialId: body });
  }
}

function drawPortal(spec, obj, [x, y, z]) {
  const glow = semanticMaterial(spec, 'semantic_portal_glow', obj.color || 'purple', { emissiveStrength: 4.8, texture: 'neon', fogStrength: 0.15 });
  const core = semanticMaterial(spec, 'semantic_portal_core', 'cyan', { emissiveStrength: 2.2, fogStrength: 0.25 });
  spec.meshes.push({ kind: 'torus', majorRadius: 2.2, minorRadius: 0.18, radialSegments: 48, tubularSegments: 12, rotation: [Math.PI / 2, 0, 0], position: [x, y + 2.6, z], materialId: glow });
  spec.meshes.push({ kind: 'plane', size: [3.0, 4.5], rotation: [Math.PI / 2, 0, 0], position: [x, y + 2.6, z - 0.02], materialId: core });
}

function drawDoorSet(spec, obj, [x, y, z], copyIndex) {
  if ((obj.count || 1) <= 1) return;
  const frame = semanticMaterial(spec, 'semantic_door_frame', 'white', { roughness: 0.62 });
  const door = semanticMaterial(spec, `semantic_door_${obj.color || 'red'}`, obj.color || 'red', { roughness: 0.55, clearcoat: 0.15 });
  const floatingY = hasMod(obj, 'floating') ? 2.0 + copyIndex * 0.25 : 0;
  spec.meshes.push({ kind: 'box', size: [2.2, 3.6, 0.2], position: [x, y + floatingY + 1.8, z], materialId: door });
  spec.meshes.push({ kind: 'box', size: [2.6, 0.2, 0.26], position: [x, y + floatingY + 3.7, z], materialId: frame });
  spec.meshes.push({ kind: 'sphere', radius: 0.1, position: [x + 0.75, y + floatingY + 1.8, z + 0.13], materialId: frame });
}

function drawKitchen(spec, obj, [x, y, z]) {
  const wall = semanticMaterial(spec, 'kitchen_wall', [0.78, 0.74, 0.68], { roughness: 0.88, texture: 'concrete', uvScale: [6, 4] });
  const wood = semanticMaterial(spec, 'kitchen_wood', obj.color || [0.48, 0.28, 0.15], { roughness: 0.82, texture: 'bark', uvScale: [3, 2] });
  const moon = semanticMaterial(spec, 'moon_window_glow', [0.72, 0.82, 1.0], { emissiveStrength: 1.4, fogStrength: 0.35 });
  spec.meshes.push({ kind: 'box', size: [12, 4.5, 0.28], position: [x, y + 2.25, z - 5], materialId: wall });
  spec.meshes.push({ kind: 'box', size: [0.28, 4.5, 9], position: [x - 6, y + 2.25, z - 0.5], materialId: wall });
  spec.meshes.push({ kind: 'box', size: [4.5, 0.28, 2.5], position: [x, y + 1.55, z], materialId: wood });
  for (const dx of [-1.8, 1.8]) for (const dz of [-0.8, 0.8]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 1.45, radialSegments: 6, position: [x + dx, y + 0.75, z + dz], materialId: wood });
  }
  spec.meshes.push({ kind: 'box', size: [2.4, 1.4, 0.08], position: [x + 3.2, y + 2.65, z - 4.84], materialId: moon });
}

function drawTable(spec, obj, pos) {
  const wood = semanticMaterial(spec, 'semantic_table_wood', obj.color || [0.45, 0.26, 0.14], { roughness: 0.84, texture: 'bark', uvScale: [3, 2] });
  const [x, y, z] = pos;
  spec.meshes.push({ kind: 'box', size: [3.6, 0.22, 2.0], position: [x, y + 1.2, z], materialId: wood });
  for (const dx of [-1.5, 1.5]) for (const dz of [-0.75, 0.75]) spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 1.15, radialSegments: 6, position: [x + dx, y + 0.58, z + dz], materialId: wood });
}

function drawLibrary(spec, obj, [x, y, z]) {
  const shelf = semanticMaterial(spec, 'library_shelf', [0.28, 0.16, 0.08], { roughness: 0.9, texture: 'bark', uvScale: [3, 3] });
  const bookA = semanticMaterial(spec, 'book_red', 'red', { roughness: 0.62 });
  const bookB = semanticMaterial(spec, 'book_blue', 'blue', { roughness: 0.62 });
  spec.meshes.push({ kind: 'box', size: [12, 4.2, 0.35], position: [x, y + 2.1, z - 5], materialId: shelf });
  for (let i = 0; i < 20; i++) {
    const bx = x - 5.3 + (i % 10) * 1.1;
    const by = y + 0.9 + Math.floor(i / 10) * 1.5;
    spec.meshes.push({ kind: 'box', size: [0.36, 1.0, 0.18], position: [bx, by, z - 4.75], rotation: [0, 0, (i % 3 - 1) * 0.06], materialId: i % 2 ? bookA : bookB });
  }
}

function drawCandles(spec, obj, [x, y, z]) {
  const wax = semanticMaterial(spec, 'candle_wax', 'white', { roughness: 0.72 });
  ensureMaterial(spec, ACCENT_FIRE);
  for (let i = 0; i < Math.max(3, obj.count || 1); i++) {
    const px = x + (i - 1) * 0.8;
    spec.meshes.push({ kind: 'cylinder', radius: 0.12, height: 0.65, radialSegments: 12, position: [px, y + 0.32, z], materialId: wax });
    spec.meshes.push({ kind: 'sphere', radius: 0.13, position: [px, y + 0.78, z], materialId: 'fire' });
  }
}

function drawSpaceshipCorridor(spec, obj, [x, y, z]) {
  const hull = semanticMaterial(spec, 'spaceship_hull', [0.12, 0.14, 0.18], { roughness: 0.42, metallic: 0.7, texture: 'metal', uvScale: [4, 8] });
  const blue = semanticMaterial(spec, 'warning_blue', obj.color || 'blue', { emissiveStrength: 3.4, texture: 'neon', fogStrength: 0.25 });
  spec.meshes.push({ kind: 'box', size: [9, 0.25, 34], position: [x, y + 0.12, z], materialId: hull });
  spec.meshes.push({ kind: 'box', size: [0.3, 4.5, 34], position: [x - 4.5, y + 2.25, z], materialId: hull });
  spec.meshes.push({ kind: 'box', size: [0.3, 4.5, 34], position: [x + 4.5, y + 2.25, z], materialId: hull });
  spec.meshes.push({ kind: 'box', size: [9, 0.28, 34], position: [x, y + 4.65, z], materialId: hull });
  for (let i = -3; i <= 3; i++) {
    spec.meshes.push({ kind: 'box', size: [3.5, 0.12, 0.2], position: [x, y + 4.48, z + i * 4.5], materialId: blue });
  }
}

function drawZiggurat(spec, obj, [x, y, z]) {
  const stone = semanticMaterial(spec, 'ziggurat_stone', [0.62, 0.48, 0.34], { roughness: 0.94, texture: 'rock', uvScale: [5, 3], triplanar: true });
  ensureMaterial(spec, ACCENT_FIRE);
  for (let i = 0; i < 5; i++) {
    const w = 11 - i * 1.7;
    spec.meshes.push({ kind: 'box', size: [w, 0.8, w], position: [x, y + 0.4 + i * 0.75, z], materialId: stone });
  }
  for (const dx of [-4.8, 4.8]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.16, height: 1.1, radialSegments: 8, position: [x + dx, y + 1.1, z - 5.2], materialId: stone });
    spec.meshes.push({ kind: 'sphere', radius: 0.24, position: [x + dx, y + 1.85, z - 5.2], materialId: 'fire' });
  }
}

function drawGasStation(spec, obj, [x, y, z]) {
  const concrete = semanticMaterial(spec, 'gas_concrete', [0.72, 0.7, 0.64], { roughness: 0.82, texture: 'concrete', uvScale: [5, 5] });
  const red = semanticMaterial(spec, 'gas_red', 'red', { roughness: 0.45, clearcoat: 0.35 });
  const glow = semanticMaterial(spec, 'gas_sign_glow', 'cyan', { emissiveStrength: 2.8, fogStrength: 0.3 });
  ensureMaterial(spec, ROAD);
  addRibbon(spec, 'road_asphalt', [[x - 22, y + 0.05, z + 6], [x - 5, y + 0.05, z + 4], [x + 18, y + 0.05, z + 5]], { width: 5.5, height: 0.05 });
  spec.meshes.push({ kind: 'box', size: [10, 0.35, 5], position: [x, y + 3.2, z], materialId: concrete });
  for (const dx of [-4, 4]) spec.meshes.push({ kind: 'cylinder', radius: 0.16, height: 3.0, radialSegments: 8, position: [x + dx, y + 1.6, z - 1.8], materialId: concrete });
  for (const dx of [-2.2, 2.2]) {
    spec.meshes.push({ kind: 'box', size: [0.8, 1.5, 0.8], position: [x + dx, y + 0.75, z - 1.0], materialId: red });
    spec.meshes.push({ kind: 'box', size: [0.48, 0.22, 0.08], position: [x + dx, y + 1.18, z - 0.56], materialId: glow });
  }
  spec.meshes.push({ kind: 'box', size: [4.2, 1.1, 0.18], position: [x, y + 4.05, z - 2.55], materialId: glow });
}

function drawCastle(spec, obj, [x, y, z]) {
  const stone = semanticMaterial(spec, 'castle_stone', [0.42, 0.42, 0.44], { roughness: 0.92, texture: 'rock', uvScale: [4, 5], triplanar: true });
  const shadow = semanticMaterial(spec, 'castle_dark_stone', [0.25, 0.25, 0.27], { roughness: 0.94, texture: 'rock', uvScale: [3, 4], triplanar: true });
  spec.meshes.push({ kind: 'box', size: [11, 3.2, 1.2], position: [x, y + 1.6, z], materialId: stone });
  for (let i = -4; i <= 4; i += 2) {
    spec.meshes.push({ kind: 'box', size: [0.9, 0.55, 1.28], position: [x + i, y + 3.48, z], materialId: stone });
  }
  for (const dx of [-5.2, 5.2]) {
    spec.meshes.push({ kind: 'cylinder', radius: 1.15, height: 5.2, radialSegments: 16, position: [x + dx, y + 2.6, z], materialId: stone });
    spec.meshes.push({ kind: 'cone', radius: 1.35, height: 1.4, radialSegments: 16, position: [x + dx, y + 5.9, z], materialId: stone });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      spec.meshes.push({ kind: 'box', size: [0.32, 0.42, 0.32], position: [x + dx + Math.cos(a) * 1.0, y + 5.35, z + Math.sin(a) * 1.0], materialId: stone });
    }
  }
  spec.meshes.push({ kind: 'box', size: [2.2, 5.0, 2.0], position: [x, y + 2.5, z - 2.0], materialId: stone });
  spec.meshes.push({ kind: 'box', size: [1.1, 1.6, 0.08], position: [x, y + 1.2, z + 0.64], materialId: shadow });
  for (const dx of [-3.2, -1.6, 1.6, 3.2]) {
    spec.meshes.push({ kind: 'box', size: [0.42, 0.55, 0.07], position: [x + dx, y + 2.1, z + 0.65], materialId: shadow });
  }
}

function drawMoatAssembly(spec, obj, [x, y, z]) {
  const water = semanticMaterial(spec, 'semantic_moat_water', [0.12, 0.28, 0.36], { roughness: 0.22, texture: 'water', uvScale: [8, 8], emissiveStrength: 0.18, fogStrength: 0.68 });
  const bank = semanticMaterial(spec, 'semantic_moat_bank', [0.28, 0.24, 0.18], { roughness: 0.92, texture: 'dirt_path', uvScale: [6, 3] });
  const w = 13.8;
  const d = 11.2;
  for (const dz of [-d / 2, d / 2]) {
    spec.meshes.push({ kind: 'box', size: [w, 0.09, 1.35], position: [x, y + 0.08, z + dz], materialId: water });
    spec.meshes.push({ kind: 'box', size: [w + 1.4, 0.08, 0.32], position: [x, y + 0.12, z + dz + Math.sign(dz) * 0.84], materialId: bank });
  }
  for (const dx of [-w / 2, w / 2]) {
    spec.meshes.push({ kind: 'box', size: [1.35, 0.09, d], position: [x + dx, y + 0.08, z], materialId: water });
    spec.meshes.push({ kind: 'box', size: [0.32, 0.08, d + 1.4], position: [x + dx + Math.sign(dx) * 0.84, y + 0.12, z], materialId: bank });
  }
}

function drawDrawbridgeAssembly(spec, obj, [x, y, z]) {
  const wood = semanticMaterial(spec, 'semantic_drawbridge_wood', obj.color || [0.38, 0.22, 0.12], { roughness: 0.86, texture: 'bark', uvScale: [4, 2] });
  const chain = semanticMaterial(spec, 'semantic_drawbridge_chain', [0.18, 0.18, 0.18], { roughness: 0.35, metallic: 0.8, texture: 'metal', uvScale: [2, 2] });
  spec.meshes.push({ kind: 'box', size: [3.3, 0.24, 5.0], position: [x, y + 0.22, z], materialId: wood });
  for (const dx of [-1.25, 1.25]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.045, height: 4.6, radialSegments: 6, position: [x + dx, y + 1.8, z - 0.8], rotation: [0.75, 0, 0], materialId: chain });
  }
}

function drawFountainAssembly(spec, obj, [x, y, z]) {
  const stone = semanticMaterial(spec, 'fountain_stone', [0.65, 0.62, 0.58], { roughness: 0.7, texture: 'rock', uvScale: [3, 3] });
  const water = semanticMaterial(spec, 'fountain_water', [0.18, 0.42, 0.62], { roughness: 0.18, texture: 'water', uvScale: [3, 3], emissiveStrength: 0.15, fogStrength: 0.6 });
  spec.meshes.push({ kind: 'cylinder', radiusTop: 1.6, radiusBottom: 1.8, height: 0.4, position: [x, y + 0.2, z], materialId: stone });
  spec.meshes.push({ kind: 'cylinder', radiusTop: 1.4, radiusBottom: 1.5, height: 0.6, position: [x, y + 0.7, z], materialId: water });
  spec.meshes.push({ kind: 'cylinder', radius: 0.3, height: 1.4, position: [x, y + 1.7, z], materialId: stone });
  spec.meshes.push({ kind: 'sphere', radius: 0.5, position: [x, y + 2.6, z], materialId: stone });
}

function drawWindowAssembly(spec, obj, [x, y, z]) {
  const frame = semanticMaterial(spec, 'semantic_window_frame', [0.28, 0.18, 0.1], { roughness: 0.72, texture: 'bark', uvScale: [1, 1] });
  const glow = semanticMaterial(spec, 'semantic_window_glow', obj.color || [1, 0.86, 0.56], { emissiveStrength: 1.8, texture: 'neon', fogStrength: 0.35 });
  spec.meshes.push({ kind: 'box', size: [1.65, 1.15, 0.08], position: [x, y + 2.35, z], materialId: glow });
  spec.meshes.push({ kind: 'box', size: [1.9, 1.38, 0.05], position: [x, y + 2.35, z - 0.04], materialId: frame });
}

function drawToyAssembly(spec, obj, [x, y, z], copyIndex = 0) {
  const colors = ['red', 'yellow', 'blue', 'green'];
  const mat = semanticMaterial(spec, `semantic_toy_${colors[copyIndex % colors.length]}`, obj.color || colors[copyIndex % colors.length], { roughness: 0.48, clearcoat: 0.2 });
  const kind = copyIndex % 3 === 0 ? 'sphere' : 'box';
  spec.meshes.push({ kind, size: [0.5, 0.5, 0.5], radius: 0.28, position: [x, y + 0.28, z], rotation: [0, copyIndex * 0.5, 0], materialId: mat });
}

function drawMaze(spec, obj, [x, y, z]) {
  const hedge = semanticMaterial(spec, 'maze_hedge', [0.12, 0.42, 0.18], { roughness: 0.9, texture: 'leaves', uvScale: [2, 2], subsurface: 0.25 });
  for (let i = -3; i <= 3; i++) {
    spec.meshes.push({ kind: 'box', size: [0.55, 1.5, 8.0], position: [x + i * 1.8, y + 0.75, z], materialId: hedge });
    if (i % 2 === 0) spec.meshes.push({ kind: 'box', size: [5.0, 1.5, 0.55], position: [x, y + 0.75, z + i * 1.2], materialId: hedge });
  }
}

function drawGarden(spec, obj, pos) {
  drawMaze(spec, obj, pos);
}

function drawIsland(spec, obj, [x, y, z]) {
  ensureMaterial(spec, ACCENT_LAKE);
  const sand = semanticMaterial(spec, 'semantic_island_sand', [0.88, 0.78, 0.52], { roughness: 0.78, texture: 'sand', uvScale: [6, 6] });
  spec.meshes.push({ kind: 'cylinder', radius: 9.0, height: 0.08, radialSegments: 64, position: [x, y + 0.02, z], materialId: 'lake_water' });
  spec.meshes.push({ kind: 'cylinder', radius: 4.0, height: 0.35, radialSegments: 48, position: [x, y + 0.22, z], materialId: sand });
}

function drawPalm(spec, obj, [x, y, z]) {
  const trunk = semanticMaterial(spec, 'semantic_palm_bark', [0.52, 0.34, 0.18], { roughness: 0.9, texture: 'bark', uvScale: [2, 4] });
  const leaves = semanticMaterial(spec, 'semantic_palm_frond', [0.16, 0.48, 0.18], { roughness: 0.84, texture: 'leaves', uvScale: [2, 2], subsurface: 0.35 });
  spec.meshes.push({ kind: 'cylinder', radiusTop: 0.18, radiusBottom: 0.32, height: 4.2, radialSegments: 10, position: [x, y + 2.1, z], rotation: [0.1, 0, -0.12], materialId: trunk });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    spec.meshes.push({ kind: 'cone', radius: 0.36, height: 2.8, radialSegments: 8, position: [x + Math.cos(a) * 0.9, y + 4.25, z + Math.sin(a) * 0.9], rotation: [Math.PI / 2, 0, -a], materialId: leaves });
  }
}

function drawAirplane(spec, obj, [x, y, z]) {
  const metal = semanticMaterial(spec, 'airplane_metal', hasMod(obj, 'crashed') ? [0.52, 0.48, 0.42] : 'silver', { roughness: 0.55, metallic: 0.65, texture: 'metal', uvScale: [4, 2] });
  spec.meshes.push({ kind: 'capsule', radius: 0.55, length: 5.8, radialSegments: 16, position: [x, y + 0.8, z], rotation: [0, Math.PI / 2, hasMod(obj, 'crashed') ? -0.2 : 0], materialId: metal });
  spec.meshes.push({ kind: 'box', size: [4.8, 0.12, 1.0], position: [x, y + 0.82, z], rotation: [0, 0.05, hasMod(obj, 'crashed') ? -0.18 : 0], materialId: metal });
  spec.meshes.push({ kind: 'box', size: [0.1, 1.1, 1.5], position: [x - 3.0, y + 1.25, z], materialId: metal });
}

function drawResearchBase(spec, obj, [x, y, z]) {
  const wall = semanticMaterial(spec, 'base_wall', [0.82, 0.86, 0.88], { roughness: 0.62, texture: 'concrete', uvScale: [4, 4] });
  const dish = semanticMaterial(spec, 'satellite_dish', 'silver', { roughness: 0.34, metallic: 0.85 });
  spec.meshes.push({ kind: 'box', size: [6.5, 2.2, 3.4], position: [x, y + 1.1, z], materialId: wall });
  spec.meshes.push({ kind: 'sphere', radius: 1.6, scale: [1.4, 0.65, 1], position: [x - 4.4, y + 1.3, z + 0.6], materialId: wall });
  spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 3.0, radialSegments: 8, position: [x + 4.0, y + 1.5, z], materialId: dish });
  spec.meshes.push({ kind: 'sphere', radius: 0.9, scale: [1, 0.16, 1], position: [x + 4.0, y + 3.0, z], rotation: [0.75, 0, 0], materialId: dish });
}

function drawShrineGate(spec, obj, [x, y, z]) {
  const red = semanticMaterial(spec, 'torii_red', 'red', { roughness: 0.54, clearcoat: 0.15 });
  const dark = semanticMaterial(spec, 'torii_dark', [0.08, 0.04, 0.03], { roughness: 0.7 });
  spec.meshes.push({ kind: 'cylinder', radius: 0.22, height: 4.2, radialSegments: 12, position: [x - 1.7, y + 2.1, z], materialId: red });
  spec.meshes.push({ kind: 'cylinder', radius: 0.22, height: 4.2, radialSegments: 12, position: [x + 1.7, y + 2.1, z], materialId: red });
  spec.meshes.push({ kind: 'box', size: [5.2, 0.35, 0.42], position: [x, y + 4.0, z], materialId: red });
  spec.meshes.push({ kind: 'box', size: [6.2, 0.28, 0.5], position: [x, y + 4.55, z], materialId: dark });
}

function drawBamboo(spec, obj, [x, y, z]) {
  const bamboo = semanticMaterial(spec, 'bamboo_green', [0.22, 0.58, 0.22], { roughness: 0.74, texture: 'leaves', uvScale: [1, 4], subsurface: 0.35 });
  for (let i = 0; i < 10; i++) {
    const px = x + (i % 5 - 2) * 0.9;
    const pz = z + Math.floor(i / 5) * 1.0;
    spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 4.0 + (i % 3) * 0.5, radialSegments: 8, position: [px, y + 2.0, pz], materialId: bamboo });
  }
}

function drawAssemblyObject(spec, obj, pos, params) {
  if (obj?.primitiveProgram) ensurePrimitiveCompatibilityMaterials(spec, obj, obj.primitiveProgram);
  switch (obj.assembly) {
    case 'fortified': return drawCastle(spec, obj, pos);
    case 'tower': return drawTowerAssembly(spec, obj, pos);
    case 'house': return drawHouseAssembly(spec, obj, pos);
    case 'industrial': return drawIndustrialAssembly(spec, obj, pos);
    case 'sacred': return drawSacredAssembly(spec, obj, pos);
    case 'monument': return drawMonumentAssembly(spec, obj, pos);
    case 'gate': return drawGateAssembly(spec, obj, pos);
    case 'wall': return drawWallAssembly(spec, obj, pos);
    case 'urban_block': return objectHas(obj, /\b(stadium|arena)\b/) ? drawStadiumAssembly(spec, obj, pos) : drawUrbanBlockAssembly(spec, obj, pos);
    case 'market': return drawMarketAssembly(spec, obj, pos);
    case 'terminal': return drawTerminalAssembly(spec, obj, pos);
    case 'observatory': return drawObservatoryAssembly(spec, obj, pos);
    case 'lab': return drawLabAssembly(spec, obj, pos);
    case 'room_set': return drawRoomSetAssembly(spec, obj, pos);
    case 'furniture': return drawFurnitureAssembly(spec, obj, pos);
    case 'corridor': return drawSpaceshipCorridor(spec, obj, pos);
    case 'water_ring': return drawMoatAssembly(spec, obj, pos);
    case 'bridge': return drawDrawbridgeAssembly(spec, obj, pos);
    case 'stairs': return drawStairAssembly(spec, obj, pos);
    case 'fountain': return drawFountainAssembly(spec, obj, pos);
    case 'wall_feature': return drawWindowAssembly(spec, obj, pos);
    case 'toy': return drawToyAssembly(spec, obj, pos);
    case 'ship': return drawShipAssembly(spec, obj, pos);
    case 'vehicle': return drawVehicleAssembly(spec, obj, pos);
    case 'machine': return drawMachineAssembly(spec, obj, pos);
    case 'tree': return drawTreeAssembly(spec, obj, pos);
    case 'plant': return drawPlantAssembly(spec, obj, pos);
    case 'creature': return drawCreatureAssembly(spec, obj, pos);
    default: return drawGenericObject(spec, obj, pos, params);
  }
}

function drawTowerAssembly(spec, obj, [x, y, z]) {
  const stone = semanticMaterial(spec, 'semantic_tower_stone', hasMod(obj, 'metal') ? 'silver' : [0.48, 0.47, 0.44], { roughness: 0.78, metallic: hasMod(obj, 'metal') ? 0.55 : 0.05, texture: hasMod(obj, 'metal') ? 'metal' : 'rock', uvScale: [3, 8], triplanar: true });
  const cap = semanticMaterial(spec, 'semantic_tower_cap', [0.25, 0.22, 0.2], { roughness: 0.82, texture: 'rock', uvScale: [2, 2] });
  const h = hasMod(obj, 'giant') ? 14 : 9;
  const r = obj.label.includes('obelisk') || obj.phrase.includes('obelisk') ? 0.85 : 1.2;
  spec.meshes.push({ kind: 'cylinder', radiusTop: r * 0.62, radiusBottom: r, height: h, radialSegments: obj.phrase.includes('obelisk') ? 4 : 12, position: [x, y + h / 2, z], materialId: stone });
  spec.meshes.push({ kind: 'cone', radius: r * 0.78, height: 1.8, radialSegments: obj.phrase.includes('obelisk') ? 4 : 12, position: [x, y + h + 0.9, z], materialId: cap });
  if (obj.phrase.includes('mast') || obj.phrase.includes('antenna')) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 5.0, radialSegments: 8, position: [x, y + h + 3.4, z], materialId: stone });
  }
  if (/\bturbine|windmill\b/.test(obj.phrase || '')) {
    const blade = semanticMaterial(spec, 'semantic_turbine_blade', [0.86, 0.88, 0.86], { roughness: 0.38, metallic: 0.28, texture: 'metal', uvScale: [1, 3] });
    const hubY = y + h + 0.3;
    spec.meshes.push({ kind: 'cylinder', radius: 0.28, height: 0.9, radialSegments: 18, rotation: [Math.PI / 2, 0, 0], position: [x, hubY, z + 0.62], materialId: blade });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      spec.meshes.push({
        kind: 'box',
        size: [0.22, 3.2, 0.12],
        position: [x + Math.cos(a) * 1.25, hubY + Math.sin(a) * 1.25, z + 1.05],
        rotation: [0, 0, a],
        materialId: blade,
      });
    }
  }
}

function drawStairAssembly(spec, obj, [x, y, z]) {
  const step = semanticMaterial(spec, 'semantic_stair_stone', hasMod(obj, 'metal') ? [0.52, 0.54, 0.56] : [0.55, 0.53, 0.5], { roughness: 0.82, metallic: hasMod(obj, 'metal') ? 0.45 : 0.04, texture: hasMod(obj, 'metal') ? 'metal' : 'rock', uvScale: [3, 2], triplanar: true });
  const rail = semanticMaterial(spec, 'semantic_stair_rail', [0.34, 0.35, 0.36], { roughness: 0.42, metallic: 0.65, texture: 'metal', uvScale: [1, 4] });
  const escalator = /\bescalator\b/.test(obj.phrase || '');
  const steps = escalator ? 8 : 7;
  for (let i = 0; i < steps; i++) {
    const px = x;
    const py = y + 0.16 + i * 0.18;
    const pz = z - 2.2 + i * 0.55;
    spec.meshes.push({ kind: 'box', size: [3.2, 0.32, 0.62], position: [px, py, pz], materialId: step });
  }
  for (const side of [-1, 1]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.055, height: 4.4, radialSegments: 8, rotation: [0.88, 0, 0], position: [x + side * 1.75, y + 1.1, z - 0.35], materialId: rail });
  }
  if (/\bspiral\b/.test(obj.phrase || '')) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.1, height: 4.2, radialSegments: 10, position: [x, y + 2.1, z], materialId: rail });
    for (let i = 0; i < 10; i++) {
      const a = i * 0.62;
      spec.meshes.push({ kind: 'box', size: [2.2, 0.16, 0.42], rotation: [0, a, 0], position: [x + Math.cos(a) * 0.55, y + 0.28 + i * 0.32, z + Math.sin(a) * 0.55], materialId: step });
    }
  }
}

function drawHouseAssembly(spec, obj, [x, y, z]) {
  const wall = semanticMaterial(spec, 'semantic_house_wall', hasMod(obj, 'stone') ? [0.55, 0.53, 0.48] : [0.58, 0.42, 0.28], { roughness: 0.86, texture: hasMod(obj, 'stone') ? 'rock' : 'bark', uvScale: [3, 3] });
  const roof = semanticMaterial(spec, 'semantic_house_roof', obj.color || [0.45, 0.13, 0.08], { roughness: 0.82, texture: 'dirt_path', uvScale: [3, 2] });
  const window = semanticMaterial(spec, 'semantic_house_window', [1, 0.78, 0.42], { emissiveStrength: 1.4, fogStrength: 0.4 });
  const palace = obj.phrase.includes('palace') || obj.phrase.includes('mansion') || obj.phrase.includes('manor');
  const w = palace ? 8 : 4.4;
  const d = palace ? 5.4 : 3.6;
  const h = palace ? 3.2 : 2.3;
  spec.meshes.push({ kind: 'box', size: [w, h, d], position: [x, y + h / 2, z], materialId: wall });
  spec.meshes.push({ kind: 'cone', radius: Math.max(w, d) * 0.62, height: palace ? 1.8 : 1.25, radialSegments: 4, rotation: [0, Math.PI / 4, 0], position: [x, y + h + (palace ? 0.9 : 0.62), z], materialId: roof });
  for (const dx of palace ? [-2.5, 0, 2.5] : [-1.2, 1.2]) {
    spec.meshes.push({ kind: 'box', size: [0.55, 0.38, 0.06], position: [x + dx, y + h * 0.58, z + d / 2 + 0.04], materialId: window });
  }
  if (obj.kind === 'barn') {
    spec.meshes.push({ kind: 'cylinder', radius: 0.9, height: 5.6, radialSegments: 18, position: [x + w * 0.75, y + 2.8, z - d * 0.35], materialId: wall });
    spec.meshes.push({ kind: 'cone', radius: 1.0, height: 1.0, radialSegments: 18, position: [x + w * 0.75, y + 6.1, z - d * 0.35], materialId: roof });
  }
}

function drawIndustrialAssembly(spec, obj, [x, y, z]) {
  const wall = semanticMaterial(spec, 'semantic_factory_wall', [0.34, 0.36, 0.36], { roughness: 0.78, texture: 'concrete', uvScale: [5, 4] });
  const metal = semanticMaterial(spec, 'semantic_factory_metal', [0.38, 0.4, 0.42], { roughness: 0.46, metallic: 0.65, texture: 'metal', uvScale: [3, 8] });
  const smoke = semanticMaterial(spec, 'semantic_factory_smoke', [0.22, 0.22, 0.22], { roughness: 1, fogStrength: 0.65 });
  spec.meshes.push({ kind: 'box', size: [9, 3.0, 5.0], position: [x, y + 1.5, z], materialId: wall });
  for (let i = 0; i < 3; i++) {
    const px = x - 3.2 + i * 2.6;
    spec.meshes.push({ kind: 'cylinder', radius: 0.35, height: 6.0 + i * 0.8, radialSegments: 12, position: [px, y + 3.0 + i * 0.4, z - 2.2], materialId: metal });
    spec.meshes.push({ kind: 'sphere', radius: 0.55 + i * 0.1, scale: [1.6, 0.65, 1.1], position: [px, y + 6.4 + i * 0.9, z - 2.2], materialId: smoke });
  }
}

function drawSacredAssembly(spec, obj, [x, y, z]) {
  const stone = semanticMaterial(spec, 'semantic_sacred_stone', [0.62, 0.58, 0.5], { roughness: 0.9, texture: 'rock', uvScale: [4, 5], triplanar: true });
  const glass = semanticMaterial(spec, 'semantic_sacred_glass', obj.color || [0.52, 0.24, 0.82], { emissiveStrength: 0.8, fogStrength: 0.35 });
  spec.meshes.push({ kind: 'box', size: [7.5, 3.5, 8.5], position: [x, y + 1.75, z], materialId: stone });
  spec.meshes.push({ kind: 'cone', radius: 4.8, height: 3.4, radialSegments: 4, rotation: [0, Math.PI / 4, 0], position: [x, y + 5.1, z], materialId: stone });
  spec.meshes.push({ kind: 'cylinder', radius: 0.9, height: 8.5, radialSegments: 16, position: [x - 3.8, y + 4.25, z + 3.0], materialId: stone });
  spec.meshes.push({ kind: 'cone', radius: 1.0, height: 2.2, radialSegments: 16, position: [x - 3.8, y + 9.6, z + 3.0], materialId: stone });
  spec.meshes.push({ kind: 'box', size: [1.2, 1.8, 0.08], position: [x, y + 2.2, z + 4.28], materialId: glass });
}

function drawMonumentAssembly(spec, obj, [x, y, z]) {
  const stone = semanticMaterial(spec, 'semantic_monument_stone', [0.58, 0.56, 0.52], { roughness: 0.82, texture: 'rock', uvScale: [3, 5], triplanar: true });
  spec.meshes.push({ kind: 'box', size: [3.8, 0.7, 3.8], position: [x, y + 0.35, z], materialId: stone });
  spec.meshes.push({ kind: 'box', size: [2.6, 0.55, 2.6], position: [x, y + 1.0, z], materialId: stone });
  spec.meshes.push({ kind: 'cylinder', radiusTop: 0.38, radiusBottom: 0.72, height: 5.6, radialSegments: obj.phrase.includes('obelisk') ? 4 : 12, position: [x, y + 3.95, z], materialId: stone });
}

function drawGateAssembly(spec, obj, [x, y, z]) {
  const mat = semanticMaterial(spec, 'semantic_gate_stone', [0.46, 0.44, 0.4], { roughness: 0.88, texture: 'rock', uvScale: [4, 4], triplanar: true });
  spec.meshes.push({ kind: 'box', size: [1.0, 5.0, 1.0], position: [x - 2.5, y + 2.5, z], materialId: mat });
  spec.meshes.push({ kind: 'box', size: [1.0, 5.0, 1.0], position: [x + 2.5, y + 2.5, z], materialId: mat });
  spec.meshes.push({ kind: 'box', size: [6.2, 0.85, 1.1], position: [x, y + 5.05, z], materialId: mat });
  spec.meshes.push({ kind: 'torus', majorRadius: 2.5, minorRadius: 0.18, radialSegments: 32, tubularSegments: 8, rotation: [Math.PI / 2, 0, 0], position: [x, y + 2.8, z + 0.08], materialId: mat });
}

function drawWallAssembly(spec, obj, [x, y, z]) {
  const mat = semanticMaterial(spec, 'semantic_wall_stone', [0.42, 0.42, 0.4], { roughness: 0.92, texture: 'rock', uvScale: [5, 2], triplanar: true });
  for (let i = -2; i <= 2; i++) {
    spec.meshes.push({ kind: 'box', size: [3.0, 2.2, 1.0], position: [x + i * 3.0, y + 1.1, z], materialId: mat });
    if (i % 2 === 0) spec.meshes.push({ kind: 'box', size: [1.0, 0.55, 1.05], position: [x + i * 3.0, y + 2.45, z], materialId: mat });
  }
}

function drawMarketAssembly(spec, obj, [x, y, z]) {
  const wood = semanticMaterial(spec, 'semantic_market_wood', [0.42, 0.25, 0.12], { roughness: 0.86, texture: 'bark', uvScale: [2, 2] });
  const cloth = semanticMaterial(spec, 'semantic_market_cloth', obj.color || [0.86, 0.12, 0.12], { roughness: 0.72, sheen: 0.25 });
  for (let i = 0; i < 4; i++) {
    const px = x + (i - 1.5) * 2.6;
    spec.meshes.push({ kind: 'box', size: [2.1, 0.24, 1.4], position: [px, y + 0.9, z], materialId: wood });
    spec.meshes.push({ kind: 'cone', radius: 1.55, height: 0.9, radialSegments: 4, rotation: [0, Math.PI / 4, 0], position: [px, y + 1.9, z], materialId: cloth });
  }
}

function drawTerminalAssembly(spec, obj, [x, y, z]) {
  const concrete = semanticMaterial(spec, 'semantic_station_concrete', [0.52, 0.54, 0.56], { roughness: 0.78, texture: 'concrete', uvScale: [8, 5] });
  const steel = semanticMaterial(spec, 'semantic_station_steel', [0.42, 0.44, 0.48], { roughness: 0.32, metallic: 0.85, texture: 'metal', uvScale: [3, 8] });
  const glass = semanticMaterial(spec, 'semantic_station_glass', [0.48, 0.68, 0.86], { roughness: 0.12, transmission: 0.35, clearcoat: 0.5, fogStrength: 0.25 });
  const lamp = semanticMaterial(spec, 'semantic_station_lamp', [1.0, 0.82, 0.42], { emissiveStrength: 2.1, texture: 'neon', fogStrength: 0.35 });
  ensureMaterial(spec, ROAD);
  if (obj.kind === 'airport') {
    addRibbon(spec, 'road_asphalt', [[x - 24, y + 0.04, z - 8], [x, y + 0.04, z - 8], [x + 24, y + 0.04, z - 8]], { width: 5.4, height: 0.04 });
    addRibbon(spec, 'road_asphalt', [[x - 18, y + 0.05, z + 5], [x - 2, y + 0.05, z + 2], [x + 18, y + 0.05, z + 5]], { width: 3.2, height: 0.04 });
  }
  spec.meshes.push({ kind: 'box', size: [15, 0.28, 6], position: [x, y + 0.14, z], materialId: concrete });
  spec.meshes.push({ kind: 'box', size: [13, 0.22, 4.5], position: [x, y + 4.2, z - 0.4], materialId: steel });
  for (const dx of [-5.8, -2.0, 2.0, 5.8]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.12, height: 4.0, radialSegments: 8, position: [x + dx, y + 2.1, z - 2.4], materialId: steel });
    spec.meshes.push({ kind: 'sphere', radius: 0.18, position: [x + dx, y + 3.72, z - 2.1], materialId: lamp });
  }
  spec.meshes.push({ kind: 'box', size: [8.0, 2.8, 0.2], position: [x, y + 1.8, z + 2.9], materialId: glass });
  spec.meshes.push({ kind: 'box', size: [1.2, 1.2, 0.14], position: [x - 5.5, y + 2.4, z + 3.04], materialId: lamp });
  for (const rz of [-4.5, -5.35]) {
    spec.meshes.push({ kind: 'box', size: [0.18, 0.14, 18], position: [x - 2.2, y + 0.22, z + rz], materialId: steel });
    spec.meshes.push({ kind: 'box', size: [0.18, 0.14, 18], position: [x + 2.2, y + 0.22, z + rz], materialId: steel });
  }
  if (obj.kind === 'airport') {
    spec.meshes.push({ kind: 'cylinder', radius: 0.55, height: 8.0, radialSegments: 18, position: [x + 7.2, y + 4.0, z + 1.5], materialId: concrete });
    spec.meshes.push({ kind: 'box', size: [2.4, 1.6, 2.0], position: [x + 7.2, y + 8.5, z + 1.5], materialId: glass });
    spec.meshes.push({ kind: 'box', size: [0.18, 0.08, 36], position: [x, y + 0.12, z - 8.0], materialId: lamp });
  }
}

function drawStadiumAssembly(spec, obj, [x, y, z]) {
  const concrete = semanticMaterial(spec, 'semantic_stadium_concrete', [0.58, 0.6, 0.62], { roughness: 0.78, texture: 'concrete', uvScale: [8, 5] });
  const grass = semanticMaterial(spec, 'semantic_stadium_turf', [0.08, 0.38, 0.12], { roughness: 0.86, texture: 'grass', uvScale: [8, 8] });
  const seatA = semanticMaterial(spec, 'semantic_stadium_seats_blue', [0.12, 0.2, 0.55], { roughness: 0.62 });
  const seatB = semanticMaterial(spec, 'semantic_stadium_seats_red', [0.58, 0.08, 0.1], { roughness: 0.62 });
  const light = semanticMaterial(spec, 'semantic_stadium_floodlight', [1.0, 0.93, 0.72], { emissiveStrength: 3.2, texture: 'neon', fogStrength: 0.22 });
  spec.meshes.push({ kind: 'cylinder', radiusTop: 10.5, radiusBottom: 11.5, height: 1.2, radialSegments: 48, position: [x, y + 0.6, z], materialId: concrete });
  spec.meshes.push({ kind: 'box', size: [13.0, 0.12, 6.8], position: [x, y + 1.25, z], materialId: grass });
  for (let ring = 0; ring < 3; ring++) {
    const radius = 7.2 + ring * 1.35;
    const mat = ring % 2 ? seatA : seatB;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      if (Math.abs(Math.sin(a)) < 0.12) continue;
      spec.meshes.push({
        kind: 'box',
        size: [0.85, 0.22, 0.42],
        position: [x + Math.cos(a) * radius, y + 1.58 + ring * 0.28, z + Math.sin(a) * radius],
        rotation: [0, -a, 0],
        materialId: mat,
      });
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 7.4, radialSegments: 8, position: [x + sx * 10.2, y + 3.7, z + sz * 7.2], materialId: concrete });
    spec.meshes.push({ kind: 'box', size: [1.6, 0.55, 0.22], position: [x + sx * 10.2, y + 7.4, z + sz * 7.2], rotation: [0, sx < 0 ? 0.45 : -0.45, 0], materialId: light });
  }
  if (/\bsoccer|football\b/.test(objectText(obj))) {
    const line = semanticMaterial(spec, 'semantic_stadium_lines', [0.94, 0.94, 0.9], { roughness: 0.72 });
    spec.meshes.push({ kind: 'box', size: [11.8, 0.02, 0.06], position: [x, y + 1.34, z - 3.1], materialId: line });
    spec.meshes.push({ kind: 'box', size: [11.8, 0.02, 0.06], position: [x, y + 1.34, z + 3.1], materialId: line });
    spec.meshes.push({ kind: 'box', size: [0.06, 0.02, 6.2], position: [x, y + 1.35, z], materialId: line });
  }
}

function drawUrbanBlockAssembly(spec, obj, [x, y, z]) {
  const wall = semanticMaterial(spec, 'semantic_city_building', [0.28, 0.3, 0.34], { roughness: 0.58, metallic: 0.12, texture: 'concrete', uvScale: [5, 8] });
  const dark = semanticMaterial(spec, 'semantic_city_dark', [0.08, 0.09, 0.11], { roughness: 0.7, texture: 'metal', uvScale: [3, 8] });
  const warm = semanticMaterial(spec, 'semantic_city_window_warm', [1.0, 0.76, 0.42], { emissiveStrength: 1.8, fogStrength: 0.35 });
  const cool = semanticMaterial(spec, 'semantic_city_window_cool', [0.42, 0.74, 1.0], { emissiveStrength: 1.65, fogStrength: 0.35 });
  ensureMaterial(spec, ROAD);
  const count = obj.kind === 'city_blocks' ? 9 : Math.max(1, Math.min(4, obj.count || 1));
  if (obj.kind === 'city_blocks') {
    addRibbon(spec, 'road_asphalt', [[x - 18, y + 0.04, z + 4], [x, y + 0.04, z + 4], [x + 18, y + 0.04, z + 4]], { width: 3.4, height: 0.04 });
    addRibbon(spec, 'road_asphalt', [[x - 2, y + 0.05, z - 16], [x - 2, y + 0.05, z + 16]], { width: 3.0, height: 0.04 });
  }
  for (let i = 0; i < count; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const px = x + (col - 1) * 5.6;
    const pz = z + (row - 1) * 5.2;
    const h = obj.kind === 'building' ? 8 + (i % 2) * 4 : 7 + ((i * 5) % 9);
    const w = obj.kind === 'building' ? 3.8 : 3.0 + (i % 2) * 1.1;
    const d = obj.kind === 'building' ? 3.8 : 3.2 + (i % 3) * 0.7;
    spec.meshes.push({ kind: 'box', size: [w, h, d], position: [px, y + h / 2, pz], materialId: i % 4 === 0 ? dark : wall });
    const floors = Math.max(2, Math.floor(h / 2.4));
    for (let floor = 0; floor < floors; floor++) {
      const wy = y + 1.4 + floor * 2.0;
      for (const side of [-1, 1]) {
        const wx = px + side * w * 0.24;
        spec.meshes.push({ kind: 'box', size: [0.46, 0.25, 0.07], position: [wx, wy, pz + d / 2 + 0.04], materialId: (floor + i) % 2 ? warm : cool });
      }
    }
  }
}

function drawObservatoryAssembly(spec, obj, [x, y, z]) {
  const wall = semanticMaterial(spec, 'observatory_wall', [0.64, 0.66, 0.68], { roughness: 0.7, texture: 'concrete', uvScale: [5, 4] });
  const dome = semanticMaterial(spec, 'observatory_dome', [0.82, 0.84, 0.86], { roughness: 0.35, metallic: 0.35, texture: 'metal', uvScale: [3, 3] });
  const glass = semanticMaterial(spec, 'observatory_lens', [0.42, 0.7, 1.0], { roughness: 0.08, emissiveStrength: 0.65, fogStrength: 0.2 });
  spec.meshes.push({ kind: 'cylinder', radius: 3.2, height: 3.4, radialSegments: 32, position: [x, y + 1.7, z], materialId: wall });
  spec.meshes.push({ kind: 'sphere', radius: 3.25, scale: [1, 0.55, 1], position: [x, y + 3.65, z], materialId: dome });
  spec.meshes.push({ kind: 'box', size: [0.46, 1.8, 6.6], position: [x, y + 4.05, z + 0.2], materialId: glass });
  spec.meshes.push({ kind: 'cylinder', radius: 0.38, height: 5.2, radialSegments: 18, position: [x + 0.1, y + 4.15, z + 3.5], rotation: [Math.PI / 2, 0, 0], materialId: dome });
  spec.meshes.push({ kind: 'sphere', radius: 0.52, position: [x + 0.1, y + 4.15, z + 6.2], materialId: glass });
}

function drawLabAssembly(spec, obj, [x, y, z]) {
  const wall = semanticMaterial(spec, 'lab_wall', [0.7, 0.72, 0.74], { roughness: 0.82, texture: 'concrete', uvScale: [5, 4] });
  const counter = semanticMaterial(spec, 'lab_counter', [0.18, 0.2, 0.22], { roughness: 0.45, metallic: 0.25, texture: 'metal', uvScale: [3, 2] });
  const glass = semanticMaterial(spec, 'lab_glass', [0.58, 0.86, 1.0], { roughness: 0.06, transmission: 0.5, clearcoat: 0.7, fogStrength: 0.25 });
  const fluid = semanticMaterial(spec, 'lab_fluid_glow', obj.color || 'cyan', { emissiveStrength: 2.7, texture: 'neon', fogStrength: 0.35 });
  spec.meshes.push({ kind: 'box', size: [10, 4.0, 0.25], position: [x, y + 2.0, z - 4.4], materialId: wall });
  spec.meshes.push({ kind: 'box', size: [8.5, 0.32, 2.0], position: [x, y + 1.05, z - 0.8], materialId: counter });
  for (let i = 0; i < 5; i++) {
    const px = x - 3.2 + i * 1.6;
    spec.meshes.push({ kind: 'cylinder', radius: 0.18, height: 1.4, radialSegments: 18, position: [px, y + 1.8, z - 0.8], materialId: glass });
    spec.meshes.push({ kind: 'cylinder', radius: 0.15, height: 0.62, radialSegments: 18, position: [px, y + 1.38, z - 0.8], materialId: fluid });
  }
  spec.meshes.push({ kind: 'box', size: [2.2, 1.5, 0.25], position: [x + 3.2, y + 2.2, z - 4.22], materialId: fluid });
}

function drawRoomSetAssembly(spec, obj, [x, y, z]) {
  const wall = semanticMaterial(spec, 'roomset_wall', [0.76, 0.74, 0.7], { roughness: 0.86, texture: 'concrete', uvScale: [6, 4] });
  const floor = semanticMaterial(spec, 'roomset_floor', [0.48, 0.34, 0.22], { roughness: 0.84, texture: 'bark', uvScale: [8, 4] });
  spec.meshes.push({ kind: 'box', size: [14, 0.12, 10], position: [x, y + 0.06, z], materialId: floor });
  spec.meshes.push({ kind: 'box', size: [14, 4.2, 0.24], position: [x, y + 2.1, z - 5], materialId: wall });
  spec.meshes.push({ kind: 'box', size: [0.24, 4.2, 10], position: [x - 7, y + 2.1, z], materialId: wall });

  if (obj.kind === 'classroom') return drawClassroomDetails(spec, obj, [x, y, z]);
  if (obj.kind === 'restaurant') return drawRestaurantDetails(spec, obj, [x, y, z]);
  if (obj.kind === 'office') return drawOfficeDetails(spec, obj, [x, y, z]);
  if (obj.kind === 'museum') return drawMuseumDetails(spec, obj, [x, y, z]);
  if (obj.kind === 'theater') return drawTheaterDetails(spec, obj, [x, y, z]);
  if (obj.kind === 'hospital') return drawHospitalDetails(spec, obj, [x, y, z]);
  if (objectHas(obj, /\bcourt(room)?\b/)) return drawCourtroomDetails(spec, obj, [x, y, z]);
}

function drawClassroomDetails(spec, obj, [x, y, z]) {
  const desk = semanticMaterial(spec, 'classroom_desk', [0.55, 0.32, 0.16], { roughness: 0.82, texture: 'bark', uvScale: [2, 2] });
  const board = semanticMaterial(spec, 'classroom_board', [0.04, 0.24, 0.12], { roughness: 0.68 });
  spec.meshes.push({ kind: 'box', size: [5.2, 1.45, 0.12], position: [x + 2, y + 2.25, z - 4.82], materialId: board });
  for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
    spec.meshes.push({ kind: 'box', size: [1.2, 0.2, 0.85], position: [x - 3.4 + col * 2.1, y + 0.9, z - 1.2 + row * 1.7], materialId: desk });
    spec.meshes.push({ kind: 'box', size: [0.8, 0.85, 0.18], position: [x - 3.4 + col * 2.1, y + 0.65, z - 0.55 + row * 1.7], materialId: desk });
  }
}

function drawRestaurantDetails(spec, obj, [x, y, z]) {
  const wood = semanticMaterial(spec, 'restaurant_table', [0.42, 0.24, 0.12], { roughness: 0.82, texture: 'bark', uvScale: [2, 2] });
  const warm = semanticMaterial(spec, 'restaurant_warm_light', [1.0, 0.58, 0.24], { emissiveStrength: 2.0, fogStrength: 0.35 });
  const counter = semanticMaterial(spec, 'restaurant_counter', [0.26, 0.18, 0.12], { roughness: 0.74 });
  spec.meshes.push({ kind: 'box', size: [6.0, 1.1, 0.9], position: [x + 2.5, y + 0.55, z - 4.0], materialId: counter });
  for (let i = 0; i < 4; i++) {
    const px = x - 4.2 + i * 2.8;
    spec.meshes.push({ kind: 'cylinder', radius: 0.72, height: 0.18, radialSegments: 24, position: [px, y + 0.85, z + 1.0], materialId: wood });
    spec.meshes.push({ kind: 'sphere', radius: 0.16, position: [px, y + 3.25, z + 1.0], materialId: warm });
  }
}

function drawOfficeDetails(spec, obj, [x, y, z]) {
  const desk = semanticMaterial(spec, 'office_desk', [0.34, 0.28, 0.22], { roughness: 0.78, texture: 'bark', uvScale: [2, 2] });
  const screen = semanticMaterial(spec, 'office_monitor', [0.12, 0.5, 0.9], { emissiveStrength: 1.8, texture: 'neon', fogStrength: 0.25 });
  for (let row = 0; row < 2; row++) for (let col = 0; col < 4; col++) {
    const px = x - 4.5 + col * 3.0;
    const pz = z - 1.4 + row * 3.0;
    spec.meshes.push({ kind: 'box', size: [1.8, 0.22, 1.1], position: [px, y + 0.95, pz], materialId: desk });
    spec.meshes.push({ kind: 'box', size: [0.9, 0.55, 0.08], position: [px, y + 1.45, pz - 0.38], materialId: screen });
  }
}

function drawMuseumDetails(spec, obj, [x, y, z]) {
  const frame = semanticMaterial(spec, 'museum_frame', [0.14, 0.1, 0.06], { roughness: 0.54, texture: 'bark', uvScale: [1, 1] });
  const artA = semanticMaterial(spec, 'museum_art_red', [0.86, 0.16, 0.12], { roughness: 0.62 });
  const stone = semanticMaterial(spec, 'museum_plinth', [0.78, 0.76, 0.72], { roughness: 0.78, texture: 'rock', uvScale: [2, 2] });
  for (let i = 0; i < 4; i++) {
    const px = x - 4.8 + i * 3.2;
    spec.meshes.push({ kind: 'box', size: [1.6, 1.2, 0.08], position: [px, y + 2.4, z - 4.86], materialId: artA });
    spec.meshes.push({ kind: 'box', size: [1.9, 1.5, 0.05], position: [px, y + 2.4, z - 4.91], materialId: frame });
  }
  for (const px of [x - 2.4, x + 2.4]) {
    spec.meshes.push({ kind: 'box', size: [1.2, 0.8, 1.2], position: [px, y + 0.4, z + 1.4], materialId: stone });
    spec.meshes.push({ kind: 'sphere', radius: 0.55, position: [px, y + 1.25, z + 1.4], materialId: stone });
  }
}

function drawTheaterDetails(spec, obj, [x, y, z]) {
  const curtain = semanticMaterial(spec, 'theater_curtain', [0.62, 0.04, 0.08], { roughness: 0.64, sheen: 0.35 });
  const seat = semanticMaterial(spec, 'theater_seat', [0.18, 0.04, 0.06], { roughness: 0.72 });
  const stage = semanticMaterial(spec, 'theater_stage', [0.22, 0.12, 0.06], { roughness: 0.82, texture: 'bark', uvScale: [4, 2] });
  spec.meshes.push({ kind: 'box', size: [9.5, 0.55, 3.0], position: [x + 1.2, y + 0.3, z - 3.1], materialId: stage });
  spec.meshes.push({ kind: 'box', size: [9.8, 3.2, 0.18], position: [x + 1.2, y + 2.2, z - 4.78], materialId: curtain });
  for (let row = 0; row < 3; row++) for (let col = 0; col < 6; col++) {
    spec.meshes.push({ kind: 'box', size: [0.8, 0.45, 0.65], position: [x - 5 + col * 1.6, y + 0.45 + row * 0.12, z + 0.6 + row * 1.2], materialId: seat });
  }
}

function drawHospitalDetails(spec, obj, [x, y, z]) {
  const bed = semanticMaterial(spec, 'hospital_bed', [0.88, 0.9, 0.92], { roughness: 0.58, texture: 'concrete', uvScale: [2, 2] });
  const rail = semanticMaterial(spec, 'hospital_rail', [0.72, 0.76, 0.8], { roughness: 0.28, metallic: 0.75 });
  const monitor = semanticMaterial(spec, 'hospital_monitor', [0.2, 0.95, 0.55], { emissiveStrength: 1.9, fogStrength: 0.25 });
  for (let i = 0; i < 3; i++) {
    const px = x - 4 + i * 4.0;
    spec.meshes.push({ kind: 'box', size: [2.4, 0.38, 1.2], position: [px, y + 0.78, z + 0.5], materialId: bed });
    spec.meshes.push({ kind: 'cylinder', radius: 0.04, height: 1.6, radialSegments: 6, position: [px + 1.35, y + 1.3, z - 0.2], materialId: rail });
    spec.meshes.push({ kind: 'box', size: [0.7, 0.42, 0.08], position: [px + 1.35, y + 1.9, z - 0.2], materialId: monitor });
  }
}

function drawCourtroomDetails(spec, obj, [x, y, z]) {
  const wood = semanticMaterial(spec, 'courtroom_dark_wood', [0.24, 0.12, 0.055], { roughness: 0.82, texture: 'bark', uvScale: [3, 2] });
  const brass = semanticMaterial(spec, 'courtroom_brass', [0.86, 0.58, 0.18], { roughness: 0.36, metallic: 0.72 });
  const flagRed = semanticMaterial(spec, 'courtroom_flag_red', [0.72, 0.06, 0.08], { roughness: 0.62 });
  const flagBlue = semanticMaterial(spec, 'courtroom_flag_blue', [0.06, 0.18, 0.52], { roughness: 0.62 });
  spec.meshes.push({ kind: 'box', size: [7.5, 1.35, 1.2], position: [x + 1.2, y + 1.0, z - 4.1], materialId: wood });
  spec.meshes.push({ kind: 'box', size: [2.0, 1.1, 0.8], position: [x + 1.2, y + 2.0, z - 4.45], materialId: wood });
  spec.meshes.push({ kind: 'cylinder', radius: 0.16, height: 0.8, radialSegments: 12, position: [x + 3.2, y + 2.1, z - 3.55], materialId: wood });
  spec.meshes.push({ kind: 'sphere', radius: 0.22, scale: [1.35, 0.35, 1], position: [x + 3.2, y + 2.55, z - 3.55], materialId: brass });
  for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) {
    spec.meshes.push({ kind: 'box', size: [0.9, 0.32, 0.75], position: [x - 4.4 + col * 1.8, y + 0.48, z - 0.8 + row * 1.25], materialId: wood });
  }
  for (const [dx, mat] of [[-5.4, flagBlue], [-4.75, flagRed]]) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.035, height: 2.9, radialSegments: 6, position: [x + dx, y + 2.05, z - 4.65], materialId: brass });
    spec.meshes.push({ kind: 'plane', size: [0.72, 1.1], position: [x + dx + 0.28, y + 2.75, z - 4.61], rotation: [Math.PI / 2, 0, 0], materialId: mat });
  }
}

function drawFurnitureAssembly(spec, obj, [x, y, z]) {
  const wood = semanticMaterial(spec, 'semantic_furniture_wood', obj.color || [0.42, 0.24, 0.12], { roughness: 0.82, texture: 'bark', uvScale: [2, 2] });
  if (obj.kind === 'bed') {
    const blanket = semanticMaterial(spec, 'semantic_bed_blanket', obj.color || [0.34, 0.46, 0.82], { roughness: 0.78 });
    const pillow = semanticMaterial(spec, 'semantic_bed_pillow', [0.9, 0.88, 0.82], { roughness: 0.72 });
    spec.meshes.push({ kind: 'box', size: [4.2, 0.55, 2.6], position: [x, y + 0.48, z], materialId: wood });
    spec.meshes.push({ kind: 'box', size: [3.85, 0.32, 2.28], position: [x, y + 0.92, z], materialId: blanket });
    spec.meshes.push({ kind: 'box', size: [1.3, 0.24, 0.78], position: [x - 1.15, y + 1.18, z - 0.72], materialId: pillow });
    return;
  }
  if (obj.kind === 'chair' || obj.phrase.includes('chair') || obj.phrase.includes('throne')) {
    spec.meshes.push({ kind: 'box', size: [1.4, 0.22, 1.2], position: [x, y + 0.9, z], materialId: wood });
    spec.meshes.push({ kind: 'box', size: [1.4, 1.8, 0.2], position: [x, y + 1.75, z - 0.55], materialId: wood });
    for (const dx of [-0.55, 0.55]) for (const dz of [-0.42, 0.42]) spec.meshes.push({ kind: 'cylinder', radius: 0.06, height: 0.9, radialSegments: 6, position: [x + dx, y + 0.45, z + dz], materialId: wood });
    return;
  }
  if (obj.kind === 'shelves') {
    spec.meshes.push({ kind: 'box', size: [4.0, 3.0, 0.35], position: [x, y + 1.5, z], materialId: wood });
    for (const yy of [0.75, 1.55, 2.35]) spec.meshes.push({ kind: 'box', size: [4.2, 0.12, 0.55], position: [x, y + yy, z + 0.05], materialId: wood });
    return;
  }
  return drawTable(spec, obj, [x, y, z]);
}

function drawShipAssembly(spec, obj, [x, y, z]) {
  const wood = semanticMaterial(spec, 'semantic_ship_wood', [0.38, 0.22, 0.12], { roughness: 0.86, texture: 'bark', uvScale: [4, 2] });
  const sail = semanticMaterial(spec, 'semantic_ship_sail', [0.86, 0.84, 0.76], { roughness: 0.78 });
  spec.meshes.push({ kind: 'capsule', radius: 1.1, length: 7.5, radialSegments: 18, position: [x, y + 0.7, z], rotation: [0, Math.PI / 2, 0], materialId: wood });
  spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 5.0, radialSegments: 8, position: [x, y + 3.1, z], materialId: wood });
  spec.meshes.push({ kind: 'plane', size: [2.8, 3.4], position: [x + 0.1, y + 3.4, z + 0.15], rotation: [0, Math.PI / 2, 0], materialId: sail });
}

function drawVehicleAssembly(spec, obj, [x, y, z]) {
  const body = semanticMaterial(spec, 'semantic_vehicle_body', obj.color || [0.14, 0.22, 0.38], { roughness: 0.42, metallic: 0.35, texture: 'metal', uvScale: [2, 2] });
  const tire = semanticMaterial(spec, 'semantic_vehicle_tire', [0.025, 0.025, 0.025], { roughness: 0.7 });
  const glass = semanticMaterial(spec, 'semantic_vehicle_glass', [0.45, 0.7, 0.92], { roughness: 0.1, transmission: 0.35, clearcoat: 0.55, fogStrength: 0.25 });
  const t = objectText(obj);
  if (/\b(zeppelin|airship|blimp|balloon)\b/.test(t)) {
    spec.meshes.push({ kind: 'capsule', radius: 1.05, length: 6.8, radialSegments: 24, position: [x, y + 3.2, z], rotation: [0, Math.PI / 2, 0], materialId: body });
    spec.meshes.push({ kind: 'box', size: [3.0, 0.65, 1.05], position: [x - 0.2, y + 2.05, z], materialId: glass });
    for (const dx of [-2.2, 2.2]) spec.meshes.push({ kind: 'cone', radius: 0.28, height: 0.85, radialSegments: 10, position: [x + dx, y + 2.0, z], rotation: [0, 0, Math.PI / 2], materialId: tire });
    return;
  }
  if (/\b(airplane|plane|aircraft|jet|glider|helicopter|drone|rocket|spacecraft|spaceship|shuttle)\b/.test(t)) {
    const rocket = /\b(rocket|spacecraft|spaceship|shuttle)\b/.test(t);
    spec.meshes.push({ kind: 'capsule', radius: rocket ? 0.62 : 0.46, length: rocket ? 5.5 : 4.8, radialSegments: 18, position: [x, y + 1.5, z], rotation: [0, Math.PI / 2, 0], materialId: body });
    spec.meshes.push({ kind: 'box', size: [rocket ? 1.4 : 4.4, 0.12, rocket ? 1.2 : 2.7], position: [x - 0.2, y + 1.45, z], materialId: body });
    spec.meshes.push({ kind: 'cone', radius: rocket ? 0.64 : 0.42, height: 0.9, radialSegments: 14, position: [x + 2.8, y + 1.5, z], rotation: [0, 0, -Math.PI / 2], materialId: body });
    if (/\bhelicopter|drone\b/.test(t)) {
      spec.meshes.push({ kind: 'cylinder', radius: 0.06, height: 4.6, radialSegments: 8, position: [x, y + 2.25, z], rotation: [0, 0, Math.PI / 2], materialId: tire });
      spec.meshes.push({ kind: 'cylinder', radius: 0.06, height: 4.6, radialSegments: 8, position: [x, y + 2.25, z], rotation: [Math.PI / 2, 0, 0], materialId: tire });
    }
    return;
  }
  if (/\b(train|tram|subway|locomotive|railcar)\b/.test(t)) {
    for (let i = 0; i < 3; i++) {
      const px = x - 3.0 + i * 3.0;
      spec.meshes.push({ kind: 'box', size: [2.7, 1.3, 1.45], position: [px, y + 0.9, z], materialId: body });
      spec.meshes.push({ kind: 'box', size: [1.8, 0.32, 0.08], position: [px, y + 1.2, z + 0.76], materialId: glass });
      for (const dx of [-0.8, 0.8]) for (const dz of [-0.76, 0.76]) {
        spec.meshes.push({ kind: 'torus', majorRadius: 0.18, minorRadius: 0.055, radialSegments: 16, tubularSegments: 6, rotation: [Math.PI / 2, 0, 0], position: [px + dx, y + 0.28, z + dz], materialId: tire });
      }
    }
    return;
  }
  const bus = /\b(bus|van|truck)\b/.test(t);
  spec.meshes.push({ kind: 'box', size: [bus ? 5.2 : 4.2, bus ? 1.35 : 1.0, bus ? 2.05 : 1.9], position: [x, y + (bus ? 1.02 : 0.9), z], materialId: body });
  spec.meshes.push({ kind: 'box', size: [bus ? 4.2 : 2.2, 0.9, bus ? 1.78 : 1.6], position: [x - 0.2, y + (bus ? 1.92 : 1.75), z], materialId: bus ? glass : body });
  for (const dx of [-1.45, 1.45]) for (const dz of [-0.95, 0.95]) {
    spec.meshes.push({ kind: 'torus', majorRadius: 0.34, minorRadius: 0.1, radialSegments: 18, tubularSegments: 8, rotation: [Math.PI / 2, 0, 0], position: [x + dx, y + 0.45, z + dz], materialId: tire });
  }
}

function drawMachineAssembly(spec, obj, [x, y, z]) {
  const metal = semanticMaterial(spec, 'semantic_machine_metal', [0.34, 0.36, 0.39], { roughness: 0.36, metallic: 0.75, texture: 'metal', uvScale: [2, 3] });
  const glow = semanticMaterial(spec, 'semantic_machine_glow', obj.color || 'cyan', { emissiveStrength: 2.6, texture: 'neon', fogStrength: 0.35 });
  const t = objectText(obj);
  if (/\b(floodlight|spotlight|streetlight|lamp)\b/.test(t)) {
    spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 5.2, radialSegments: 8, position: [x, y + 2.6, z], materialId: metal });
    spec.meshes.push({ kind: 'box', size: [1.2, 0.65, 0.32], position: [x, y + 5.35, z + 0.35], rotation: [-0.25, 0, 0], materialId: glow });
    spec.meshes.push({ kind: 'sphere', radius: 0.22, position: [x, y + 5.35, z + 0.55], materialId: glow });
    return;
  }
  if (/\b(xray|x-ray|scanner)\b/.test(t)) {
    spec.meshes.push({ kind: 'box', size: [2.2, 0.32, 1.0], position: [x, y + 0.82, z], materialId: metal });
    spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 2.5, radialSegments: 8, position: [x - 0.85, y + 2.1, z], materialId: metal });
    spec.meshes.push({ kind: 'box', size: [1.15, 0.75, 0.18], position: [x - 0.2, y + 3.15, z + 0.42], materialId: glow });
    spec.meshes.push({ kind: 'box', size: [0.9, 0.5, 0.12], position: [x + 0.95, y + 1.62, z + 0.55], materialId: glow });
    return;
  }
  if (/\b(microscope|telescope)\b/.test(t)) {
    const long = /\btelescope\b/.test(t);
    spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 2.2, radialSegments: 8, position: [x, y + 1.1, z], materialId: metal });
    spec.meshes.push({ kind: 'cylinder', radius: long ? 0.22 : 0.16, height: long ? 3.4 : 1.4, radialSegments: 16, rotation: [Math.PI / 2, 0.35, 0], position: [x + 0.45, y + 2.15, z + 0.35], materialId: metal });
    spec.meshes.push({ kind: 'sphere', radius: 0.22, position: [x + (long ? 1.85 : 1.0), y + 2.1, z + 0.55], materialId: glow });
    return;
  }
  spec.meshes.push({ kind: 'box', size: [2.6, 2.2, 1.6], position: [x, y + 1.1, z], materialId: metal });
  spec.meshes.push({ kind: 'cylinder', radius: 0.7, height: 1.4, radialSegments: 18, rotation: [Math.PI / 2, 0, 0], position: [x, y + 1.45, z + 0.85], materialId: glow });
  for (const dx of [-1.05, 1.05]) spec.meshes.push({ kind: 'cylinder', radius: 0.08, height: 2.2, radialSegments: 8, position: [x + dx, y + 2.2, z], materialId: metal });
}

function drawTreeAssembly(spec, obj, [x, y, z]) {
  const trunk = semanticMaterial(spec, 'semantic_tree_bark', [0.36, 0.2, 0.1], { roughness: 0.9, texture: 'bark', uvScale: [2, 5] });
  const leaves = semanticMaterial(spec, 'semantic_tree_leaves', obj.color || [0.18, 0.42, 0.18], { roughness: 0.86, texture: 'leaves', uvScale: [2, 2], subsurface: 0.35 });
  const h = hasMod(obj, 'giant') ? 8 : 4.5;
  spec.meshes.push({ kind: 'cylinder', radiusTop: 0.22, radiusBottom: 0.42, height: h, radialSegments: 10, position: [x, y + h / 2, z], materialId: trunk });
  spec.meshes.push({ kind: 'sphere', radius: hasMod(obj, 'giant') ? 3.0 : 1.6, position: [x, y + h + 0.8, z], materialId: leaves });
}

function drawPlantAssembly(spec, obj, [x, y, z]) {
  const stem = semanticMaterial(spec, 'semantic_plant_green', [0.16, 0.46, 0.18], { roughness: 0.84, texture: 'leaves', uvScale: [1, 3], subsurface: 0.35 });
  const bloom = semanticMaterial(spec, 'semantic_flower_bloom', obj.color || [0.9, 0.22, 0.55], { roughness: 0.68, subsurface: 0.25 });
  for (let i = 0; i < 9; i++) {
    const px = x + (i % 3 - 1) * 0.45;
    const pz = z + (Math.floor(i / 3) - 1) * 0.45;
    spec.meshes.push({ kind: 'cylinder', radius: 0.035, height: 0.9, radialSegments: 5, position: [px, y + 0.45, pz], materialId: stem });
    spec.meshes.push({ kind: 'sphere', radius: 0.16, position: [px, y + 0.95, pz], materialId: bloom });
  }
}

function drawCreatureAssembly(spec, obj, [x, y, z]) {
  const body = semanticMaterial(spec, 'semantic_creature_body', obj.color || (obj.phrase.includes('dragon') ? [0.22, 0.44, 0.18] : [0.34, 0.28, 0.22]), { roughness: 0.7, texture: 'leaves', uvScale: [2, 2] });
  const eye = semanticMaterial(spec, 'semantic_creature_eye', 'yellow', { emissiveStrength: 1.8, fogStrength: 0.25 });
  const t = objectText(obj);
  const dragon = /\bdragon|wyvern|griffin\b/.test(t);
  if (/\b(person|human|figure|child|judge|dentist|doctor|nurse|pilot|worker|chef|waiter|customer|passenger|guard|soldier|teacher|student|artist|musician)\b/.test(t)) {
    spec.meshes.push({ kind: 'capsule', radius: 0.28, length: 1.65, radialSegments: 14, position: [x, y + 1.05, z], materialId: body });
    spec.meshes.push({ kind: 'sphere', radius: 0.28, position: [x, y + 2.15, z], materialId: body });
    for (const side of [-1, 1]) {
      spec.meshes.push({ kind: 'cylinder', radius: 0.055, height: 0.95, radialSegments: 6, position: [x + side * 0.38, y + 0.55, z], rotation: [0.15, 0, side * 0.12], materialId: body });
      spec.meshes.push({ kind: 'cylinder', radius: 0.045, height: 0.85, radialSegments: 6, position: [x + side * 0.42, y + 1.35, z], rotation: [0.35, 0, side * 0.3], materialId: body });
    }
    return;
  }
  if (/\b(whale|dolphin|shark|fish)\b/.test(t)) {
    const big = /\bwhale|shark\b/.test(t);
    spec.meshes.push({ kind: 'capsule', radius: big ? 0.62 : 0.32, length: big ? 4.4 : 2.2, radialSegments: 18, position: [x, y + (big ? 1.15 : 0.82), z], rotation: [0, Math.PI / 2, 0], materialId: body });
    spec.meshes.push({ kind: 'cone', radius: big ? 0.7 : 0.34, height: big ? 1.0 : 0.55, radialSegments: 3, position: [x - (big ? 2.6 : 1.35), y + (big ? 1.15 : 0.82), z], rotation: [0, 0, Math.PI / 2], materialId: body });
    spec.meshes.push({ kind: 'cone', radius: big ? 0.55 : 0.26, height: big ? 1.3 : 0.65, radialSegments: 3, position: [x - 0.2, y + (big ? 1.7 : 1.12), z], materialId: body });
    return;
  }
  if (/\b(bird|eagle|hawk|owl|raven|crow|swan|duck|goose|penguin)\b/.test(t)) {
    spec.meshes.push({ kind: 'capsule', radius: 0.32, length: 1.35, radialSegments: 14, position: [x, y + 1.0, z], rotation: [0, Math.PI / 2, 0], materialId: body });
    spec.meshes.push({ kind: 'sphere', radius: 0.24, position: [x + 0.82, y + 1.18, z], materialId: body });
    for (const side of [-1, 1]) {
      spec.meshes.push({ kind: 'cone', radius: 0.82, height: 1.8, radialSegments: 3, rotation: [0, 0, side * Math.PI / 2], position: [x - 0.1, y + 1.05, z + side * 0.65], materialId: body });
    }
    return;
  }
  if (/\b(snake|lizard|crocodile|alligator)\b/.test(t)) {
    spec.meshes.push({ kind: 'capsule', radius: 0.22, length: 3.6, radialSegments: 12, position: [x, y + 0.38, z], rotation: [0, Math.PI / 2, 0], materialId: body });
    spec.meshes.push({ kind: 'sphere', radius: 0.28, position: [x + 1.95, y + 0.45, z], materialId: body });
    return;
  }
  spec.meshes.push({ kind: 'capsule', radius: dragon ? 0.8 : 0.45, length: dragon ? 4.2 : 2.0, radialSegments: 16, position: [x, y + 1.0, z], rotation: [0, Math.PI / 2, 0], materialId: body });
  spec.meshes.push({ kind: 'sphere', radius: dragon ? 0.55 : 0.35, position: [x + (dragon ? 2.5 : 1.25), y + 1.35, z], materialId: body });
  spec.meshes.push({ kind: 'sphere', radius: 0.06, position: [x + (dragon ? 2.75 : 1.42), y + 1.43, z + 0.22], materialId: eye });
  spec.meshes.push({ kind: 'sphere', radius: 0.06, position: [x + (dragon ? 2.75 : 1.42), y + 1.43, z - 0.22], materialId: eye });
  if (dragon) {
    spec.meshes.push({ kind: 'cone', radius: 1.35, height: 2.8, radialSegments: 3, rotation: [0, 0, Math.PI / 2], position: [x - 0.3, y + 1.35, z - 1.0], materialId: body });
    spec.meshes.push({ kind: 'cone', radius: 1.35, height: 2.8, radialSegments: 3, rotation: [0, 0, -Math.PI / 2], position: [x - 0.3, y + 1.35, z + 1.0], materialId: body });
  }
}

function drawGenericObject(spec, obj, [x, y, z]) {
  if (obj?.primitiveProgram) {
    drawPrimitiveProgram(spec, obj, [x, y, z]);
    return;
  }
  if (!obj || obj.kind === 'object' || obj.kind === 'prop' || (obj.confidence || 0) < 0.65) {
    return;
  }
  const mat = semanticMaterial(spec, `semantic_${obj.kind || 'object'}_${obj.color || 'mat'}`, obj.color || [0.58, 0.58, 0.56], { roughness: 0.74 });
  spec.meshes.push({ kind: 'box', size: [1.5, 1.5, 1.5], position: [x, y + 0.75, z], materialId: mat });
}

export function compileNode(node, spec) {
  const compiler = COMPILERS[node.componentId];
  if (compiler) {
    const originalMeshesPush = spec.meshes.push;
    const originalScattersPush = spec.scatters.push;
    const sourceNodeId = node.nodeId;
    const status = node.provenance?.groundingType === 'default' ? 'default' : 'accepted';
    
    spec.meshes.push = function(...args) {
      for (const arg of args) {
        if (arg && typeof arg === 'object') {
          arg.sourceNodeId = sourceNodeId;
          arg.status = status;
          arg.renderInstance = {
            transform: {
              position: arg.position || [0, 0, 0],
              rotation: arg.rotation || [0, 0, 0],
              scale: arg.scale ?? 1
            },
            geometry: {
              kind: arg.kind || 'asset',
              size: arg.size || null,
              radius: arg.radius || null
            }
          };
        }
      }
      return originalMeshesPush.apply(this, args);
    };

    spec.scatters.push = function(...args) {
      for (const arg of args) {
        if (arg && typeof arg === 'object') {
          arg.sourceNodeId = sourceNodeId;
          arg.status = status;
        }
      }
      return originalScattersPush.apply(this, args);
    };

    compiler(node, spec);

    spec.meshes.push = originalMeshesPush;
    spec.scatters.push = originalScattersPush;
  }
}

export function getCompilerIds() {
  return Object.keys(COMPILERS);
}
