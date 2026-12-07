import * as THREE from '../vendor/three/three.webgpu.js';

const { Fn, If, Discard, attribute, varying, uniform, texture, float, vec2, vec3, vec4,
  abs, clamp, cross, dFdx, dFdy, dot, exp, floor, fract, fwidth, max, min, mix, normalize, pow, reflect, sin, smoothstep, sqrt } = THREE.TSL;

// The only scene/rendering contract. Vertices are Float32 values:
// [clipX, clipY, depth01, height, slope, fade, fieldX, fieldZ, nx, ny, nz].
// A frame may add mesh.projection (camera terms); GPU renderers then project
// fieldX/height/fieldZ themselves and the clip positions may be stale.
// Sprite centers/radii use device pixels; all depths are in [0, 1].
// The existing camera projects the scene once; Three maps depth to each API.
const MESH_VERTEX_STRIDE = 11;
// Packed sort keys: 18 bits of depth above a 14-bit triangle index fit a Uint32.
const TRIANGLE_INDEX_LIMIT = 16384;
const DEPTH_KEY_MAX = 262143;
const PALETTE_SIZE = 64;
const TILE_PALETTE_SIZE = 8;
const TILE_PALETTE_OFFSET = PALETTE_SIZE - TILE_PALETTE_SIZE;
const LABELS = Object.freeze({ auto: 'Auto', webgpu: 'WebGPU', webgl: 'WebGL2', fallback: 'Canvas2D' });

function configureMaterial(material, position, fragment, depthWrite) {
  material.positionNode = position;
  material.fragmentNode = fragment;
  material.transparent = true;
  material.side = THREE.DoubleSide;
  material.forceSinglePass = true;
  material.depthWrite = depthWrite;
  material.depthFunc = THREE.LessEqualDepth;
  material.toneMapped = false;
  material.fog = false;
  material.blending = THREE.CustomBlending;
  material.blendEquation = THREE.AddEquation;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendEquationAlpha = THREE.AddEquation;
  material.blendSrcAlpha = THREE.OneFactor;
  material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return material;
}

// The vertex shader applies the runtime's camera (projectScreenTerms) to each
// field position and height, so camera motion needs no vertex upload. The CPU
// still writes clip positions for the Canvas2D fallback and for glass sorting.
function projectTerrain(u, depthBias) {
  const field = attribute('fieldPosition', 'vec2');
  const x = field.x.sub(u.projTarget.x), z = field.y.sub(u.projTarget.z);
  const h = attribute('terrainHeight', 'float').sub(u.projTarget.y);
  const side = x.mul(u.projAngle.x).sub(z.mul(u.projAngle.y));
  const ground = x.mul(u.projAngle.y).add(z.mul(u.projAngle.x));
  const viewDepth = max(u.projDepth.x, u.projDepth.z.add(ground.mul(u.projElevation.x)).sub(h.mul(u.projElevation.y)));
  const scale = u.projUnit.mul(48).div(viewDepth);
  const sx = side.mul(scale), sy = h.mul(u.projElevation.x).add(ground.mul(u.projElevation.y)).mul(scale).negate();
  const screenX = u.projScreen.x.mul(0.5).add(u.projScreen.z).add(sx.mul(u.projRoll.x).sub(sy.mul(u.projRoll.y)));
  const screenY = u.projScreen.y.mul(u.projScreen.w).add(sx.mul(u.projRoll.y).add(sy.mul(u.projRoll.x)));
  const near = u.projDepth.x, far = u.projDepth.y;
  const depth = clamp(far.div(far.sub(near)).sub(far.mul(near).div(far.sub(near).mul(viewDepth))), 0, 0.995);
  const projected = vec3(screenX.div(u.projScreen.x).mul(2).sub(1), float(1).sub(screenY.div(u.projScreen.y).mul(2)),
    depth.sub(depthBias).negate());
  // Frames without camera terms keep the original contract: supplied clip positions.
  const position = attribute('position', 'vec3');
  return mix(vec3(position.xy, position.z.sub(depthBias).negate()), projected, u.projEnabled);
}

