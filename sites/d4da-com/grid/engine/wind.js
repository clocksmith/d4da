export class Wind {
  constructor(device, { resolution = 64 } = {}) {
    this.device = device;
    this.resolution = resolution;
    this.params = {
      direction: [1, 0, 0.3],
      strength: 0.6,
      gust: 0.2,
      time: 0,
    };
    this.uniformBuffer = device.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.scratch = new Float32Array(8);
    this.texture = device.createTexture({
      size: [resolution, resolution, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.cpuField = new Uint8Array(resolution * resolution * 4);
    this.regenerate();
  }

  setParams(p = {}) { Object.assign(this.params, p); }

  upload(time = 0) {
    const s = this.scratch;
    const p = this.params;
    p.time = time;
    s[0] = p.direction[0]; s[1] = p.direction[1]; s[2] = p.direction[2]; s[3] = p.strength;
    s[4] = p.gust; s[5] = p.time; s[6] = 0; s[7] = 0;
    this.device.queue.writeBuffer(this.uniformBuffer, 0, s);
  }

  regenerate() {
    const r = this.resolution;
    for (let y = 0; y < r; y++) {
      for (let x = 0; x < r; x++) {
        const fx = x / r, fy = y / r;
        const n = pseudoNoise(fx * 4, fy * 4) * 0.5 + 0.5;
        const dx = (Math.cos(fx * Math.PI * 2) + 1) * 127.5 * n;
        const dz = (Math.sin(fy * Math.PI * 2) + 1) * 127.5 * n;
        const i = (y * r + x) * 4;
        this.cpuField[i] = dx;
        this.cpuField[i + 1] = 128;
        this.cpuField[i + 2] = dz;
        this.cpuField[i + 3] = 255;
      }
    }
    this.device.queue.writeTexture(
      { texture: this.texture },
      this.cpuField,
      { bytesPerRow: r * 4, rowsPerImage: r },
      { width: r, height: r, depthOrArrayLayers: 1 },
    );
  }
}

function pseudoNoise(x, y) {
  return Math.sin(x * 12.9898 + y * 78.233) * 0.5;
}

export const WIND_VERTEX_HELPER = /* wgsl */`
fn applyWind(worldPos: vec3<f32>, height: f32, phase: f32, windDir: vec3<f32>, strength: f32, gust: f32, time: f32) -> vec3<f32> {
  let breeze = sin(time * 1.2 + phase + worldPos.x * 0.1) * 0.5 + 0.5;
  let trunk = sin(time * 0.6 + phase) * 0.05;
  let leaf = sin(time * 6.0 + phase * 3.1 + worldPos.y * 1.7) * 0.04 * gust;
  let h = clamp(height, 0.0, 1.0);
  let amount = (trunk + leaf * h) * strength * mix(0.6, 1.0, breeze);
  return worldPos + windDir * amount;
}
`;
