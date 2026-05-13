import { ALL_PROCEDURAL_TEXTURES } from '../textures/procedural.js';

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function clampColor(c, fallback = [0.7, 0.7, 0.7]) {
  if (!Array.isArray(c) || c.length < 3) return fallback;
  return [clamp01(c[0]), clamp01(c[1]), clamp01(c[2])];
}

export const MAX_SCATTER_COUNT = 4000;
export const MAX_SCATTER_INSTANCES = 4000;
export const MAX_MESHES = 200;
export const MAX_SIZE = 500;

const VALID_TONEMAPS = new Set(['agx', 'aces', 'linear']);
const VALID_DEBUG_VIEWS = new Set(['final', 'scene-color', 'depth', 'normals', 'material']);
const BUILTIN_TEXTURE_IDS = new Set(Object.keys(ALL_PROCEDURAL_TEXTURES));

export function validateSpec(spec, options = {}) {
  const violations = [];
  const textureIds = new Set([...(options.textureIds || []), ...BUILTIN_TEXTURE_IDS]);
  if (!spec || typeof spec !== 'object') {
    violations.push(violation('no_spec', 'reject', 'spec is not an object'));
    return reject('spec is not an object', violations, null);
  }
  spec.version ||= 2;
  if (!spec.sky) violations.push(violation('missing_sky', 'reject', 'SceneSpec requires sky.'));
  if (!spec.light) violations.push(violation('missing_light', 'reject', 'SceneSpec requires directional light.'));
  if (!spec.ground) violations.push(violation('missing_ground', 'reject', 'SceneSpec requires ground.'));

  if (spec.sky) {
    spec.sky.top = clampColor(spec.sky.top, [0.45, 0.62, 0.92]);
    spec.sky.bottom = clampColor(spec.sky.bottom, [0.93, 0.86, 0.74]);
  }
  if (spec.ambient) spec.ambient = clampColor(spec.ambient, [0.22, 0.25, 0.32]);
  if (spec.light) {
    spec.light.color = clampColor(spec.light.color, [1, 0.98, 0.92]);
    spec.light.intensity = Math.min(Math.max(spec.light.intensity ?? 1, 0), 5);
  }
  if (spec.fog) {
    spec.fog.color = clampColor(spec.fog.color, [0.7, 0.75, 0.82]);
    spec.fog.density = Math.min(Math.max(spec.fog.density ?? 0, 0), 0.2);
  }

  const materialIds = new Set();
  if (spec.materials && typeof spec.materials === 'object') {
    for (const [id, m] of Object.entries(spec.materials)) {
      materialIds.add(id);
      m.baseColor = clampColor(m.baseColor, [0.7, 0.7, 0.7]);
      if (m.roughness != null) m.roughness = clamp01(m.roughness);
      if (m.roughnessVariation != null) m.roughnessVariation = clamp01(m.roughnessVariation);
      if (m.metallic != null) m.metallic = clamp01(m.metallic);
      if (m.ao != null) m.ao = clamp01(m.ao);
      if (m.specular != null) m.specular = clamp01(m.specular);
      if (m.emissiveStrength != null) m.emissiveStrength = Math.min(Math.max(m.emissiveStrength, 0), 8);
      if (m.fogStrength != null) m.fogStrength = clamp01(m.fogStrength);
      const textureId = m.texture || m.textureId;
      if (textureId && !textureIds.has(textureId)) {
        violations.push(violation('unknown_texture_ref', 'reject', `Unknown texture "${textureId}" on material "${id}".`, { id, textureId }));
      }
      const normalTextureId = m.normalTexture || m.normalTextureId;
      if (normalTextureId && !textureIds.has(normalTextureId)) {
        violations.push(violation('unknown_texture_ref', 'reject', `Unknown normal texture "${normalTextureId}" on material "${id}".`, { id, textureId: normalTextureId }));
      }
    }
  } else spec.materials = {};

  validateMaterialRef(spec.ground, 'ground', materialIds, violations);

  if (Array.isArray(spec.meshes)) {
    if (spec.meshes.length > MAX_MESHES) {
      spec.meshes = spec.meshes.slice(0, MAX_MESHES);
      violations.push(violation('mesh_count_clamped', 'soft_clamp', `Meshes clamped to ${MAX_MESHES}.`, { max: MAX_MESHES }));
    }
    for (const m of spec.meshes) {
      clampSize(m);
      validateMaterialRef(m, `mesh:${m.kind || 'unknown'}`, materialIds, violations);
    }
  } else spec.meshes = [];

  if (Array.isArray(spec.scatters)) {
    for (const s of spec.scatters) {
      if (s.layout?.count > MAX_SCATTER_COUNT) {
        s.layout.count = MAX_SCATTER_COUNT;
        violations.push(violation('scatter_count_clamped', 'soft_clamp', `Scatter count clamped to ${MAX_SCATTER_COUNT}.`, { max: MAX_SCATTER_COUNT }));
      }
      if (Array.isArray(s.instances) && s.instances.length > MAX_SCATTER_INSTANCES) {
        s.instances = s.instances.slice(0, MAX_SCATTER_INSTANCES);
        violations.push(violation('explicit_instances_clamped', 'soft_clamp', `Explicit scatter instances clamped to ${MAX_SCATTER_INSTANCES}.`, { max: MAX_SCATTER_INSTANCES }));
      }
      validateMaterialRef(s, `scatter:${s.shape || 'box'}`, materialIds, violations);
    }
  } else spec.scatters = [];

  validateRender(spec, violations);

  if (!spec.camera) spec.camera = { position: [16, 8, 22], lookAt: [0, 1, 0] };

  if (violations.some((v) => v.status === 'reject')) {
    const missing = violations.some((v) => v.code.startsWith('missing_'));
    return reject(missing ? 'missing required scene element' : 'invalid scene references', violations, spec);
  }
  return accept(spec, violations);
}

