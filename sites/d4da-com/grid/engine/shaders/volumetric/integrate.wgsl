struct VolParams {
  base: vec4<f32>,
  scatter: vec4<f32>,
  wind: vec4<f32>,
};

@group(0) @binding(0) var<uniform> v: VolParams;
@group(0) @binding(1) var dst: texture_storage_3d<rgba16float, write>;
@group(0) @binding(2) var scattered: texture_3d<f32>;

@compute @workgroup_size(4, 4, 1)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec3<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y) { return; }
  var transmittance: f32 = 1.0;
  var color: vec3<f32> = vec3<f32>(0.0);
  let depth = i32(dim.z);
  for (var z = 0; z < depth; z = z + 1) {
    let s = textureLoad(scattered, vec3<i32>(i32(id.x), i32(id.y), z), 0);
    let stepLen = 1.0 / f32(depth);
    let extinction = exp(-s.a * stepLen);
    color = color + transmittance * s.rgb * (1.0 - extinction);
    transmittance = transmittance * extinction;
    textureStore(dst, vec3<i32>(i32(id.x), i32(id.y), z), vec4<f32>(color, transmittance));
  }
}
