export const SCENE_SPEC_V3_FIELDS = [
  'version',
  'style',
  'render',
  'environment',
  'sky',
  'fog',
  'ambient',
  'light',
  'lights',
  'materials',
  'textures',
  'ground',
  'water',
  'meshes',
  'scatters',
  'assets',
  'decals',
  'particles',
  'audio',
  'paths',
  'camera',
  'probes',
];

export const RENDER_BLOCK_FIELDS = [
  'pipeline',
  'exposure',
  'tonemap',
  'lutId',
  'bloom',
  'bloomIntensity',
  'shadows',
  'ao',
  'gi',
  'reflections',
  'volumetric',
  'volumetricStrength',
  'taa',
  'taaSharpen',
  'lensFlare',
  'dither',
  'sharpen',
  'motionBlur',
  'dof',
  'dofStrength',
  'dofFocus',
  'dofRange',
  'vignette',
  'vignetteSoftness',
  'filmGrain',
  'chromaticAberration',
  'lift',
  'gamma',
  'gain',
  'lutStrength',
  'debugView',
];

export const ENVIRONMENT_BLOCK_FIELDS = [
  'atmosphere',
  'sun',
  'moon',
  'windDirection',
  'windStrength',
  'envMap',
  'turbidity',
  'groundAlbedo',
  'celestial',
  'time',
  'weather',
];

export function migrateV2toV3(spec) {
  if (!spec || typeof spec !== 'object') return spec;
  if (spec.version === 3) return spec;
  const v3 = { ...spec, version: 3 };
  if (spec.render) v3.render = { ...spec.render };
  v3.environment = v3.environment || {
    sun: spec.light ? { direction: spec.light.direction, color: spec.light.color, intensity: spec.light.intensity } : null,
    windDirection: [1, 0, 0.3],
    windStrength: 0.4,
  };
  v3.lights = v3.lights || [];
  v3.decals = v3.decals || [];
  v3.particles = v3.particles || [];
  v3.assets = v3.assets || [];
  v3.audio = v3.audio || null;
  v3.paths = v3.paths || [];
  v3.probes = v3.probes || null;
  return v3;
}

export function validateRenderBlock(render = {}) {
  return {
    pipeline: render.pipeline || 'forward',
    exposure: render.exposure === 'auto' ? 'auto' : clampNumber(render.exposure, 0.05, 8, 1),
    tonemap: ['agx', 'aces', 'linear'].includes(render.tonemap) ? render.tonemap : 'agx',
    lutId: typeof render.lutId === 'string' ? render.lutId : null,
    bloom: render.bloom ? { intensity: clampNumber(render.bloom.intensity, 0, 1.5, 0.25), lensDirt: render.bloom.lensDirt || null } : null,
    bloomIntensity: clampNumber(render.bloomIntensity ?? render.bloom?.intensity, 0, 1.5, 0.35),
    shadows: render.shadows ? { cascades: clampNumber(render.shadows.cascades, 1, 4, 1, true), softness: render.shadows.softness || 'pcf', distance: clampNumber(render.shadows.distance, 10, 1000, 200) } : null,
    ao: render.ao || null,
    gi: render.gi || null,
    reflections: render.reflections || null,
    volumetric: render.volumetric || null,
    volumetricStrength: clampNumber(render.volumetricStrength, 0, 3, 1),
    taa: render.taa !== false,
    taaSharpen: clampNumber(render.taaSharpen, 0, 0.5, 0.08),
    lensFlare: clampNumber(render.lensFlare, 0, 1, 0),
    dither: clampNumber(render.dither, 0, 0.02, 0.002),
    sharpen: clampNumber(render.sharpen, 0, 0.5, 0),
    motionBlur: clampNumber(render.motionBlur, 0, 1, 0),
    dof: render.dof || null,
    dofStrength: clampNumber(render.dofStrength, 0, 1, 0),
    dofFocus: clampNumber(render.dofFocus, 0.1, 1000, 18),
    dofRange: clampNumber(render.dofRange, 0.1, 1000, 10),
    vignette: clampNumber(render.vignette, 0, 1, 0),
    vignetteSoftness: clampNumber(render.vignetteSoftness, 0.001, 2, 0.4),
    filmGrain: clampNumber(render.filmGrain, 0, 0.2, 0),
    chromaticAberration: clampNumber(render.chromaticAberration, 0, 0.05, 0),
    lift: clampSignedColor(render.lift, [0, 0, 0]),
    gamma: clampRangeColor(render.gamma, [1, 1, 1], 0.05, 4),
    gain: clampRangeColor(render.gain, [1, 1, 1], 0, 4),
    lutStrength: clampNumber(render.lutStrength, 0, 1, 0),
    debugView: ['final', 'scene-color', 'depth', 'normals', 'material'].includes(render.debugView) ? render.debugView : 'final',
  };
}

export function validateEnvironmentBlock(env = {}) {
  return {
    atmosphere: env.atmosphere || 'gradient',
    sun: env.sun || null,
    moon: env.moon || null,
    windDirection: Array.isArray(env.windDirection) && env.windDirection.length === 3 ? env.windDirection : [1, 0, 0.3],
    windStrength: clampNumber(env.windStrength, 0, 5, 0.4),
    envMap: env.envMap || 'auto',
    turbidity: clampNumber(env.turbidity, 1, 10, 2.5),
    groundAlbedo: clampColor(env.groundAlbedo, [0.1, 0.1, 0.1]),
    celestial: env.celestial || null,
    time: env.time || null,
    weather: env.weather || null,
  };
}

function clampNumber(v, min, max, fallback, integer = false) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  let out = Math.min(max, Math.max(min, v));
  if (integer) out = Math.round(out);
  return out;
}

function clampColor(c, fallback) {
  if (!Array.isArray(c) || c.length < 3) return fallback;
  return [c[0], c[1], c[2]].map((v) => Math.min(1, Math.max(0, v)));
}

function clampSignedColor(c, fallback) {
  if (!Array.isArray(c) || c.length < 3) return fallback;
  return [c[0], c[1], c[2]].map((v) => Math.min(1, Math.max(-1, v)));
}

function clampRangeColor(c, fallback, min, max) {
  if (!Array.isArray(c) || c.length < 3) return fallback;
  return [c[0], c[1], c[2]].map((v) => Math.min(max, Math.max(min, v)));
}
