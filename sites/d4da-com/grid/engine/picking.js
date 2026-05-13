import { mat4 } from './math.js';
import { VERTEX_STRIDE } from './geometry.js';
import { InstancedMesh } from './mesh.js';

export class PickingPass {
  constructor(device, { format = 'r32uint', depthFormat = 'depth24plus' } = {}) {
    this.device = device;
    this.format = format;
    this.depthFormat = depthFormat;
    this.target = null;
    this.depth = null;
    this.frameBuffer = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.scratch = new Float32Array(20);
    this.pipeline = null;
    this.instancedPipeline = null;
    this.bindGroup = null;
    this.size = [0, 0];
  }

  async init({ basePath = './engine/shaders' } = {}) {
    const code = await (await fetch(`${basePath}/picking.wgsl`)).text();
    const module = this.device.createShaderModule({ code });
    const layout = this.device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
    });
    const pipelineLayout = this.device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const vertexBufferDesc = {
      arrayStride: VERTEX_STRIDE,
      attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }],
    };
    const instanceBufferDesc = {
      arrayStride: 64,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 1, offset: 0,  format: 'float32x4' },
        { shaderLocation: 2, offset: 16, format: 'float32x4' },
        { shaderLocation: 3, offset: 32, format: 'float32x4' },
        { shaderLocation: 4, offset: 48, format: 'float32x4' },
      ],
    };
    this.pipeline = this.device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: { module, entryPoint: 'vs_main', buffers: [vertexBufferDesc] },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
      depthStencil: { format: this.depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.instancedPipeline = this.device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: { module, entryPoint: 'vs_instanced', buffers: [vertexBufferDesc, instanceBufferDesc] },
      fragment: { module, entryPoint: 'fs_main_instanced', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
      depthStencil: { format: this.depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.bindGroup = this.device.createBindGroup({
      layout,
      entries: [{ binding: 0, resource: { buffer: this.frameBuffer } }],
    });
  }

  ensureSize(w, h) {
    if (this.size[0] === w && this.size[1] === h) return;
    if (this.target) this.target.destroy();
    if (this.depth) this.depth.destroy();
    this.target = this.device.createTexture({
      size: [w, h, 1],
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    this.depth = this.device.createTexture({
      size: [w, h, 1],
      format: this.depthFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.size = [w, h];
  }

  uploadFrame(viewProj, baseId = 0) {
    this.scratch.set(viewProj, 0);
    this.scratch[16] = baseId;
    this.device.queue.writeBuffer(this.frameBuffer, 0, this.scratch);
  }

  async readPixel(x, y) {
    if (!this.target) return null;
    const buffer = this.device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyTextureToBuffer(
      { texture: this.target, origin: [x, y, 0] },
      { buffer, bytesPerRow: 256 },
      { width: 1, height: 1, depthOrArrayLayers: 1 },
    );
    this.device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const id = new Uint32Array(buffer.getMappedRange())[0];
    buffer.unmap();
    buffer.destroy();
    return id;
  }
}
