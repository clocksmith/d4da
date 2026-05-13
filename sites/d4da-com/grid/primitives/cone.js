import { buildCylinder } from './cylinder.js';

export function buildCone(radius = 1, height = 1, radialSegments = 24, heightSegments = 1, openEnded = false) {
  return buildCylinder(0, radius, height, radialSegments, heightSegments, openEnded);
}
