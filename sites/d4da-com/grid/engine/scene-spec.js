import { vec3 } from './math.js';
import { PROCEDURAL_ROUGHNESS_VARIATION } from '../textures/procedural.js';
import { getAsset, registerAsset, hasAsset } from './asset-registry.js';
import { registerProceduralAssets } from './procedural-assets.js';

export const SCENE_SPEC_VERSION = 2;

const HEIGHT_GENERATORS = {
  flat: () => () => 0,
  sines: (params = {}) => {
    const fx = params.fx ?? 0.06;
    const fz = params.fz ?? 0.06;
    const amp = params.amp ?? 4;
    const detailFx = params.detailFx ?? 0.02;
    const detailAmp = params.detailAmp ?? 2;
    return (x, z) => Math.sin(x * fx) * Math.cos(z * fz) * amp + Math.sin((x + z) * detailFx) * detailAmp;
  },
  hills: (params = {}) => {
    const seed = params.seed ?? 1;
    const scale = params.scale ?? 0.04;
    const amp = params.amp ?? 5;
    const offsetX = (seed * 1.7) % 100;
    const offsetZ = (seed * 2.3) % 100;
    return (x, z) =>
      (Math.sin((x + offsetX) * scale) + Math.cos((z + offsetZ) * scale * 1.3)) * amp * 0.5
      + Math.sin((x + z) * scale * 2) * amp * 0.25;
  },
  ridge: (params = {}) => {
    const amp = params.amp ?? 6;
    const width = params.width ?? 12;
    const dir = params.dir ?? 0;
    const cosD = Math.cos(dir), sinD = Math.sin(dir);
    return (x, z) => {
      const u = x * cosD + z * sinD;
      return amp / (1 + (u / width) * (u / width));
    };
  },
};

