struct VolParams {
  base: vec4<f32>,
  scatter: vec4<f32>,
  wind: vec4<f32>,
};

@group(0) @binding(0) var<uniform> v: VolParams;
@group(0) @binding(1) var dst: texture_storage_3d<rgba16float, write>;
@group(0) @binding(2) var src: texture_3d<f32>;

fn hash(p: vec3<f32>) -> f32 {
  return fract(sin(dot(p, vec3<f32>(13.7, 79.3, 41.1))) * 43758.5453);
}

fn worley(p: vec3<f32>) -> f32 {
  let pi = floor(p);
  let pf = fract(p);
  var d: f32 = 1.0;
  for (var x = -1; x <= 1; x = x + 1) {
    for (var y = -1; y <= 1; y = y + 1) {
      for (var z = -1; z <= 1; z = z + 1) {
        let cell = pi + vec3<f32>(f32(x), f32(y), f32(z));
        let r = vec3<f32>(hash(cell), hash(cell + 1.7), hash(cell + 4.3));
        let diff = vec3<f32>(f32(x), f32(y), f32(z)) + r - pf;
        d = min(d, length(diff));
      }
    }
  }
  return d;
}

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec3<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y || f32(id.z) >= dim.z) { return; }
  let uvw = (vec3<f32>(id) + 0.5) / dim;
  let world = uvw * vec3<f32>(60.0, 30.0, 60.0) + v.wind.xyz * v.base.z;
  let n = worley(world * 0.18);
  let density = v.base.x * mix(0.4, 1.6, smoothstep(0.0, 1.0, 1.0 - n));
  let heightFalloff = exp(-uvw.y * 2.5);
  textureStore(dst, vec3<i32>(id), vec4<f32>(density * heightFalloff));
}
