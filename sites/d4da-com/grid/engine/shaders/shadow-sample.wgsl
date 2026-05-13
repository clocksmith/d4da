// Reusable PCF helpers for the lit pipeline to include once shadow integration lands.

fn pcf3x3(shadowMap: texture_depth_2d, comp: sampler_comparison, projected: vec3<f32>, texelSize: f32) -> f32 {
  if (projected.z >= 1.0 || projected.z <= 0.0) { return 1.0; }
  var sum: f32 = 0.0;
  for (var y = -1; y <= 1; y = y + 1) {
    for (var x = -1; x <= 1; x = x + 1) {
      let offset = vec2<f32>(f32(x), f32(y)) * texelSize;
      sum = sum + textureSampleCompareLevel(shadowMap, comp, projected.xy + offset, projected.z);
    }
  }
  return sum / 9.0;
}

fn projectToShadow(viewProj: mat4x4<f32>, worldPos: vec3<f32>, normalBias: f32, normal: vec3<f32>) -> vec3<f32> {
  let biased = worldPos + normal * normalBias;
  let clip = viewProj * vec4<f32>(biased, 1.0);
  let ndc = clip.xyz / clip.w;
  return vec3<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5, ndc.z);
}
