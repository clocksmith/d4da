struct CloudParams {
  scalar: vec4<f32>,
  wind: vec4<f32>,
  sunDirection: vec4<f32>,
};

@group(0) @binding(0) var<uniform> p: CloudParams;
@group(0) @binding(1) var noiseSampler: sampler;

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> @builtin(position) vec4<f32> {
  let x = f32((vid << 1u) & 2u);
  let y = f32(vid & 2u);
  return vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
}

fn hash3(p: vec3<f32>) -> f32 {
  return fract(sin(dot(p, vec3<f32>(13.7, 79.3, 41.1))) * 43758.5453);
}

fn valueNoise3(p: vec3<f32>) -> f32 {
  let pi = floor(p);
  let pf = fract(p);
  let s = pf * pf * (3.0 - 2.0 * pf);
  let n000 = hash3(pi);
  let n100 = hash3(pi + vec3<f32>(1, 0, 0));
  let n010 = hash3(pi + vec3<f32>(0, 1, 0));
  let n110 = hash3(pi + vec3<f32>(1, 1, 0));
  let n001 = hash3(pi + vec3<f32>(0, 0, 1));
  let n101 = hash3(pi + vec3<f32>(1, 0, 1));
  let n011 = hash3(pi + vec3<f32>(0, 1, 1));
  let n111 = hash3(pi + vec3<f32>(1, 1, 1));
  let nx00 = mix(n000, n100, s.x);
  let nx10 = mix(n010, n110, s.x);
  let nx01 = mix(n001, n101, s.x);
  let nx11 = mix(n011, n111, s.x);
  let nxy0 = mix(nx00, nx10, s.y);
  let nxy1 = mix(nx01, nx11, s.y);
  return mix(nxy0, nxy1, s.z);
}

fn fbm(p: vec3<f32>) -> f32 {
  var sum: f32 = 0.0;
  var amp: f32 = 0.5;
  var pos = p;
  for (var i = 0; i < 5; i = i + 1) {
    sum = sum + valueNoise3(pos) * amp;
    pos = pos * 2.0;
    amp = amp * 0.5;
  }
  return sum;
}

fn cloudDensity(pos: vec3<f32>) -> f32 {
  let q = pos + p.wind.xyz * p.scalar.z * 0.1;
  let base = fbm(q * 0.4);
  let detail = fbm(q * 1.6 + vec3<f32>(31.0, 0.0, 17.0)) * 0.5;
  let coverage = clamp(p.scalar.x, 0.0, 1.0);
  let n = clamp(base + detail - 0.55 + coverage * 0.45, 0.0, 1.0);
  return pow(n, 1.6) * p.scalar.y;
}

@fragment
fn fs_main(@builtin(position) coord: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = coord.xy / vec2<f32>(textureDimensions(noiseSampler) + vec2<u32>(1u));
  let dir = normalize(vec3<f32>(uv.x * 2.0 - 1.0, max(0.05, 0.6 - uv.y), 1.0));
  var transmittance: f32 = 1.0;
  var color: vec3<f32> = vec3<f32>(0.0);
  let sun = normalize(p.sunDirection.xyz);
  let steps: i32 = 12;
  for (var i = 0; i < steps; i = i + 1) {
    let t = (f32(i) + 0.5) / f32(steps);
    let pos = dir * (t * 80.0 + 20.0) + vec3<f32>(0.0, 12.0, 0.0);
    let d = cloudDensity(pos);
    if (d <= 0.001) { continue; }
    let lit = max(0.4, dot(normalize(pos + sun * 6.0) - normalize(pos), sun));
    let inscatter = vec3<f32>(0.95, 0.92, 0.88) * lit * d;
    let extinction = exp(-d * 0.5);
    color = color + transmittance * inscatter * (1.0 - extinction);
    transmittance = transmittance * extinction;
    if (transmittance < 0.02) { break; }
  }
  return vec4<f32>(color, 1.0 - transmittance);
}
