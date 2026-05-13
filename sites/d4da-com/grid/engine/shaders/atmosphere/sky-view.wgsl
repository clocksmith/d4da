struct AtmoParams {
  sunDirection: vec4<f32>,
  groundAlbedo: vec4<f32>,
  scales: vec4<f32>,
};

@group(0) @binding(0) var<uniform> atmo: AtmoParams;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;

const PI: f32 = 3.14159265;

fn skyDirFromUV(uv: vec2<f32>) -> vec3<f32> {
  let azimuth = (uv.x - 0.5) * 2.0 * PI;
  let elevation = (1.0 - uv.y) * (PI * 0.5);
  let cosE = cos(elevation);
  return vec3<f32>(sin(azimuth) * cosE, sin(elevation), cos(azimuth) * cosE);
}

fn rayleighPhase(cosT: f32) -> f32 {
  return 0.75 * (1.0 + cosT * cosT) / (4.0 * PI);
}

fn miePhase(cosT: f32, g: f32) -> f32 {
  let g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * cosT, 1.5));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec2<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y) { return; }
  let uv = (vec2<f32>(id.xy) + 0.5) / dim;
  let viewDir = skyDirFromUV(uv);
  let sunDir = normalize(atmo.sunDirection.xyz);
  let cosTheta = clamp(dot(viewDir, sunDir), -1.0, 1.0);
  let zenith = max(0.0, viewDir.y);

  let rayleigh = vec3<f32>(0.18, 0.34, 0.7) * rayleighPhase(cosTheta);
  let mie = vec3<f32>(0.95, 0.86, 0.62) * miePhase(cosTheta, 0.78);
  let horizonGlow = pow(1.0 - zenith, 4.0) * vec3<f32>(0.95, 0.5, 0.3);
  let nightGlow = pow(max(0.0, -sunDir.y), 1.5) * vec3<f32>(0.04, 0.05, 0.12);

  let sunStrength = atmo.sunDirection.w;
  let scattered = (rayleigh + mie) * sunStrength * max(0.0, sunDir.y);
  let color = scattered + horizonGlow * max(0.0, sunDir.y) + nightGlow;
  textureStore(dst, vec2<i32>(id.xy), vec4<f32>(color, 1.0));
}
