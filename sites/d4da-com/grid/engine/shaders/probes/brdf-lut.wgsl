@group(0) @binding(0) var dst: texture_storage_2d<rg16float, write>;

const PI: f32 = 3.14159265;

fn radicalInverse(bits: u32) -> f32 {
  var b = bits;
  b = (b << 16u) | (b >> 16u);
  b = ((b & 0x55555555u) << 1u) | ((b & 0xaaaaaaaau) >> 1u);
  b = ((b & 0x33333333u) << 2u) | ((b & 0xccccccccu) >> 2u);
  b = ((b & 0x0f0f0f0fu) << 4u) | ((b & 0xf0f0f0f0u) >> 4u);
  b = ((b & 0x00ff00ffu) << 8u) | ((b & 0xff00ff00u) >> 8u);
  return f32(b) * 2.3283064365386963e-10;
}

fn hammersley(i: u32, n: u32) -> vec2<f32> {
  return vec2<f32>(f32(i) / f32(n), radicalInverse(i));
}

fn ggxImportanceSample(xi: vec2<f32>, n: vec3<f32>, roughness: f32) -> vec3<f32> {
  let a = roughness * roughness;
  let phi = 2.0 * PI * xi.x;
  let cosT = sqrt((1.0 - xi.y) / (1.0 + (a * a - 1.0) * xi.y));
  let sinT = sqrt(max(0.0, 1.0 - cosT * cosT));
  return normalize(vec3<f32>(cos(phi) * sinT, cosT, sin(phi) * sinT));
}

fn schlickG1(ndv: f32, k: f32) -> f32 {
  return ndv / (ndv * (1.0 - k) + k);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec2<u32>(textureDimensions(dst));
  if (id.x >= dim.x || id.y >= dim.y) { return; }
  let nDotV = clamp((f32(id.x) + 0.5) / f32(dim.x), 0.001, 1.0);
  let roughness = clamp((f32(id.y) + 0.5) / f32(dim.y), 0.001, 1.0);
  let v = vec3<f32>(sqrt(1.0 - nDotV * nDotV), nDotV, 0.0);
  let n = vec3<f32>(0.0, 1.0, 0.0);
  let k = (roughness * roughness) / 2.0;
  var A: f32 = 0.0;
  var B: f32 = 0.0;
  let samples: u32 = 256u;
  for (var i: u32 = 0u; i < samples; i = i + 1u) {
    let xi = hammersley(i, samples);
    let h = ggxImportanceSample(xi, n, roughness);
    let l = normalize(reflect(-v, h));
    let ndl = max(l.y, 0.0);
    let ndh = max(h.y, 0.0);
    let vdh = max(dot(v, h), 0.0);
    if (ndl > 0.0) {
      let G = schlickG1(ndl, k) * schlickG1(nDotV, k);
      let Fc = pow(1.0 - vdh, 5.0);
      let Gv = (G * vdh) / (ndh * nDotV + 0.0001);
      A = A + (1.0 - Fc) * Gv;
      B = B + Fc * Gv;
    }
  }
  textureStore(dst, vec2<i32>(id.xy), vec4<f32>(A / f32(samples), B / f32(samples), 0.0, 1.0));
}
