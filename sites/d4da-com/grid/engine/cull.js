export class GPUCull {
  constructor(device) {
    this.device = device;
    this.pipeline = null;
    this.layout = null;
    this.frustumBuffer = device.createBuffer({
      size: 96,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.scratch = new Float32Array(24);
  }

  async init({ basePath = './engine/shaders' } = {}) {
    const code = await (await fetch(`${basePath}/cull.wgsl`)).text();
    this.layout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.pipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
      compute: { module: this.device.createShaderModule({ code }), entryPoint: 'main' },
    });
  }

  uploadFrustum(planes) {
    const s = this.scratch;
    for (let i = 0; i < 6; i++) {
      const p = planes[i] || [0, 0, 0, 0];
      s[i * 4] = p[0]; s[i * 4 + 1] = p[1]; s[i * 4 + 2] = p[2]; s[i * 4 + 3] = p[3];
    }
    this.device.queue.writeBuffer(this.frustumBuffer, 0, s);
  }

  cull(encoder, instanceData, visibleArgs, indirectArgs, count) {
    const bindGroup = this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: this.frustumBuffer } },
        { binding: 1, resource: { buffer: instanceData } },
        { binding: 2, resource: { buffer: visibleArgs } },
        { binding: 3, resource: { buffer: indirectArgs } },
      ],
    });
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
  }
}

export function extractFrustumPlanes(viewProj) {
  const m = viewProj;
  const planes = [
    [m[3] + m[0], m[7] + m[4], m[11] + m[8],  m[15] + m[12]],
    [m[3] - m[0], m[7] - m[4], m[11] - m[8],  m[15] - m[12]],
    [m[3] + m[1], m[7] + m[5], m[11] + m[9],  m[15] + m[13]],
    [m[3] - m[1], m[7] - m[5], m[11] - m[9],  m[15] - m[13]],
    [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]],
    [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]],
  ];
  for (const p of planes) {
    const len = Math.hypot(p[0], p[1], p[2]) || 1;
    p[0] /= len; p[1] /= len; p[2] /= len; p[3] /= len;
  }
  return planes;
}
