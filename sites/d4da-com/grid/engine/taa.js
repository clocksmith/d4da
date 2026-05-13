function halton(index, base) {
  let f = 1, r = 0;
  while (index > 0) {
    f /= base;
    r += f * (index % base);
    index = Math.floor(index / base);
  }
  return r;
}

export class TAAJitter {
  constructor({ patternLength = 16 } = {}) {
    this.pattern = [];
    for (let i = 1; i <= patternLength; i++) {
      this.pattern.push([halton(i, 2) - 0.5, halton(i, 3) - 0.5]);
    }
    this.frame = 0;
    this.current = [0, 0];
    this.previous = [0, 0];
  }

  next() {
    this.previous = this.current;
    this.current = this.pattern[this.frame % this.pattern.length];
    this.frame++;
    return this.current;
  }

  applyToProjection(proj, viewportW, viewportH, out = null) {
    const [jx, jy] = this.current;
    const ox = (2 * jx) / Math.max(1, viewportW);
    const oy = (2 * jy) / Math.max(1, viewportH);
    const dst = out || new Float32Array(16);
    dst.set(proj);
    dst[8]  += ox;
    dst[9]  += oy;
    return dst;
  }

  reset() { this.frame = 0; this.current = [0, 0]; this.previous = [0, 0]; }
}

export class TAAHistory {
  constructor(device, { format = 'rgba16float' } = {}) {
    this.device = device;
    this.format = format;
    this.size = [0, 0];
    this.textures = [null, null];
    this.current = 0;
  }

  ensure(w, h) {
    if (this.size[0] === w && this.size[1] === h && this.textures[0]) return;
    if (this.textures[0]) this.textures[0].destroy();
    if (this.textures[1]) this.textures[1].destroy();
    for (let i = 0; i < 2; i++) {
      this.textures[i] = this.device.createTexture({
        size: [w, h, 1],
        format: this.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
      });
    }
    this.size = [w, h];
    this.current = 0;
  }

  swap() { this.current = 1 - this.current; }
  currentTexture() { return this.textures[this.current]; }
  historyTexture() { return this.textures[1 - this.current]; }
  currentView() { return this.currentTexture()?.createView(); }
  historyView() { return this.historyTexture()?.createView(); }

  destroy() {
    if (this.textures[0]) this.textures[0].destroy();
    if (this.textures[1]) this.textures[1].destroy();
    this.textures = [null, null];
    this.size = [0, 0];
  }
}

export const TAA_RESOLVE_WGSL = /* wgsl */`
fn taa_neighborhood_min_max(c00: vec3<f32>, c10: vec3<f32>, c20: vec3<f32>, c01: vec3<f32>, c11: vec3<f32>, c21: vec3<f32>, c02: vec3<f32>, c12: vec3<f32>, c22: vec3<f32>) -> array<vec3<f32>, 2> {
  let lo = min(min(min(c00, c10), min(c20, c01)), min(min(c11, c21), min(min(c02, c12), c22)));
  let hi = max(max(max(c00, c10), max(c20, c01)), max(max(c11, c21), max(max(c02, c12), c22)));
  return array<vec3<f32>, 2>(lo, hi);
}

fn taa_clamp_to_neighborhood(history: vec3<f32>, lo: vec3<f32>, hi: vec3<f32>) -> vec3<f32> {
  return clamp(history, lo, hi);
}

fn taa_blend(history_clamped: vec3<f32>, current: vec3<f32>, blend: f32) -> vec3<f32> {
  return mix(current, history_clamped, blend);
}

fn taa_reproject_uv(uv: vec2<f32>, velocity: vec2<f32>) -> vec2<f32> {
  return uv - velocity;
}
`;

export const TAA_BLEND_DEFAULT = 0.92;
