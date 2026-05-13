import { Camera } from './camera.js';
import { DirectionalLight } from './light.js';
import { Geometry } from './geometry.js';
import { Mesh, InstancedMesh } from './mesh.js';
import { Material, MaterialRegistry } from './material.js';
import { vec3 } from './math.js';
import { buildBox } from '../primitives/box.js';
import { buildSphere } from '../primitives/sphere.js';
import { buildPlane } from '../primitives/plane.js';
import { buildTerrain } from '../primitives/terrain.js';
import { buildCylinder } from '../primitives/cylinder.js';
import { buildCone } from '../primitives/cone.js';
import { buildCapsule } from '../primitives/capsule.js';
import { buildTorus } from '../primitives/torus.js';
import { buildExtrudedPolygon } from '../primitives/extrude.js';
import { buildSplineRibbon } from './spline-mesh.js';

const DEFAULT_FOG = { color: [0.7, 0.75, 0.82], density: 0 };
const DEFAULT_RENDER = {
  exposure: 1,
  tonemap: 'agx',
  debugView: 'final',
  vignette: 0,
  vignetteSoftness: 0.4,
  filmGrain: 0,
  chromaticAberration: 0,
  bloomIntensity: 0.35,
  volumetricStrength: 1,
  taa: true,
  taaSharpen: 0.08,
  lensFlare: 0,
  dither: 0.002,
  sharpen: 0,
  lift: [0, 0, 0],
  gamma: [1, 1, 1],
  gain: [1, 1, 1],
  lutStrength: 0,
  motionBlur: 0,
  dofStrength: 0,
  dofFocus: 18,
  dofRange: 10,
};

export class Scene {
  constructor(device, format) {
    this.device = device;
    this.format = format;
    this.meshes = [];
    this.camera = new Camera();
    this.light = new DirectionalLight();
    this.ambient = vec3.create(0.25, 0.27, 0.34);
    this.skyTop = vec3.create(0.45, 0.62, 0.92);
    this.skyBottom = vec3.create(0.93, 0.86, 0.74);
    this.fog = { color: [...DEFAULT_FOG.color], density: DEFAULT_FOG.density };
    this.materials = new MaterialRegistry();
    this.style = null;
    this.render = { ...DEFAULT_RENDER };
    this.lights = [];
    this.decals = [];
    this.particles = [];
    this.paths = [];
    this.probes = [];
    this.audio = null;
    this.environment = null;
  }

  add(mesh) { this.meshes.push(mesh); return mesh; }

  clear() {
    for (const m of this.meshes) m.destroy?.();
    this.meshes.length = 0;
  }

  reset() {
    this.clear();
    this.camera = new Camera();
    this.light = new DirectionalLight();
    this.ambient = vec3.create(0.25, 0.27, 0.34);
    this.skyTop = vec3.create(0.45, 0.62, 0.92);
    this.skyBottom = vec3.create(0.93, 0.86, 0.74);
    this.fog = { color: [...DEFAULT_FOG.color], density: DEFAULT_FOG.density };
    this.materials.clear();
    this.style = null;
    this.render = { ...DEFAULT_RENDER };
    this.lights.length = 0;
    this.decals.length = 0;
    this.particles.length = 0;
    this.paths.length = 0;
    this.probes.length = 0;
    this.audio = null;
    this.environment = null;
  }

  addLight(light) { this.lights.push(light); return light; }
  addDecal(decal) { this.decals.push(decal); return decal; }
  addParticleEmitter(emitter) { this.particles.push(emitter); return emitter; }
  addPath(path) { this.paths.push(path); return path; }
  addProbe(probe) { this.probes.push(probe); return probe; }
  setAudio(audio) { this.audio = audio; }
  setEnvironment(environment) { this.environment = environment; }

  setLight(opts) { this.light = new DirectionalLight(opts); }

  setSky(opts = {}) {
    if (opts.top) this.skyTop = vec3.create(opts.top[0], opts.top[1], opts.top[2]);
    if (opts.bottom) this.skyBottom = vec3.create(opts.bottom[0], opts.bottom[1], opts.bottom[2]);
  }

