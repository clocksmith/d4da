import { mat4 } from './math.js';
import { TANGENT_STRIDE, VERTEX_STRIDE } from './geometry.js';
import { InstancedMesh } from './mesh.js';
import { TextureCache } from './texture.js';
import { RenderTargets } from './render-targets.js';
import { DirectionalShadowMap } from './shadow.js';
import { Atmosphere } from './atmosphere.js';
import { VolumetricFog } from './volumetrics.js';
import { AutoExposure } from './auto-exposure.js';
import { FrameGraph, PipelineCache, TransientResourcePool } from './frame-graph.js';
import { ParticleSystem, PARTICLE_PRESETS } from './particles.js';

const FRAME_SIZE = 256;
const DRAW_SIZE = 256;
const SKY_SIZE = 256;
const COMPOSITE_SIZE = 144;
const PREPASS_FRAME_SIZE = 128;
const IBL_SIZE = 256;
const LIGHTS_SIZE = 1024;
const MAX_LIGHTS = 16;
const BLOOM_SIZE = 16;
const TAA_SIZE = 16;
const INSTANCE_STRIDE = 192;
const INSTANCE_FLOATS = 48;

const TONEMAP_CODES = { linear: 0, agx: 1, aces: 2 };
const DEBUG_VIEW_CODES = { final: 0, 'scene-color': 1, depth: 2, normals: 3, material: 4 };

