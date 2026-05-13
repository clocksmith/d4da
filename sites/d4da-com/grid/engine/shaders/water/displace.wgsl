struct WaterParams { control: vec4<f32>, wind: vec4<f32> };

@group(0) @binding(0) var<uniform> p: WaterParams;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var src: texture_2d<f32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec2<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y) { return; }
  let coord = vec2<i32>(id.xy);
  let h = textureLoad(src, coord, 0).b;
  let hx = textureLoad(src, vec2<i32>(min(i32(dim.x) - 1, coord.x + 1), coord.y), 0).b;
  let hz = textureLoad(src, vec2<i32>(coord.x, min(i32(dim.y) - 1, coord.y + 1)), 0).b;
  let dx = hx - h;
  let dz = hz - h;
  var n = normalize(vec3<f32>(-dx, 1.0, -dz));
  textureStore(dst, vec2<i32>(id.xy), vec4<f32>(n, h));
}
