struct ShadowFrame {
  viewProj: mat4x4<f32>,
  bias: vec4<f32>,
};

struct ShadowDraw {
  model: mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> shadow: ShadowFrame;
@group(1) @binding(0) var<uniform> draw: ShadowDraw;

struct VSIn { @location(0) position: vec3<f32> };

struct VSInstIn {
  @location(0) position: vec3<f32>,
  @location(1) modelRow0: vec4<f32>,
  @location(2) modelRow1: vec4<f32>,
  @location(3) modelRow2: vec4<f32>,
  @location(4) modelRow3: vec4<f32>,
};

@vertex
fn vs_main(in: VSIn) -> @builtin(position) vec4<f32> {
  return shadow.viewProj * draw.model * vec4<f32>(in.position, 1.0);
}

@vertex
fn vs_instanced(in: VSInstIn) -> @builtin(position) vec4<f32> {
  let model = mat4x4<f32>(in.modelRow0, in.modelRow1, in.modelRow2, in.modelRow3);
  return shadow.viewProj * model * vec4<f32>(in.position, 1.0);
}
