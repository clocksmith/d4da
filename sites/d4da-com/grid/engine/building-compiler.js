// Procedural building compiler.
// Input: a building spec (footprint, stories, roof, windows). Output: an array
// of mesh-instructions ready for placeMesh, plus optional decal + light emitters.

import { buildExtrudedPolygon } from '../primitives/extrude.js';

export function compileBuilding(spec) {
  const footprint = spec.footprint || rectFootprint(spec.width ?? 6, spec.depth ?? 8);
  const storyHeight = spec.storyHeight ?? 3;
  const stories = Math.max(1, Math.floor(spec.stories ?? 3));
  const totalHeight = storyHeight * stories;
  const baseY = spec.baseY ?? 0;
  const wallMaterial = spec.wallMaterial || 'cabin_wood';
  const roofMaterial = spec.roofMaterial || 'cabin_roof';
  const windowMaterial = spec.windowMaterial || 'window_warm';
  const meshes = [];
  const lights = [];
  const decals = [];

  const wallGeom = buildExtrudedPolygon(footprint, totalHeight);
  meshes.push({
    kind: 'extrude',
    points: footprint,
    height: totalHeight,
    position: [0, baseY + totalHeight / 2, 0],
    materialId: wallMaterial,
    _geometryHint: wallGeom,
  });

  const roofKind = spec.roof || 'flat';
  if (roofKind === 'gable' || roofKind === 'pitched') {
    const ridgeOffset = spec.ridgeOffset ?? 0.6;
    const ridgePoints = [
      midpoint(footprint[0], footprint[1]),
      midpoint(footprint[2], footprint[3] || footprint[0]),
    ];
    const roofThickness = 0.4;
    meshes.push({
      kind: 'box',
      size: [boundsX(footprint) * 1.05, roofThickness, boundsZ(footprint) * 1.05],
      position: [centroid(footprint)[0], baseY + totalHeight + roofThickness / 2, centroid(footprint)[1]],
      materialId: roofMaterial,
      rotation: [0, 0, 0],
    });
  } else {
    const roofThickness = 0.3;
    meshes.push({
      kind: 'box',
      size: [boundsX(footprint) * 1.06, roofThickness, boundsZ(footprint) * 1.06],
      position: [centroid(footprint)[0], baseY + totalHeight + roofThickness / 2, centroid(footprint)[1]],
      materialId: roofMaterial,
    });
  }

  const windowsPerStory = spec.windowsPerStory ?? 2;
  const windowSize = spec.windowSize ?? 0.3;
  const facadeNormals = facadeAxes(footprint);
  for (let s = 0; s < stories; s++) {
    const windowY = baseY + storyHeight * (s + 0.5);
    for (const facade of facadeNormals) {
      for (let w = 0; w < windowsPerStory; w++) {
        const t = (w + 0.5) / windowsPerStory;
        const wx = facade.start[0] + (facade.end[0] - facade.start[0]) * t + facade.normal[0] * 0.05;
        const wz = facade.start[1] + (facade.end[1] - facade.start[1]) * t + facade.normal[1] * 0.05;
        meshes.push({
          kind: 'sphere',
          radius: windowSize,
          position: [wx, windowY, wz],
          materialId: windowMaterial,
        });
      }
    }
  }

  if (spec.entrance ?? true) {
    const front = facadeNormals[0];
    const door = midpoint2D(front.start, front.end);
    decals.push({
      id: `${spec.id || 'building'}_entry`,
      position: [door[0] + front.normal[0] * 0.6, baseY + 0.02, door[1] + front.normal[1] * 0.6],
      normal: [0, 1, 0],
      tangent: [front.normal[0], 0, front.normal[1]],
      size: [3, 1, 1.2],
      tint: [0.4, 0.32, 0.22, 0.85],
      opacity: 0.85,
    });
  }

  if (spec.warmInterior ?? true) {
    const c = centroid(footprint);
    lights.push({
      type: 'point',
      position: [c[0], baseY + totalHeight / 2, c[1]],
      color: [1, 0.85, 0.55],
      intensity: 6 + stories * 1.5,
      range: Math.max(boundsX(footprint), boundsZ(footprint)) + 4,
      source: 'inferred:building_interior',
    });
  }

  return { meshes, lights, decals };
}

function rectFootprint(w, d) {
  const hw = w / 2, hd = d / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
}

function centroid(points) {
  let sx = 0, sz = 0;
  for (const [x, z] of points) { sx += x; sz += z; }
  return [sx / points.length, sz / points.length];
}

function boundsX(points) {
  let lo = Infinity, hi = -Infinity;
  for (const [x] of points) { if (x < lo) lo = x; if (x > hi) hi = x; }
  return Math.max(0.01, hi - lo);
}
function boundsZ(points) {
  let lo = Infinity, hi = -Infinity;
  for (const [, z] of points) { if (z < lo) lo = z; if (z > hi) hi = z; }
  return Math.max(0.01, hi - lo);
}
function midpoint(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
function midpoint2D(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }

function facadeAxes(footprint) {
  const axes = [];
  const n = footprint.length;
  for (let i = 0; i < n; i++) {
    const start = footprint[i];
    const end = footprint[(i + 1) % n];
    const dx = end[0] - start[0];
    const dz = end[1] - start[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    const nx = tz;
    const nz = -tx;
    axes.push({ start, end, normal: [nx, nz] });
  }
  return axes;
}
