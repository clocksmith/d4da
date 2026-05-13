export class ReflectionProbeManager {
  constructor(device, { cubemapSize = 256 } = {}) {
    this.device = device;
    this.cubemapSize = cubemapSize;
    this.probes = [];
    this.brdfLUT = null;
    this.layouts = {};
    this.pipelines = {};
  }

  async init({ basePath = './engine/shaders/probes' } = {}) {
    const irradianceCode = await (await fetch(`${basePath}/irradiance.wgsl`)).text();
    const specularCode = await (await fetch(`${basePath}/specular-prefilter.wgsl`)).text();
    const brdfCode = await (await fetch(`${basePath}/brdf-lut.wgsl`)).text();
    this.layouts.cubemap = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'float', viewDimension: 'cube' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, sampler: {} },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, storageTexture: { format: 'rgba16float', access: 'write-only', viewDimension: '2d-array' } },
      ],
    });
    const cubemapPipelineLayout = this.device.createPipelineLayout({ bindGroupLayouts: [this.layouts.cubemap] });
    this.pipelines.irradiance = this.device.createComputePipeline({
      layout: cubemapPipelineLayout,
      compute: { module: this.device.createShaderModule({ code: irradianceCode }), entryPoint: 'main' },
    });
    this.pipelines.specular = this.device.createComputePipeline({
      layout: cubemapPipelineLayout,
      compute: { module: this.device.createShaderModule({ code: specularCode }), entryPoint: 'main' },
    });

    this.layouts.brdf = this.device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.COMPUTE, storageTexture: { format: 'rg16float', access: 'write-only' } }],
    });
    this.pipelines.brdf = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layouts.brdf] }),
      compute: { module: this.device.createShaderModule({ code: brdfCode }), entryPoint: 'main' },
    });

    this.brdfLUT = this.device.createTexture({
      size: [256, 256, 1],
      format: 'rg16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    const encoder = this.device.createCommandEncoder();
    const bindGroup = this.device.createBindGroup({
      layout: this.layouts.brdf,
      entries: [{ binding: 0, resource: this.brdfLUT.createView() }],
    });
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipelines.brdf);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(32, 32);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  add(probe) {
    const cubemap = this.device.createTexture({
      size: [this.cubemapSize, this.cubemapSize, 6],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });
    const irradiance = this.device.createTexture({
      size: [16, 16, 6],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    const specular = this.device.createTexture({
      size: [128, 128, 6],
      format: 'rgba16float',
      mipLevelCount: 6,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    const entry = {
      id: probe.id || `probe_${this.probes.length}`,
      position: probe.position || [0, 0, 0],
      bounds: probe.bounds || null,
      cubemap,
      irradiance,
      specular,
    };
    this.probes.push(entry);
    return entry;
  }

  selectFor(position) {
    let best = this.probes[0];
    let bestDist = Infinity;
    for (const probe of this.probes) {
      const dx = position[0] - probe.position[0];
      const dy = position[1] - probe.position[1];
      const dz = position[2] - probe.position[2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestDist) { best = probe; bestDist = d; }
    }
    return best || null;
  }
}

export function autoPlaceProbes({ bounds = { min: [-50, 0, -50], max: [50, 20, 50] }, density = 12 } = {}) {
  const probes = [];
  const dx = (bounds.max[0] - bounds.min[0]) / Math.max(1, density - 1);
  const dz = (bounds.max[2] - bounds.min[2]) / Math.max(1, density - 1);
  for (let i = 0; i < density; i++) {
    for (let j = 0; j < density; j++) {
      probes.push({
        id: `probe_${i}_${j}`,
        position: [bounds.min[0] + dx * i, (bounds.min[1] + bounds.max[1]) * 0.5, bounds.min[2] + dz * j],
      });
    }
  }
  return probes;
}