// Cast the sphere's shadow onto each actual surface point, not a screen-space decal.
function marbleShadow(u, surfacePoint) {
  const light = normalize(vec3(-0.45, 0.82, -0.35));
  const delta = u.marbleCenter.sub(surfacePoint);
  const alongLight = dot(delta, light);
  const distanceToRay = sqrt(max(dot(delta, delta).sub(alongLight.mul(alongLight)), 0));
  const softness = u.marbleRadius.mul(0.45).add(max(alongLight, 0).mul(0.1));
  const coverage = float(1).sub(smoothstep(
    u.marbleRadius.sub(softness), u.marbleRadius.add(softness), distanceToRay));
  return coverage.mul(smoothstep(0, 0.05, alongLight)).mul(u.marbleShadowOpacity);
}

function createTerrainMaterial(u, palette) {
  const height = varying(attribute('terrainHeight', 'float'));
  const slopeValue = varying(attribute('terrainSlope', 'float'));
  const fadeValue = varying(attribute('terrainFade', 'float'));
  const field = varying(attribute('fieldPosition', 'vec2'));
  const surfaceNormal = varying(attribute('terrainNormal', 'vec3'));
  const fragment = Fn(() => {
    const fade = clamp(fadeValue, 0, 1);
    // Basin depth comes from the height field and normals, not circular cutouts.
    const depth = clamp(height.sub(u.heightMin).div(max(u.heightMax.sub(u.heightMin), 0.0001)), 0, 1);
    const slope = clamp(slopeValue.mul(0.65), 0, 1);
    const normal = normalize(surfaceNormal).toVar();
    If(u.crystalBlend.greaterThan(0.001), () => {
      const point = vec3(field.x, height, field.y);
      const face = normalize(cross(dFdx(point), dFdy(point))).toVar();
      If(face.y.lessThan(0), () => { face.assign(face.negate()); });
      normal.assign(normalize(mix(normal, face, u.crystalBlend)));
    });
    const light = normalize(vec3(-0.45, 0.82, -0.35));
    const illumination = clamp(dot(normal, light), 0, 1);
    // Plain uses a lighter gray surface behind its dark grid. Preserve the
    // colored atmospheres' lighting and blend continuously when switching.
    const darkTone = mix(0.2, 0.12, u.paletteStrength);
    const lightTone = mix(0.92, 0.78, u.paletteStrength);
    const tone = mix(darkTone, lightTone, smoothstep(0, 1, depth)).mul(illumination.mul(0.7).add(0.3));
    const tinted = mix(vec3(tone), u.tint.mul(tone), u.tintStrength).toVar();
    const paletteMask = u.paletteStrength.mul(mix(0.72, 1, depth)).mul(float(1).sub(slope.mul(0.12)));
    If(u.tileColorBlend.lessThan(1).and(u.paletteCount.greaterThan(0.5)).and(paletteMask.greaterThan(0.001)), () => {
      const waveA = sin(field.x.mul(0.34).add(field.y.mul(0.21)).add(u.time.mul(0.46))).mul(0.5).add(0.5);
      const waveB = sin(field.x.mul(0.18).sub(field.y.mul(0.31)).sub(u.time.mul(0.37)).add(1.7)).mul(0.5).add(0.5);
      const flowingPhase = fract(waveA.mul(0.6).add(waveB.mul(0.4)));
      // Match the CPU ribbon centerline. Animate the finish, not contact geometry.
      const roadCenter = sin(field.x.mul(0.22)).mul(3.6).add(sin(field.x.mul(0.55)).mul(0.7));
      const roadPhase = fract(field.y.sub(roadCenter).div(4.6).add(0.5).sub(u.time.mul(0.1)));
      const mineralPhase = fract(field.x.mul(0.08).add(field.y.mul(0.11)).add(height.mul(0.045)));
      const phase = mix(mix(flowingPhase, roadPhase, u.roadBlend), mineralPhase, u.crystalBlend);
      const count = max(u.paletteCount, 1);
      const scaled = phase.mul(count);
      const index = floor(scaled);
      const u0 = index.mod(count).add(0.5).div(PALETTE_SIZE);
      const u1 = index.add(1).mod(count).add(0.5).div(PALETTE_SIZE);
      // Explicit LOD avoids implicit derivatives inside this conditional.
      const c0 = texture(palette, vec2(u0, 0.5)).level(0).rgb;
      const c1 = texture(palette, vec2(u1, 0.5)).level(0).rgb;
      const color = mix(c0, c1, smoothstep(0, 1, scaled.sub(index)));
      const colorLight = illumination.mul(0.6).add(0.42);
      const roadSweep = pow(
        sin(field.x.mul(0.85).sub(u.time.mul(2.4))).mul(0.5).add(0.5), 10);
      const roadOffset = field.y.sub(roadCenter).div(2.3);
      const roadMask = exp(pow(abs(roadOffset), 4).negate());
      const roadLift = u.roadBlend.mul(roadMask).mul(roadSweep.mul(0.3).add(0.16));
      tinted.assign(mix(tinted, color.mul(colorLight.add(roadLift)), paletteMask));
    });
    If(u.tileColorBlend.greaterThan(0.001), () => {
      // One color per square cell. Advance the same eight-color sequence in
      // both axes; shared-edge neighbors differ, while diagonal corners may match.
      const cell = floor(field.sub(u.gridOrigin).div(u.gridStep));
      const tileIndex = cell.x.add(cell.y).mod(TILE_PALETTE_SIZE);
      const tileU = tileIndex.add(TILE_PALETTE_OFFSET + 0.5).div(PALETTE_SIZE);
      const tileColor = texture(palette, vec2(tileU, 0.5)).level(0).rgb;
      tinted.assign(mix(tinted, tileColor.mul(illumination.mul(0.6).add(0.42)), u.tileColorBlend));
    });
    If(u.crystalBlend.greaterThan(0.001), () => {
      const halfway = normalize(light.add(u.viewDirection));
      const gleam = pow(max(dot(normal, halfway), 0), 48);
      const rim = pow(float(1).sub(max(dot(normal, u.viewDirection), 0)), 3);
      tinted.addAssign(vec3(0.78, 0.86, 1).mul(gleam.mul(0.8).add(rim.mul(0.16))).mul(u.crystalBlend));
    });
    // Transparent faces retain a glass-like reflection while their coverage fades.
    // This changes the surface material, never the canvas or scene background.
    const glass = float(1).sub(u.tileAlpha);
    const halfway = normalize(light.add(u.viewDirection));
    const reflection = pow(max(dot(normal, halfway), 0), 48);
    const rim = pow(float(1).sub(max(dot(normal, u.viewDirection), 0)), 3);
    tinted.addAssign(vec3(0.78, 0.86, 1).mul(reflection.mul(0.6).add(rim.mul(0.2))).mul(glass));
    const delta = field.sub(u.glowCenter);
    const glow = exp(dot(delta, delta).div(-8)).mul(u.glowStrength)
      .mul(sin(u.time.mul(2.8)).mul(0.4).add(0.6));
    const shadow = marbleShadow(u, vec3(field.x, height, field.y));
    const shadowGray = min(tinted, vec3(0.24));
    const color = mix(tinted, shadowGray, shadow.mul(0.42))
      .add(vec3(0.12, 0.14, 0.22).mul(glow));
    const alpha = u.tileAlpha.mul(fade);
    return vec4(color, alpha);
  })();
  return configureMaterial(new THREE.MeshBasicNodeMaterial(), projectTerrain(u, 0), fragment, false);
}

