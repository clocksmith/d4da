struct VolParams {
  base: vec4<f32>,
  scatter: vec4<f32>,
  wind: vec4<f32>,
};

@group(0) @binding(0) var<uniform> v: VolParams;
@group(0) @binding(1) var dst: texture_storage_3d<rgba16float, write>;
@group(0) @binding(2) var density: texture_3d<f32>;

fn hgPhase(cosT: f32, g: f32) -> f32 {
  let g2 = g * g;
  return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * cosT, 1.5));
}

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec3<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y || f32(id.z) >= dim.z) { return; }
  let densitySample = textureLoad(density, vec3<i32>(id), 0).r;
  let phase = hgPhase(0.6, v.base.y);
  let inscatter = v.scatter.rgb * densitySample * phase;
  textureStore(dst, vec3<i32>(id), vec4<f32>(inscatter, densitySample));
}
