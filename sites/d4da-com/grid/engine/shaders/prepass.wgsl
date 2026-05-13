struct PrepassFrame {
  viewProj: mat4x4<f32>,
  previousViewProj: mat4x4<f32>,
};

struct DrawUniforms {
  model: mat4x4<f32>,
  normalMat: mat4x4<f32>,
  baseColor: vec4<f32>,
  material: vec4<f32>,
  uvParams: vec4<f32>,
  surface: vec4<f32>,
  mapping: vec4<f32>,
};

@group(0) @binding(0) var<uniform> prepass: PrepassFrame;
@group(1) @binding(0) var<uniform> draw: DrawUniforms;

struct VSIn {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) tangent: vec4<f32>,
};

struct VSInstIn {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) tangent: vec4<f32>,
  @location(4) modelRow0: vec4<f32>,
  @location(5) modelRow1: vec4<f32>,
  @location(6) modelRow2: vec4<f32>,
  @location(7) modelRow3: vec4<f32>,
  @location(8) instColor: vec4<f32>,
  @location(9) instMaterial: vec4<f32>,
  @location(10) instUv: vec4<f32>,
  @location(11) instNormal0: vec4<f32>,
  @location(12) instNormal1: vec4<f32>,
  @location(13) instNormal2: vec4<f32>,
  @location(14) instSurface: vec4<f32>,
  @location(15) instMapping: vec4<f32>,
};

struct VSOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) previousClip: vec4<f32>,
  @location(1) worldNormal: vec3<f32>,
};

struct FSOut {
  @location(0) normalRoughness: vec4<f32>,
  @location(1) velocity: vec2<f32>,
};

@vertex
fn vs_main(in: VSIn) -> VSOut {
  let world = draw.model * vec4<f32>(in.position, 1.0);
  let n = normalize((draw.normalMat * vec4<f32>(in.normal, 0.0)).xyz);
  var out: VSOut;
  out.clip = prepass.viewProj * world;
  out.previousClip = prepass.previousViewProj * world;
  out.worldNormal = n;
  return out;
}

@vertex
fn vs_instanced(in: VSInstIn) -> VSOut {
  let model = mat4x4<f32>(in.modelRow0, in.modelRow1, in.modelRow2, in.modelRow3);
  let normalMat = mat4x4<f32>(in.instNormal0, in.instNormal1, in.instNormal2, vec4<f32>(0.0, 0.0, 0.0, 1.0));
  let world = model * vec4<f32>(in.position, 1.0);
  let n = normalize((normalMat * vec4<f32>(in.normal, 0.0)).xyz);
  var out: VSOut;
  out.clip = prepass.viewProj * world;
  out.previousClip = prepass.previousViewProj * world;
  out.worldNormal = n;
  return out;
}

@fragment
fn fs_main(in: VSOut) -> FSOut {
  var out: FSOut;
  let currentNdc = in.clip.xy / max(in.clip.w, 0.0001);
  let previousNdc = in.previousClip.xy / max(in.previousClip.w, 0.0001);
  out.normalRoughness = vec4<f32>(normalize(in.worldNormal) * 0.5 + vec3<f32>(0.5), 1.0);
  out.velocity = (currentNdc - previousNdc) * 0.5;
  return out;
}
