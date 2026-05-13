function makeCanvas(size) {
  const canvas = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
  return { canvas, ctx: canvas.getContext('2d') };
}

function imageDataFrom(canvas, size) {
  const ctx = canvas.getContext('2d');
  return { width: size, height: size, data: new Uint8ClampedArray(ctx.getImageData(0, 0, size, size).data) };
}

function mulberry32(seed) {
  let t = (seed >>> 0) || 1;
  return () => { t += 0x6d2b79f5; let x = t; x = Math.imul(x ^ (x >>> 15), 1 | x); x ^= x + Math.imul(x ^ (x >>> 7), 61 | x); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

function valueNoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const h = (a, b) => {
    let n = a * 374761393 + b * 668265263 + seed * 9301;
    n = (n ^ (n >> 13)) >>> 0;
    return ((n * (n * n * 15731 + 789221) + 1376312589) >>> 0) / 4294967296;
  };
  const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function fbm(x, y, octaves, seed) {
  let n = 0, amp = 0.5, freq = 1, total = 0;
  for (let i = 0; i < octaves; i++) {
    n += valueNoise(x * freq, y * freq, seed + i * 17) * amp;
    total += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return n / total;
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

function fillFractal(size, seed, scale, octaves, mapColor) {
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x * scale, y * scale, octaves, seed);
      const [r, g, b] = mapColor(n, x, y);
      const i = (y * size + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return imageDataFrom(canvas, size);
}

export const PROCEDURAL_TEXTURES = {
  grass(size = 512) {
    return fillFractal(size, 7, 0.06, 5, (n) => {
      const variation = fbm(n * 999, n * 17, 3, 13);
      const jitter = (variation - 0.5);
      const r = lerp(60, 110, variation) + jitter * 8;
      const g = lerp(120, 180, n) + jitter * 12;
      const b = lerp(40, 80, n);
      return [r, g, b];
    });
  },

  snow(size = 512) {
    return fillFractal(size, 21, 0.04, 4, (n) => {
      const v = lerp(220, 252, n);
      const blueTint = lerp(248, 255, 1 - n);
      return [v, v, blueTint];
    });
  },

  rock(size = 512) {
    return fillFractal(size, 33, 0.05, 6, (n, x, y) => {
      const veins = Math.abs(Math.sin(x * 0.05 + n * 4) - Math.cos(y * 0.04 + n * 3));
      const v = clamp01(n - veins * 0.18) * 220;
      const warmShift = lerp(0.85, 1.05, n);
      return [v * warmShift, v, v * 0.92];
    });
  },

  sand(size = 512) {
    return fillFractal(size, 9, 0.04, 4, (n) => {
      const grain = (n - 0.5) * 18;
      const v = lerp(190, 230, n) + grain;
      return [v, v * 0.9, v * 0.65];
    });
  },

  bark(size = 512) {
    const { canvas, ctx } = makeCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const stripe = fbm(x * 0.02, y * 0.18, 4, 5);
        const cracks = Math.pow(Math.abs(Math.sin(stripe * 14 + y * 0.01)), 5);
        const v = lerp(40, 90, stripe) - cracks * 25;
        const r = clamp01(v / 255) * 110 + 20;
        const g = clamp01(v / 255) * 70 + 16;
        const b = clamp01(v / 255) * 40 + 10;
        const i = (y * size + x) * 4;
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return imageDataFrom(canvas, size);
  },

  leaves(size = 512) {
    return fillFractal(size, 12, 0.07, 5, (n, x, y) => {
      const v1 = fbm(x * 0.12, y * 0.1, 3, 4);
      const v2 = fbm(x * 0.04, y * 0.05, 2, 9);
      const r = lerp(40, 110, v2);
      const g = lerp(110, 200, n * v1);
      const b = lerp(30, 70, n);
      return [r, g, b];
    });
  },

  concrete(size = 512) {
    return fillFractal(size, 41, 0.08, 4, (n, x, y) => {
      const flec = valueNoise(x * 12.7, y * 11.9, 141) > 0.997 ? 220 : 0;
      const v = lerp(150, 195, n) + flec;
      return [v, v * 0.99, v * 0.97];
    });
  },

  metal(size = 512) {
    const { canvas, ctx } = makeCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const brushed = (Math.sin(x * 0.5 + y * 0.04) + 1) * 0.5;
        const dirt = fbm(x * 0.02, y * 0.02, 3, 7);
        const v = lerp(140, 220, brushed) - dirt * 30;
        const i = (y * size + x) * 4;
        data[i] = v; data[i + 1] = v; data[i + 2] = v * 1.04; data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return imageDataFrom(canvas, size);
  },

  water(size = 512) {
    return fillFractal(size, 17, 0.04, 5, (n, x, y) => {
      const ripple = Math.sin(x * 0.05 + n * 8) * 0.06 + Math.cos(y * 0.04 + n * 6) * 0.05;
      const v = clamp01(n + ripple);
      const r = lerp(40, 80, v);
      const g = lerp(110, 170, v);
      const b = lerp(150, 220, v);
      return [r, g, b];
    });
  },

  glass(size = 256) {
    return fillFractal(size, 88, 0.03, 3, (n) => {
      const v = lerp(200, 240, n);
      return [v * 0.95, v * 0.98, v * 1.02];
    });
  },

  neon(size = 256) {
    const { canvas, ctx } = makeCanvas(size);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#3aff9c';
    ctx.lineWidth = 4;
    for (let y = 32; y < size; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(58,255,156,0.4)';
    ctx.lineWidth = 1;
    for (let x = 16; x < size; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, size); ctx.stroke(); }
    return imageDataFrom(canvas, size);
  },

  dirt_path(size = 512) {
    return fillFractal(size, 53, 0.05, 5, (n, x) => {
      const path = Math.exp(-Math.pow((x / size - 0.5) * 4, 2));
      const blend = lerp(n, 0.9, path);
      const r = lerp(80, 140, blend);
      const g = lerp(60, 110, blend);
      const b = lerp(40, 80, blend);
      return [r, g, b];
    });
  },
};

export const PROCEDURAL_ROUGHNESS_VARIATION = {
  grass: { base: 0.88, variation: 0.08 },
  snow: { base: 0.72, variation: 0.06 },
  rock: { base: 0.92, variation: 0.12 },
  sand: { base: 0.95, variation: 0.05 },
  bark: { base: 0.86, variation: 0.1 },
  leaves: { base: 0.9, variation: 0.08 },
  concrete: { base: 0.78, variation: 0.1 },
  metal: { base: 0.36, variation: 0.16 },
  water: { base: 0.18, variation: 0.08 },
  glass: { base: 0.08, variation: 0.04 },
  neon: { base: 0.24, variation: 0.04 },
  dirt_path: { base: 0.93, variation: 0.08 },
};

export function generateNormalMap(size = 512, opts = {}) {
  const seed = opts.seed ?? 1;
  const scale = opts.scale ?? 0.04;
  const strength = opts.strength ?? 3.5;
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = fbm((x - 1) * scale, y * scale, 5, seed);
      const hR = fbm((x + 1) * scale, y * scale, 5, seed);
      const hD = fbm(x * scale, (y - 1) * scale, 5, seed);
      const hU = fbm(x * scale, (y + 1) * scale, 5, seed);
      const nx = (hL - hR) * strength;
      const ny = (hD - hU) * strength;
      const invLen = 1 / Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      data[i] = (nx * invLen * 0.5 + 0.5) * 255;
      data[i + 1] = (ny * invLen * 0.5 + 0.5) * 255;
      data[i + 2] = (invLen * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return imageDataFrom(canvas, size);
}

export const PROCEDURAL_NORMAL_TEXTURES = {
  grass_normal: (size = 512) => generateNormalMap(size, { seed: 7, scale: 0.06, strength: 2.4 }),
  snow_normal: (size = 512) => generateNormalMap(size, { seed: 21, scale: 0.04, strength: 1.2 }),
  rock_normal: (size = 512) => generateNormalMap(size, { seed: 33, scale: 0.05, strength: 4.2 }),
  sand_normal: (size = 512) => generateNormalMap(size, { seed: 9, scale: 0.04, strength: 1.8 }),
  bark_normal: (size = 512) => generateNormalMap(size, { seed: 5, scale: 0.09, strength: 5.0 }),
  concrete_normal: (size = 512) => generateNormalMap(size, { seed: 41, scale: 0.08, strength: 2.8 }),
  metal_normal: (size = 512) => generateNormalMap(size, { seed: 7, scale: 0.02, strength: 1.2 }),
  water_normal: (size = 512) => generateNormalMap(size, { seed: 17, scale: 0.06, strength: 3.2 }),
};

export const ALL_PROCEDURAL_TEXTURES = {
  ...PROCEDURAL_TEXTURES,
  ...PROCEDURAL_NORMAL_TEXTURES,
};

export function ensureProceduralTextures(textureCache, ids) {
  for (const id of ids) {
    const gen = ALL_PROCEDURAL_TEXTURES[id];
    if (!gen) continue;
    textureCache.ensure(id, (size) => gen(size));
  }
}

export function ensureAllProceduralTextures(textureCache) {
  return ensureProceduralTextures(textureCache, Object.keys(ALL_PROCEDURAL_TEXTURES));
}
