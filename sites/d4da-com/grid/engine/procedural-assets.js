import { registerAsset } from './asset-registry.js';

function rng(seed) {
  let t = (seed >>> 0) || 1;
  return () => {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), 1 | x);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const ASSETS = [
  {
    id: 'pine_tree_01',
    tags: ['vegetation', 'tree', 'pine', 'forest_tree'],
    bbox: [-1.4, 0, -1.4, 1.4, 5.5, 1.4],
    defaultMaterials: {
      pine_bark: { baseColor: [0.28, 0.18, 0.1], roughness: 0.92, texture: 'bark', uvScale: [3, 5] },
      pine_needles: { baseColor: [0.22, 0.42, 0.22], roughness: 0.88, texture: 'leaves', uvScale: [4, 4] },
    },
    build({ variantSeed = 1 } = {}) {
      const r = rng(variantSeed);
      const trunkH = 1.0 + r() * 0.6;
      const trunkR = 0.16 + r() * 0.06;
      const layers = 3 + Math.floor(r() * 2);
      const meshes = [
        {
          kind: 'cylinder',
          position: [0, trunkH * 0.5, 0],
          radius: trunkR,
          height: trunkH,
          radialSegments: 8,
          materialId: 'pine_bark',
        },
      ];
      for (let i = 0; i < layers; i++) {
        const t = i / Math.max(1, layers - 1);
        const y = trunkH + t * (3.2 - trunkH * 0.5);
        const radius = (1.3 - t * 0.7) * (0.85 + r() * 0.3);
        const height = 1.4 + r() * 0.4;
        meshes.push({
          kind: 'cone',
          position: [0, y, 0],
          rotation: [0, r() * Math.PI * 2, 0],
          radius,
          height,
          radialSegments: 10,
          materialId: 'pine_needles',
        });
      }
      return { meshes };
    },
  },
  {
    id: 'oak_tree_01',
    tags: ['vegetation', 'tree', 'broadleaf', 'forest_tree'],
    bbox: [-1.6, 0, -1.6, 1.6, 4.2, 1.6],
    defaultMaterials: {
      oak_bark: { baseColor: [0.35, 0.22, 0.14], roughness: 0.9, texture: 'bark', uvScale: [3, 4] },
      oak_canopy: { baseColor: [0.32, 0.5, 0.22], roughness: 0.85, texture: 'leaves', uvScale: [3, 3] },
    },
    build({ variantSeed = 2 } = {}) {
      const r = rng(variantSeed);
      const trunkH = 1.6 + r() * 0.6;
      const meshes = [
        { kind: 'cylinder', position: [0, trunkH * 0.5, 0], radius: 0.22 + r() * 0.08, height: trunkH, radialSegments: 10, materialId: 'oak_bark' },
        { kind: 'sphere', position: [0, trunkH + 1.1, 0], radius: 1.4 + r() * 0.4, latBands: 8, lonBands: 12, materialId: 'oak_canopy' },
        { kind: 'sphere', position: [0.6, trunkH + 1.5, 0.3], radius: 0.9 + r() * 0.2, latBands: 6, lonBands: 8, materialId: 'oak_canopy' },
        { kind: 'sphere', position: [-0.5, trunkH + 1.3, -0.4], radius: 0.85 + r() * 0.2, latBands: 6, lonBands: 8, materialId: 'oak_canopy' },
      ];
      return { meshes };
    },
  },
  {
    id: 'palm_tree_01',
    tags: ['vegetation', 'tree', 'palm', 'tropical_tree'],
    bbox: [-1.8, 0, -1.8, 1.8, 5.5, 1.8],
    defaultMaterials: {
      palm_bark: { baseColor: [0.55, 0.4, 0.22], roughness: 0.88, texture: 'bark', uvScale: [2, 6] },
      palm_frond: { baseColor: [0.32, 0.6, 0.26], roughness: 0.78, texture: 'leaves', uvScale: [3, 3] },
    },
    build({ variantSeed = 3 } = {}) {
      const r = rng(variantSeed);
      const trunkH = 3.4 + r() * 1.2;
      const meshes = [];
      const segments = 5;
      for (let i = 0; i < segments; i++) {
        const t = i / segments;
        const y = trunkH * (t + 0.5 / segments);
        meshes.push({
          kind: 'cylinder',
          position: [Math.sin(t * 1.7) * 0.08, y, Math.cos(t * 1.4) * 0.06],
          rotation: [0.04 * Math.sin(t * 3), 0, -0.05 * Math.cos(t * 2)],
          radius: 0.18 - t * 0.04,
          height: trunkH / segments + 0.08,
          radialSegments: 8,
          materialId: 'palm_bark',
        });
      }
      const crownX = Math.sin(0.9) * 0.08;
      const crownZ = Math.cos(0.8) * 0.06;
      const fronds = 8 + Math.floor(r() * 3);
      for (let i = 0; i < fronds; i++) {
        const a = (i / fronds) * Math.PI * 2 + r() * 0.18;
        const len = 1.45 + r() * 0.55;
        const px = crownX + Math.cos(a) * len * 0.3;
        const pz = crownZ + Math.sin(a) * len * 0.3;
        meshes.push({
          kind: 'box',
          position: [px, trunkH + 0.05 - r() * 0.2, pz],
          rotation: [0.12 + r() * 0.08, a, 0.38],
          size: [0.24 + r() * 0.08, 0.055, len],
          materialId: 'palm_frond',
        });
      }
      meshes.push({ kind: 'sphere', position: [crownX, trunkH + 0.08, crownZ], radius: 0.28, latBands: 6, lonBands: 8, materialId: 'palm_frond' });
      return { meshes };
    },
  },
  {
    id: 'rock_01',
    tags: ['nature', 'rock'],
    bbox: [-1.2, 0, -1.2, 1.2, 1.2, 1.2],
    defaultMaterials: {
      rock_grey: { baseColor: [0.5, 0.5, 0.55], roughness: 0.95, texture: 'rock', uvScale: [2, 2] },
    },
    build({ variantSeed = 4 } = {}) {
      const r = rng(variantSeed);
      const meshes = [
        { kind: 'sphere', position: [0, 0.45, 0], radius: 0.7 + r() * 0.2, latBands: 6, lonBands: 8, scale: [1.0, 0.6, 1.0], materialId: 'rock_grey' },
        { kind: 'sphere', position: [0.6, 0.3, -0.2], radius: 0.45 + r() * 0.15, latBands: 5, lonBands: 7, scale: [0.9, 0.6, 1.1], materialId: 'rock_grey' },
        { kind: 'sphere', position: [-0.5, 0.25, 0.4], radius: 0.4 + r() * 0.1, latBands: 5, lonBands: 7, materialId: 'rock_grey' },
      ];
      return { meshes };
    },
  },
  {
    id: 'cabin_01',
    tags: ['structure', 'building', 'cabin'],
    bbox: [-2.2, 0, -2.2, 2.2, 3.2, 2.2],
    defaultMaterials: {
      cabin_wood: { baseColor: [0.45, 0.28, 0.18], roughness: 0.88, texture: 'bark', uvScale: [2, 2] },
      cabin_roof: { baseColor: [0.32, 0.2, 0.14], roughness: 0.9, texture: 'rock', uvScale: [3, 3] },
      cabin_trim: { baseColor: [0.68, 0.48, 0.3], roughness: 0.82, texture: 'bark', uvScale: [4, 1] },
      cabin_door: { baseColor: [0.22, 0.12, 0.07], roughness: 0.86, texture: 'bark', uvScale: [2, 2] },
      window_warm: { baseColor: [1, 0.85, 0.5], emissiveStrength: 2.4, fogStrength: 0.4 },
    },
    build() {
      return {
        meshes: [
          { kind: 'box', position: [0, 1.1, 0], size: [3, 2.2, 4], materialId: 'cabin_wood' },
          { kind: 'box', position: [-0.72, 2.58, 0], rotation: [0, 0, 0.46], size: [1.85, 0.28, 4.55], materialId: 'cabin_roof' },
          { kind: 'box', position: [0.72, 2.58, 0], rotation: [0, 0, -0.46], size: [1.85, 0.28, 4.55], materialId: 'cabin_roof' },
          { kind: 'cylinder', position: [0, 2.92, 0], rotation: [Math.PI / 2, 0, 0], radius: 0.08, height: 4.65, radialSegments: 8, materialId: 'cabin_trim' },
          { kind: 'box', position: [0, 0.9, 2.04], size: [0.65, 1.35, 0.08], materialId: 'cabin_door' },
          { kind: 'box', position: [0.85, 1.45, 2.09], size: [0.52, 0.42, 0.08], materialId: 'window_warm' },
          { kind: 'box', position: [-0.85, 1.45, 2.09], size: [0.52, 0.42, 0.08], materialId: 'window_warm' },
          { kind: 'box', position: [1.54, 1.3, -0.7], rotation: [0, Math.PI / 2, 0], size: [0.5, 0.38, 0.08], materialId: 'window_warm' },
          { kind: 'box', position: [-1.54, 1.3, -0.8], rotation: [0, Math.PI / 2, 0], size: [0.5, 0.38, 0.08], materialId: 'window_warm' },
          { kind: 'cylinder', position: [1, 3.25, -1], radius: 0.16, height: 1.3, radialSegments: 8, materialId: 'cabin_roof' },
        ],
      };
    },
  },
  {
    id: 'dock_01',
    tags: ['structure', 'water', 'dock', 'coast'],
    bbox: [-2.4, 0, -0.5, 2.4, 0.7, 7],
    defaultMaterials: {
      dock_wood: { baseColor: [0.48, 0.34, 0.22], roughness: 0.86, texture: 'bark', uvScale: [6, 1] },
      dock_rope: { baseColor: [0.62, 0.52, 0.38], roughness: 0.9, texture: 'dirt_path', uvScale: [3, 1] },
    },
    build() {
      const meshes = [];
      for (let i = 0; i < 9; i++) {
        meshes.push({ kind: 'box', position: [0, 0.35, i * 0.68], size: [3.2, 0.12, 0.42], materialId: 'dock_wood' });
      }
      for (let x of [-1.45, 1.45]) {
        meshes.push({ kind: 'box', position: [x, 0.26, 2.8], size: [0.16, 0.14, 6.4], materialId: 'dock_wood' });
        for (let z of [0.2, 2.4, 4.6, 6.0]) {
          meshes.push({ kind: 'cylinder', position: [x, 0.35, z], radius: 0.1, height: 0.9, radialSegments: 8, materialId: 'dock_wood' });
        }
      }
      meshes.push({ kind: 'cylinder', position: [-1.7, 0.78, 4.5], rotation: [Math.PI / 2, 0, 0], radius: 0.035, height: 3.4, radialSegments: 6, materialId: 'dock_rope' });
      return { meshes };
    },
  },
  {
    id: 'rowboat_01',
    tags: ['watercraft', 'boat', 'coast', 'lake'],
    bbox: [-1.4, 0, -2.2, 1.4, 0.8, 2.2],
    defaultMaterials: {
      boat_hull: { baseColor: [0.5, 0.22, 0.12], roughness: 0.74, texture: 'bark', uvScale: [4, 1] },
      boat_inside: { baseColor: [0.16, 0.1, 0.07], roughness: 0.88 },
      boat_oar: { baseColor: [0.6, 0.45, 0.26], roughness: 0.82, texture: 'bark', uvScale: [5, 1] },
    },
    build() {
      return {
        meshes: [
          { kind: 'box', position: [0, 0.2, 0], size: [1.7, 0.28, 3.2], materialId: 'boat_hull' },
          { kind: 'box', position: [0, 0.38, 0], size: [1.25, 0.16, 2.55], materialId: 'boat_inside' },
          { kind: 'box', position: [-0.95, 0.34, 0], rotation: [0, 0, 0.18], size: [0.18, 0.38, 3.35], materialId: 'boat_hull' },
          { kind: 'box', position: [0.95, 0.34, 0], rotation: [0, 0, -0.18], size: [0.18, 0.38, 3.35], materialId: 'boat_hull' },
          { kind: 'box', position: [0, 0.5, -0.7], size: [1.15, 0.16, 0.16], materialId: 'boat_oar' },
          { kind: 'box', position: [0, 0.5, 0.7], size: [1.15, 0.16, 0.16], materialId: 'boat_oar' },
          { kind: 'cylinder', position: [0, 0.62, 0], rotation: [Math.PI / 2, 0, Math.PI / 2], radius: 0.035, height: 3.4, radialSegments: 6, materialId: 'boat_oar' },
        ],
      };
    },
  },
  {
    id: 'beach_grass_01',
    tags: ['vegetation', 'grass', 'coast'],
    bbox: [-0.8, 0, -0.8, 0.8, 1.0, 0.8],
    defaultMaterials: {
      beach_grass: { baseColor: [0.55, 0.58, 0.3], roughness: 0.85, texture: 'leaves', uvScale: [2, 2] },
    },
    build({ variantSeed = 5 } = {}) {
      const r = rng(variantSeed);
      const meshes = [];
      const blades = 7 + Math.floor(r() * 5);
      for (let i = 0; i < blades; i++) {
        const a = (i / blades) * Math.PI * 2 + r() * 0.4;
        const h = 0.5 + r() * 0.55;
        meshes.push({
          kind: 'box',
          position: [Math.cos(a) * 0.12, h * 0.5, Math.sin(a) * 0.12],
          rotation: [0.18 + r() * 0.32, a, 0.16 + r() * 0.28],
          size: [0.06, h, 0.035],
          materialId: 'beach_grass',
        });
      }
      return { meshes };
    },
  },
  {
    id: 'lamp_post_01',
    tags: ['structure', 'lighting', 'urban'],
    bbox: [-0.4, 0, -0.4, 0.4, 4, 0.4],
    defaultMaterials: {
      lamp_metal: { baseColor: [0.18, 0.18, 0.2], roughness: 0.5, texture: 'metal', uvScale: [2, 4] },
      lamp_glow: { baseColor: [1, 0.92, 0.65], emissiveStrength: 3, fogStrength: 0.3 },
    },
    build() {
      return {
        meshes: [
          { kind: 'cylinder', position: [0, 1.6, 0], radius: 0.08, height: 3.2, radialSegments: 6, materialId: 'lamp_metal' },
          { kind: 'sphere', position: [0, 3.4, 0], radius: 0.18, materialId: 'lamp_glow' },
        ],
      };
    },
  },
  {
    id: 'arch_01',
    tags: ['structure', 'monument'],
    bbox: [-3.5, 0, -0.5, 3.5, 6, 0.5],
    defaultMaterials: {
      arch_stone: { baseColor: [0.55, 0.5, 0.45], roughness: 0.92, texture: 'rock', uvScale: [2, 4] },
    },
    build() {
      return {
        meshes: [
          { kind: 'torus', position: [0, 3, 0], rotation: [Math.PI / 2, 0, 0], majorRadius: 3, minorRadius: 0.4, radialSegments: 24, tubularSegments: 12, materialId: 'arch_stone' },
        ],
      };
    },
  },
];

let _registered = false;
export function registerProceduralAssets() {
  if (_registered) return;
  for (const a of ASSETS) registerAsset(a);
  _registered = true;
}

export const PROCEDURAL_ASSET_IDS = ASSETS.map((a) => a.id);
