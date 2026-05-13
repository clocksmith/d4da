struct BloomUniforms {
  threshold: f32,
  knee: f32,
  directionX: f32,
  directionY: f32,
};

@group(0) @binding(0) var inputColor: texture_2d<f32>;
@group(0) @binding(1) var inputSampler: sampler;
@group(0) @binding(2) var<uniform> bloom: BloomUniforms;

struct VSOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32) -> VSOut {
  let pos = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 3.0,  1.0)
  );
  var out: VSOut;
  out.clip = vec4<f32>(pos[vertexIndex], 0.0, 1.0);
  out.uv = pos[vertexIndex] * vec2<f32>(0.5, -0.5) + vec2<f32>(0.5, 0.5);
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let c = textureSample(inputColor, inputSampler, in.uv).rgb;
  let luma = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
  let soft = clamp((luma - bloom.threshold + bloom.knee) / max(2.0 * bloom.knee, 0.0001), 0.0, 1.0);
  let contribution = max(luma - bloom.threshold, 0.0) + soft * soft * bloom.knee;
  let scale = contribution / max(luma, 0.0001);
  return vec4<f32>(c * scale, 1.0);
}
