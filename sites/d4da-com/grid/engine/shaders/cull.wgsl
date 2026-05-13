struct Frustum { planes: array<vec4<f32>, 6> };
struct Instance { center: vec4<f32>, modelRow0: vec4<f32>, modelRow1: vec4<f32>, modelRow2: vec4<f32>, modelRow3: vec4<f32> };
struct DrawArgs { vertexCount: u32, instanceCount: u32, firstVertex: u32, firstInstance: u32 };

@group(0) @binding(0) var<uniform> frustum: Frustum;
@group(0) @binding(1) var<storage, read> instances: array<Instance>;
@group(0) @binding(2) var<storage, read_write> visibleInstances: array<Instance>;
@group(0) @binding(3) var<storage, read_write> drawArgs: array<DrawArgs>;

fn sphereInFrustum(center: vec3<f32>, radius: f32) -> bool {
  for (var i = 0u; i < 6u; i = i + 1u) {
    let plane = frustum.planes[i];
    if (dot(plane.xyz, center) + plane.w < -radius) { return false; }
  }
  return true;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= arrayLength(&instances)) { return; }
  let inst = instances[i];
  if (sphereInFrustum(inst.center.xyz, inst.center.w)) {
    let writeIndex = atomicAdd(&drawArgs[0].instanceCount, 1u);
    visibleInstances[writeIndex] = inst;
  }
}
