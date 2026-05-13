export class FrameGraph {
  constructor() {
    this.passes = [];
    this.lastTrace = [];
  }

  reset() {
    this.passes.length = 0;
    return this;
  }

  addPass(pass) {
    if (!pass || !pass.name || typeof pass.execute !== 'function') {
      throw new Error('FrameGraph pass requires { name, execute }');
    }
    this.passes.push({
      name: pass.name,
      reads: pass.reads || [],
      writes: pass.writes || [],
      queue: pass.queue || 'graphics',
      execute: pass.execute,
    });
    return this;
  }

  execute(context) {
    this.lastTrace = [];
    for (const pass of this.passes) {
      pass.execute(context);
      this.lastTrace.push({
        name: pass.name,
        reads: pass.reads,
        writes: pass.writes,
        queue: pass.queue,
      });
    }
  }
}

export class PipelineCache {
  constructor(device) {
    this.device = device;
    this.renderPipelines = new Map();
    this.computePipelines = new Map();
  }

  render(key, descriptorFactory) {
    const cached = this.renderPipelines.get(key);
    if (cached) return cached;
    const pipeline = this.device.createRenderPipeline(descriptorFactory());
    this.renderPipelines.set(key, pipeline);
    return pipeline;
  }

  compute(key, descriptorFactory) {
    const cached = this.computePipelines.get(key);
    if (cached) return cached;
    const pipeline = this.device.createComputePipeline(descriptorFactory());
    this.computePipelines.set(key, pipeline);
    return pipeline;
  }

  get size() {
    return this.renderPipelines.size + this.computePipelines.size;
  }
}

export class TransientResourcePool {
  constructor(device) {
    this.device = device;
    this.textures = new Map();
    this.bytes = 0;
  }

  acquireTexture(key, descriptor, bytes = 0) {
    const previous = this.textures.get(key);
    const signature = textureSignature(descriptor);
    if (previous && previous.signature === signature) {
      return previous.texture;
    }
    if (previous) {
      previous.texture.destroy();
      this.bytes -= previous.bytes;
    }
    const texture = this.device.createTexture(descriptor);
    this.textures.set(key, { texture, signature, bytes });
    this.bytes += bytes;
    return texture;
  }

  destroy() {
    for (const entry of this.textures.values()) entry.texture.destroy();
    this.textures.clear();
    this.bytes = 0;
  }
}

function textureSignature(descriptor) {
  const size = Array.isArray(descriptor.size)
    ? descriptor.size.join('x')
    : `${descriptor.size.width}x${descriptor.size.height}x${descriptor.size.depthOrArrayLayers || 1}`;
  return [
    size,
    descriptor.format,
    descriptor.usage,
    descriptor.dimension || '2d',
    descriptor.mipLevelCount || 1,
    descriptor.sampleCount || 1,
  ].join('|');
}
