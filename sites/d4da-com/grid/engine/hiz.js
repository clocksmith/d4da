export class HiZPyramid {
  constructor(device, { format = 'r32float' } = {}) {
    this.device = device;
    this.format = format;
    this.pyramid = null;
    this.size = [0, 0];
    this.mips = 0;
    this.pipeline = null;
    this.layout = null;
    this.sampler = device.createSampler({ minFilter: 'nearest', magFilter: 'nearest' });
  }

  async init({ basePath = './engine/shaders' } = {}) {
    const code = await (await fetch(`${basePath}/hiz.wgsl`)).text();
    this.layout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { format: this.format, access: 'write-only' } },
      ],
    });
    this.pipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
      compute: { module: this.device.createShaderModule({ code }), entryPoint: 'main' },
    });
  }

  ensure(w, h) {
    if (this.size[0] === w && this.size[1] === h) return;
    if (this.pyramid) this.pyramid.destroy();
    this.mips = Math.floor(Math.log2(Math.max(w, h))) + 1;
    this.pyramid = this.device.createTexture({
      size: [w, h, 1],
      format: this.format,
      mipLevelCount: this.mips,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.size = [w, h];
  }

  build(encoder, depthLinear) {
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    let prevView = depthLinear.createView();
    let pw = this.size[0], ph = this.size[1];
    for (let m = 1; m < this.mips; m++) {
      pw = Math.max(1, pw >> 1);
      ph = Math.max(1, ph >> 1);
      const dstView = this.pyramid.createView({ baseMipLevel: m, mipLevelCount: 1 });
      const bindGroup = this.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: prevView },
          { binding: 1, resource: dstView },
        ],
      });
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(Math.ceil(pw / 8), Math.ceil(ph / 8));
      prevView = this.pyramid.createView({ baseMipLevel: m, mipLevelCount: 1 });
    }
    pass.end();
  }
}
