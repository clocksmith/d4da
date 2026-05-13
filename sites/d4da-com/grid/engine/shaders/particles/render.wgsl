struct FrameUniforms {
  viewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,
  lightDir: vec4<f32>,
  lightColor: vec4<f32>,
  ambient: vec4<f32>,
  fog: vec4<f32>,
  fogParams: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

struct VSIn {
  @location(0) posLife: vec4<f32>,
  @location(1) velSize: vec4<f32>,
  @location(2) color: vec4<f32>,
  @builtin(vertex_index) vid: u32,
};

struct VSOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) color: vec4<f32>,
  @location(1) uv: vec2<f32>,
};

@vertex
fn vs_main(in: VSIn) -> VSOut {
  let i = in.vid;
  var corner = vec2<f32>(0.0);
  switch i {
    case 0u: { corner = vec2<f32>(-1.0, -1.0); }
    case 1u: { corner = vec2<f32>( 1.0, -1.0); }
    case 2u: { corner = vec2<f32>(-1.0,  1.0); }
    case 3u: { corner = vec2<f32>( 1.0, -1.0); }
    case 4u: { corner = vec2<f32>( 1.0,  1.0); }
    default: { corner = vec2<f32>(-1.0,  1.0); }
  }
  let size = in.velSize.w;
  let toCam = normalize(frame.cameraPos.xyz - in.posLife.xyz);
  let right = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), toCam));
  let up = cross(toCam, right);
  let world = in.posLife.xyz + right * corner.x * size + up * corner.y * size;
  var out: VSOut;
  out.clip = frame.viewProj * vec4<f32>(world, 1.0);
  out.color = in.color;
  out.uv = corner;
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let r = length(in.uv);
  let alpha = max(0.0, 1.0 - r);
  return vec4<f32>(in.color.rgb * alpha, in.color.a * alpha);
}