function clampSize(m) {
  if (Array.isArray(m.size)) m.size = m.size.map((v) => Math.min(Math.max(v, 0.01), MAX_SIZE));
  if (m.radius != null) m.radius = Math.min(Math.max(m.radius, 0.01), MAX_SIZE);
  if (m.height != null) m.height = Math.min(Math.max(m.height, 0.01), MAX_SIZE);
  if (m.majorRadius != null) m.majorRadius = Math.min(Math.max(m.majorRadius, 0.01), MAX_SIZE);
  if (m.minorRadius != null) m.minorRadius = Math.min(Math.max(m.minorRadius, 0.01), MAX_SIZE);
}

function validateMaterialRef(node, owner, materialIds, violations) {
  if (!node || typeof node !== 'object') return;
  const ref = typeof node.material === 'string' ? node.material : node.materialId;
  if (ref && !materialIds.has(ref)) {
    violations.push(violation('unknown_material_ref', 'reject', `Unknown material "${ref}" on ${owner}.`, { owner, materialId: ref }));
  }
  if (node.material && typeof node.material === 'object') {
    const textureId = node.material.texture || node.material.textureId;
    if (textureId && !BUILTIN_TEXTURE_IDS.has(textureId)) {
      violations.push(violation('unknown_texture_ref', 'reject', `Unknown inline material texture "${textureId}" on ${owner}.`, { owner, textureId }));
    }
  }
}

