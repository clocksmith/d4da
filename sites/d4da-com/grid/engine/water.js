export class FFTOcean {
  constructor(device, { resolution = 256, lengthMeters = 64, windDirection = [1, 0, 0.3], windSpeed = 8 } = {}) {
    this.device = device;
    this.resolution = resolution;
    this.lengthMeters = lengthMeters;
    this.windDirection = windDirection;
    this.windSpeed = windSpeed;
    this.spectrum = this._create('rgba16float');
    this.displacement = this._create('rgba16float');
    this.normalMap = this._create('rgba16float');
    this.paramsBuffer = device.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.scratch = new Float32Array(16);
    this.layouts = {};
    this.pipelines = {};
  }

  _create(format) {
    return this.device.createTexture({
      size: [this.resolution, this.resolution, 1],
      format,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  async init({ basePath = './engine/shaders/water' } = {}) {
    const spectrumCode = await (await fetch(`${basePath}/spectrum.wgsl`)).text();
    const fftCode = await (await fetch(`${basePath}/fft.wgsl`)).text();
    const displaceCode = await (await fetch(`${basePath}/displace.wgsl`)).text();
    this.layouts.compute = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { format: 'rgba16float', access: 'write-only' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [this.layouts.compute] });
    this.pipelines.spectrum = this.device.createComputePipeline({
      layout,
      compute: { module: this.device.createShaderModule({ code: spectrumCode }), entryPoint: 'main' },
    });
    this.pipelines.fft = this.device.createComputePipeline({
      layout,
      compute: { module: this.device.createShaderModule({ code: fftCode }), entryPoint: 'main' },
    });
    this.pipelines.displace = this.device.createComputePipeline({
      layout,
      compute: { module: this.device.createShaderModule({ code: displaceCode }), entryPoint: 'main' },
    });
  }

  upload(time = 0) {
    const s = this.scratch;
    s[0] = this.resolution;
    s[1] = this.lengthMeters;
    s[2] = this.windSpeed;
    s[3] = time;
    s[4] = this.windDirection[0];
    s[5] = this.windDirection[1];
    s[6] = this.windDirection[2];
    s[7] = 0;
    this.device.queue.writeBuffer(this.paramsBuffer, 0, s);
  }

  step(encoder, time = 0) {
    this.upload(time);
    const dispatch = (pipeline, dst, src) => {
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
      pass.dispatchWorkgroups(Math.ceil(this.resolution / 8), Math.ceil(this.resolution / 8));
      pass.end();
    };
    dispatch(this.pipelines.spectrum, this.spectrum, this.spectrum);
    dispatch(this.pipelines.fft, this.displacement, this.spectrum);
    dispatch(this.pipelines.displace, this.normalMap, this.displacement);
  }
}
