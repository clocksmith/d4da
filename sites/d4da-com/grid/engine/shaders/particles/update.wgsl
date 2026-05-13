struct Particle {
  posLife: vec4<f32>,
  velSize: vec4<f32>,
  color: vec4<f32>,
};

struct Params {
  control: vec4<f32>,
  gravity: vec4<f32>,
  wind: vec4<f32>,
  cameraPos: vec4<f32>,
  emitter: vec4<f32>,
  ranges: vec4<f32>,
  colorStart: vec4<f32>,
  colorEnd: vec4<f32>,
  scaling: vec4<f32>,
};

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;

fn rand(seed: u32) -> f32 {
  var x: u32 = seed;
  x = x ^ (x >> 16u);
  x = x * 0x7feb352du;
  x = x ^ (x >> 15u);
  x = x * 0x846ca68bu;
  x = x ^ (x >> 16u);
  return f32(x & 0x00ffffffu) / 16777216.0;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  let cap = u32(p.scaling.z);
  if (i >= cap) { return; }
  var part = particles[i];

  part.posLife.w = part.posLife.w - p.control.y;
  if (part.posLife.w <= 0.0) {
    let seed = i * 1664525u + u32(p.control.x * 1000.0);
    let r0 = rand(seed);
    let r1 = rand(seed + 7u);
    let r2 = rand(seed + 13u);
    let r3 = rand(seed + 19u);
    let r4 = rand(seed + 23u);
    let r5 = rand(seed + 29u);
    let lifetime = mix(p.ranges.x, p.ranges.y, r0);
    let size = mix(p.ranges.z, p.ranges.w, r1);
    let speed = mix(p.scaling.x, p.scaling.y, r2);
    let theta = r3 * 6.2831853;
    let phi = acos(2.0 * r4 - 1.0);
    var dir = vec3<f32>(sin(phi) * cos(theta), abs(cos(phi)), sin(phi) * sin(theta));
    var spawn = p.emitter.xyz;
    var velocity = dir * speed + p.wind.xyz * 0.4;
    let mode = u32(p.control.w + 0.5);
    if (mode == 2u) {
      dir = normalize(vec3<f32>(cos(theta) * 0.75, 0.75 + r4 * 0.8, sin(theta) * 0.75));
      velocity = dir * speed + p.wind.xyz * 0.18;
      spawn = p.emitter.xyz + vec3<f32>((r0 - 0.5) * 0.5, r5 * 0.35, (r1 - 0.5) * 0.5);
    } else if (mode == 3u) {
      spawn = p.cameraPos.xyz + vec3<f32>((r1 - 0.5) * 44.0, 10.0 + r2 * 10.0, (r3 - 0.5) * 44.0);
      velocity = vec3<f32>((r4 - 0.5) * 0.42, -0.25 - speed * 0.55, (r5 - 0.5) * 0.42) + p.wind.xyz * 0.18;
    } else if (mode == 4u) {
      spawn = p.cameraPos.xyz + vec3<f32>((r1 - 0.5) * 46.0, 14.0 + r2 * 8.0, (r3 - 0.5) * 46.0);
      velocity = vec3<f32>(p.wind.x * 0.35, -speed - 16.0, p.wind.z * 0.35);
    } else if (mode == 5u) {
      let radius = 3.0 + r0 * 12.0;
      spawn = p.emitter.xyz + vec3<f32>(cos(theta) * radius, 0.6 + r4 * 2.6, sin(theta) * radius);
      velocity = vec3<f32>(cos(theta + 1.57) * speed, (r5 - 0.5) * 0.12, sin(theta + 1.57) * speed) + p.wind.xyz * 0.05;
    } else if (mode == 1u) {
      spawn = p.emitter.xyz + vec3<f32>((r0 - 0.5) * 0.9, r5 * 0.4, (r1 - 0.5) * 0.9);
      velocity = vec3<f32>((r3 - 0.5) * 0.25, speed, (r4 - 0.5) * 0.25) + p.wind.xyz * 0.16;
    } else {
      spawn = p.emitter.xyz + vec3<f32>((r0 - 0.5) * 0.7, r5 * 0.3, (r1 - 0.5) * 0.7);
      velocity = vec3<f32>((r3 - 0.5) * 0.35, speed, (r4 - 0.5) * 0.35) + p.wind.xyz * 0.12;
    }
    part.posLife = vec4<f32>(spawn, lifetime);
    part.velSize = vec4<f32>(velocity, size);
    part.color = p.colorStart;
  } else {
    part.velSize.x = part.velSize.x + (p.gravity.x + p.wind.x) * p.control.y;
    part.velSize.y = part.velSize.y + (p.gravity.y + p.wind.y) * p.control.y;
    part.velSize.z = part.velSize.z + (p.gravity.z + p.wind.z) * p.control.y;
    part.posLife.x = part.posLife.x + part.velSize.x * p.control.y;
    part.posLife.y = part.posLife.y + part.velSize.y * p.control.y;
    part.posLife.z = part.posLife.z + part.velSize.z * p.control.y;
    let lifetime = max(p.ranges.y, 0.001);
    let t = clamp(1.0 - part.posLife.w / lifetime, 0.0, 1.0);
    part.color = mix(p.colorStart, p.colorEnd, t);
  }
  particles[i] = part;
}
