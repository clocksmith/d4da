export class VelocityBuffer {
  constructor(device, { format = 'rg16float' } = {}) {
    this.device = device;
    this.format = format;
    this.texture = null;
    this.size = [0, 0];
  }

  ensure(w, h) {
    if (this.size[0] === w && this.size[1] === h && this.texture) return;
    if (this.texture) this.texture.destroy();
    this.texture = this.device.createTexture({
      size: [w, h, 1],
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.size = [w, h];
  }

  view() { return this.texture?.createView(); }

  destroy() {
    if (this.texture) { this.texture.destroy(); this.texture = null; }
    this.size = [0, 0];
  }
}

export class PreviousFrameMatrices {
  constructor() {
    this.viewProjPrev = new Float32Array(16);
    this.modelPrev = new WeakMap();
    this.firstFrame = true;
  }

  captureViewProj(viewProj) {
    this.viewProjPrev.set(viewProj);
    this.firstFrame = false;
  }

  capturePrevModel(mesh, model) {
    let stored = this.modelPrev.get(mesh);
    if (!stored) {
      stored = new Float32Array(16);
      this.modelPrev.set(mesh, stored);
    }
    stored.set(model);
  }

  getPrevModel(mesh) {
    return this.modelPrev.get(mesh) || null;
  }
}

export const VELOCITY_VERTEX_HELPER = /* wgsl */`
fn computeVelocity(currentClip: vec4<f32>, previousClip: vec4<f32>) -> vec2<f32> {
  let cur = currentClip.xy / max(currentClip.w, 0.0001);
  let prev = previousClip.xy / max(previousClip.w, 0.0001);
  return (cur - prev) * 0.5;
}
`;
