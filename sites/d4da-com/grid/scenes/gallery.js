import { applySceneSpec } from '../engine/scene-spec.js';

export const GALLERY = {
  snowy_dusk_cabin: {
    style: 'snowy dusk cabin',
    sky: { top: [0.18, 0.16, 0.32], bottom: [0.92, 0.45, 0.32] },
    ambient: [0.18, 0.16, 0.22],
    light: { direction: [-0.7, -0.4, -0.3], color: [1, 0.55, 0.32], intensity: 1.05 },
    fog: { color: [0.65, 0.4, 0.3], density: 0.011 },
    materials: {
      ground_snow: { baseColor: [0.92, 0.95, 1], roughness: 0.65, texture: 'snow', uvScale: [12, 12], triplanar: true, triplanarScale: 0.08 },
      pine_needles: { baseColor: [0.18, 0.32, 0.22], roughness: 0.9, texture: 'leaves', uvScale: [4, 4] },
      cabin_wood: { baseColor: [0.45, 0.28, 0.18], roughness: 0.88, texture: 'bark', uvScale: [2, 2] },
      window_warm: { baseColor: [1, 0.85, 0.5], emissiveStrength: 2.4, fogStrength: 0.4 },
      sun_disc: { baseColor: [1, 0.55, 0.25], emissiveStrength: 2.6, fogStrength: 0 },
    },
    ground: { kind: 'terrain', size: 240, segments: 96, materialId: 'ground_snow', height: { kind: 'hills', amp: 4, scale: 0.05 } },
    meshes: [
      { kind: 'box',    size: [3, 2.4, 4],   position: [4, 1.2, 4], materialId: 'cabin_wood' },
      { kind: 'box',    size: [3.4, 0.4, 4.4], position: [4, 2.6, 4], materialId: 'cabin_wood' },
      { kind: 'sphere', radius: 0.18, position: [4.5, 1.4, 6], materialId: 'window_warm' },
      { kind: 'sphere', radius: 4, position: [-90, 24, -60], materialId: 'sun_disc' },
    ],
    scatters: [
      {
        shape: 'cone', radius: 1, height: 1,
        materialId: 'pine_needles',
        scaleRange: [0.4, 0.7], heightRange: [1.8, 3.6],
        layout: { kind: 'random', count: 320, width: 90, depth: 90, randomYaw: true, seed: 11 },
      },
    ],
    camera: { position: [16, 7, 22], lookAt: [4, 1.5, 4] },
    cameraPresets: {
      hero: { position: [16, 7, 22], lookAt: [4, 1.5, 4] },
      wide: { position: [32, 14, 38], lookAt: [0, 2, 0] },
    },
  },

  volcanic_mars_towers: {
    style: 'volcanic mars towers',
    sky: { top: [0.22, 0.05, 0.04], bottom: [0.62, 0.15, 0.07] },
    ambient: [0.18, 0.06, 0.05],
    light: { direction: [-0.4, -0.7, -0.3], color: [1, 0.55, 0.35], intensity: 1.0 },
    fog: { color: [0.45, 0.12, 0.08], density: 0.015 },
    materials: {
      ground_volcanic: { baseColor: [0.32, 0.16, 0.14], roughness: 0.95, texture: 'rock', uvScale: [8, 8], triplanar: true, triplanarScale: 0.075 },
      charred_wood: { baseColor: [0.22, 0.14, 0.1], roughness: 0.95, texture: 'bark', uvScale: [2, 4] },
      fire: { baseColor: [1, 0.55, 0.2], emissiveStrength: 3.5, fogStrength: 0.3 },
      tower_metal: { baseColor: [0.32, 0.34, 0.4], roughness: 0.55, texture: 'metal', uvScale: [4, 6] },
    },
    ground: { kind: 'terrain', size: 240, segments: 96, materialId: 'ground_volcanic', height: { kind: 'ridge', amp: 14, width: 16 } },
    meshes: [
      { kind: 'cylinder', radius: 1.4, height: 16, position: [12, 0, -2],  materialId: 'tower_metal' },
      { kind: 'cylinder', radius: 1.2, height: 12, position: [-10, 0, 4],  materialId: 'tower_metal' },
      { kind: 'cylinder', radius: 1.0, height: 18, position: [4, 0, -14],  materialId: 'tower_metal' },
      { kind: 'cylinder', radius: 1.6, height: 10, position: [-6, 0, -12], materialId: 'tower_metal' },
    ],
    scatters: [
      {
        shape: 'sphere', materialId: 'fire',
        scaleRange: [0.4, 0.9],
        layout: { kind: 'cluster', count: 14, radius: 6, y: 0.6, seed: 22 },
      },
      {
        shape: 'cone', radius: 1, height: 1,
        materialId: 'charred_wood',
        scaleRange: [0.3, 0.5], heightRange: [1, 2.2],
        layout: { kind: 'random', count: 80, width: 80, depth: 80, randomYaw: true, seed: 23 },
      },
    ],
    camera: { position: [22, 8, 18], lookAt: [0, 2, 0] },
    cameraPresets: {
      hero: { position: [22, 8, 18], lookAt: [0, 2, 0] },
      wide: { position: [42, 18, 28], lookAt: [0, 4, -4] },
    },
  },

  cyberpunk_midnight: {
    style: 'cyberpunk midnight',
    sky: { top: [0.02, 0.03, 0.07], bottom: [0.06, 0.05, 0.12] },
    ambient: [0.05, 0.06, 0.12],
    light: { direction: [-0.3, -0.6, -0.4], color: [0.5, 0.55, 0.85], intensity: 0.45 },
    fog: { color: [0.05, 0.06, 0.12], density: 0.014 },
    materials: {
      ground_concrete: { baseColor: [0.16, 0.16, 0.2], roughness: 0.7, texture: 'concrete', uvScale: [12, 12], triplanar: true, triplanarScale: 0.08 },
      tower_metal: { baseColor: [0.28, 0.3, 0.36], roughness: 0.5, texture: 'metal', uvScale: [4, 8] },
      neon_green: { baseColor: [0.3, 1, 0.55], emissiveStrength: 2.6, texture: 'neon', uvScale: [2, 2], fogStrength: 0.4 },
      neon_pink: { baseColor: [1, 0.4, 0.85], emissiveStrength: 2.6, texture: 'neon', uvScale: [2, 2], fogStrength: 0.4 },
      neon_blue: { baseColor: [0.3, 0.7, 1], emissiveStrength: 2.6, texture: 'neon', uvScale: [2, 2], fogStrength: 0.4 },
      window_warm: { baseColor: [1, 0.85, 0.5], emissiveStrength: 2.4, fogStrength: 0.4 },
    },
    ground: { kind: 'plane', size: [200, 200], materialId: 'ground_concrete' },
    meshes: [
      { kind: 'box', size: [3, 18, 3],  position: [10, 9, -8],  materialId: 'tower_metal' },
      { kind: 'box', size: [4, 26, 4],  position: [-8, 13, -2], materialId: 'tower_metal' },
      { kind: 'box', size: [3, 14, 3],  position: [-12, 7, 8],  materialId: 'tower_metal' },
      { kind: 'box', size: [3.5, 22, 3.5], position: [4, 11, 12], materialId: 'tower_metal' },
      { kind: 'box', size: [0.4, 8, 0.4], position: [10, 4, 0], materialId: 'neon_pink' },
      { kind: 'box', size: [0.4, 8, 0.4], position: [-3, 4, 6], materialId: 'neon_green' },
      { kind: 'box', size: [0.4, 8, 0.4], position: [6, 4, -6], materialId: 'neon_blue' },
    ],
    scatters: [
      {
        shape: 'box',
        materialId: 'window_warm',
        scaleRange: [0.4, 0.8], heightRange: [0.5, 1.1],
        layout: { kind: 'random', count: 140, width: 50, depth: 50, y: 6, seed: 33 },
      },
    ],
    camera: { position: [18, 6, 22], lookAt: [0, 6, 0] },
    cameraPresets: {
      hero: { position: [18, 6, 22], lookAt: [0, 6, 0] },
      wide: { position: [34, 18, 34], lookAt: [0, 9, 0] },
    },
  },

  forest_v3_assets: {
    version: 3,
    style: 'forest v3 assets',
    sky: { top: [0.32, 0.45, 0.78], bottom: [0.92, 0.78, 0.55] },
    ambient: [0.18, 0.2, 0.24],
    light: { direction: [0.4, -0.7, 0.2], color: [1, 0.85, 0.6], intensity: 1.2 },
    fog: { color: [0.78, 0.72, 0.62], density: 0.006 },
    materials: {
      ground_grass: { baseColor: [0.32, 0.45, 0.26], roughness: 0.88, texture: 'grass', uvScale: [16, 16], triplanar: true, triplanarScale: 0.09 },
    },
    ground: { kind: 'terrain', size: 220, segments: 96, materialId: 'ground_grass', height: { kind: 'hills', amp: 3.4, scale: 0.05 } },
    meshes: [
      { kind: 'asset', assetId: 'pine_tree_01', position: [0, 0, 0], rotation: [0, 0.4, 0], variantSeed: 11 },
      { kind: 'asset', assetId: 'pine_tree_01', position: [-4, 0, -2], rotation: [0, 1.2, 0], scale: 1.1, variantSeed: 23 },
      { kind: 'asset', assetId: 'pine_tree_01', position: [3, 0, -3], rotation: [0, -0.8, 0], scale: 0.9, variantSeed: 47 },
      { kind: 'asset', assetId: 'oak_tree_01',  position: [-2, 0, 4],  rotation: [0, 0.0, 0], scale: 1.0, variantSeed: 13 },
      { kind: 'asset', assetId: 'oak_tree_01',  position: [5, 0, 3],   rotation: [0, 2.1, 0], scale: 1.2, variantSeed: 29 },
      { kind: 'asset', assetId: 'rock_01',      position: [-1.5, 0, -5], rotation: [0, 0.6, 0], scale: 1.4 },
      { kind: 'asset', assetId: 'rock_01',      position: [4.5, 0, 5],   rotation: [0, 1.1, 0], scale: 1.0 },
      { kind: 'asset', assetId: 'cabin_01',     position: [8, 0, 8],     rotation: [0, -0.6, 0] },
      { kind: 'asset', assetId: 'lamp_post_01', position: [10, 0, 6],    rotation: [0, 0, 0] },
      { kind: 'asset', assetId: 'lamp_post_01', position: [6, 0, 6],     rotation: [0, 0, 0] },
      { kind: 'asset', assetId: 'arch_01',      position: [-8, 0, 0],    rotation: [0, 0.5, 0] },
    ],
    scatters: [
      {
        shape: 'sphere',
        materialId: 'pine_needles',
        scaleRange: [0.04, 0.1],
        layout: { kind: 'random', count: 600, width: 80, depth: 80, seed: 71 },
      },
    ],
    lights: [
      { type: 'point', position: [10, 3, 6], color: [1, 0.92, 0.65], intensity: 6, range: 8 },
      { type: 'point', position: [6, 3, 6],  color: [1, 0.92, 0.65], intensity: 6, range: 8 },
    ],
    particles: [
      { preset: 'fireflies', position: [0, 1.2, 0], capacity: 256 },
    ],
    paths: [
      { kind: 'camera', points: [[16, 6, 18], [-2, 6, 18], [-16, 8, -2], [4, 6, -16]], duration: 24, easing: 'inOutSine', loop: true },
    ],
    audio: {
      ambient: [
        { id: 'forest_wind', url: null, gain: 0.4 },
      ],
      zones: [
        { shape: 'sphere', center: [0, 0, 0], size: 30, preset: 'outdoor' },
      ],
    },
    camera: { position: [16, 6, 18], lookAt: [0, 1.5, 0] },
    cameraPresets: {
      hero: { position: [16, 6, 18], lookAt: [0, 1.5, 0] },
      wide: { position: [28, 12, 28], lookAt: [0, 2, 0] },
      cabin: { position: [12, 4, 12], lookAt: [8, 1.5, 8] },
    },
  },

  meadow_dawn_fireflies: {
    style: 'meadow dawn fireflies',
    sky: { top: [0.4, 0.55, 0.85], bottom: [0.98, 0.78, 0.55] },
    ambient: [0.18, 0.2, 0.26],
    light: { direction: [0.6, -0.3, 0.3], color: [1, 0.85, 0.6], intensity: 1.1 },
    fog: { color: [0.85, 0.78, 0.66], density: 0.005 },
    materials: {
      ground_grass: { baseColor: [0.4, 0.55, 0.28], roughness: 0.88, texture: 'grass', uvScale: [22, 22], triplanar: true, triplanarScale: 0.1 },
      flower_white: { baseColor: [0.95, 0.95, 0.95], roughness: 0.7 },
      flower_pink:  { baseColor: [0.95, 0.55, 0.7], roughness: 0.7 },
      flower_yellow: { baseColor: [0.95, 0.85, 0.4], roughness: 0.7 },
      firefly: { baseColor: [1, 0.92, 0.55], emissiveStrength: 3, fogStrength: 0.2 },
      sun_disc: { baseColor: [1, 0.78, 0.5], emissiveStrength: 2.4, fogStrength: 0 },
    },
    ground: { kind: 'terrain', size: 200, segments: 96, materialId: 'ground_grass', height: { kind: 'hills', amp: 1.4, scale: 0.04 } },
    meshes: [
      { kind: 'sphere', radius: 4, position: [80, 24, 40], materialId: 'sun_disc' },
    ],
    scatters: [
      { shape: 'sphere', materialId: 'flower_white',  scaleRange: [0.1, 0.18], layout: { kind: 'random', count: 200, width: 60, depth: 60, seed: 41 } },
      { shape: 'sphere', materialId: 'flower_pink',   scaleRange: [0.1, 0.18], layout: { kind: 'random', count: 200, width: 60, depth: 60, seed: 42 } },
      { shape: 'sphere', materialId: 'flower_yellow', scaleRange: [0.1, 0.18], layout: { kind: 'random', count: 200, width: 60, depth: 60, seed: 43 } },
      { shape: 'sphere', materialId: 'firefly', scaleRange: [0.04, 0.1], layout: { kind: 'random', count: 100, width: 50, depth: 50, y: 1.4, seed: 44 } },
    ],
    camera: { position: [12, 4, 16], lookAt: [0, 1, 0] },
    cameraPresets: {
      hero: { position: [12, 4, 16], lookAt: [0, 1, 0] },
      wide: { position: [24, 9, 28], lookAt: [0, 1.5, 0] },
    },
  },
};

export const GALLERY_IDS = Object.keys(GALLERY);
export const GALLERY_OPTIONS = GALLERY_IDS.map((id) => ({ id, label: id.replace(/_/g, ' ') }));

export function build(scene, name) {
  const id = name || (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('gallery') : null) || 'snowy_dusk_cabin';
  const spec = GALLERY[id] || GALLERY.snowy_dusk_cabin;
  applySceneSpec(scene, spec);
}

export function applyCameraPreset(scene, galleryId, presetId = 'hero') {
  const spec = GALLERY[galleryId] || GALLERY.snowy_dusk_cabin;
  const preset = spec.cameraPresets?.[presetId];
  if (!preset) return false;
  if (preset.position) {
    scene.camera.position[0] = preset.position[0];
    scene.camera.position[1] = preset.position[1];
    scene.camera.position[2] = preset.position[2];
  }
  if (preset.lookAt) scene.camera.lookAt(preset.lookAt);
  return true;
}
