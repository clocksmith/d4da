struct AtmoParams {
  sunDirection: vec4<f32>,
  groundAlbedo: vec4<f32>,
  scales: vec4<f32>,
};

@group(0) @binding(0) var<uniform> atmo: AtmoParams;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec2<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y) { return; }
  let uv = (vec2<f32>(id.xy) + 0.5) / dim;
  let cosSunZenith = mix(-1.0, 1.0, uv.x);
  let altitude = mix(0.0, atmo.scales.y - atmo.scales.x, uv.y);
  let sun = max(0.0, cosSunZenith);
  let factor = pow(sun, 0.5);
  let ambient = vec3<f32>(0.5, 0.6, 0.85) * factor + vec3<f32>(0.06, 0.07, 0.1) * (1.0 - factor);
  textureStore(dst, vec2<i32>(id.xy), vec4<f32>(ambient * atmo.groundAlbedo.rgb, 1.0));
}
