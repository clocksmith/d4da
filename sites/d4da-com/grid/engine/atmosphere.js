export class Atmosphere {
  constructor(device) {
    this.device = device;
    this.transmittance = null;
    this.multiScatter = null;
    this.skyView = null;
    this.aerialPerspective = null;
    this.params = {
      sunDirection: [0.4, 0.8, 0.3],
      sunIntensity: 20,
      groundAlbedo: [0.1, 0.1, 0.1],
      planetRadius: 6360,
      atmosphereRadius: 6420,
      rayleighScale: 8,
      mieScale: 1.2,
    };
    this.paramsBuffer = device.createBuffer({
      size: 96,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.scratch = new Float32Array(24);
    this.pipelines = {};
  }

  async init({ basePath = './engine/shaders/atmosphere' } = {}) {
    const transmittanceCode = await (await fetch(`${basePath}/transmittance.wgsl`)).text();
    const multiScatterCode = await (await fetch(`${basePath}/multi-scatter.wgsl`)).text();
    const skyViewCode = await (await fetch(`${basePath}/sky-view.wgsl`)).text();
    const aerialCode = await (await fetch(`${basePath}/aerial-perspective.wgsl`)).text();

    this.transmittance = this._createLUT(256, 64, 'rgba16float');
    this.multiScatter = this._createLUT(32, 32, 'rgba16float');
    this.skyView = this._createLUT(192, 108, 'rgba16float');
    this.aerialPerspective = this._create3D(32, 32, 32, 'rgba16float');

    const layout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { format: 'rgba16float', access: 'write-only', viewDimension: '2d' } },
      ],
    });
    const pipelineLayout = this.device.createPipelineLayout({ bindGroupLayouts: [layout] });
    this.pipelines.transmittance = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: this.device.createShaderModule({ code: transmittanceCode }), entryPoint: 'main' },
    });
    this.pipelines.multiScatter = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: this.device.createShaderModule({ code: multiScatterCode }), entryPoint: 'main' },
    });
    this.pipelines.skyView = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: this.device.createShaderModule({ code: skyViewCode }), entryPoint: 'main' },
    });
    this.layout = layout;
  }

  _createLUT(w, h, format) {
    return this.device.createTexture({
      size: [w, h, 1],
      format,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  _create3D(w, h, d, format) {
    return this.device.createTexture({
      size: [w, h, d],
      format,
      dimension: '3d',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  setParams(params = {}) {
    Object.assign(this.params, params);
  }

  uploadParams() {
    const s = this.scratch;
    const p = this.params;
    s[0] = p.sunDirection[0]; s[1] = p.sunDirection[1]; s[2] = p.sunDirection[2]; s[3] = p.sunIntensity;
    s[4] = p.groundAlbedo[0]; s[5] = p.groundAlbedo[1]; s[6] = p.groundAlbedo[2]; s[7] = 0;
    s[8] = p.planetRadius; s[9] = p.atmosphereRadius; s[10] = p.rayleighScale; s[11] = p.mieScale;
    this.device.queue.writeBuffer(this.paramsBuffer, 0, s);
  }

  precompute(encoder) {
    this.uploadParams();
    const dispatch = (pipeline, target, w, h) => {
      const bindGroup = this.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.paramsBuffer } },
          { binding: 1, resource: target.createView() },
        ],
      });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
      pass.end();
    };
    dispatch(this.pipelines.transmittance, this.transmittance, 256, 64);
    dispatch(this.pipelines.multiScatter, this.multiScatter, 32, 32);
    dispatch(this.pipelines.skyView, this.skyView, 192, 108);
  }
}
