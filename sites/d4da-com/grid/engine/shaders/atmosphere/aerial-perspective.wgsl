struct AtmoParams {
  sunDirection: vec4<f32>,
  groundAlbedo: vec4<f32>,
  scales: vec4<f32>,
};

@group(0) @binding(0) var<uniform> atmo: AtmoParams;
@group(0) @binding(1) var dst: texture_storage_3d<rgba16float, write>;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec3<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y || f32(id.z) >= dim.z) { return; }
  let uvw = (vec3<f32>(id) + 0.5) / dim;
  let depth = uvw.z;
  let extinction = exp(-depth * 0.18);
  let inscatter = (1.0 - extinction) * vec3<f32>(0.55, 0.72, 0.92) * max(0.05, atmo.sunDirection.y);
  textureStore(dst, vec3<i32>(id), vec4<f32>(inscatter, extinction));
}