function createLineMaterial(u) {
  const fade = varying(attribute('terrainFade', 'float'));
  const field = varying(attribute('fieldPosition', 'vec2'));
  const height = varying(attribute('terrainHeight', 'float'));
  const normal = varying(attribute('terrainNormal', 'vec3'));
  const fragment = Fn(() => {
    const rim = pow(float(1).sub(max(dot(normalize(normal), u.viewDirection), 0)), 3);
    const edgeReflection = rim.mul(0.7).add(0.15).mul(float(1).sub(u.tileAlpha));
    const lineColor = mix(u.lineTint, vec3(0.5, 0.6, 0.8), edgeReflection);
    const shadow = marbleShadow(u, vec3(field.x, height, field.y));
    return vec4(mix(lineColor, min(lineColor, vec3(0.24)), shadow.mul(0.42)),
      u.lineAlpha.mul(clamp(fade, 0, 1)));
  })();
  return configureMaterial(new THREE.LineBasicNodeMaterial(),
    projectTerrain(u, 0.000004), fragment, false);
}

function createSpriteMaterial(viewport) {
  const u = {
    center: uniform(new THREE.Vector2()),
    radius: uniform(new THREE.Vector2(1, 1)),
    slope: uniform(new THREE.Vector2()),
    orientation: uniform(new THREE.Vector4(0, 0, 0, 1)),
    cameraRight: uniform(new THREE.Vector3(1, 0, 0)),
    cameraUp: uniform(new THREE.Vector3(0, 1, 0)),
    cameraOut: uniform(new THREE.Vector3(0, 0, 1)),
    depth: uniform(0.5),
    opacity: uniform(1),
  };
  const local = attribute('position', 'vec3');
  const rawCorner = vec2(local.x, local.y.negate());
  const paddedRadius = u.radius.add(1);
  const corner = varying(rawCorner.mul(paddedRadius).div(max(u.radius, vec2(0.000001))));
  const pixel = u.center.add(rawCorner.mul(paddedRadius));
  const clip = vec2(pixel.x.div(viewport.x).mul(2).sub(1), float(1).sub(pixel.y.div(viewport.y).mul(2)));
  const fragment = Fn(() => {
    const r2 = dot(corner, corner);
    // One analytic pixel footprint on both APIs, including the silhouette padding.
    const edge = max(dot(abs(corner), vec2(1).div(max(u.radius, vec2(0.000001)))), 0.000001);
    const coverage = float(1).sub(smoothstep(float(1).sub(edge), float(1).add(edge), r2));
    If(coverage.lessThanEqual(0), () => { Discard(); });
    const normal = normalize(vec3(corner.x, corner.y.negate(), sqrt(max(float(1).sub(r2), 0))));
    const worldLight = normalize(vec3(-0.45, 0.82, -0.35));
    const light = vec3(dot(worldLight, u.cameraRight), dot(worldLight, u.cameraUp), dot(worldLight, u.cameraOut));
    const worldNormal = u.cameraRight.mul(normal.x).add(u.cameraUp.mul(normal.y)).add(u.cameraOut.mul(normal.z));
    const q = u.orientation.xyz.negate();
    const localNormal = worldNormal.add(cross(q, cross(q, worldNormal).add(worldNormal.mul(u.orientation.w))).mul(2));
    // Embedded metallic flakes stay attached to the rotating ball, not the screen.
    const grain = localNormal.mul(14);
    const cell = floor(grain);
    const seed = vec3(
      fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))).mul(43758.5453)),
      fract(sin(dot(cell, vec3(269.5, 183.3, 246.1))).mul(43758.5453)),
      fract(sin(dot(cell, vec3(113.5, 271.9, 124.6))).mul(43758.5453))
    );
    const offset = fract(grain).sub(seed.mul(0.5).add(0.25));
    const footprint = max(fwidth(grain.x), max(fwidth(grain.y), fwidth(grain.z)));
    const detail = float(1).sub(smoothstep(0.8, 2.5, footprint));
    const fleck = float(1).sub(smoothstep(0.035, 0.16, dot(offset, offset)))
      .mul(smoothstep(0.12, 0.4, seed.x)).mul(detail);
    const flakeNormal = normalize(localNormal.add(seed.sub(0.5).mul(0.9)));
    const rotation = u.orientation.xyz;
    const worldFlake = flakeNormal.add(cross(rotation,
      cross(rotation, flakeNormal).add(flakeNormal.mul(u.orientation.w))).mul(2));
    const halfLight = normalize(worldLight.add(u.cameraOut));
    const sparkle = pow(max(dot(worldFlake, halfLight), 0), 48).mul(fleck);
    const diffuse = clamp(dot(normal, light), 0, 1);
    const rim = pow(float(1).sub(clamp(normal.z, 0, 1)), 3);
    const specular = pow(max(dot(reflect(light.negate(), normal), vec3(0, 0, 1)), 0), 64);
    const resin = mix(vec3(0.003), vec3(0.026), diffuse);
    const metallic = mix(vec3(0.65), vec3(1), seed.z);
    const base = mix(resin, metallic.mul(diffuse.mul(0.5).add(0.5)), fleck.mul(0.92));
    return vec4(base.add(vec3(sparkle.mul(2.4).add(specular.mul(0.95))))
      .add(vec3(rim.mul(0.08))), u.opacity.mul(coverage));
  })();
  const material = configureMaterial(new THREE.MeshBasicNodeMaterial(), vec3(clip, u.depth.negate()), fragment, false);
  // Keep the marble legible through the translucent field and behind tall spires.
  material.depthTest = false;
  return {
    uniforms: u,
    material,
  };
}

