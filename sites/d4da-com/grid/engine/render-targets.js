const BYTES_PER_PIXEL = {
  rgba16float: 8,
  rgba8unorm: 4,
  rg16float: 4,
  depth32float: 4,
};

export class RenderTargets {
  constructor(device, opts = {}) {
    this.device = device;
    this.sceneColorFormat = opts.sceneColorFormat || 'rgba16float';
    this.depthFormat = opts.depthFormat || 'depth32float';
    this.normalFormat = opts.normalFormat || 'rgba16float';
    this.velocityFormat = opts.velocityFormat || 'rg16float';
    this.pool = opts.pool || null;
    this.width = 0;
    this.height = 0;
    this.sceneColor = null;
    this.depth = null;
    this.normal = null;
    this.velocity = null;
    this.taaColor = null;
    this.taaHistory = null;
    this.bloomA = null;
    this.bloomB = null;
    this.bloomWidth = 0;
    this.bloomHeight = 0;
    this.bytes = 0;
  }

  ensure(width, height) {
    if (this.sceneColor && this.width === width && this.height === height) return;
    this.destroy();
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.sceneColor = this.device.createTexture({
      label: 'grid.sceneColor',
      size: [this.width, this.height],
      format: this.sceneColorFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.depth = this.device.createTexture({
      label: 'grid.depth',
      size: [this.width, this.height],
      format: this.depthFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.normal = this._createColor('grid.normal', this.width, this.height, this.normalFormat);
    this.velocity = this._createColor('grid.velocity', this.width, this.height, this.velocityFormat);
    this.taaColor = this._createColor('grid.taaColor', this.width, this.height, this.sceneColorFormat, GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC);
    this.taaHistory = this._createColor('grid.taaHistory', this.width, this.height, this.sceneColorFormat, GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST);
    this.bloomWidth = Math.max(1, Math.floor(this.width / 2));
    this.bloomHeight = Math.max(1, Math.floor(this.height / 2));
    this.bloomA = this._createColor('grid.bloomA', this.bloomWidth, this.bloomHeight);
    this.bloomB = this._createColor('grid.bloomB', this.bloomWidth, this.bloomHeight);
    this.bytes = this.width * this.height * (
      (BYTES_PER_PIXEL[this.sceneColorFormat] || 4)
      + (BYTES_PER_PIXEL[this.depthFormat] || 4)
      + (BYTES_PER_PIXEL[this.normalFormat] || 4)
      + (BYTES_PER_PIXEL[this.velocityFormat] || 4)
      + (BYTES_PER_PIXEL[this.sceneColorFormat] || 4) * 2
    ) + this.bloomWidth * this.bloomHeight * (BYTES_PER_PIXEL[this.sceneColorFormat] || 4) * 2;
  }

  _createColor(label, width, height, format = this.sceneColorFormat, usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING) {
    const descriptor = {
      label,
      size: [width, height],
      format,
      usage,
    };
    const bytes = width * height * (BYTES_PER_PIXEL[format] || 4);
    if (this.pool) return this.pool.acquireTexture(label, descriptor, bytes);
    return this.device.createTexture(descriptor);
  }

  sceneColorView() {
    return this.sceneColor.createView();
  }

  depthView() {
    return this.depth.createView();
  }

  normalView() {
    return this.normal.createView();
  }

  velocityView() {
    return this.velocity.createView();
  }

  taaColorView() {
    return this.taaColor.createView();
  }

  taaHistoryView() {
    return this.taaHistory.createView();
  }

  bloomAView() {
    return this.bloomA.createView();
  }

  bloomBView() {
    return this.bloomB.createView();
  }

  destroy() {
    this.sceneColor?.destroy();
    this.depth?.destroy();
    if (!this.pool) {
      this.normal?.destroy();
      this.velocity?.destroy();
      this.taaColor?.destroy();
      this.taaHistory?.destroy();
      this.bloomA?.destroy();
      this.bloomB?.destroy();
    }
    this.sceneColor = null;
    this.depth = null;
    this.normal = null;
    this.velocity = null;
    this.taaColor = null;
    this.taaHistory = null;
    this.bloomA = null;
    this.bloomB = null;
    this.bytes = 0;
  }
}
