import { applySceneSpec } from '../engine/scene-spec.js';

export const spec = {
  sky: { top: [0.42, 0.6, 0.92], bottom: [0.96, 0.86, 0.7] },
  ambient: [0.22, 0.25, 0.32],
  light: { direction: [-0.4, -1, -0.3], color: [1, 0.96, 0.86], intensity: 1.2 },
  ground: {
    kind: 'terrain',
    size: 220,
    segments: 96,
    color: [0.32, 0.5, 0.28],
    height: { kind: 'sines', amp: 4, fx: 0.06, fz: 0.06 },
  },
  meshes: [
    { kind: 'box', size: [3, 3, 3], position: [0, 1.5, 0], color: [0.85, 0.3, 0.25] },
    { kind: 'sphere', radius: 0.7, position: [0, 7, 0], color: [1, 0.85, 0.4], material: 'emissive', emissiveStrength: 2.5 },
  ],
  scatters: [
    {
      shape: 'cone',
      radius: 1, height: 1,
      colorRange: [[0.18, 0.32, 0.18], [0.28, 0.5, 0.22]],
      heightRange: [1.5, 3.5],
      scaleRange: [0.4, 0.7],
      layout: { kind: 'ring', innerRadius: 12, outerRadius: 22, count: 200, randomYaw: true, seed: 7 },
    },
    {
      shape: 'sphere',
      radius: 1,
      material: 'emissive',
      emissiveStrength: 3.5,
      colorRange: [[1, 0.8, 0.4], [1, 0.95, 0.6]],
      scaleRange: [0.05, 0.12],
      layout: { kind: 'random', count: 80, width: 50, depth: 50, y: 3, seed: 2 },
    },
  ],
  camera: { position: [14, 9, 18], lookAt: [0, 1, 0] },
};

export function build(scene) {
  applySceneSpec(scene, spec);
}
