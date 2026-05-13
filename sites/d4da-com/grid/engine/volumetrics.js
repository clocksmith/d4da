export class VolumetricFog {
  constructor(device, { dimensions = [160, 90, 64] } = {}) {
    this.device = device;
    this.dim = dimensions;
    this.density = this._create3D('rgba16float');
    this.scattered = this._create3D('rgba16float');
    this.integrated = this._create3D('rgba16float');
    this.params = {
      density: 0.04,
      scatter: [0.6, 0.7, 0.85],
      anisotropy: 0.6,
      windVelocity: [0.3, 0.0, 0.2],
      time: 0,
    };
    this.paramsBuffer = device.createBuffer({
      size: 96,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.scratch = new Float32Array(24);
    this.layouts = {};
    this.pipelines = {};
  }

  _create3D(format) {
    return this.device.createTexture({
      size: this.dim,
      format,
      dimension: '3d',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  async init({ basePath = './engine/shaders/volumetric' } = {}) {
    const densityCode = await (await fetch(`${basePath}/density.wgsl`)).text();
    const scatterCode = await (await fetch(`${basePath}/scatter.wgsl`)).text();
    const integrateCode = await (await fetch(`${basePath}/integrate.wgsl`)).text();
    const layout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { format: 'rgba16float', access: 'write-only', viewDimension: '3d' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'float', viewDimension: '3d' } },
      ],
    });
    this.layouts.compute = layout;
    const pipelineLayout = this.device.createPipelineLayout({ bindGroupLayouts: [layout] });
    this.pipelines.density = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: this.device.createShaderModule({ code: densityCode }), entryPoint: 'main' },
    });
    this.pipelines.scatter = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: this.device.createShaderModule({ code: scatterCode }), entryPoint: 'main' },
    });
    this.pipelines.integrate = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: this.device.createShaderModule({ code: integrateCode }), entryPoint: 'main' },
    });
  }

  setParams(p = {}) { Object.assign(this.params, p); }

  upload() {
    const s = this.scratch;
    const p = this.params;
    s[0] = p.density;
    s[1] = p.anisotropy;
    s[2] = p.time;
    s[3] = 0;
    s[4] = p.scatter[0]; s[5] = p.scatter[1]; s[6] = p.scatter[2]; s[7] = 0;
    s[8] = p.windVelocity[0]; s[9] = p.windVelocity[1]; s[10] = p.windVelocity[2]; s[11] = 0;
    this.device.queue.writeBuffer(this.paramsBuffer, 0, s);
  }

  step(encoder) {
    this.upload();
    this._dispatch(encoder, this.pipelines.density, this.density, this.scattered);
    this._dispatch(encoder, this.pipelines.scatter, this.scattered, this.density);
    this._dispatch(encoder, this.pipelines.integrate, this.integrated, this.scattered);
  }

  _dispatch(encoder, pipeline, dst, src) {
    const bindGroup = this.device.createBindGroup({
      layout: this.layouts.compute,
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuffer } },
        { binding: 1, resource: dst.createView() },
        { binding: 2, resource: src.createView() },
      ],
    });
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(this.dim[0] / 4), Math.ceil(this.dim[1] / 4), Math.ceil(this.dim[2] / 4));
    pass.end();
  }
}
