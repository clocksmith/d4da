// Density-driven ecosystem rules per biome. Compose can read these to populate
// richer scatters with multiple asset types instead of a single tree shape.

export const ECOSYSTEMS = {
  forest: [
    { tag: 'forest_tree', density: 0.8, scaleRange: [0.85, 1.25], variantSeed: 11 },
    { tag: 'rock', density: 0.12, scaleRange: [0.6, 1.4], variantSeed: 17 },
    { kind: 'scatter', shape: 'sphere', materialId: 'flower', count: 240, scaleRange: [0.05, 0.12], colorRange: [[0.9, 0.85, 0.4], [0.95, 0.5, 0.55]] },
  ],
  meadow: [
    { kind: 'scatter', shape: 'sphere', materialId: 'flower', count: 600, scaleRange: [0.08, 0.16], colorRange: [[1, 0.85, 0.4], [0.95, 0.5, 0.7]] },
    { tag: 'rock', density: 0.08, scaleRange: [0.5, 1.1], variantSeed: 23 },
    { tag: 'forest_tree', density: 0.06, scaleRange: [0.9, 1.2], variantSeed: 29 },
  ],
  snow: [
    { tag: 'forest_tree', density: 0.55, scaleRange: [0.8, 1.2], variantSeed: 31 },
    { tag: 'rock', density: 0.18, scaleRange: [0.7, 1.6], variantSeed: 37 },
  ],
  desert: [
    { tag: 'tropical_tree', density: 0.05, scaleRange: [0.9, 1.2], variantSeed: 41 },
    { tag: 'rock', density: 0.22, scaleRange: [0.5, 1.5], variantSeed: 43 },
  ],
  coast: [
    { tag: 'tropical_tree', density: 0.18, scaleRange: [0.9, 1.3], variantSeed: 47 },
    { tag: 'rock', density: 0.14, scaleRange: [0.7, 1.5], variantSeed: 53 },
  ],
  mountain: [
    { tag: 'forest_tree', density: 0.4, scaleRange: [0.7, 1.3], variantSeed: 59 },
    { tag: 'rock', density: 0.38, scaleRange: [0.8, 2.0], variantSeed: 61 },
  ],
  volcanic: [
    { tag: 'forest_tree', density: 0.18, scaleRange: [0.6, 1.0], variantSeed: 67 },
    { tag: 'rock', density: 0.32, scaleRange: [0.7, 1.8], variantSeed: 71 },
  ],
  city: [
    { tag: 'rock', density: 0.06, scaleRange: [0.4, 1.0], variantSeed: 79 },
  ],
  cave: [
    { tag: 'rock', density: 0.42, scaleRange: [0.8, 2.2], variantSeed: 83 },
  ],
};

export function ecosystemForBiome(biome) {
  return ECOSYSTEMS[biome] || ECOSYSTEMS.forest;
}
