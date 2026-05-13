@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<r32float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dstDim = vec2<u32>(textureDimensions(dst));
  if (id.x >= dstDim.x || id.y >= dstDim.y) { return; }
  let coord = vec2<i32>(id.xy) * 2;
  let a = textureLoad(src, coord, 0).r;
  let b = textureLoad(src, coord + vec2<i32>(1, 0), 0).r;
  let c = textureLoad(src, coord + vec2<i32>(0, 1), 0).r;
  let d = textureLoad(src, coord + vec2<i32>(1, 1), 0).r;
  textureStore(dst, vec2<i32>(id.xy), vec4<f32>(max(max(a, b), max(c, d))));
}
