const PARTICLE_FLOATS = 12;
const PARTICLE_BYTES = PARTICLE_FLOATS * 4;

export class ParticleSystem {
  constructor(device, { capacity = 4096 } = {}) {
    this.device = device;
    this.capacity = capacity;
    this.params = {
      time: 0,
      dt: 0,
      gravity: [0, -2, 0],
      windVelocity: [0, 0, 0],
      cameraPosition: [0, 0, 0],
      emitterPosition: [0, 0, 0],
      emitterRate: 200,
      lifetimeRange: [1.5, 3.5],
      sizeRange: [0.05, 0.2],
      colorStart: [1, 0.6, 0.2, 1],
      colorEnd: [1, 0.1, 0.0, 0],
      velocityRange: [0.5, 1.5],
      mode: 0,
    };
    this.paramsBuffer = device.createBuffer({
      size: 192,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.particleBuffer = device.createBuffer({
      size: this.capacity * PARTICLE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.scratch = new Float32Array(48);
    this.layouts = {};
    this.pipelines = {};
  }

  async init({ basePath = './engine/shaders/particles', sceneColorFormat = 'rgba16float', depthFormat = 'depth24plus' } = {}) {
    const updateCode = await (await fetch(`${basePath}/update.wgsl`)).text();
    const renderCode = await (await fetch(`${basePath}/render.wgsl`)).text();

    this.layouts.update = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.layouts.render = this.device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
    });

    this.pipelines.update = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layouts.update] }),
      compute: { module: this.device.createShaderModule({ code: updateCode }), entryPoint: 'main' },
    });

    const vertexBufferDesc = {
      arrayStride: PARTICLE_BYTES,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 0, offset: 0,  format: 'float32x4' },
        { shaderLocation: 1, offset: 16, format: 'float32x4' },
        { shaderLocation: 2, offset: 32, format: 'float32x4' },
      ],
    };

    this.pipelines.render = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layouts.render] }),
      vertex: { module: this.device.createShaderModule({ code: renderCode }), entryPoint: 'vs_main', buffers: [vertexBufferDesc] },
      fragment: {
        module: this.device.createShaderModule({ code: renderCode }),
        entryPoint: 'fs_main',
        targets: [{
          format: sceneColorFormat,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less' },
    });
  }

  setParams(p = {}) { Object.assign(this.params, p); }

  upload() {
    const s = this.scratch;
    const p = this.params;
    s[0] = p.time; s[1] = p.dt; s[2] = p.emitterRate; s[3] = p.mode;
    s[4] = p.gravity[0]; s[5] = p.gravity[1]; s[6] = p.gravity[2]; s[7] = 0;
    s[8] = p.windVelocity[0]; s[9] = p.windVelocity[1]; s[10] = p.windVelocity[2]; s[11] = 0;
    s[12] = p.cameraPosition[0]; s[13] = p.cameraPosition[1]; s[14] = p.cameraPosition[2]; s[15] = 0;
    s[16] = p.emitterPosition[0]; s[17] = p.emitterPosition[1]; s[18] = p.emitterPosition[2]; s[19] = 0;
    s[20] = p.lifetimeRange[0]; s[21] = p.lifetimeRange[1]; s[22] = p.sizeRange[0]; s[23] = p.sizeRange[1];
    for (let i = 0; i < 4; i++) s[24 + i] = p.colorStart[i] ?? (i === 3 ? 1 : 0);
    for (let i = 0; i < 4; i++) s[28 + i] = p.colorEnd[i] ?? (i === 3 ? 0 : 0);
    s[32] = p.velocityRange[0]; s[33] = p.velocityRange[1]; s[34] = this.capacity; s[35] = 0;
    this.device.queue.writeBuffer(this.paramsBuffer, 0, s);
  }

  step(encoder) {
    this.upload();
    const bindGroup = this.device.createBindGroup({
      layout: this.layouts.update,
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuffer } },
        { binding: 1, resource: { buffer: this.particleBuffer } },
      ],
    });
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipelines.update);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(this.capacity / 64));
    pass.end();
  }

  draw(pass, frameBuffer, count = this.capacity) {
    pass.setPipeline(this.pipelines.render);
    const bindGroup = this.device.createBindGroup({
      layout: this.layouts.render,
      entries: [{ binding: 0, resource: { buffer: frameBuffer } }],
    });
    pass.setBindGroup(0, bindGroup);
    pass.setVertexBuffer(0, this.particleBuffer);
    pass.draw(6, Math.min(count, this.capacity));
  }
}

export const PARTICLE_PRESETS = {
  fire: {
    mode: 0,
    gravity: [0, 1.2, 0],
    lifetimeRange: [0.6, 1.4],
    sizeRange: [0.15, 0.4],
    colorStart: [1, 0.85, 0.45, 1],
    colorEnd: [1, 0.18, 0.0, 0],
    velocityRange: [1.0, 2.5],
    emitterRate: 240,
  },
  smoke: {
    mode: 1,
    gravity: [0, 0.4, 0],
    lifetimeRange: [2.5, 4.5],
    sizeRange: [0.5, 1.6],
    colorStart: [0.4, 0.4, 0.45, 0.6],
    colorEnd: [0.15, 0.15, 0.18, 0],
    velocityRange: [0.4, 0.9],
    emitterRate: 60,
  },
  sparks: {
    mode: 2,
    gravity: [0, -2.6, 0],
    lifetimeRange: [0.4, 1.0],
    sizeRange: [0.04, 0.12],
    colorStart: [1, 0.85, 0.55, 1],
    colorEnd: [1, 0.4, 0.1, 0],
    velocityRange: [3, 6],
    emitterRate: 120,
  },
  snow: {
    mode: 3,
    gravity: [0, -0.5, 0],
    lifetimeRange: [4, 9],
    sizeRange: [0.025, 0.075],
    colorStart: [1, 1, 1, 0.85],
    colorEnd: [1, 1, 1, 0],
    velocityRange: [0.0, 0.4],
    emitterRate: 200,
  },
  rain: {
    mode: 4,
    gravity: [0, -22, 0],
    lifetimeRange: [0.6, 1.4],
    sizeRange: [0.02, 0.04],
    colorStart: [0.65, 0.78, 0.95, 0.6],
    colorEnd: [0.65, 0.78, 0.95, 0],
    velocityRange: [0, 0],
    emitterRate: 400,
  },
  fireflies: {
    mode: 5,
    gravity: [0, 0.05, 0],
    lifetimeRange: [3, 7],
    sizeRange: [0.025, 0.07],
    colorStart: [1, 0.92, 0.55, 1],
    colorEnd: [1, 0.92, 0.55, 0],
    velocityRange: [0.1, 0.4],
    emitterRate: 60,
  },
};