  setAmbient(color) { this.ambient = vec3.create(color[0], color[1], color[2]); }

  setFog(opts = {}) {
    if (opts.color) this.fog.color = [opts.color[0], opts.color[1], opts.color[2]];
    if (opts.density != null) this.fog.density = opts.density;
  }

  setStyle(label) { this.style = label || null; }

  setRender(opts = {}) {
    this.render = {
      exposure: opts.exposure ?? this.render.exposure ?? DEFAULT_RENDER.exposure,
      tonemap: opts.tonemap || this.render.tonemap || DEFAULT_RENDER.tonemap,
      debugView: opts.debugView || this.render.debugView || DEFAULT_RENDER.debugView,
      vignette: opts.vignette ?? this.render.vignette ?? DEFAULT_RENDER.vignette,
      vignetteSoftness: opts.vignetteSoftness ?? this.render.vignetteSoftness ?? DEFAULT_RENDER.vignetteSoftness,
      filmGrain: opts.filmGrain ?? this.render.filmGrain ?? DEFAULT_RENDER.filmGrain,
      chromaticAberration: opts.chromaticAberration ?? this.render.chromaticAberration ?? DEFAULT_RENDER.chromaticAberration,
      bloomIntensity: opts.bloomIntensity ?? this.render.bloomIntensity ?? DEFAULT_RENDER.bloomIntensity,
      volumetricStrength: opts.volumetricStrength ?? this.render.volumetricStrength ?? DEFAULT_RENDER.volumetricStrength,
      taa: opts.taa ?? this.render.taa ?? DEFAULT_RENDER.taa,
      taaSharpen: opts.taaSharpen ?? this.render.taaSharpen ?? DEFAULT_RENDER.taaSharpen,
      lensFlare: opts.lensFlare ?? this.render.lensFlare ?? DEFAULT_RENDER.lensFlare,
      dither: opts.dither ?? this.render.dither ?? DEFAULT_RENDER.dither,
      sharpen: opts.sharpen ?? this.render.sharpen ?? DEFAULT_RENDER.sharpen,
      lift: opts.lift || this.render.lift || [...DEFAULT_RENDER.lift],
      gamma: opts.gamma || this.render.gamma || [...DEFAULT_RENDER.gamma],
      gain: opts.gain || this.render.gain || [...DEFAULT_RENDER.gain],
      lutStrength: opts.lutStrength ?? this.render.lutStrength ?? DEFAULT_RENDER.lutStrength,
      motionBlur: opts.motionBlur ?? this.render.motionBlur ?? DEFAULT_RENDER.motionBlur,
      dofStrength: opts.dofStrength ?? this.render.dofStrength ?? DEFAULT_RENDER.dofStrength,
      dofFocus: opts.dofFocus ?? this.render.dofFocus ?? DEFAULT_RENDER.dofFocus,
      dofRange: opts.dofRange ?? this.render.dofRange ?? DEFAULT_RENDER.dofRange,
    };
  }

  registerMaterial(spec) {
    const mat = spec instanceof Material ? spec : new Material(spec);
    if (!mat.id) throw new Error('material requires id');
    this.materials.register(mat);
    return mat;
  }

  registerMaterials(map = {}) {
    for (const [id, spec] of Object.entries(map)) {
      this.registerMaterial({ id, ...spec });
    }
  }

  resolveMaterial(opts = {}) {
    if (opts.material instanceof Material) return opts.material;
    if (typeof opts.material === 'string') {
      const found = this.materials.byId.get(opts.material);
      if (found) return found;
    }
    if (typeof opts.material === 'object' && opts.material) return new Material(opts.material);
    return new Material({ baseColor: opts.color || [0.7, 0.7, 0.7], emissiveStrength: 0 });
  }

  _addGeom(data, opts) {
    const geom = new Geometry(this.device, data.vertices, data.indices);
    const material = this.resolveMaterial(opts);
    return this.add(new Mesh(geom, { ...opts, material }));
  }

  _buildGeom(data) {
    return new Geometry(this.device, data.vertices, data.indices);
  }

