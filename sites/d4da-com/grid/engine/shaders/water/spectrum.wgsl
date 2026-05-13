struct WaterParams {
  control: vec4<f32>,
  wind: vec4<f32>,
};

@group(0) @binding(0) var<uniform> p: WaterParams;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var src: texture_2d<f32>;

const PI: f32 = 3.14159265;

fn hash22(v: vec2<f32>) -> vec2<f32> {
  let a = fract(sin(dot(v, vec2<f32>(127.1, 311.7))) * 43758.5453);
  let b = fract(sin(dot(v + 1.7, vec2<f32>(269.5, 183.3))) * 43758.5453);
  return vec2<f32>(a, b);
}

fn phillips(k: vec2<f32>, windDir: vec2<f32>, windSpeed: f32) -> f32 {
  let kLen = length(k);
  if (kLen < 1e-3) { return 0.0; }
  let kHat = k / kLen;
  let g = 9.81;
  let L = windSpeed * windSpeed / g;
  let dot1 = dot(kHat, windDir);
  let amplitude = 0.0008;
  return amplitude * exp(-1.0 / (kLen * L) / (kLen * L)) / pow(kLen, 4.0) * pow(dot1, 4.0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dim = vec2<f32>(textureDimensions(dst));
  if (f32(id.x) >= dim.x || f32(id.y) >= dim.y) { return; }
  let res = p.control.x;
  let length = p.control.y;
  let windSpeed = p.control.z;
  let time = p.control.w;
  let n = vec2<f32>(f32(id.x), f32(id.y)) - dim * 0.5;
  let k = 2.0 * PI * n / length;
  let windDir = normalize(p.wind.xy + vec2<f32>(1e-3, 0.0));
  let amp = sqrt(phillips(k, windDir, windSpeed));
  let r = hash22(vec2<f32>(id.xy) + time * 0.07);
  let phase = 2.0 * PI * r.x;
  let value = amp * vec2<f32>(cos(phase), sin(phase));
  textureStore(dst, vec2<i32>(id.xy), vec4<f32>(value, 0.0, 1.0));
}