function validateRender(spec, violations) {
  const render = spec.render || {};
  const exposure = typeof render.exposure === 'number' ? render.exposure : 1;
  const tonemap = render.tonemap || 'agx';
  const debugView = render.debugView || 'final';
  const bloomIntensity = typeof render.bloomIntensity === 'number'
    ? render.bloomIntensity
    : typeof render.bloom?.intensity === 'number'
      ? render.bloom.intensity
      : 0.35;
  spec.render = {
    exposure: clampNumber(exposure, 0.05, 8, 1),
    tonemap: VALID_TONEMAPS.has(tonemap) ? tonemap : 'agx',
    debugView: VALID_DEBUG_VIEWS.has(debugView) ? debugView : 'final',
    vignette: clampNumber(render.vignette, 0, 1, 0),
    vignetteSoftness: clampNumber(render.vignetteSoftness, 0.001, 2, 0.4),
    filmGrain: clampNumber(render.filmGrain, 0, 0.2, 0),
    chromaticAberration: clampNumber(render.chromaticAberration, 0, 0.05, 0),
    bloomIntensity: clampNumber(bloomIntensity, 0, 1.5, 0.35),
    volumetricStrength: clampNumber(render.volumetricStrength, 0, 3, 1),
    taa: render.taa !== false,
    taaSharpen: clampNumber(render.taaSharpen, 0, 0.5, 0.08),
    lensFlare: clampNumber(render.lensFlare, 0, 1, 0),
    dither: clampNumber(render.dither, 0, 0.02, 0.002),
    sharpen: clampNumber(render.sharpen, 0, 0.5, 0),
    lift: clampSignedColor(render.lift, [0, 0, 0], -1, 1),
    gamma: clampSignedColor(render.gamma, [1, 1, 1], 0.05, 4),
    gain: clampSignedColor(render.gain, [1, 1, 1], 0, 4),
    lutStrength: clampNumber(render.lutStrength, 0, 1, 0),
    motionBlur: clampNumber(render.motionBlur, 0, 1, 0),
    dofStrength: clampNumber(render.dofStrength, 0, 1, 0),
    dofFocus: clampNumber(render.dofFocus, 0.1, 1000, 18),
    dofRange: clampNumber(render.dofRange, 0.1, 1000, 10),
  };
  if (spec.render.exposure !== exposure) {
    violations.push(violation('exposure_clamped', 'soft_clamp', 'Exposure clamped to renderer bounds.', { input: exposure, output: spec.render.exposure }));
  }
  if (spec.render.tonemap !== tonemap) {
    violations.push(violation('tonemap_defaulted', 'soft_clamp', `Unsupported tonemap "${tonemap}" defaulted to agx.`, { input: tonemap, output: spec.render.tonemap }));
  }
  if (spec.render.debugView !== debugView) {
    violations.push(violation('debug_view_defaulted', 'soft_clamp', `Unsupported debug view "${debugView}" defaulted to final.`, { input: debugView, output: spec.render.debugView }));
  }
}

function clampNumber(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

function clampSignedColor(c, fallback, min, max) {
  if (!Array.isArray(c) || c.length < 3) return fallback;
  return [
    clampNumber(c[0], min, max, fallback[0]),
    clampNumber(c[1], min, max, fallback[1]),
    clampNumber(c[2], min, max, fallback[2]),
  ];
}

function violation(code, status, detail, extra = {}) {
  return { code, status, detail, ...extra };
}

function accept(spec, violations) {
  const receipt = buildReceipt('accept', spec, violations);
  return {
    kind: 'accept',
    spec,
    summary: violations.length ? `accepted with ${violations.length} clamp/reference note${violations.length === 1 ? '' : 's'}` : 'accepted',
    receipt,
    properties: receipt.violations.length ? receipt.violations : [{ code: 'all_ok', status: 'pass' }],
  };
}

function reject(summary, violations, spec) {
  const receipt = buildReceipt('reject', spec, violations);
  return { kind: 'reject', summary, violations: violations.map((v) => v.code), receipt };
}

function buildReceipt(kind, spec, violations) {
  return {
    kind,
    version: spec?.version || null,
    summary: kind === 'accept'
      ? {
          meshes: Array.isArray(spec?.meshes) ? spec.meshes.length : 0,
          scatters: Array.isArray(spec?.scatters) ? spec.scatters.length : 0,
          materials: spec?.materials ? Object.keys(spec.materials).length : 0,
          render: spec?.render || null,
        }
      : null,
    limits: {
      maxMeshes: MAX_MESHES,
      maxScatterCount: MAX_SCATTER_COUNT,
      maxScatterInstances: MAX_SCATTER_INSTANCES,
      maxSize: MAX_SIZE,
    },
    violations,
  };
}
