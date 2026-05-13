export class Texture {
  constructor(device, opts = {}) {
    this.id = opts.id || null;
    this.size = opts.size || 256;
    this.format = opts.format || 'rgba8unorm';
    this.gpuTexture = null;
    this.view = null;
    this.device = device;
    this.bytes = 0;
  }

  uploadImageData(imageData) {
    if (this.gpuTexture) this.gpuTexture.destroy();
    const { width, height, data } = imageData;
    const mipLevelCount = Math.floor(Math.log2(Math.max(width, height))) + 1;
    this.gpuTexture = this.device.createTexture({
      size: [width, height, 1],
      format: this.format,
      mipLevelCount,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    let levelData = data;
    let levelWidth = width;
    let levelHeight = height;
    let bytes = 0;
    for (let mipLevel = 0; mipLevel < mipLevelCount; mipLevel++) {
      this.device.queue.writeTexture(
        { texture: this.gpuTexture, mipLevel },
        levelData,
        { bytesPerRow: levelWidth * 4, rowsPerImage: levelHeight },
        { width: levelWidth, height: levelHeight, depthOrArrayLayers: 1 },
      );
      bytes += levelWidth * levelHeight * 4;
      if (mipLevel < mipLevelCount - 1) {
        levelData = downsampleRgba(levelData, levelWidth, levelHeight);
        levelWidth = Math.max(1, levelWidth >> 1);
        levelHeight = Math.max(1, levelHeight >> 1);
      }
    }
    this.view = this.gpuTexture.createView();
    this.size = width;
    this.bytes = bytes;
  }

  destroy() { if (this.gpuTexture) { this.gpuTexture.destroy(); this.gpuTexture = null; this.view = null; } }
}

export class TextureCache {
  constructor(device) {
    this.device = device;
    this.byId = new Map();
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'repeat',
    });
    this._whitePixel = null;
    this.defaultTexture = this._createWhite();
    this.defaultNormalTexture = this._createFlatNormal();
    this.bytes = this.defaultTexture.bytes + this.defaultNormalTexture.bytes;
  }

  _createWhite() {
    const tex = new Texture(this.device, { id: '__white', size: 1 });
    const data = new Uint8Array([255, 255, 255, 255]);
    tex.uploadImageData({ width: 1, height: 1, data });
    return tex;
  }

  _createFlatNormal() {
    const tex = new Texture(this.device, { id: '__flat_normal', size: 1 });
    const data = new Uint8Array([128, 128, 255, 255]);
    tex.uploadImageData({ width: 1, height: 1, data });
    return tex;
  }

  get(id) {
    if (!id) return this.defaultTexture;
    return this.byId.get(id) || this.defaultTexture;
  }

  getNormal(id) {
    if (!id) return this.defaultNormalTexture;
    return this.byId.get(id) || this.defaultNormalTexture;
  }

  ensure(id, generator, size = 256) {
    if (this.byId.has(id)) return this.byId.get(id);
    const tex = new Texture(this.device, { id, size });
    const imgData = generator(size);
    tex.uploadImageData(imgData);
    this.byId.set(id, tex);
    this.bytes += tex.bytes;
    return tex;
  }
}

function downsampleRgba(src, width, height) {
  const nextWidth = Math.max(1, width >> 1);
  const nextHeight = Math.max(1, height >> 1);
  const out = new Uint8Array(nextWidth * nextHeight * 4);
  for (let y = 0; y < nextHeight; y++) {
    for (let x = 0; x < nextWidth; x++) {
      const accum = [0, 0, 0, 0];
      let taps = 0;
      for (let oy = 0; oy < 2; oy++) {
        for (let ox = 0; ox < 2; ox++) {
          const sx = Math.min(width - 1, x * 2 + ox);
          const sy = Math.min(height - 1, y * 2 + oy);
          const si = (sy * width + sx) * 4;
          accum[0] += src[si];
          accum[1] += src[si + 1];
          accum[2] += src[si + 2];
          accum[3] += src[si + 3];
          taps++;
        }
      }
      const di = (y * nextWidth + x) * 4;
      out[di] = Math.round(accum[0] / taps);
      out[di + 1] = Math.round(accum[1] / taps);
      out[di + 2] = Math.round(accum[2] / taps);
      out[di + 3] = Math.round(accum[3] / taps);
    }
  }
  return out;
}
