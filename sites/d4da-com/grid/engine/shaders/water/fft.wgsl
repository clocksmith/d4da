struct WaterParams { control: vec4<f32>, wind: vec4<f32> };

@group(0) @binding(0) var<uniform> p: WaterParams;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var src: texture_2d<f32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec2<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y) { return; }
  var sum: vec3<f32> = vec3<f32>(0.0);
  let res = i32(p.control.x);
  let center = vec2<i32>(res / 2);
  for (var k = -2; k <= 2; k = k + 1) {
    for (var l = -2; l <= 2; l = l + 1) {
      let coord = vec2<i32>(id.xy) + vec2<i32>(k, l);
      let s = textureLoad(src, clamp(coord, vec2<i32>(0), vec2<i32>(res - 1)), 0).rg;
      sum = sum + vec3<f32>(s.x, s.y, length(s));
    }
  }
  textureStore(dst, vec2<i32>(id.xy), vec4<f32>(sum * 0.04, 1.0));
}
