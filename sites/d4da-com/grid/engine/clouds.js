export class VolumetricClouds {
  constructor(device) {
    this.device = device;
    this.params = {
      coverage: 0.6,
      density: 1.4,
      windVelocity: [1, 0, 0.4],
      time: 0,
      sunDirection: [0.4, 0.8, 0.3],
    };
    this.paramsBuffer = device.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.scratch = new Float32Array(16);
    this.pipeline = null;
    this.layout = null;
  }

  async init({ basePath = './engine/shaders' } = {}) {
    const code = await (await fetch(`${basePath}/clouds.wgsl`)).text();
    this.layout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.pipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
      vertex: { module: this.device.createShaderModule({ code }), entryPoint: 'vs_main' },
      fragment: {
        module: this.device.createShaderModule({ code }),
        entryPoint: 'fs_main',
        targets: [{ format: 'rgba16float', blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        } }],
      },
      primitive: { topology: 'triangle-list' },
    });
  }

  upload(time = 0) {
    const s = this.scratch;
    const p = this.params;
    p.time = time;
    s[0] = p.coverage; s[1] = p.density; s[2] = p.time; s[3] = 0;
    s[4] = p.windVelocity[0]; s[5] = p.windVelocity[1]; s[6] = p.windVelocity[2]; s[7] = 0;
    s[8] = p.sunDirection[0]; s[9] = p.sunDirection[1]; s[10] = p.sunDirection[2]; s[11] = 0;
    this.device.queue.writeBuffer(this.paramsBuffer, 0, s);
  }

  setParams(p = {}) { Object.assign(this.params, p); }
}
