struct ExposureParams {
  width: f32,
  height: f32,
  _pad0: f32,
  _pad1: f32,
};

@group(0) @binding(0) var sceneColor: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> histogram: array<atomic<u32>, 256>;
@group(0) @binding(2) var<uniform> params: ExposureParams;

@compute @workgroup_size(256)
fn clear_histogram(@builtin(local_invocation_id) lid: vec3<u32>) {
  atomicStore(&histogram[lid.x], 0u);
}

@compute @workgroup_size(16, 16)
fn build_histogram(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dim = vec2<u32>(u32(params.width), u32(params.height));
  if (gid.x >= dim.x || gid.y >= dim.y) { return; }
  let color = max(textureLoad(sceneColor, vec2<i32>(gid.xy), 0).rgb, vec3<f32>(0.0));
  let luminance = max(dot(color, vec3<f32>(0.2126, 0.7152, 0.0722)), 0.000001);
  let logLum = clamp((log2(luminance) + 12.0) / 16.0, 0.0, 1.0);
  let bin = min(u32(logLum * 255.0), 255u);
  atomicAdd(&histogram[bin], 1u);
}
