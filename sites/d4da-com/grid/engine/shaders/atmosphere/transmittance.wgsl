struct AtmoParams {
  sunDirection: vec4<f32>,
  groundAlbedo: vec4<f32>,
  scales: vec4<f32>,
};

@group(0) @binding(0) var<uniform> atmo: AtmoParams;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;

const PI: f32 = 3.14159265;
const RAYLEIGH_SCATTER: vec3<f32> = vec3<f32>(5.802e-3, 13.558e-3, 33.1e-3);
const MIE_SCATTER: f32 = 3.996e-3;
const OZONE_ABSORPTION: vec3<f32> = vec3<f32>(0.65e-3, 1.881e-3, 0.085e-3);

fn rayleighDensity(altitude: f32) -> f32 {
  return exp(-altitude / 8.0);
}

fn mieDensity(altitude: f32) -> f32 {
  return exp(-altitude / 1.2);
}

fn raySphereIntersect(ro: vec3<f32>, rd: vec3<f32>, radius: f32) -> f32 {
  let b = dot(ro, rd);
  let c = dot(ro, ro) - radius * radius;
  let d = b * b - c;
  if (d < 0.0) { return -1.0; }
  return -b + sqrt(d);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec2<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y) { return; }
  let uv = (vec2<f32>(id.xy) + 0.5) / dim;
  let planetRadius = atmo.scales.x;
  let atmoRadius = atmo.scales.y;

  let altitude = mix(0.0, atmoRadius - planetRadius, uv.y);
  let cosViewZenith = mix(-1.0, 1.0, uv.x);
  let sinViewZenith = sqrt(max(0.0, 1.0 - cosViewZenith * cosViewZenith));
  let pos = vec3<f32>(0.0, planetRadius + altitude, 0.0);
  let dir = vec3<f32>(sinViewZenith, cosViewZenith, 0.0);
  let dist = raySphereIntersect(pos, dir, atmoRadius);
  if (dist < 0.0) { textureStore(dst, vec2<i32>(id.xy), vec4<f32>(1.0)); return; }

  var transmittance = vec3<f32>(1.0);
  let steps: i32 = 40;
  let stepLen = dist / f32(steps);
  for (var i = 0; i < steps; i = i + 1) {
    let t = (f32(i) + 0.5) * stepLen;
    let p = pos + dir * t;
    let h = max(0.0, length(p) - planetRadius);
    let extinction = RAYLEIGH_SCATTER * rayleighDensity(h)
      + (MIE_SCATTER * 1.11) * mieDensity(h)
      + OZONE_ABSORPTION * smoothstep(0.0, 30.0, h) * smoothstep(40.0, 30.0, h);
    transmittance = transmittance * exp(-extinction * stepLen);
  }
  textureStore(dst, vec2<i32>(id.xy), vec4<f32>(transmittance, 1.0));
}