class ThreeSceneRenderer {
  constructor(canvas, geometry, preference) {
    this.canvas = canvas;
    this.geometry = geometry;
    this.preference = preference;
    this.capability = null;
    this.lossInfo = null;
    this.onLoss = null;
    this.disposed = false;
    this.resources = new Set();
    this.gpuProjection = true;
    this.vertexRevision = -1;
    this.renderer = new THREE.WebGPURenderer({
      canvas, alpha: false, antialias: true, samples: 4,
      forceWebGL: preference === 'webgl',
    });
    // Preserve the existing numeric shader colors instead of adding a transfer curve.
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.sortObjects = false;
    const handleNativeLoss = this.renderer.onDeviceLost.bind(this.renderer);
    this.renderer.onDeviceLost = (info) => {
      if (this.disposed) return;
      handleNativeLoss(info);
      this.lossInfo = { capability: this.capability, reason: info.reason, message: info.message };
      this.onLoss?.(this.lossInfo);
    };
  }

  own(resource) {
    this.resources.add(resource);
    return resource;
  }

  async initialize() {
    await this.renderer.init();
    this.capability = this.renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl';
    if (this.preference === 'webgpu' && this.capability !== 'webgpu') {
      throw new Error('WebGPU was requested but Three.js selected WebGL2.');
    }
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.clearColor = new THREE.Color();
    this.viewport = uniform(new THREE.Vector2(Math.max(1, this.canvas.width), Math.max(1, this.canvas.height)));
    this.uniforms = {
      heightMin: uniform(0), heightMax: uniform(1), tileAlpha: uniform(1), lineAlpha: uniform(1),
      tintStrength: uniform(0), paletteStrength: uniform(0), paletteCount: uniform(0), roadBlend: uniform(0),
      tileColorBlend: uniform(0), gridOrigin: uniform(0), gridStep: uniform(1),
      crystalBlend: uniform(0), viewDirection: uniform(new THREE.Vector3(0, 1, 0)),
      glowStrength: uniform(0), time: uniform(0), tint: uniform(new THREE.Vector3()),
      lineTint: uniform(new THREE.Vector3()), glowCenter: uniform(new THREE.Vector2()),
      marbleCenter: uniform(new THREE.Vector3()), marbleRadius: uniform(0.48),
      marbleShadowOpacity: uniform(0),
      projAngle: uniform(new THREE.Vector2(1, 0)), projElevation: uniform(new THREE.Vector2(1, 0)),
      projDepth: uniform(new THREE.Vector3(1, 160, 48)), projUnit: uniform(1),
      projTarget: uniform(new THREE.Vector3()), projRoll: uniform(new THREE.Vector2(1, 0)),
      projScreen: uniform(new THREE.Vector4(1, 1, 0, 0.5)), projEnabled: uniform(0),
    };
    this.paletteBytes = new Uint8Array(PALETTE_SIZE * 4);
    this.palette = this.own(new THREE.DataTexture(this.paletteBytes, PALETTE_SIZE, 1, THREE.RGBAFormat, THREE.UnsignedByteType));
    this.palette.colorSpace = THREE.NoColorSpace;
    this.palette.minFilter = this.palette.magFilter = THREE.NearestFilter;
    this.palette.generateMipmaps = false;
    this.palette.needsUpdate = true;

    this.vertices = new THREE.InterleavedBuffer(new Float32Array(this.geometry.vertexCapacity), MESH_VERTEX_STRIDE);
    this.vertices.setUsage(THREE.DynamicDrawUsage);
    const attributes = {
      position: new THREE.InterleavedBufferAttribute(this.vertices, 3, 0),
      terrainHeight: new THREE.InterleavedBufferAttribute(this.vertices, 1, 3),
      terrainSlope: new THREE.InterleavedBufferAttribute(this.vertices, 1, 4),
      terrainFade: new THREE.InterleavedBufferAttribute(this.vertices, 1, 5),
      fieldPosition: new THREE.InterleavedBufferAttribute(this.vertices, 2, 6),
      terrainNormal: new THREE.InterleavedBufferAttribute(this.vertices, 3, 8),
    };
    const terrainGeometry = this.own(new THREE.BufferGeometry());
    const lineGeometry = this.own(new THREE.BufferGeometry());
    for (const [name, value] of Object.entries(attributes)) {
      terrainGeometry.setAttribute(name, value);
      lineGeometry.setAttribute(name, value);
    }
    this.terrainIndex = new THREE.BufferAttribute(this.geometry.triangleIndices.slice(), 1);
    this.terrainIndex.setUsage(THREE.DynamicDrawUsage);
    this.triangleDepths = new Float32Array(this.geometry.triangleIndices.length / 3);
    this.triangleOrder = Uint32Array.from(this.triangleDepths, (_, index) => index);
    terrainGeometry.setIndex(this.terrainIndex);
    lineGeometry.setIndex(new THREE.BufferAttribute(this.geometry.lineIndices, 1));
    this.terrainMaterial = this.own(createTerrainMaterial(this.uniforms, this.palette));
    this.scene.add(new THREE.Mesh(terrainGeometry, this.terrainMaterial));
    this.scene.add(new THREE.LineSegments(lineGeometry, this.own(createLineMaterial(this.uniforms))));
    const spriteGeometry = this.own(new THREE.PlaneGeometry(2, 2));
    this.marble = createSpriteMaterial(this.viewport);
    this.marbleMesh = new THREE.Mesh(spriteGeometry, this.own(this.marble.material));
    this.scene.add(this.marbleMesh);
    this.workerMarbles = Array.from({ length: 4 }, () => {
      const sprite = createSpriteMaterial(this.viewport);
      const object = new THREE.Mesh(spriteGeometry, this.own(sprite.material));
      object.visible = false;
      this.scene.add(object);
      return { ...sprite, object };
    });
    this.scene.children.forEach((object, index) => {
      object.frustumCulled = false;
      object.renderOrder = index;
    });
    this.resize(this.canvas.width, this.canvas.height);
    await this.renderer.compileAsync(this.scene, this.camera);
    if (this.lossInfo) throw new Error(this.lossInfo.message || 'Renderer lost during initialization.');
    return true;
  }