export class Renderer {
  constructor(device, context, format, canvas) {
    this.device = device;
    this.context = context;
    this.format = format;
    this.canvas = canvas;
    this.frameGraph = new FrameGraph();
    this.pipelineCache = new PipelineCache(device);
    this.transientPool = new TransientResourcePool(device);
    this.targets = new RenderTargets(device, { pool: this.transientPool });
    this.depthFormat = this.targets.depthFormat;
    this.atmosphere = new Atmosphere(device);
    this.volumetrics = new VolumetricFog(device, { dimensions: [80, 45, 48] });
    this.autoExposure = new AutoExposure(device);

    this.frameBuffer = device.createBuffer({
      size: FRAME_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.prepassFrameBuffer = device.createBuffer({
      size: PREPASS_FRAME_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.iblBuffer = device.createBuffer({
      size: IBL_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.lightsBuffer = device.createBuffer({
      size: LIGHTS_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.skyBuffer = device.createBuffer({
      size: SKY_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.compositeBuffer = device.createBuffer({
      size: COMPOSITE_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.bloomExtractBuffer = device.createBuffer({
      size: BLOOM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.bloomHBuffer = device.createBuffer({
      size: BLOOM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.bloomVBuffer = device.createBuffer({
      size: BLOOM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.taaBuffer = device.createBuffer({
      size: TAA_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.textureCache = new TextureCache(device);

    this.litPipeline = null;
    this.litInstancedPipeline = null;
    this.prepassPipeline = null;
    this.prepassInstancedPipeline = null;
    this.skyPipeline = null;
    this.compositePipeline = null;
    this.bloomExtractPipeline = null;
    this.bloomBlurPipeline = null;
    this.taaPipeline = null;
    this.frameBindGroup = null;
    this.prepassFrameBindGroup = null;
    this.iblBindGroup = null;
    this.lightsBindGroup = null;
    this.skyBindGroup = null;
    this.compositeBindGroup = null;
    this.bloomExtractBindGroup = null;
    this.bloomHBindGroup = null;
    this.bloomVBindGroup = null;
    this.taaBindGroup = null;
    this.materialBindGroupLayout = null;
    this.drawBindGroupLayout = null;
    this.compositeBindGroupLayout = null;
    this.bloomBindGroupLayout = null;
    this.materialBindings = new WeakMap();
    this.shadowMap = null;
    this.shadowSampler = null;
    this.shadowBindGroup = null;
    this.shadowBindGroupLayout = null;
    this.neutralLut = null;
    this.tempInvVP = mat4.create();
    this.currentViewProj = mat4.create();
    this.previousViewProj = mat4.create();
    this.hasPreviousViewProj = false;
    this.taaSampleIndex = 0;
    this.currentJitter = [0, 0];
    this.frameScratch = new Float32Array(FRAME_SIZE / 4);
    this.prepassFrameScratch = new Float32Array(PREPASS_FRAME_SIZE / 4);
    this.iblScratch = new Float32Array(IBL_SIZE / 4);
    this.lightsScratch = new Float32Array(LIGHTS_SIZE / 4);
    this.skyScratch = new Float32Array(SKY_SIZE / 4);
    this.compositeScratch = new Float32Array(COMPOSITE_SIZE / 4);
    this.bloomScratch = new Float32Array(BLOOM_SIZE / 4);
    this.taaScratch = new Float32Array(TAA_SIZE / 4);
    this.drawScratch = new Float32Array(DRAW_SIZE / 4);
    this.stats = { frame: 0, drawCalls: 0, triangles: 0, instances: 0, gpuBytes: 0 };
    this.taaReady = false;
    this.particlePool = [];
  }

  async init(basePath = './engine/shaders') {
    const litShader = await (await fetch(`${basePath}/lit.wgsl`)).text();
    const prepassShader = await (await fetch(`${basePath}/prepass.wgsl`)).text();
    const skyShader = await (await fetch(`${basePath}/sky.wgsl`)).text();
    const compositeShader = await (await fetch(`${basePath}/composite.wgsl`)).text();
    const bloomExtractShader = await (await fetch(`${basePath}/bloom-extract.wgsl`)).text();
    const bloomBlurShader = await (await fetch(`${basePath}/bloom-blur.wgsl`)).text();
    const taaShader = await (await fetch(`${basePath}/taa-resolve.wgsl`)).text();
    const litModule = this.device.createShaderModule({ code: litShader });
    const prepassModule = this.device.createShaderModule({ code: prepassShader });
    const skyModule = this.device.createShaderModule({ code: skyShader });
    const compositeModule = this.device.createShaderModule({ code: compositeShader });
    const bloomExtractModule = this.device.createShaderModule({ code: bloomExtractShader });
    const bloomBlurModule = this.device.createShaderModule({ code: bloomBlurShader });
    const taaModule = this.device.createShaderModule({ code: taaShader });

    await Promise.all([
      this.atmosphere.init({ basePath: `${basePath}/atmosphere` }),
      this.volumetrics.init({ basePath: `${basePath}/volumetric` }),
      this.autoExposure.init(basePath),
    ]);
    this.particlePool = [
      new ParticleSystem(this.device, { capacity: 2048 }),
      new ParticleSystem(this.device, { capacity: 1024 }),
      new ParticleSystem(this.device, { capacity: 1024 }),
      new ParticleSystem(this.device, { capacity: 512 }),
    ];
    await Promise.all(this.particlePool.map((p) => p.init({
      basePath: `${basePath}/particles`,
      sceneColorFormat: this.targets.sceneColorFormat,
      depthFormat: this.depthFormat,
    })));
    this.neutralLut = this.createNeutralLut();

    this.shadowMap = new DirectionalShadowMap(this.device, { resolution: 2048 });
    await this.shadowMap.init({ basePath });
    this.shadowSampler = this.shadowMap.compareSampler;

    const frameLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    const prepassFrameLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      ],
    });
    const shadowBindGroupLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.shadowBindGroupLayout = shadowBindGroupLayout;
    const materialLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
      ],
    });
    const drawLayout = this.device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
    });
    const skyLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    const compositeLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
      ],
    });
    const bloomLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    const taaLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.materialBindGroupLayout = materialLayout;
    this.drawBindGroupLayout = drawLayout;
    this.compositeBindGroupLayout = compositeLayout;
    this.bloomBindGroupLayout = bloomLayout;
    this.taaBindGroupLayout = taaLayout;

    const vertexBufferDesc = {
      arrayStride: VERTEX_STRIDE,
      attributes: [
        { shaderLocation: 0, offset: 0,  format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
      ],
    };
    const tangentBufferDesc = {
      arrayStride: TANGENT_STRIDE,
      attributes: [{ shaderLocation: 3, offset: 0, format: 'float32x4' }],
    };
    const instanceBufferDesc = {
      arrayStride: INSTANCE_STRIDE,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 4, offset: 0,   format: 'float32x4' },
        { shaderLocation: 5, offset: 16,  format: 'float32x4' },
        { shaderLocation: 6, offset: 32,  format: 'float32x4' },
        { shaderLocation: 7, offset: 48,  format: 'float32x4' },
        { shaderLocation: 8, offset: 64,  format: 'float32x4' },
        { shaderLocation: 9, offset: 80,  format: 'float32x4' },
        { shaderLocation: 10, offset: 96,  format: 'float32x4' },
        { shaderLocation: 11, offset: 112, format: 'float32x4' },
        { shaderLocation: 12, offset: 128, format: 'float32x4' },
        { shaderLocation: 13, offset: 144, format: 'float32x4' },
        { shaderLocation: 14, offset: 160, format: 'float32x4' },
        { shaderLocation: 15, offset: 176, format: 'float32x4' },
      ],
    };

    const emptyLayout = this.device.createBindGroupLayout({ entries: [] });

    const prepassTargets = [
      { format: this.targets.normalFormat },
      { format: this.targets.velocityFormat },
    ];

    this.prepassPipeline = this.pipelineCache.render('prepass.mesh', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [prepassFrameLayout, drawLayout] }),
      vertex: { module: prepassModule, entryPoint: 'vs_main', buffers: [vertexBufferDesc, tangentBufferDesc] },
      fragment: { module: prepassModule, entryPoint: 'fs_main', targets: prepassTargets },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: this.depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
    }));

    this.prepassInstancedPipeline = this.pipelineCache.render('prepass.instanced', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [prepassFrameLayout, emptyLayout] }),
      vertex: { module: prepassModule, entryPoint: 'vs_instanced', buffers: [vertexBufferDesc, tangentBufferDesc, instanceBufferDesc] },
      fragment: { module: prepassModule, entryPoint: 'fs_main', targets: prepassTargets },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: this.depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
    }));

    this.litPipeline = this.pipelineCache.render('lit.mesh', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [frameLayout, materialLayout, drawLayout, shadowBindGroupLayout] }),
      vertex: { module: litModule, entryPoint: 'vs_main', buffers: [vertexBufferDesc, tangentBufferDesc] },
      fragment: { module: litModule, entryPoint: 'fs_main', targets: [{ format: this.targets.sceneColorFormat }] },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: this.depthFormat, depthWriteEnabled: true, depthCompare: 'less-equal' },
    }));

    this.emptyBindGroup = this.device.createBindGroup({ layout: emptyLayout, entries: [] });

    this.litInstancedPipeline = this.pipelineCache.render('lit.instanced', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [frameLayout, materialLayout, emptyLayout, shadowBindGroupLayout] }),
      vertex: { module: litModule, entryPoint: 'vs_instanced', buffers: [vertexBufferDesc, tangentBufferDesc, instanceBufferDesc] },
      fragment: { module: litModule, entryPoint: 'fs_main', targets: [{ format: this.targets.sceneColorFormat }] },
      primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
      depthStencil: { format: this.depthFormat, depthWriteEnabled: true, depthCompare: 'less-equal' },
    }));

    this.skyPipeline = this.pipelineCache.render('sky.atmosphere', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [skyLayout] }),
      vertex: { module: skyModule, entryPoint: 'vs_main' },
      fragment: { module: skyModule, entryPoint: 'fs_main', targets: [{ format: this.targets.sceneColorFormat }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: this.depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
    }));

    this.compositePipeline = this.pipelineCache.render('composite.main', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [compositeLayout] }),
      vertex: { module: compositeModule, entryPoint: 'vs_main' },
      fragment: { module: compositeModule, entryPoint: 'fs_main', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
    }));
    this.bloomExtractPipeline = this.pipelineCache.render('bloom.extract', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [bloomLayout] }),
      vertex: { module: bloomExtractModule, entryPoint: 'vs_main' },
      fragment: { module: bloomExtractModule, entryPoint: 'fs_main', targets: [{ format: this.targets.sceneColorFormat }] },
      primitive: { topology: 'triangle-list' },
    }));
    this.bloomBlurPipeline = this.pipelineCache.render('bloom.blur', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [bloomLayout] }),
      vertex: { module: bloomBlurModule, entryPoint: 'vs_main' },
      fragment: { module: bloomBlurModule, entryPoint: 'fs_main', targets: [{ format: this.targets.sceneColorFormat }] },
      primitive: { topology: 'triangle-list' },
    }));
    this.taaPipeline = this.pipelineCache.render('taa.resolve', () => ({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [taaLayout] }),
      vertex: { module: taaModule, entryPoint: 'vs_main' },
      fragment: { module: taaModule, entryPoint: 'fs_main', targets: [{ format: this.targets.sceneColorFormat }] },
      primitive: { topology: 'triangle-list' },
    }));

    this.frameBindGroup = this.device.createBindGroup({
      layout: frameLayout,
      entries: [
        { binding: 0, resource: { buffer: this.frameBuffer } },
        { binding: 1, resource: { buffer: this.iblBuffer } },
        { binding: 2, resource: { buffer: this.lightsBuffer } },
      ],
    });
    this.prepassFrameBindGroup = this.device.createBindGroup({
      layout: prepassFrameLayout,
      entries: [{ binding: 0, resource: { buffer: this.prepassFrameBuffer } }],
    });
    this.shadowBindGroup = this.device.createBindGroup({
      layout: shadowBindGroupLayout,
      entries: [
        { binding: 0, resource: this.shadowMap.views[0] },
        { binding: 1, resource: this.shadowMap.views[1] },
        { binding: 2, resource: this.shadowMap.views[2] },
        { binding: 3, resource: this.shadowMap.views[3] },
        { binding: 4, resource: this.shadowSampler },
        { binding: 5, resource: { buffer: this.shadowMap.frameBuffer } },
      ],
    });
    this.skyBindGroup = this.device.createBindGroup({
      layout: skyLayout,
      entries: [
        { binding: 0, resource: { buffer: this.skyBuffer } },
        { binding: 1, resource: this.atmosphere.skyView.createView() },
        { binding: 2, resource: this.textureCache.sampler },
      ],
    });
  }

  ensureRenderTargets(w, h) {
    const oldKey = `${this.targets.width}x${this.targets.height}`;
    this.targets.ensure(w, h);
    const newKey = `${this.targets.width}x${this.targets.height}`;
    if (this.compositeBindGroup && oldKey === newKey) return;
    this.compositeBindGroup = this.device.createBindGroup({
      layout: this.compositeBindGroupLayout,
      entries: [
        { binding: 0, resource: this.targets.taaColorView() },
        { binding: 1, resource: this.targets.depthView() },
        { binding: 2, resource: this.textureCache.sampler },
        { binding: 3, resource: { buffer: this.compositeBuffer } },
        { binding: 4, resource: this.targets.bloomAView() },
        { binding: 5, resource: this.volumetrics.integrated.createView() },
        { binding: 6, resource: this.neutralLut.createView() },
        { binding: 7, resource: this.targets.velocityView() },
      ],
    });
    this.bloomExtractBindGroup = this.makeBloomBindGroup(this.targets.taaColorView(), this.bloomExtractBuffer);
    this.bloomHBindGroup = this.makeBloomBindGroup(this.targets.bloomAView(), this.bloomHBuffer);
    this.bloomVBindGroup = this.makeBloomBindGroup(this.targets.bloomBView(), this.bloomVBuffer);
    this.taaBindGroup = this.device.createBindGroup({
      layout: this.taaBindGroupLayout,
      entries: [
        { binding: 0, resource: this.targets.sceneColorView() },
        { binding: 1, resource: this.targets.taaHistoryView() },
        { binding: 2, resource: this.targets.velocityView() },
        { binding: 3, resource: this.textureCache.sampler },
        { binding: 4, resource: { buffer: this.taaBuffer } },
      ],
    });
    this.taaReady = false;
  }

  makeBloomBindGroup(inputView, buffer) {
    return this.device.createBindGroup({
      layout: this.bloomBindGroupLayout,
      entries: [
        { binding: 0, resource: inputView },
        { binding: 1, resource: this.textureCache.sampler },
        { binding: 2, resource: { buffer } },
      ],
    });
  }

  createNeutralLut(size = 32) {
    const texture = this.device.createTexture({
      label: 'grid.neutralLut',
      size: [size, size, size],
      dimension: '3d',
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const bytesPerRow = Math.ceil((size * 4) / 256) * 256;
    const data = new Uint8Array(bytesPerRow * size * size);
    for (let z = 0; z < size; z++) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = z * bytesPerRow * size + y * bytesPerRow + x * 4;
          data[i] = Math.round((x / (size - 1)) * 255);
          data[i + 1] = Math.round((y / (size - 1)) * 255);
          data[i + 2] = Math.round((z / (size - 1)) * 255);
          data[i + 3] = 255;
        }
      }
    }
    this.device.queue.writeTexture(
      { texture },
      data,
      { bytesPerRow, rowsPerImage: size },
      { width: size, height: size, depthOrArrayLayers: size },
    );
    return texture;
  }

  ensureMeshBindings(mesh) {
    if (mesh._drawBuffer) return { buffer: mesh._drawBuffer, bindGroup: mesh._drawBindGroup };
    const buffer = this.device.createBuffer({
      size: DRAW_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const bindGroup = this.device.createBindGroup({
      layout: this.drawBindGroupLayout,
      entries: [{ binding: 0, resource: { buffer } }],
    });
    mesh._drawBuffer = buffer;
    mesh._drawBindGroup = bindGroup;
    return { buffer, bindGroup };
  }

  ensureMaterialBindGroup(material) {
    let bindGroup = this.materialBindings.get(material);
    if (bindGroup) return bindGroup;
    const texture = this.textureForMaterial(material);
    const normalTexture = this.textureCache.getNormal(material?.normalTextureId);
    bindGroup = this.device.createBindGroup({
      layout: this.materialBindGroupLayout,
      entries: [
        { binding: 0, resource: texture.view },
        { binding: 1, resource: this.textureCache.sampler },
        { binding: 2, resource: normalTexture.view },
      ],
    });
    this.materialBindings.set(material, bindGroup);
    return bindGroup;
  }

  textureForMaterial(material) {
    if (!material) return this.textureCache.defaultTexture;
    return this.textureCache.get(material.textureId);
  }

  ensureInstanceBuffer(inst) {
    const required = Math.max(inst.instanceCount, 1) * INSTANCE_STRIDE;
    if (!inst.gpuBuffer || inst.gpuCapacity < required) {
      if (inst.gpuBuffer) inst.gpuBuffer.destroy();
      const capacity = Math.max(required, 256);
      inst.gpuBuffer = this.device.createBuffer({
        size: capacity,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      inst.gpuCapacity = capacity;
      inst.dirty = true;
    }
    if (inst.dirty) {
      const cpu = new Float32Array(Math.max(inst.instanceCount, 1) * INSTANCE_FLOATS);
      const m = mat4.create();
      const n = mat4.create();
      const mat = inst.material;
      const baseEmissiveFlag = mat?.isEmissive ? 1 : 0;
      const baseEmissiveStrength = mat?.emissiveStrength || 0;
      const roughness = mat?.roughness ?? 0.85;
      const roughnessVariation = mat?.roughnessVariation ?? 0;
      const metallic = mat?.metallic ?? 0;
      const ao = mat?.ao ?? 1;
      const specular = mat?.specular ?? 0.5;
      const clearcoat = mat?.clearcoat ?? 0;
      const sheen = mat?.sheen ?? 0;
      const subsurface = mat?.subsurface ?? 0;
      const anisotropy = mat?.anisotropy ?? 0;
      const transmission = mat?.transmission ?? 0;
      const fogStrength = mat?.fogStrength ?? (baseEmissiveFlag ? 0.4 : 1);
      const normalStrength = mat?.normalStrength ?? 1;
      const triplanarFlag = mat?.triplanar ? 1 : 0;
      const triplanarScale = mat?.triplanarScale ?? 0.08;
      const uvScale = mat?.uvScale || [1, 1];
      const uvOffset = mat?.uvOffset || [0, 0];
      for (let i = 0; i < inst.instanceCount; i++) {
        const it = inst.instances[i];
        const pos = it.position || [0, 0, 0];
        const rot = it.rotation || [0, 0, 0];
        const scale = Array.isArray(it.scale) ? it.scale : [it.scale ?? 1, it.scale ?? 1, it.scale ?? 1];
        mat4.fromTRS(m, pos, rot, scale);
        mat4.normalFromMat4(n, m);
        const off = i * INSTANCE_FLOATS;
        cpu.set(m, off);
        const c = it.color || (mat?.baseColor || [1, 1, 1]);
        cpu[off + 16] = c[0]; cpu[off + 17] = c[1]; cpu[off + 18] = c[2]; cpu[off + 19] = transmission;
        cpu[off + 20] = it.emissive != null ? (it.emissive ? 1 : 0) : baseEmissiveFlag;
        cpu[off + 21] = it.emissiveStrength ?? baseEmissiveStrength;
        cpu[off + 22] = roughness;
        cpu[off + 23] = fogStrength;
        cpu[off + 24] = uvScale[0]; cpu[off + 25] = uvScale[1];
        cpu[off + 26] = uvOffset[0]; cpu[off + 27] = uvOffset[1];
        cpu[off + 28] = n[0];  cpu[off + 29] = n[1];  cpu[off + 30] = n[2];  cpu[off + 31] = clearcoat;
        cpu[off + 32] = n[4];  cpu[off + 33] = n[5];  cpu[off + 34] = n[6];  cpu[off + 35] = sheen;
        cpu[off + 36] = n[8];  cpu[off + 37] = n[9];  cpu[off + 38] = n[10]; cpu[off + 39] = subsurface;
        cpu[off + 40] = metallic; cpu[off + 41] = ao; cpu[off + 42] = specular; cpu[off + 43] = roughnessVariation;
        cpu[off + 44] = normalStrength; cpu[off + 45] = triplanarFlag; cpu[off + 46] = triplanarScale; cpu[off + 47] = anisotropy;
      }
      this.device.queue.writeBuffer(inst.gpuBuffer, 0, cpu);
      inst.dirty = false;
    }
  }

  writeMeshDrawUniform(mesh) {
    mesh.updateModel();
    const { buffer, bindGroup } = this.ensureMeshBindings(mesh);
    const mat = mesh.material;
    const d = this.drawScratch;
    d.set(mesh.model, 0);
    mat4.normalFromMat4(d, mesh.model, 16);
    const baseColor = mat.baseColor;
    d[19] = mat.clearcoat ?? 0;
    d[23] = mat.sheen ?? 0;
    d[27] = mat.subsurface ?? 0;
    d[32] = baseColor[0]; d[33] = baseColor[1]; d[34] = baseColor[2]; d[35] = mat.transmission ?? 0;
    d[36] = mat.isEmissive ? 1 : 0;
    d[37] = mat.emissiveStrength;
    d[38] = mat.roughness;
    d[39] = mat.fogStrength;
    d[40] = mat.uvScale[0]; d[41] = mat.uvScale[1];
    d[42] = mat.uvOffset[0]; d[43] = mat.uvOffset[1];
    d[44] = mat.metallic; d[45] = mat.ao; d[46] = mat.specular; d[47] = mat.roughnessVariation;
    d[48] = mat.normalStrength; d[49] = mat.triplanar ? 1 : 0; d[50] = mat.triplanarScale; d[51] = mat.anisotropy ?? 0;
    this.device.queue.writeBuffer(buffer, 0, d);
    return { buffer, bindGroup };
  }

  writeIblBuffer(scene, sunDir) {
    const ibl = this.iblScratch;
    const top = scene.skyTop || [0.45, 0.62, 0.92];
    const bottom = scene.skyBottom || [0.93, 0.86, 0.74];
    const ambient = scene.ambient || [0.25, 0.27, 0.34];
    const horizon = [
      (top[0] + bottom[0]) * 0.5,
      (top[1] + bottom[1]) * 0.5,
      (top[2] + bottom[2]) * 0.5,
    ];
    ibl.fill(0);
    writeVec4(ibl, 0, ambient[0] * 0.75 + horizon[0] * 0.18, ambient[1] * 0.75 + horizon[1] * 0.18, ambient[2] * 0.75 + horizon[2] * 0.18, 1);
    writeVec4(ibl, 4, bottom[0] * 0.18, bottom[1] * 0.18, bottom[2] * 0.18, 0);
    writeVec4(ibl, 8, top[0] * 0.22, top[1] * 0.22, top[2] * 0.22, 0);
    writeVec4(ibl, 12, horizon[0] * 0.08, horizon[1] * 0.08, horizon[2] * 0.08, 0);
    writeVec4(ibl, 16, horizon[0] * -0.04, horizon[1] * -0.04, horizon[2] * -0.04, 0);
    writeVec4(ibl, 20, top[0] * 0.06, top[1] * 0.06, top[2] * 0.06, 0);
    writeVec4(ibl, 24, bottom[0] * 0.04, bottom[1] * 0.04, bottom[2] * 0.04, 0);
    writeVec4(ibl, 28, horizon[0] * 0.03, horizon[1] * 0.03, horizon[2] * 0.03, 0);
    writeVec4(ibl, 32, top[0] * 0.03, top[1] * 0.03, top[2] * 0.03, 0);
    writeVec4(ibl, 36, top[0], top[1], top[2], scene.probes?.length || 0);
    writeVec4(ibl, 40, bottom[0], bottom[1], bottom[2], scene.render?.iblIntensity ?? 1);
    writeVec4(ibl, 44, sunDir[0], sunDir[1], sunDir[2], scene.light?.intensity ?? 1);
    this.device.queue.writeBuffer(this.iblBuffer, 0, ibl);
  }

  writeLightsBuffer(scene) {
    const out = this.lightsScratch;
    out.fill(0);
    const lights = Array.isArray(scene.lights) ? scene.lights.slice(0, MAX_LIGHTS) : [];
    out[0] = lights.length;
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      const posOff = 4 + i * 4;
      const colorOff = 4 + MAX_LIGHTS * 4 + i * 4;
      const dirOff = 4 + MAX_LIGHTS * 8 + i * 4;
      const p = l.position || [0, 1, 0];
      const c = l.color || [1, 0.9, 0.75];
      const d = normalize3(l.direction || [0, -1, 0]);
      const typeCode = l.type === 'spot' ? 1 : (l.type === 'tube' || l.type === 'rect' ? 2 : 0);
      out[posOff] = p[0]; out[posOff + 1] = p[1]; out[posOff + 2] = p[2]; out[posOff + 3] = Math.max(l.range ?? 8, 0.001);
      out[colorOff] = c[0] * (l.intensity ?? 8); out[colorOff + 1] = c[1] * (l.intensity ?? 8); out[colorOff + 2] = c[2] * (l.intensity ?? 8); out[colorOff + 3] = typeCode;
      out[dirOff] = d[0]; out[dirOff + 1] = d[1]; out[dirOff + 2] = d[2]; out[dirOff + 3] = l.outerCone ?? 0.85;
    }
    this.device.queue.writeBuffer(this.lightsBuffer, 0, out);
  }

  render(scene) {
    const cw = this.canvas.width, ch = this.canvas.height;
    this.ensureRenderTargets(cw, ch);
    this.stats = { frame: this.stats.frame + 1, drawCalls: 0, triangles: 0, instances: 0, gpuBytes: this.estimateResourceBytes(scene) };
    this.autoExposure.updateFromReadback();
    const taaEnabled = scene.render?.taa !== false;
    this.currentJitter = taaEnabled ? this.nextTaaJitter(cw, ch) : [0, 0];
    applyClipJitter(this.currentViewProj, scene.camera.viewProj, this.currentJitter[0], this.currentJitter[1]);

    const f = this.frameScratch;
    f.set(this.currentViewProj, 0);
    const cp = scene.camera.position;
    f[16] = cp[0]; f[17] = cp[1]; f[18] = cp[2]; f[19] = 0;
    const ld = scene.light.direction;
    f[20] = ld[0]; f[21] = ld[1]; f[22] = ld[2]; f[23] = 0;
    const lc = scene.light.color;
    f[24] = lc[0]; f[25] = lc[1]; f[26] = lc[2]; f[27] = scene.light.intensity;
    const am = scene.ambient;
    f[28] = am[0]; f[29] = am[1]; f[30] = am[2]; f[31] = 0;
    const fc = scene.fog?.color || [0.7, 0.75, 0.82];
    f[32] = fc[0]; f[33] = fc[1]; f[34] = fc[2]; f[35] = scene.fog?.density || 0;
    f[36] = scene.camera.near; f[37] = scene.camera.far; f[38] = this.stats.frame * 0.016; f[39] = 0;

    const shadowBounds = this.estimateSceneBounds(scene);
    this.shadowMap.computeCascades({
      camera: scene.camera,
      aspect: cw / Math.max(ch, 1),
      lightDirection: scene.light.direction,
      sceneBounds: shadowBounds,
    });
    this.shadowMap.writeSampleBuffer();
    this.device.queue.writeBuffer(this.frameBuffer, 0, f);

    mat4.inverse(this.tempInvVP, this.currentViewProj);
    const s = this.skyScratch;
    s.set(this.tempInvVP, 0);
    s[16] = cp[0]; s[17] = cp[1]; s[18] = cp[2]; s[19] = 0;
    const st = scene.skyTop;
    s[20] = st[0]; s[21] = st[1]; s[22] = st[2]; s[23] = 0;
    const sb = scene.skyBottom;
    s[24] = sb[0]; s[25] = sb[1]; s[26] = sb[2]; s[27] = 0;
    const sunDir = normalize3([-ld[0], -ld[1], -ld[2]]);
    s[28] = sunDir[0]; s[29] = sunDir[1]; s[30] = sunDir[2]; s[31] = 0;
    s[32] = lc[0]; s[33] = lc[1]; s[34] = lc[2]; s[35] = Math.max(scene.light.intensity, 0.2);
    this.device.queue.writeBuffer(this.skyBuffer, 0, s);
    this.writeIblBuffer(scene, sunDir);
    this.writeLightsBuffer(scene);

    const pf = this.prepassFrameScratch;
    pf.set(this.currentViewProj, 0);
    pf.set(this.hasPreviousViewProj ? this.previousViewProj : this.currentViewProj, 16);
    this.device.queue.writeBuffer(this.prepassFrameBuffer, 0, pf);

    this.atmosphere.setParams({
      sunDirection: [sunDir[0], sunDir[1], sunDir[2]],
      sunIntensity: Math.max(scene.light.intensity, 0.2),
      groundAlbedo: [am[0], am[1], am[2]],
    });
    this.volumetrics.setParams({
      density: Math.max(0, scene.fog?.density || 0) * 2.5,
      scatter: [fc[0], fc[1], fc[2]],
      anisotropy: 0.58,
      time: this.stats.frame * 0.016,
    });

    const c = this.compositeScratch;
    const exposureSetting = scene.render?.exposure ?? 1;
    const exposure = exposureSetting === 'auto'
      ? this.autoExposure.currentExposure
      : Number.isFinite(Number(exposureSetting)) ? Number(exposureSetting) : 1;
    c[0] = exposure;
    c[1] = TONEMAP_CODES[scene.render?.tonemap || 'agx'] ?? TONEMAP_CODES.agx;
    c[2] = DEBUG_VIEW_CODES[scene.render?.debugView || 'final'] ?? DEBUG_VIEW_CODES.final;
    c[3] = scene.render?.bloomIntensity ?? 0.35;
    c[4] = fc[0]; c[5] = fc[1]; c[6] = fc[2]; c[7] = 0;
    c[8] = scene.fog?.density || 0;
    c[9] = scene.camera.near;
    c[10] = scene.camera.far;
    c[11] = scene.render?.volumetricStrength ?? 1.0;
    c[12] = scene.render?.vignette ?? 0;
    c[13] = scene.render?.vignetteSoftness ?? 0.4;
    c[14] = scene.render?.chromaticAberration ?? 0;
    c[15] = scene.render?.filmGrain ?? 0;
    const lift = scene.render?.lift || [0, 0, 0];
    const gamma = scene.render?.gamma || [1, 1, 1];
    const gain = scene.render?.gain || [1, 1, 1];
    c[16] = lift[0]; c[17] = lift[1]; c[18] = lift[2]; c[19] = scene.render?.lutStrength ?? 0;
    c[20] = gamma[0]; c[21] = gamma[1]; c[22] = gamma[2]; c[23] = 0;
    c[24] = gain[0]; c[25] = gain[1]; c[26] = gain[2]; c[27] = 0;
    c[28] = scene.render?.motionBlur ?? 0;
    c[29] = scene.render?.dofStrength ?? 0;
    c[30] = scene.render?.dofFocus ?? 18;
    c[31] = scene.render?.dofRange ?? 10;
    c[32] = scene.render?.lensFlare ?? 0;
    c[33] = scene.render?.dither ?? 0.002;
    c[34] = scene.render?.sharpen ?? 0;
    c[35] = this.stats.frame;
    this.device.queue.writeBuffer(this.compositeBuffer, 0, c);
    this.writeBloomBuffer(this.bloomExtractBuffer, 0.9, 0.35, 0, 0);
    this.writeBloomBuffer(this.bloomHBuffer, 0.9, 0.35, 1, 0);
    this.writeBloomBuffer(this.bloomVBuffer, 0.9, 0.35, 0, 1);

    for (const mesh of scene.meshes) {
      if (mesh instanceof InstancedMesh && mesh.instanceCount) this.ensureInstanceBuffer(mesh);
    }

    const encoder = this.device.createCommandEncoder();
    this.frameGraph.reset()
      .addPass({
        name: 'atmosphere-luts',
        writes: ['atmosphere.transmittance', 'atmosphere.multiScatter', 'atmosphere.skyView'],
        queue: 'compute',
        execute: () => this.atmosphere.precompute(encoder),
      })
      .addPass({
        name: 'volumetric-fog',
        reads: ['scene.fog'],
        writes: ['volumetric.integrated'],
        queue: 'compute',
        execute: () => this.volumetrics.step(encoder),
      })
      .addPass({
        name: 'prepass',
        reads: ['scene.meshes'],
        writes: ['depth', 'normal', 'velocity'],
        execute: () => this.runPrepass(encoder, scene),
      })
      .addPass({
        name: 'shadowmap',
        reads: ['scene.meshes', 'depth'],
        writes: ['shadow.cascades'],
        execute: () => this.runShadowMaps(encoder, scene),
      })
      .addPass({
        name: 'opaque-lighting',
        reads: ['scene.meshes', 'depth', 'shadow.cascades', 'ibl'],
        writes: ['sceneColor'],
        execute: () => this.runMainPass(encoder, scene),
      })
      .addPass({
        name: 'particles',
        reads: ['scene.particles', 'depth'],
        writes: ['sceneColor'],
        execute: () => this.runParticles(encoder, scene),
      })
      .addPass({
        name: 'taa-resolve',
        reads: ['sceneColor', 'velocity', 'taa.history'],
        writes: ['taa.color'],
        execute: () => this.runTaa(encoder, scene),
      })
      .addPass({
        name: 'bloom',
        reads: ['taa.color'],
        writes: ['bloom'],
        execute: () => this.runBloom(encoder),
      })
      .addPass({
        name: 'auto-exposure',
        reads: ['taa.color'],
        writes: ['exposure.histogram'],
        queue: 'compute',
        execute: () => this.autoExposure.encode(encoder, this.targets.taaColor, this.targets.width, this.targets.height),
      })
      .addPass({
        name: 'composite',
        reads: ['taa.color', 'depth', 'bloom', 'volumetric.integrated'],
        writes: ['swapchain'],
        execute: () => this.runComposite(encoder),
      });
    this.frameGraph.execute({ encoder, scene, renderer: this });
    this.device.queue.submit([encoder.finish()]);
    this.autoExposure.afterSubmit();
    this.previousViewProj.set(this.currentViewProj);
    this.hasPreviousViewProj = true;
  }

  nextTaaJitter(width, height) {
    const sample = this.taaSampleIndex++ % 16;
    const jx = (halton(sample + 1, 2) - 0.5) * 2 / Math.max(width, 1);
    const jy = (halton(sample + 1, 3) - 0.5) * 2 / Math.max(height, 1);
    return [jx, jy];
  }

  runPrepass(encoder, scene) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.targets.normalView(),
          clearValue: { r: 0.5, g: 1, b: 0.5, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
        {
          view: this.targets.velocityView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: this.targets.depthView(),
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    pass.setBindGroup(0, this.prepassFrameBindGroup);
    let state = null;
    for (const mesh of scene.meshes) {
      if (mesh instanceof InstancedMesh) {
        if (!mesh.instanceCount) continue;
        if (state !== 'instanced') {
          pass.setPipeline(this.prepassInstancedPipeline);
          pass.setBindGroup(1, this.emptyBindGroup);
          state = 'instanced';
        }
        this.ensureInstanceBuffer(mesh);
        pass.setVertexBuffer(0, mesh.geometry.vertexBuffer);
        pass.setVertexBuffer(1, mesh.geometry.tangentBuffer);
        pass.setVertexBuffer(2, mesh.gpuBuffer);
        pass.setIndexBuffer(mesh.geometry.indexBuffer, 'uint32');
        pass.drawIndexed(mesh.geometry.indexCount, mesh.instanceCount);
        continue;
      }
      if (state !== 'mesh') {
        pass.setPipeline(this.prepassPipeline);
        state = 'mesh';
      }
      const { bindGroup } = this.writeMeshDrawUniform(mesh);
      pass.setBindGroup(1, bindGroup);
      pass.setVertexBuffer(0, mesh.geometry.vertexBuffer);
      pass.setVertexBuffer(1, mesh.geometry.tangentBuffer);
      pass.setIndexBuffer(mesh.geometry.indexBuffer, 'uint32');
      pass.drawIndexed(mesh.geometry.indexCount);
    }
    pass.end();
  }

  runShadowMaps(encoder, scene) {
    for (let cascade = 0; cascade < this.shadowMap.cascadeCount; cascade++) {
      const shadowPass = this.shadowMap.beginCascade(encoder, cascade);
      this.shadowMap.drawScene(shadowPass, scene, (mesh) => mesh.gpuBuffer);
      shadowPass.end();
      this.stats.drawCalls += scene.meshes.length;
    }
  }

  runMainPass(encoder, scene) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.targets.sceneColorView(),
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.targets.depthView(),
        depthLoadOp: 'load',
        depthStoreOp: 'store',
      },
    });

    pass.setPipeline(this.skyPipeline);
    pass.setBindGroup(0, this.skyBindGroup);
    pass.draw(3);
    this.stats.drawCalls += 1;
    this.stats.triangles += 1;

    let pipelineState = null;
    for (const mesh of scene.meshes) {
      const matBindGroup = this.ensureMaterialBindGroup(mesh.material);
      if (mesh instanceof InstancedMesh) {
        if (!mesh.instanceCount) continue;
        if (pipelineState !== 'instanced') {
          pass.setPipeline(this.litInstancedPipeline);
          pass.setBindGroup(0, this.frameBindGroup);
          pass.setBindGroup(2, this.emptyBindGroup);
          pass.setBindGroup(3, this.shadowBindGroup);
          pipelineState = 'instanced';
        }
        pass.setBindGroup(1, matBindGroup);
        this.ensureInstanceBuffer(mesh);
        pass.setVertexBuffer(0, mesh.geometry.vertexBuffer);
        pass.setVertexBuffer(1, mesh.geometry.tangentBuffer);
        pass.setVertexBuffer(2, mesh.gpuBuffer);
        pass.setIndexBuffer(mesh.geometry.indexBuffer, 'uint32');
        pass.drawIndexed(mesh.geometry.indexCount, mesh.instanceCount);
        this.stats.drawCalls += 1;
        this.stats.instances += mesh.instanceCount;
        this.stats.triangles += Math.floor(mesh.geometry.indexCount / 3) * mesh.instanceCount;
        continue;
      }

      if (pipelineState !== 'lit') {
        pass.setPipeline(this.litPipeline);
        pass.setBindGroup(0, this.frameBindGroup);
        pass.setBindGroup(3, this.shadowBindGroup);
        pipelineState = 'lit';
      }
      pass.setBindGroup(1, matBindGroup);
      const { bindGroup } = this.writeMeshDrawUniform(mesh);
      pass.setBindGroup(2, bindGroup);
      pass.setVertexBuffer(0, mesh.geometry.vertexBuffer);
      pass.setVertexBuffer(1, mesh.geometry.tangentBuffer);
      pass.setIndexBuffer(mesh.geometry.indexBuffer, 'uint32');
      pass.drawIndexed(mesh.geometry.indexCount);
      this.stats.drawCalls += 1;
      this.stats.triangles += Math.floor(mesh.geometry.indexCount / 3);
    }
    pass.end();
  }

  runParticles(encoder, scene) {
    const emitters = (scene.particles || []).slice(0, this.particlePool.length);
    if (!emitters.length) return;
    const wind = scene.environment?.windDirection || [1, 0, 0.3];
    const windStrength = scene.environment?.windStrength ?? 0.35;
    const active = [];
    for (let i = 0; i < emitters.length; i++) {
      const emitter = emitters[i];
      const system = this.particlePool[i];
      const preset = PARTICLE_PRESETS[emitter.preset] || PARTICLE_PRESETS.fireflies;
      system.setParams({
        ...preset,
        ...(emitter.overrides || {}),
        time: this.stats.frame * 0.016,
        dt: 1 / 60,
        cameraPosition: scene.camera.position,
        emitterPosition: emitter.position || [0, 1, 0],
        windVelocity: [wind[0] * windStrength, wind[1] * windStrength, wind[2] * windStrength],
      });
      system.step(encoder);
      active.push({ emitter, system, count: Math.min(emitter.capacity ?? system.capacity, system.capacity) });
    }
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.targets.sceneColorView(),
        loadOp: 'load',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.targets.depthView(),
        depthLoadOp: 'load',
        depthStoreOp: 'store',
      },
    });
    for (const { system, count } of active) {
      system.draw(pass, this.frameBuffer, count);
      this.stats.drawCalls += 1;
      this.stats.instances += count;
    }
    pass.end();
  }

  runTaa(encoder, scene) {
    const taaEnabled = scene.render?.taa !== false;
    this.taaScratch[0] = taaEnabled ? 0.9 : 0;
    this.taaScratch[1] = this.taaReady && taaEnabled ? 0 : 1;
    this.taaScratch[2] = taaEnabled ? (scene.render?.taaSharpen ?? 0.08) : 0;
    this.taaScratch[3] = 0;
    this.device.queue.writeBuffer(this.taaBuffer, 0, this.taaScratch);
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.targets.taaColorView(),
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pass.setPipeline(this.taaPipeline);
    pass.setBindGroup(0, this.taaBindGroup);
    pass.draw(3);
    pass.end();
    encoder.copyTextureToTexture(
      { texture: this.targets.taaColor },
      { texture: this.targets.taaHistory },
      { width: this.targets.width, height: this.targets.height, depthOrArrayLayers: 1 },
    );
    this.taaReady = true;
    this.stats.drawCalls += 1;
    this.stats.triangles += 1;
  }

  runComposite(encoder) {
    const compositePass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    compositePass.setPipeline(this.compositePipeline);
    compositePass.setBindGroup(0, this.compositeBindGroup);
    compositePass.draw(3);
    compositePass.end();
    this.stats.drawCalls += 1;
    this.stats.triangles += 1;
  }

  writeBloomBuffer(buffer, threshold, knee, directionX, directionY) {
    const b = this.bloomScratch;
    b[0] = threshold;
    b[1] = knee;
    b[2] = directionX;
    b[3] = directionY;
    this.device.queue.writeBuffer(buffer, 0, b);
  }

  runBloom(encoder) {
    this.fullscreenPass(encoder, this.targets.bloomAView(), this.bloomExtractPipeline, this.bloomExtractBindGroup, true);
    this.fullscreenPass(encoder, this.targets.bloomBView(), this.bloomBlurPipeline, this.bloomHBindGroup, true);
    this.fullscreenPass(encoder, this.targets.bloomAView(), this.bloomBlurPipeline, this.bloomVBindGroup, true);
    this.stats.drawCalls += 3;
    this.stats.triangles += 3;
  }

  fullscreenPass(encoder, targetView, pipeline, bindGroup, clear = false) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: targetView,
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: clear ? 'clear' : 'load',
        storeOp: 'store',
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3);
    pass.end();
  }

  estimateSceneBounds(scene) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const include = (p) => {
      if (!p) return;
      minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); minZ = Math.min(minZ, p[2]);
      maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); maxZ = Math.max(maxZ, p[2]);
    };
    for (const mesh of scene.meshes) {
      if (mesh instanceof InstancedMesh) {
        const step = Math.max(1, Math.floor(mesh.instances.length / 256));
        for (let i = 0; i < mesh.instances.length; i += step) include(mesh.instances[i].position);
      } else {
        include(mesh.position);
      }
    }
    if (!Number.isFinite(minX)) return { center: [0, 0, 0], radius: 80 };
    const center = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
    const radius = Math.max(30, Math.min(240, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.7 + 30));
    return { center, radius };
  }

  estimateResourceBytes(scene) {
    let bytes = this.targets.bytes + FRAME_SIZE + SKY_SIZE + COMPOSITE_SIZE + BLOOM_SIZE * 3;
    if (this.shadowMap) bytes += this.shadowMap.resolution * this.shadowMap.resolution * 4 * this.shadowMap.cascadeCount;
    for (const mesh of scene.meshes) {
      bytes += mesh.geometry?.vertexBytes || 0;
      bytes += mesh.geometry?.tangentBytes || 0;
      bytes += mesh.geometry?.indexBytes || 0;
      if (mesh._drawBuffer) bytes += DRAW_SIZE;
      if (mesh instanceof InstancedMesh && mesh.gpuCapacity) bytes += mesh.gpuCapacity;
    }
    bytes += this.textureCache.bytes || 0;
    return bytes;
  }
}

function normalize3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function writeVec4(out, offset, x, y, z, w) {
  out[offset] = x;
  out[offset + 1] = y;
  out[offset + 2] = z;
  out[offset + 3] = w;
}

function halton(index, base) {
  let f = 1;
  let r = 0;
  let i = index;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

function applyClipJitter(out, matrix, jitterX, jitterY) {
  out.set(matrix);
  out[0] += jitterX * matrix[3];
  out[4] += jitterX * matrix[7];
  out[8] += jitterX * matrix[11];
  out[12] += jitterX * matrix[15];
  out[1] += jitterY * matrix[3];
  out[5] += jitterY * matrix[7];
  out[9] += jitterY * matrix[11];
  out[13] += jitterY * matrix[15];
  return out;
}
