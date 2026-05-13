struct SkyUniforms {
  invViewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,
  topColor: vec4<f32>,
  bottomColor: vec4<f32>,
  sunDir: vec4<f32>,
  sunColor: vec4<f32>,
};

@group(0) @binding(0) var<uniform> sky: SkyUniforms;
@group(0) @binding(1) var skyView: texture_2d<f32>;
@group(0) @binding(2) var skySampler: sampler;

struct VSOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

const PI: f32 = 3.14159265;

@vertex
fn vs_main(@builtin(vertex_index) i: u32) -> VSOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0),
  );
  var out: VSOut;
  out.clip = vec4<f32>(p[i], 1.0, 1.0);
  out.ndc = p[i];
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let near4 = sky.invViewProj * vec4<f32>(in.ndc, 0.0, 1.0);
  let far4 = sky.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let near3 = near4.xyz / near4.w;
  let far3 = far4.xyz / far4.w;
  let dir = normalize(far3 - near3);
  let t = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
  let horizon = pow(1.0 - abs(dir.y), 3.0);
  let sunAmount = max(dot(dir, normalize(sky.sunDir.xyz)), 0.0);
  let azimuth = atan2(dir.x, dir.z) / (2.0 * PI) + 0.5;
  let elevation = clamp(1.0 - asin(clamp(dir.y, -1.0, 1.0)) / (PI * 0.5), 0.0, 1.0);
  let lutSky = textureSampleLevel(skyView, skySampler, vec2<f32>(azimuth, elevation), 0.0).rgb;
  let rayleigh = sky.topColor.rgb * (0.35 + 0.65 * pow(t, 0.7));
  let mie = sky.bottomColor.rgb * horizon * 0.75;
  let base = mix(sky.bottomColor.rgb, rayleigh, smoothstep(0.0, 1.0, t));
  let sunDisc = smoothstep(0.9992, 1.0, sunAmount) * sky.sunColor.w * 16.0;
  let sunGlow = pow(sunAmount, 96.0) * sky.sunColor.w * 0.8;
  let c = mix(base + mie, lutSky + mie * 0.25, 0.72) + sky.sunColor.rgb * (sunDisc + sunGlow);
  return vec4<f32>(c, 1.0);
}