  getProfile() {
    return {
      capability: this.capability, implementation: 'three-tsl', revision: THREE.REVISION,
      backend: this.capability === 'webgl' ? 'webgl2' : this.capability,
      compactTerrainVertices: false, packedTerrainScalars: false, gpuProjection: true,
      gpuDrivenDrawLists: false, indirectDraw: false, lastGpuPassMs: null,
      deviceLost: Boolean(this.lossInfo), deviceLossMessage: this.lossInfo?.message || null,
    };
  }

  resize(width, height) {
    if (this.disposed || this.lossInfo || !this.viewport) return;
    width = Math.max(1, width);
    height = Math.max(1, height);
    this.viewport.value.set(width, height);
    this.renderer.setSize(width, height, false);
  }

  updateSprite(target, centerX, centerY, radiusX, radiusY, depth, sprite) {
    target.center.value.set(centerX, centerY);
    target.radius.value.set(radiusX, radiusY);
    target.slope.value.set(sprite.slopeX, sprite.slopeZ);
    target.depth.value = depth;
    target.opacity.value = sprite.opacity;
    target.orientation.value.fromArray(sprite.orientation);
    target.cameraRight.value.fromArray(sprite.cameraRight);
    target.cameraUp.value.fromArray(sprite.cameraUp);
    target.cameraOut.value.fromArray(sprite.cameraOut);
  }

