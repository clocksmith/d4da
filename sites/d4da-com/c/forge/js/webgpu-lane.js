// Live LM-head GEMV for one chunk of the splice receipt.
//
// Inputs: activation (f16 × N) and weight (f16 × N) bytes from the chunk's
// .npy files. Output: f32 dot product, summed against the recorded
// `outputValue`. The CPU fallback does the same math without WebGPU so
// the page works in browsers without a WebGPU adapter.

import { f16ToF32 } from './npy.js';

const WGSL_CHUNK_DOT_F16_F32 = `
enable f16;

struct Header {
  count: u32,
};

@group(0) @binding(0) var<storage, read>       activations: array<f16>;
@group(0) @binding(1) var<storage, read>       weights: array<f16>;
@group(0) @binding(2) var<storage, read_write> partial: array<f32>;
@group(0) @binding(3) var<uniform>             header: Header;

const WG_SIZE: u32 = 64u;
var<workgroup> scratch: array<f32, WG_SIZE>;

@compute @workgroup_size(64)
fn chunk_dot(
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(workgroup_id) gid: vec3<u32>,
) {
  let lane: u32 = lid.x;
  let count: u32 = header.count;

  var acc: f32 = 0.0;
  var i: u32 = lane;
  loop {
    if (i >= count) { break; }
    let a: f32 = f32(activations[i]);
    let w: f32 = f32(weights[i]);
    acc = acc + (a * w);
    i = i + WG_SIZE;
  }
  scratch[lane] = acc;
  workgroupBarrier();

  // Tree reduction in shared memory.
  var step: u32 = WG_SIZE / 2u;
  loop {
    if (step == 0u) { break; }
    if (lane < step) {
      scratch[lane] = scratch[lane] + scratch[lane + step];
    }
    workgroupBarrier();
    step = step / 2u;
  }

  if (lane == 0u) {
    partial[0] = scratch[0];
  }
}
`;

let DEVICE = null;
let DEVICE_PROBED = false;
let PIPELINE = null;
let HAS_F16 = false;

export async function probeBackend() {
  if (DEVICE_PROBED) return DEVICE;
  DEVICE_PROBED = true;
  if (!('gpu' in navigator)) return null;
  let adapter;
  try {
    adapter = await navigator.gpu.requestAdapter();
  } catch (err) {
    return null;
  }
  if (!adapter) return null;
  const wantF16 = adapter.features.has('shader-f16');
  try {
    DEVICE = await adapter.requestDevice({
      requiredFeatures: wantF16 ? ['shader-f16'] : [],
    });
    HAS_F16 = wantF16;
  } catch (err) {
    DEVICE = null;
    HAS_F16 = false;
  }
  return DEVICE;
}

export function backendInfo() {
  if (DEVICE && HAS_F16) return { kind: 'webgpu', label: 'WebGPU (shader-f16)' };
  if (DEVICE) return { kind: 'webgpu-no-f16', label: 'WebGPU adapter present, shader-f16 unavailable' };
  return { kind: 'cpu', label: 'CPU fallback (typed-array f16→f32)' };
}

function ensurePipeline() {
  if (PIPELINE || !DEVICE) return PIPELINE;
  const module = DEVICE.createShaderModule({ code: WGSL_CHUNK_DOT_F16_F32 });
  PIPELINE = DEVICE.createComputePipeline({
    layout: 'auto',
    compute: { module, entryPoint: 'chunk_dot' },
  });
  return PIPELINE;
}

// Run one chunk's dot product on whatever backend is available.
export async function chunkDot({ activationView, weightView, count }) {
  if (DEVICE && HAS_F16) {
    try {
      return await chunkDotWebGPU({ activationView, weightView, count });
    } catch (err) {
      // Fall back if the device drops mid-run; report the failure shape so
      // the lane label can update.
      return { value: chunkDotCPU({ activationView, weightView, count }), backend: 'cpu-after-webgpu-fail' };
    }
  }
  return { value: chunkDotCPU({ activationView, weightView, count }), backend: 'cpu' };
}

async function chunkDotWebGPU({ activationView, weightView, count }) {
  ensurePipeline();
  const dev = DEVICE;
  const byteLen = count * 2;
  // Storage buffers must be 4-byte aligned; pad if odd count.
  const paddedBytes = (byteLen + 3) & ~3;

  const actBuf = dev.createBuffer({
    size: paddedBytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const wBuf = dev.createBuffer({
    size: paddedBytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const partialBuf = dev.createBuffer({
    size: 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  const headerBuf = dev.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const readBuf = dev.createBuffer({
    size: 4,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });

  // The .npy bytes are little-endian f16, which is exactly what WGSL
  // f16 storage expects. Write them straight through.
  const actStaging = new Uint8Array(paddedBytes);
  actStaging.set(new Uint8Array(activationView.buffer, activationView.byteOffset, byteLen));
  const wStaging = new Uint8Array(paddedBytes);
  wStaging.set(new Uint8Array(weightView.buffer, weightView.byteOffset, byteLen));

  dev.queue.writeBuffer(actBuf, 0, actStaging);
  dev.queue.writeBuffer(wBuf, 0, wStaging);
  const headerData = new Uint32Array([count, 0, 0, 0]);
  dev.queue.writeBuffer(headerBuf, 0, headerData);

  const bg = dev.createBindGroup({
    layout: PIPELINE.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: actBuf } },
      { binding: 1, resource: { buffer: wBuf } },
      { binding: 2, resource: { buffer: partialBuf } },
      { binding: 3, resource: { buffer: headerBuf } },
    ],
  });

  const enc = dev.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(PIPELINE);
  pass.setBindGroup(0, bg);
  pass.dispatchWorkgroups(1);
  pass.end();
  enc.copyBufferToBuffer(partialBuf, 0, readBuf, 0, 4);
  dev.queue.submit([enc.finish()]);

  await readBuf.mapAsync(GPUMapMode.READ);
  const out = new Float32Array(readBuf.getMappedRange().slice(0));
  readBuf.unmap();

  actBuf.destroy();
  wBuf.destroy();
  partialBuf.destroy();
  headerBuf.destroy();
  readBuf.destroy();

  return { value: out[0], backend: 'webgpu' };
}

function chunkDotCPU({ activationView, weightView, count }) {
  let acc = 0;
  for (let i = 0; i < count; i += 1) {
    const a = f16ToF32(activationView[i]);
    const w = f16ToF32(weightView[i]);
    acc += a * w;
  }
  return acc;
}

export function softcapTanh(x, cap) {
  return cap * Math.tanh(x / cap);
}
