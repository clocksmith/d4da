struct TaaUniforms {
  blend: f32,
  reset: f32,
  sharpen: f32,
  _pad1: f32,
};

@group(0) @binding(0) var currentColor: texture_2d<f32>;
@group(0) @binding(1) var historyColor: texture_2d<f32>;
@group(0) @binding(2) var velocityTex: texture_2d<f32>;
@group(0) @binding(3) var sceneSampler: sampler;
@group(0) @binding(4) var<uniform> taa: TaaUniforms;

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

fn sampleCurrent(uv: vec2<f32>, offset: vec2<i32>) -> vec3<f32> {
  let dim = vec2<i32>(textureDimensions(currentColor));
  let p = clamp(vec2<i32>(uv * vec2<f32>(dim)) + offset, vec2<i32>(0), dim - vec2<i32>(1));
  return textureLoad(currentColor, p, 0).rgb;
}

fn neighborhoodAverage(uv: vec2<f32>) -> vec3<f32> {
  var sum = vec3<f32>(0.0);
  sum = sum + sampleCurrent(uv, vec2<i32>( 0,  0)) * 4.0;
  sum = sum + sampleCurrent(uv, vec2<i32>( 1,  0));
  sum = sum + sampleCurrent(uv, vec2<i32>(-1,  0));
  sum = sum + sampleCurrent(uv, vec2<i32>( 0,  1));
  sum = sum + sampleCurrent(uv, vec2<i32>( 0, -1));
  return sum * 0.125;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let velocity = textureSampleLevel(velocityTex, sceneSampler, in.uv, 0.0).rg;
  let historyUv = clamp(in.uv - velocity, vec2<f32>(0.0), vec2<f32>(1.0));
  let current = textureSampleLevel(currentColor, sceneSampler, in.uv, 0.0).rgb;
  let history = textureSampleLevel(historyColor, sceneSampler, historyUv, 0.0).rgb;

  var lo = current;
  var hi = current;
  for (var y: i32 = -1; y <= 1; y = y + 1) {
    for (var x: i32 = -1; x <= 1; x = x + 1) {
      let c = sampleCurrent(in.uv, vec2<i32>(x, y));
      lo = min(lo, c);
      hi = max(hi, c);
    }
  }

  let clippedHistory = clamp(history, lo, hi);
  let blend = select(clamp(taa.blend, 0.0, 0.98), 0.0, taa.reset > 0.5);
  let resolved = mix(current, clippedHistory, blend);
  let sharpened = max(resolved + (current - neighborhoodAverage(in.uv)) * clamp(taa.sharpen, 0.0, 0.5), vec3<f32>(0.0));
  return vec4<f32>(sharpened, 1.0);
}