  sortTerrainBackToFront(vertexData) {
    const source = this.geometry.triangleIndices, sorted = this.terrainIndex.array;
    const count = this.triangleDepths.length, keys = this.triangleOrder;
    if (count < TRIANGLE_INDEX_LIMIT) {
      // Pack quantized depth above the triangle index so a native numeric sort,
      // without a JavaScript comparator, yields the depth order.
      for (let i = 0; i < count; i += 1) {
        const offset = i * 3;
        const depth = (vertexData[source[offset] * MESH_VERTEX_STRIDE + 2] +
          vertexData[source[offset + 1] * MESH_VERTEX_STRIDE + 2] +
          vertexData[source[offset + 2] * MESH_VERTEX_STRIDE + 2]) / 3;
        keys[i] = Math.min(DEPTH_KEY_MAX, Math.max(0, Math.round(depth * DEPTH_KEY_MAX))) * TRIANGLE_INDEX_LIMIT + i;
      }
      keys.sort();
      for (let i = 0; i < count; i += 1) {
        const from = (keys[count - 1 - i] % TRIANGLE_INDEX_LIMIT) * 3, to = i * 3;
        sorted[to] = source[from]; sorted[to + 1] = source[from + 1]; sorted[to + 2] = source[from + 2];
      }
    } else {
      for (let i = 0; i < count; i += 1) {
        const offset = i * 3;
        keys[i] = i;
        this.triangleDepths[i] = (vertexData[source[offset] * MESH_VERTEX_STRIDE + 2] +
          vertexData[source[offset + 1] * MESH_VERTEX_STRIDE + 2] +
          vertexData[source[offset + 2] * MESH_VERTEX_STRIDE + 2]) / 3;
      }
      keys.sort((a, b) => this.triangleDepths[b] - this.triangleDepths[a]);
      for (let i = 0; i < count; i += 1) {
        const from = keys[i] * 3, to = i * 3;
        sorted[to] = source[from]; sorted[to + 1] = source[from + 1]; sorted[to + 2] = source[from + 2];
      }
    }
    this.terrainIndex.needsUpdate = true;
  }