  box(opts = {}) {
    const s = opts.size;
    const sx = Array.isArray(s) ? s[0] : (s ?? 1);
    const sy = Array.isArray(s) ? s[1] : (s ?? 1);
    const sz = Array.isArray(s) ? s[2] : (s ?? 1);
    return this._addGeom(buildBox(sx, sy, sz), opts);
  }

  sphere(opts = {}) {
    return this._addGeom(buildSphere(opts.radius ?? 1, opts.latBands ?? 16, opts.lonBands ?? 24), opts);
  }

  plane(opts = {}) {
    const s = opts.size;
    const sx = Array.isArray(s) ? s[0] : (s ?? 1);
    const sz = Array.isArray(s) ? s[1] : (s ?? 1);
    return this._addGeom(buildPlane(sx, sz, opts.segX ?? 1, opts.segZ ?? 1), opts);
  }

  terrain(opts = {}) {
    return this._addGeom(
      buildTerrain(opts.size ?? 100, opts.segments ?? 64, opts.height ?? (() => 0)),
      opts,
    );
  }

  cylinder(opts = {}) {
    return this._addGeom(
      buildCylinder(
        opts.radiusTop ?? opts.radius ?? 1,
        opts.radiusBottom ?? opts.radius ?? 1,
        opts.height ?? 1,
        opts.radialSegments ?? 24,
        opts.heightSegments ?? 1,
        opts.openEnded ?? false,
      ),
      opts,
    );
  }

  cone(opts = {}) {
    return this._addGeom(
      buildCone(opts.radius ?? 1, opts.height ?? 1, opts.radialSegments ?? 24, opts.heightSegments ?? 1, opts.openEnded ?? false),
      opts,
    );
  }

  capsule(opts = {}) {
    return this._addGeom(
      buildCapsule(opts.radius ?? 0.5, opts.length ?? 1, opts.radialSegments ?? 24, opts.capSegments ?? 12),
      opts,
    );
  }

  torus(opts = {}) {
    return this._addGeom(
      buildTorus(opts.majorRadius ?? 1, opts.minorRadius ?? 0.3, opts.radialSegments ?? 32, opts.tubularSegments ?? 16),
      opts,
    );
  }

  extrude(opts = {}) {
    if (!Array.isArray(opts.points) || opts.points.length < 3) {
      throw new Error('scene.extrude requires opts.points with at least 3 [x,z] pairs');
    }
    return this._addGeom(buildExtrudedPolygon(opts.points, opts.height ?? 1), opts);
  }

  ribbon(opts = {}) {
    if (!Array.isArray(opts.points) || opts.points.length < 2) {
      throw new Error('scene.ribbon requires opts.points with at least 2 [x,y,z] points');
    }
    return this._addGeom(buildSplineRibbon({
      points: opts.points,
      width: opts.width ?? 1,
      segments: opts.segments ?? 64,
      height: opts.height ?? 0.05,
      heightFn: opts.heightFn || null,
    }), opts);
  }

  scatter(opts = {}) {
    const shape = opts.shape || 'box';
    const builders = {
      box: () => buildBox(opts.size ?? 1, opts.size ?? 1, opts.size ?? 1),
      sphere: () => buildSphere(opts.radius ?? 1, opts.latBands ?? 12, opts.lonBands ?? 16),
      cylinder: () => buildCylinder(opts.radius ?? 1, opts.radius ?? 1, opts.height ?? 1, opts.radialSegments ?? 16),
      cone: () => buildCone(opts.radius ?? 1, opts.height ?? 1, opts.radialSegments ?? 16),
      capsule: () => buildCapsule(opts.radius ?? 0.5, opts.length ?? 1, opts.radialSegments ?? 16, opts.capSegments ?? 8),
      torus: () => buildTorus(opts.majorRadius ?? 1, opts.minorRadius ?? 0.3, opts.radialSegments ?? 24, opts.tubularSegments ?? 12),
    };
    const builder = builders[shape] || builders.box;
    const data = builder();
    const geom = this._buildGeom(data);
    const material = this.resolveMaterial(opts);
    const inst = new InstancedMesh(geom, opts.instances ?? [], { material });
    return this.add(inst);
  }
}
