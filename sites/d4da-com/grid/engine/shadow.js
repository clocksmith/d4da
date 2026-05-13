import { mat4 } from './math.js';
import { VERTEX_STRIDE } from './geometry.js';
import { InstancedMesh } from './mesh.js';

const SHADOW_INSTANCE_STRIDE = 192;
const SHADOW_DRAW_SIZE = 64;
const CASCADE_COUNT = 4;
const SHADOW_SAMPLE_SIZE = 320;
const SHADOW_PASS_SIZE = 80;

export class DirectionalShadowMap {
  constructor(device, { resolution = 2048, format = 'depth32float', cascadeCount = CASCADE_COUNT } = {}) {
    this.device = device;
    this.resolution = resolution;
    this.format = format;
    this.cascadeCount = cascadeCount;
    this.textures = [];
    this.views = [];
    this.texture = null;
    this.view = null;
    this.viewProjs = Array.from({ length: cascadeCount }, () => mat4.create());
    this.splits = new Float32Array([18, 55, 150, 360]);
    this.frameBuffer = device.createBuffer({
      size: SHADOW_SAMPLE_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.passFrameBuffer = device.createBuffer({
      size: SHADOW_PASS_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.scratch = new Float32Array(SHADOW_SAMPLE_SIZE / 4);
    this.passScratch = new Float32Array(SHADOW_PASS_SIZE / 4);
    this.frameLayout = null;
    this.drawLayout = null;
    this.pipeline = null;
    this.instancedPipeline = null;
    this.frameBindGroup = null;
    this.drawBindings = new WeakMap();
    this.drawScratch = new Float32Array(16);
    this.compareSampler = device.createSampler({
      compare: 'less-equal',
      magFilter: 'linear',
      minFilter: 'linear',
    });
    this.bias = { constant: 0.00008, slopeScale: 1.5, normalBias: 0.045 };
    this.pcss = { lightSize: 42, minRadius: 1.1, maxRadius: 5.5, searchRadius: 3 };
  }

  async init({ basePath = './engine/shaders' } = {}) {
    const code = await (await fetch(`${basePath}/shadow.wgsl`)).text();
    const module = this.device.createShaderModule({ code });
    this.frameLayout = this.device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }],
    });
    this.drawLayout = this.device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }],
    });
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.drawLayout] });
    const instancedLayout = this.device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout] });
    const vertexBufferDesc = {
      arrayStride: VERTEX_STRIDE,
      attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }],
    };
    const instanceBufferDesc = {
      arrayStride: SHADOW_INSTANCE_STRIDE,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 1, offset: 0,  format: 'float32x4' },
        { shaderLocation: 2, offset: 16, format: 'float32x4' },
        { shaderLocation: 3, offset: 32, format: 'float32x4' },
        { shaderLocation: 4, offset: 48, format: 'float32x4' },
      ],
    };
    this.pipeline = this.device.createRenderPipeline({
      layout,
      vertex: { module, entryPoint: 'vs_main', buffers: [vertexBufferDesc] },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: this.format, depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.instancedPipeline = this.device.createRenderPipeline({
      layout: instancedLayout,
      vertex: { module, entryPoint: 'vs_instanced', buffers: [vertexBufferDesc, instanceBufferDesc] },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: this.format, depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.frameBindGroup = this.device.createBindGroup({
      layout: this.frameLayout,
      entries: [{ binding: 0, resource: { buffer: this.passFrameBuffer } }],
    });
    this._ensureTextures();
  }

  _ensureTextures() {
    if (this.textures.length) return;
    for (let i = 0; i < this.cascadeCount; i++) {
      const texture = this.device.createTexture({
        label: `grid.shadow.cascade${i}`,
        size: [this.resolution, this.resolution, 1],
        format: this.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.textures.push(texture);
      this.views.push(texture.createView());
    }
    this.texture = this.textures[0];
    this.view = this.views[0];
  }

  computeLightMatrix({ lightDirection, sceneCenter = [0, 0, 0], radius = 60 }) {
    const dir = normalize(lightDirection);
    const eye = [
      sceneCenter[0] - dir[0] * radius * 2,
      sceneCenter[1] - dir[1] * radius * 2,
      sceneCenter[2] - dir[2] * radius * 2,
    ];
    const view = mat4.create();
    mat4.lookAt(view, new Float32Array(eye), new Float32Array(sceneCenter), new Float32Array([0, 1, 0]));
    const proj = ortho(-radius, radius, -radius, radius, -radius * 4, radius * 4);
    const vp = mat4.create();
    mat4.multiply(vp, proj, view);
    snapToTexel(vp, this.resolution);
    this.viewProjs[0] = vp;
    this.splits[0] = radius;
    return vp;
  }

  computeCascades({ camera, aspect = 1, lightDirection, sceneBounds }) {
    const dir = normalize(lightDirection);
    const forward = normalize(camera.forward ? camera.forward() : [0, 0, -1]);
    const maxSplit = Math.max(120, Math.min(520, (sceneBounds?.radius || 120) * 2.2));
    const baseSplits = [22, 64, 170, maxSplit];
    for (let i = 1; i < baseSplits.length; i++) baseSplits[i] = Math.max(baseSplits[i], baseSplits[i - 1] + 12);
    this.splits.set(baseSplits);

    let prev = Math.max(camera.near || 0.1, 0.1);
    for (let i = 0; i < this.cascadeCount; i++) {
      const far = this.splits[i];
      const centerDist = (prev + far) * 0.5;
      const frustumHeight = Math.tan((camera.fov || Math.PI / 3) * 0.5) * far * 2;
      const frustumWidth = frustumHeight * aspect;
      const radius = Math.max((far - prev) * 0.55, Math.hypot(frustumWidth, frustumHeight, far - prev) * 0.52, 18);
      const center = [
        camera.position[0] + forward[0] * centerDist,
        camera.position[1] + forward[1] * centerDist,
        camera.position[2] + forward[2] * centerDist,
      ];
      const eye = [
        center[0] - dir[0] * radius * 2.2,
        center[1] - dir[1] * radius * 2.2,
        center[2] - dir[2] * radius * 2.2,
      ];
      const view = mat4.create();
      mat4.lookAt(view, new Float32Array(eye), new Float32Array(center), new Float32Array([0, 1, 0]));
      const proj = ortho(-radius, radius, -radius, radius, -radius * 4, radius * 4);
      const vp = mat4.create();
      mat4.multiply(vp, proj, view);
      snapToTexel(vp, this.resolution);
      this.viewProjs[i] = vp;
      prev = far;
    }
  }

  writeSampleBuffer() {
    const s = this.scratch;
    s.fill(0);
    for (let i = 0; i < this.cascadeCount; i++) s.set(this.viewProjs[i], i * 16);
    s[64] = this.splits[0]; s[65] = this.splits[1]; s[66] = this.splits[2]; s[67] = this.splits[3];
    s[68] = this.bias.constant;
    s[69] = this.bias.normalBias;
    s[70] = this.resolution;
    s[71] = 0.12;
    s[72] = this.pcss.lightSize;
    s[73] = this.pcss.minRadius;
    s[74] = this.pcss.maxRadius;
    s[75] = this.pcss.searchRadius;
    this.device.queue.writeBuffer(this.frameBuffer, 0, s);
  }

  writePassFrameBuffer(cascadeIndex = 0) {
    this.passScratch.set(this.viewProjs[cascadeIndex], 0);
    this.passScratch[16] = this.bias.constant;
    this.passScratch[17] = this.bias.slopeScale;
    this.passScratch[18] = this.bias.normalBias;
    this.passScratch[19] = this.resolution;
    this.device.queue.writeBuffer(this.passFrameBuffer, 0, this.passScratch);
  }

  beginCascade(encoder, cascadeIndex = 0) {
    this._ensureTextures();
    this.writePassFrameBuffer(cascadeIndex);
    return encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: this.views[cascadeIndex],
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
  }

  begin(encoder) {
    return this.beginCascade(encoder, 0);
  }

  drawScene(pass, scene, instanceBufferGetter) {
    pass.setBindGroup(0, this.frameBindGroup);
    let mode = null;
    for (const mesh of scene.meshes) {
      if (mesh instanceof InstancedMesh) {
        if (!mesh.instanceCount) continue;
        if (mode !== 'instanced') {
          pass.setPipeline(this.instancedPipeline);
          mode = 'instanced';
        }
        const buffer = instanceBufferGetter ? instanceBufferGetter(mesh) : mesh.gpuBuffer;
        if (!buffer) continue;
        pass.setVertexBuffer(0, mesh.geometry.vertexBuffer);
        pass.setVertexBuffer(1, buffer);
        pass.setIndexBuffer(mesh.geometry.indexBuffer, 'uint32');
        pass.drawIndexed(mesh.geometry.indexCount, mesh.instanceCount);
        continue;
      }
      if (mode !== 'lit') {
        pass.setPipeline(this.pipeline);
        mode = 'lit';
      }
      mesh.updateModel?.();
      const { buffer, bindGroup } = this.ensureDrawBindings(mesh);
      this.drawScratch.set(mesh.model, 0);
      this.device.queue.writeBuffer(buffer, 0, this.drawScratch);
      pass.setBindGroup(1, bindGroup);
      pass.setVertexBuffer(0, mesh.geometry.vertexBuffer);
      pass.setIndexBuffer(mesh.geometry.indexBuffer, 'uint32');
      pass.drawIndexed(mesh.geometry.indexCount);
    }
  }

  ensureDrawBindings(mesh) {
    let binding = this.drawBindings.get(mesh);
    if (binding) return binding;
    const buffer = this.device.createBuffer({
      size: SHADOW_DRAW_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const bindGroup = this.device.createBindGroup({
      layout: this.drawLayout,
      entries: [{ binding: 0, resource: { buffer } }],
    });
    binding = { buffer, bindGroup };
    this.drawBindings.set(mesh, binding);
    return binding;
  }
}

function ortho(l, r, b, t, n, f) {
  const out = mat4.create();
  out[0] = 2 / (r - l);
  out[5] = 2 / (t - b);
  out[10] = 1 / (n - f);
  out[12] = (r + l) / (l - r);
  out[13] = (t + b) / (b - t);
  out[14] = n / (n - f);
  out[15] = 1;
  return out;
}

function snapToTexel(vp, resolution) {
  const tx = vp[12], ty = vp[13];
  const half = resolution * 0.5;
  vp[12] = Math.round(tx * half) / half;
  vp[13] = Math.round(ty * half) / half;
}

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
