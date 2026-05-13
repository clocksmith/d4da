struct PickFrame {
  viewProj: mat4x4<f32>,
  control: vec4<f32>,
};

@group(0) @binding(0) var<uniform> p: PickFrame;

struct VSIn { @location(0) position: vec3<f32> };
struct VSInstIn {
  @location(0) position: vec3<f32>,
  @location(1) modelRow0: vec4<f32>,
  @location(2) modelRow1: vec4<f32>,
  @location(3) modelRow2: vec4<f32>,
  @location(4) modelRow3: vec4<f32>,
};

struct VSOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) @interpolate(flat) id: u32,
};

@vertex
fn vs_main(in: VSIn) -> VSOut {
  var out: VSOut;
  out.clip = p.viewProj * vec4<f32>(in.position, 1.0);
  out.id = u32(p.control.x);
  return out;
}

@vertex
fn vs_instanced(in: VSInstIn, @builtin(instance_index) ii: u32) -> VSOut {
  let model = mat4x4<f32>(in.modelRow0, in.modelRow1, in.modelRow2, in.modelRow3);
  var out: VSOut;
  out.clip = p.viewProj * model * vec4<f32>(in.position, 1.0);
  out.id = u32(p.control.x) + ii;
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) u32 { return in.id; }

@fragment
fn fs_main_instanced(in: VSOut) -> @location(0) u32 { return in.id; }