export function resolveHeightFn(spec) {
  if (typeof spec === 'function') return spec;
  if (!spec) return () => 0;
  if (typeof spec === 'string') return (HEIGHT_GENERATORS[spec] || HEIGHT_GENERATORS.flat)();
  if (typeof spec === 'object' && spec.kind) {
    const gen = HEIGHT_GENERATORS[spec.kind] || HEIGHT_GENERATORS.flat;
    return gen(spec);
  }
  return () => 0;
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function asColor(c, fallback = [0.7, 0.7, 0.7]) {
  if (!Array.isArray(c) || c.length < 3) return fallback;
  return [clamp01(c[0]), clamp01(c[1]), clamp01(c[2])];
}

export function applySceneSpec(scene, spec) {
  if (!spec || typeof spec !== 'object') return;

  registerProceduralAssets();
  scene.reset();

  if (spec.style) scene.setStyle(spec.style);
  if (spec.render) scene.setRender(spec.render);

  if (spec.sky) {
    scene.setSky({
      top: asColor(spec.sky.top, [0.45, 0.62, 0.92]),
      bottom: asColor(spec.sky.bottom, [0.93, 0.86, 0.74]),
    });
  }
  if (spec.ambient) scene.setAmbient(asColor(spec.ambient, [0.2, 0.22, 0.3]));
  if (spec.light) {
    scene.setLight({
      direction: spec.light.direction || [-0.4, -1, -0.3],
      color: asColor(spec.light.color, [1, 0.98, 0.92]),
      intensity: spec.light.intensity ?? 1.2,
    });
  }
  if (spec.fog) {
    scene.setFog({ color: asColor(spec.fog.color, [0.7, 0.75, 0.82]), density: spec.fog.density ?? 0 });
  }

  if (spec.environment) scene.setEnvironment(spec.environment);

  if (Array.isArray(spec.assets)) {
    for (const a of spec.assets) {
      if (!a?.id) continue;
      if (a.build || a.lods || a.url) {
        if (!hasAsset(a.id)) registerAsset(a);
      }
    }
  }

  if (spec.materials && typeof spec.materials === 'object') {
    for (const [id, m] of Object.entries(spec.materials)) {
      const textureId = m.texture || m.textureId || null;
      const roughnessProfile = textureId ? PROCEDURAL_ROUGHNESS_VARIATION[textureId] : null;
      scene.registerMaterial({
        id,
        baseColor: asColor(m.baseColor, [0.7, 0.7, 0.7]),
        roughness: m.roughness ?? roughnessProfile?.base,
        roughnessVariation: m.roughnessVariation ?? roughnessProfile?.variation,
        metallic: m.metallic,
        ao: m.ao,
        specular: m.specular,
        clearcoat: m.clearcoat ?? (textureId === 'water' ? 0.85 : undefined),
        sheen: m.sheen,
        subsurface: m.subsurface,
        anisotropy: m.anisotropy ?? (textureId === 'water' ? 0.2 : undefined),
        transmission: m.transmission ?? (textureId === 'water' ? 0.4 : undefined),
        iridescence: m.iridescence,
        emissiveStrength: m.emissiveStrength,
        textureId,
        normalTextureId: m.normalTexture || m.normalTextureId || inferNormalTextureId(textureId),
        normalStrength: m.normalStrength,
        triplanar: m.triplanar ?? m.mapping === 'triplanar',
        triplanarScale: m.triplanarScale,
        uvScale: m.uvScale,
        uvOffset: m.uvOffset,
        fogStrength: m.fogStrength,
      });
    }
  }

  if (spec.ground) {
    const g = spec.ground;
    const groundOpts = materialOpts(g);
    if (g.kind === 'terrain') {
      scene.terrain({
        ...groundOpts,
        size: g.size ?? 200,
        segments: g.segments ?? 96,
        height: resolveHeightFn(g.height),
      });
    } else if (g.kind === 'plane' || g.kind === undefined) {
      scene.plane({ ...groundOpts, size: g.size ?? [200, 200] });
    }
  }

  for (const m of spec.meshes || []) {
    placeMesh(scene, m);
  }
  for (const sc of spec.scatters || []) {
    placeScatter(scene, sc);
  }

  for (const light of spec.lights || []) scene.addLight(normalizeLight(light));
  for (const decal of spec.decals || []) scene.addDecal(normalizeDecal(decal));
  for (const emitter of spec.particles || []) scene.addParticleEmitter(normalizeEmitter(emitter));
  for (const path of spec.paths || []) scene.addPath(normalizePath(path));
  for (const probe of spec.probes || []) scene.addProbe(normalizeProbe(probe));
  if (spec.audio) scene.setAudio(spec.audio);

  const cam = spec.camera;
  if (cam) {
    if (cam.position) {
      scene.camera.position[0] = cam.position[0];
      scene.camera.position[1] = cam.position[1];
      scene.camera.position[2] = cam.position[2];
    }
    if (cam.lookAt) scene.camera.lookAt(cam.lookAt);
    if (cam.yaw != null) scene.camera.yaw = cam.yaw;
    if (cam.pitch != null) scene.camera.pitch = cam.pitch;
    if (cam.fov != null) {
      const fovDeg = Math.min(Math.max(Number(cam.fov), 20), 95);
      scene.camera.fov = (fovDeg * Math.PI) / 180;
    }
  }
}

function materialOpts(m) {
  if (m.material && typeof m.material === 'string') {
    return { material: m.material };
  }
  if (m.materialId) {
    return { material: m.materialId };
  }
  if (typeof m.material === 'object' && m.material) {
    return { material: m.material };
  }
  return { color: asColor(m.color, [0.7, 0.7, 0.7]) };
}

function inferNormalTextureId(textureId) {
  if (!textureId) return null;
  return `${textureId}_normal`;
}

function placeMesh(scene, m) {
  if (m.kind === 'asset') {
    placeAsset(scene, m);
    return;
  }
  const opts = {
    position: m.position,
    rotation: m.rotation,
    scale: m.scale,
    ...materialOpts(m),
  };
  switch (m.kind) {
    case 'box': scene.box({ ...opts, size: m.size ?? 1 }); break;
    case 'sphere': scene.sphere({ ...opts, radius: m.radius ?? 1, latBands: m.latBands, lonBands: m.lonBands }); break;
    case 'cylinder': scene.cylinder({ ...opts, radius: m.radius, radiusTop: m.radiusTop, radiusBottom: m.radiusBottom, height: m.height ?? 1, radialSegments: m.radialSegments }); break;
    case 'cone': scene.cone({ ...opts, radius: m.radius ?? 1, height: m.height ?? 1, radialSegments: m.radialSegments }); break;
    case 'capsule': scene.capsule({ ...opts, radius: m.radius ?? 0.5, length: m.length ?? 1, radialSegments: m.radialSegments, capSegments: m.capSegments }); break;
    case 'torus': scene.torus({ ...opts, majorRadius: m.majorRadius ?? 1, minorRadius: m.minorRadius ?? 0.3, radialSegments: m.radialSegments, tubularSegments: m.tubularSegments }); break;
    case 'plane': scene.plane({ ...opts, size: m.size ?? [1, 1] }); break;
    case 'extrude': {
      if (Array.isArray(m.points) && m.points.length >= 3) {
        scene.extrude({ ...opts, points: m.points, height: m.height ?? 1 });
      }
      break;
    }
    case 'ribbon':
    case 'path': {
      if (Array.isArray(m.points) && m.points.length >= 2) {
        scene.ribbon({ ...opts, points: m.points, width: m.width ?? 1, segments: m.segments ?? 64, height: m.height ?? 0.05 });
      }
      break;
    }
    default: scene.box({ ...opts, size: m.size ?? 1 }); break;
  }
}

function placeAsset(scene, m) {
  const entry = getAsset(m.assetId);
  if (!entry || typeof entry.build !== 'function') {
    console.warn(`scene-spec: asset "${m.assetId}" not found or missing build()`);
    return;
  }
  if (entry.defaultMaterials) {
    for (const [id, matSpec] of Object.entries(entry.defaultMaterials)) {
      if (!scene.materials.byId.has(id)) {
        const textureId = matSpec.texture || matSpec.textureId || null;
        const profile = textureId ? PROCEDURAL_ROUGHNESS_VARIATION[textureId] : null;
        scene.registerMaterial({
          id,
          baseColor: matSpec.baseColor || [0.7, 0.7, 0.7],
          roughness: matSpec.roughness ?? profile?.base,
          roughnessVariation: matSpec.roughnessVariation ?? profile?.variation,
          metallic: matSpec.metallic,
          ao: matSpec.ao,
          specular: matSpec.specular,
          clearcoat: matSpec.clearcoat,
          sheen: matSpec.sheen,
          subsurface: matSpec.subsurface,
          anisotropy: matSpec.anisotropy,
          transmission: matSpec.transmission,
          iridescence: matSpec.iridescence,
          emissiveStrength: matSpec.emissiveStrength,
          textureId,
          normalTextureId: matSpec.normalTexture || matSpec.normalTextureId || inferNormalTextureId(textureId),
          normalStrength: matSpec.normalStrength,
          triplanar: matSpec.triplanar ?? matSpec.mapping === 'triplanar',
          triplanarScale: matSpec.triplanarScale,
          uvScale: matSpec.uvScale,
          uvOffset: matSpec.uvOffset,
          fogStrength: matSpec.fogStrength,
        });
      }
    }
  }
  const built = entry.build({
    variantSeed: m.variantSeed ?? hashSeed(m.position),
    scale: m.scale ?? 1,
  });
  const parentPos = m.position || [0, 0, 0];
  const parentYaw = Array.isArray(m.rotation) ? (m.rotation[1] || 0) : 0;
  const parentScale = typeof m.scale === 'number' ? m.scale : 1;
  const cosY = Math.cos(parentYaw), sinY = Math.sin(parentYaw);
  for (const sub of built.meshes || []) {
    const lp = sub.position || [0, 0, 0];
    const sx = lp[0] * parentScale, sz = lp[2] * parentScale;
    const wx = parentPos[0] + (sx * cosY - sz * sinY);
    const wz = parentPos[2] + (sx * sinY + sz * cosY);
    const wy = parentPos[1] + lp[1] * parentScale;
    const subRotation = sub.rotation || [0, 0, 0];
    const composedRotation = [subRotation[0], (subRotation[1] || 0) + parentYaw, subRotation[2]];
    placeMesh(scene, scaleSubMesh({
      ...sub,
      position: [wx, wy, wz],
      rotation: composedRotation,
    }, parentScale));
  }
}

function scaleSubMesh(sub, parentScale) {
  if (parentScale === 1 || parentScale == null) return sub;
  const out = { ...sub };
  if (typeof out.scale === 'number') out.scale = out.scale * parentScale;
  else if (Array.isArray(out.scale)) out.scale = out.scale.map((v) => v * parentScale);
  else out.scale = parentScale;
  if (out.radius != null) out.radius *= parentScale;
  if (out.radiusTop != null) out.radiusTop *= parentScale;
  if (out.radiusBottom != null) out.radiusBottom *= parentScale;
  if (out.height != null) out.height *= parentScale;
  if (out.length != null) out.length *= parentScale;
  if (out.majorRadius != null) out.majorRadius *= parentScale;
  if (out.minorRadius != null) out.minorRadius *= parentScale;
  if (Array.isArray(out.size)) out.size = out.size.map((v) => v * parentScale);
  else if (typeof out.size === 'number') out.size = out.size * parentScale;
  return out;
}

function hashSeed(position) {
  if (!Array.isArray(position)) return 1;
  const x = Math.floor((position[0] || 0) * 13.7);
  const z = Math.floor((position[2] || 0) * 19.3);
  return ((x * 73856093) ^ (z * 19349663)) >>> 0 || 1;
}

function normalizeLight(l) {
  return {
    type: l.type || 'point',
    position: l.position || [0, 1, 0],
    direction: l.direction || null,
    color: l.color || [1, 0.92, 0.8],
    intensity: l.intensity ?? 8,
    range: l.range ?? 8,
    innerCone: l.innerCone,
    outerCone: l.outerCone,
    width: l.width,
    height: l.height,
    castShadows: !!l.castShadows,
    cookie: l.cookie || null,
    id: l.id || null,
  };
}

function normalizeDecal(d) {
  return {
    id: d.id || null,
    position: d.position || [0, 0, 0],
    normal: d.normal || [0, 1, 0],
    tangent: d.tangent || [1, 0, 0],
    size: d.size || [1, 1, 1],
    materialId: d.materialId || d.material || null,
    tint: d.tint || [1, 1, 1, 1],
    opacity: d.opacity ?? 1,
  };
}

function normalizeEmitter(e) {
  return {
    id: e.id || null,
    preset: e.preset || 'fire',
    position: e.position || [0, 0.5, 0],
    capacity: e.capacity ?? 1024,
    radius: e.radius ?? 0.5,
    overrides: e.overrides || null,
    base: e.base || null,
  };
}

function normalizePath(p) {
  return {
    id: p.id || null,
    kind: p.kind || 'camera',
    points: Array.isArray(p.points) ? p.points : [],
    duration: p.duration ?? 8,
    easing: p.easing || 'inOutCubic',
    loop: !!p.loop,
  };
}

function normalizeProbe(p) {
  return {
    id: p.id || null,
    position: p.position || [0, 2, 0],
    bounds: p.bounds || null,
    influence: p.influence ?? 8,
  };
}

function placeScatter(scene, sc) {
  const instances = expandScatter(sc);
  scene.scatter({
    shape: sc.shape || 'box',
    size: sc.size,
    radius: sc.radius,
    height: sc.height,
    majorRadius: sc.majorRadius,
    minorRadius: sc.minorRadius,
    length: sc.length,
    radialSegments: sc.radialSegments,
    capSegments: sc.capSegments,
    latBands: sc.latBands,
    lonBands: sc.lonBands,
    tubularSegments: sc.tubularSegments,
    ...materialOpts(sc),
    instances,
  });
}

function expandScatter(sc) {
  if (Array.isArray(sc.instances)) return sc.instances;
  const layout = sc.layout || { kind: 'random', count: 100 };
  const rng = mulberry32(layout.seed ?? 1);
  const count = layout.count ?? 100;
  const out = [];
  for (let i = 0; i < count; i++) {
    const inst = makeLayoutInstance(layout, i, count, rng, sc);
    if (inst) out.push(inst);
  }
  return out;
}

function makeLayoutInstance(layout, i, count, rng, sc) {
  const colorRange = sc.colorRange || (sc.color ? [sc.color, sc.color] : null);
  const scaleRange = sc.scaleRange || [1, 1];
  const heightRange = sc.heightRange || null;
  const color = colorRange ? lerpColor(colorRange[0], colorRange[1], rng()) : null;
  const baseScale = lerp(scaleRange[0], scaleRange[1], rng());
  const verticalScale = heightRange ? lerp(heightRange[0], heightRange[1], rng()) : baseScale;
  let position;
  if (layout.kind === 'ring') {
    const r = lerp(layout.innerRadius ?? 5, layout.outerRadius ?? 10, rng());
    const a = (layout.startAngle ?? 0) + ((i + rng() * (layout.jitter ?? 0)) / count) * (layout.sweep ?? Math.PI * 2);
    position = [Math.cos(a) * r + (layout.center?.[0] || 0), layout.y ?? verticalScale / 2, Math.sin(a) * r + (layout.center?.[2] || 0)];
  } else if (layout.kind === 'grid') {
    const cols = layout.cols ?? Math.round(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const cx = i % cols, cz = Math.floor(i / cols);
    const sx = layout.spacingX ?? 2, sz = layout.spacingZ ?? 2;
    const j = layout.jitter ?? 0;
    position = [
      (cx - (cols - 1) / 2) * sx + (rng() - 0.5) * j + (layout.center?.[0] || 0),
      layout.y ?? verticalScale / 2,
      (cz - (rows - 1) / 2) * sz + (rng() - 0.5) * j + (layout.center?.[2] || 0),
    ];
  } else if (layout.kind === 'cluster') {
    const r = (layout.radius ?? 8) * Math.sqrt(rng());
    const a = rng() * Math.PI * 2;
    position = [Math.cos(a) * r + (layout.center?.[0] || 0), layout.y ?? verticalScale / 2, Math.sin(a) * r + (layout.center?.[2] || 0)];
  } else {
    const w = layout.width ?? 40, d = layout.depth ?? 40;
    position = [(rng() - 0.5) * w + (layout.center?.[0] || 0), layout.y ?? verticalScale / 2, (rng() - 0.5) * d + (layout.center?.[2] || 0)];
  }
  const inst = {
    position,
    rotation: layout.randomYaw ? [0, rng() * Math.PI * 2, 0] : (sc.rotation || [0, 0, 0]),
    scale: heightRange ? [baseScale, verticalScale, baseScale] : baseScale,
  };
  if (color) inst.color = color;
  return inst;
}

function lerp(a, b, t) { return a + (b - a) * t; }
function lerpColor(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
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
