@group(0) @binding(0) var src: texture_cube<f32>;
@group(0) @binding(1) var srcSampler: sampler;
@group(0) @binding(2) var dst: texture_storage_2d_array<rgba16float, write>;

const PI: f32 = 3.14159265;

fn dirFromFaceUV(face: u32, uv: vec2<f32>) -> vec3<f32> {
  let s = uv.x * 2.0 - 1.0;
  let t = 1.0 - uv.y * 2.0;
  switch face {
    case 0u: { return normalize(vec3<f32>( 1.0,  t,  -s)); }
    case 1u: { return normalize(vec3<f32>(-1.0,  t,   s)); }
    case 2u: { return normalize(vec3<f32>(  s,  1.0,  t)); }
    case 3u: { return normalize(vec3<f32>(  s, -1.0, -t)); }
    case 4u: { return normalize(vec3<f32>(  s,  t,  1.0)); }
    default: { return normalize(vec3<f32>(-s,  t, -1.0)); }
  }
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec3<u32>(textureDimensions(dst));
  if (id.x >= dim.x || id.y >= dim.y || id.z >= 6u) { return; }
  let uv = (vec2<f32>(id.xy) + 0.5) / vec2<f32>(dim.xy);
  let n = dirFromFaceUV(id.z, uv);
  let roughness = 0.4;
  var prefiltered: vec3<f32> = vec3<f32>(0.0);
  var totalWeight: f32 = 0.0;
  for (var s = 0; s < 32; s = s + 1) {
    let phi = 2.0 * PI * fract(sin(f32(s) * 17.13) * 43758.5453);
    let cosT = pow(1.0 - fract(cos(f32(s) * 7.71) * 43758.5453), 1.0 / (1.0 + roughness * 4.0));
    let sinT = sqrt(max(0.0, 1.0 - cosT * cosT));
    let h = vec3<f32>(sinT * cos(phi), cosT, sinT * sin(phi));
    let l = normalize(reflect(-n, normalize(n + h)));
    let nl = max(dot(n, l), 0.0);
    if (nl > 0.0) {
      prefiltered = prefiltered + textureSampleLevel(src, srcSampler, l, 0.0).rgb * nl;
      totalWeight = totalWeight + nl;
    }
  }
  if (totalWeight > 0.0) { prefiltered = prefiltered / totalWeight; }
  textureStore(dst, vec2<i32>(id.xy), i32(id.z), vec4<f32>(prefiltered, 1.0));
}