  draw(frame) {
    if (this.disposed || this.lossInfo) return;
    const mesh = frame.mesh;
    // Solid hides rear surfaces and lines. Glass keeps back-to-front blending.
    this.terrainMaterial.depthWrite = mesh.tileAlpha >= 1;
    // Heights, normals and fades change only when the runtime recomputes them.
    if (mesh.vertexRevision === undefined || mesh.vertexRevision !== this.vertexRevision) {
      this.vertices.array.set(mesh.vertexData);
      this.vertices.needsUpdate = true;
      this.vertexRevision = mesh.vertexRevision;
    }
    const projection = mesh.projection, u = this.uniforms;
    u.projEnabled.value = projection ? 1 : 0;
    if (projection) {
    u.projAngle.value.set(projection.cos, projection.sin);
    u.projElevation.value.set(projection.ce, projection.se);
    u.projDepth.value.set(projection.near, projection.far, projection.distance);
    u.projUnit.value = projection.unit;
    u.projTarget.value.set(projection.target.x, projection.target.h, projection.target.z);
    u.projRoll.value.set(Math.cos(projection.roll), Math.sin(projection.roll));
    u.projScreen.value.set(projection.width, projection.height, projection.xOffset, projection.yOffset);
    }
    // Solid writes depth, so face order does not matter. Glass blends back to
    // front without depth writes, so it needs faces sorted by projected depth.
    if (mesh.tileAlpha < 1) {
      this.sortTerrainBackToFront(mesh.vertexData);
      this.terrainIndexSorted = true;
    } else if (this.terrainIndexSorted) {
      this.terrainIndex.array.set(this.geometry.triangleIndices);
      this.terrainIndex.needsUpdate = true;
      this.terrainIndexSorted = false;
    }
    for (const key of ['heightMin', 'heightMax', 'tileAlpha', 'lineAlpha', 'tintStrength', 'paletteStrength', 'glowStrength', 'roadBlend', 'tileColorBlend', 'gridOrigin', 'gridStep', 'crystalBlend']) {
      this.uniforms[key].value = mesh[key];
    }
    this.uniforms.paletteCount.value = Math.min(PALETTE_SIZE, Math.max(0, mesh.paletteCount));
    this.uniforms.time.value = mesh.timeSec;
    this.uniforms.tint.value.fromArray(mesh.tint);
    this.uniforms.lineTint.value.fromArray(mesh.lineTint);
    this.uniforms.glowCenter.value.fromArray(mesh.glowCenter);
    this.uniforms.viewDirection.value.fromArray(mesh.viewDirection);
    let paletteChanged = false;
    for (let i = 0; i < this.paletteBytes.length; i += 1) {
      const value = Math.round(Math.max(0, Math.min(1, mesh.paletteColors[i] || 0)) * 255);
      if (this.paletteBytes[i] !== value) { this.paletteBytes[i] = value; paletteChanged = true; }
    }
    if (paletteChanged) this.palette.needsUpdate = true;
    this.marbleMesh.visible = Boolean(frame.marble);
    this.uniforms.marbleShadowOpacity.value = frame.marble?.shadowOpacity || 0;
    if (frame.marble) {
      const sprite = frame.marble;
      this.uniforms.marbleCenter.value.fromArray(sprite.worldCenter);
      this.uniforms.marbleRadius.value = sprite.worldRadius;
      this.updateSprite(this.marble.uniforms, sprite.centerX, sprite.centerY,
        sprite.radius, sprite.radius, sprite.depth, sprite);
    }
    this.workerMarbles.forEach((worker, index) => {
      const sprite = frame.workerMarbles?.[index];
      worker.object.visible = Boolean(sprite);
      if (sprite) this.updateSprite(worker.uniforms, sprite.centerX, sprite.centerY,
        sprite.radius, sprite.radius, sprite.depth, sprite);
    });
    this.renderer.setClearColor(this.clearColor.fromArray(frame.clearColor), 1);
    this.renderer.render(this.scene, this.camera);
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.onLoss = null;
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
    await this.renderer.dispose();
  }
}

class SceneCanvasFallbackRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.capability = 'fallback';
    this.lossInfo = null;
    this.onLoss = null;
  }
  initialize() {
    this.ctx = this.canvas.getContext('2d');
    if (!this.ctx) throw new Error('Canvas2D is unavailable.');
    return true;
  }
  getProfile() { return { capability: 'fallback', implementation: 'canvas2d', degraded: true }; }
  resize() {}
  dispose() { this.ctx = null; }
  draw(frame) {
    if (!this.ctx) return;
    const { width, height } = this.canvas;
    const ctx = this.ctx;
    const rgb = (frame?.clearColor || [0.04, 0.04, 0.06]).map((v) => Math.round(v * 255));
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, `rgb(${rgb.join(',')})`);
    gradient.addColorStop(1, 'rgb(5, 6, 10)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = Math.max(1, width * 0.001);
    for (let i = 0; i < 10; i += 1) {
      const y = height * (0.36 + i * 0.045);
      ctx.beginPath();
      ctx.moveTo(width * 0.12, y);
      ctx.bezierCurveTo(width * 0.34, y - height * 0.012, width * 0.66, y + height * 0.012, width * 0.88, y);
      ctx.stroke();
    }
  }
}

async function createSceneRenderer({ canvas, geometry, preferredCapability = 'auto', replaceCanvas }) {
  const modes = preferredCapability === 'auto' ? ['auto', 'webgl', 'fallback'] : [preferredCapability];
  let lastError;
  for (let i = 0; i < modes.length; i += 1) {
    if (i > 0) {
      if (!replaceCanvas) throw lastError;
      canvas = await replaceCanvas();
    }
    const renderer = modes[i] === 'fallback'
      ? new SceneCanvasFallbackRenderer(canvas)
      : new ThreeSceneRenderer(canvas, geometry, modes[i]);
    try {
      await renderer.initialize();
      return renderer;
    } catch (error) {
      lastError = error;
      await renderer.dispose();
      console.warn(`[d4da.com] ${LABELS[modes[i]]} initialization failed.`, error);
    }
  }
  throw lastError;
}

window.SimulatteWorldRendererFactory = Object.freeze({
  createSceneRenderer,
  meshVertexStride: MESH_VERTEX_STRIDE,
  paletteSize: PALETTE_SIZE,
  tilePaletteOffset: TILE_PALETTE_OFFSET,
  backendLabel: (mode) => LABELS[mode] || mode,
  modeAvailable: (mode, caps) => !caps || mode === 'auto' || mode === 'fallback' ||
    (mode === 'webgl' ? Boolean(caps.webgl2) : Boolean(caps.webgpuDevice && caps.webgpuContext)),
  recoveryModes: (mode, attempt) => [
    ...(attempt === 0 ? [mode] : []),
    ...(mode === 'webgpu' ? ['webgl'] : []),
    'fallback',
  ],
});
