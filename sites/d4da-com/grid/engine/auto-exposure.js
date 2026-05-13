const HISTOGRAM_BINS = 256;
const HISTOGRAM_BYTES = HISTOGRAM_BINS * 4;

export class AutoExposure {
  constructor(device) {
    this.device = device;
    this.enabled = true;
    this.currentExposure = 1;
    this.targetExposure = 1;
    this.pendingReadback = false;
    this.queuedReadback = false;
    this.histogram = device.createBuffer({
      size: HISTOGRAM_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.readback = device.createBuffer({
      size: HISTOGRAM_BYTES,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.params = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.paramScratch = new Float32Array(4);
  }

  async init(basePath = './engine/shaders') {
    const code = await (await fetch(`${basePath}/auto-exposure.wgsl`)).text();
    const module = this.device.createShaderModule({ code });
    this.layout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ],
    });
    const pipelineLayout = this.device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    this.clearPipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module, entryPoint: 'clear_histogram' },
    });
    this.histogramPipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module, entryPoint: 'build_histogram' },
    });
  }

  updateFromReadback() {
    if (!this.pendingReadback) return;
    const state = this.readback.mapState;
    if (state !== 'mapped') return;
    const bins = new Uint32Array(this.readback.getMappedRange().slice(0));
    this.readback.unmap();
    this.pendingReadback = false;

    let total = 0;
    for (let i = 0; i < bins.length; i++) total += bins[i];
    if (!total) return;

    let accum = 0;
    let medianBin = 96;
    const medianTarget = total * 0.5;
    for (let i = 0; i < bins.length; i++) {
      accum += bins[i];
      if (accum >= medianTarget) {
        medianBin = i;
        break;
      }
    }

    const logLum = (medianBin / 255) * 16 - 12;
    const medianLum = 2 ** logLum;
    this.targetExposure = clamp(0.18 / Math.max(medianLum, 0.0001), 0.2, 4.0);
    this.currentExposure += (this.targetExposure - this.currentExposure) * 0.08;
  }

  encode(encoder, sceneColor, width, height) {
    if (!this.enabled || !this.histogramPipeline || this.pendingReadback || this.queuedReadback) return;
    this.paramScratch[0] = width;
    this.paramScratch[1] = height;
    this.paramScratch[2] = 0;
    this.paramScratch[3] = 0;
    this.device.queue.writeBuffer(this.params, 0, this.paramScratch);
    const bindGroup = this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: sceneColor.createView() },
        { binding: 1, resource: { buffer: this.histogram } },
        { binding: 2, resource: { buffer: this.params } },
      ],
    });
    const clear = encoder.beginComputePass();
    clear.setPipeline(this.clearPipeline);
    clear.setBindGroup(0, bindGroup);
    clear.dispatchWorkgroups(1);
    clear.end();

    const pass = encoder.beginComputePass();
    pass.setPipeline(this.histogramPipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(width / 16), Math.ceil(height / 16));
    pass.end();
    encoder.copyBufferToBuffer(this.histogram, 0, this.readback, 0, HISTOGRAM_BYTES);
    this.queuedReadback = true;
  }

  afterSubmit() {
    if (!this.queuedReadback || this.pendingReadback) return;
    this.queuedReadback = false;
    this.pendingReadback = true;
    this.readback.mapAsync(GPUMapMode.READ).catch(() => {
      this.pendingReadback = false;
    });
  }
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
