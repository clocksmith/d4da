// Interference probe: a small WebGPU compute workload timed end to end. The audit runs
// it in three conditions (bare page, explorer page with the WebGL2 layer drawing,
// explorer page with rendering suspended) and reports the distributions side by side.
// It measures a proxy workload, not Doppler itself, and the receipt says so.
const WGSL = `
@group(0) @binding(0) var<storage, read_write> data: array<f32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= arrayLength(&data)) { return; }
  var v = data[i];
  for (var k = 0u; k < 512u; k = k + 1u) { v = v * 1.0000001 + 0.5; v = v - 0.5; }
  data[i] = v;
}`;

export async function runProbe({ elements = 1 << 20, iterations = 40, warmup = 5 } = {}) {
  if (!navigator.gpu) return { supported: false, reason: 'navigator.gpu unavailable' };
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { supported: false, reason: 'no adapter' };
  const device = await adapter.requestDevice();
  const info = adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description } : null;
  const buffer = device.createBuffer({ size: elements * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buffer, 0, new Float32Array(elements).fill(1));
  const module = device.createShaderModule({ code: WGSL });
  const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
  const bindGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }] });
  const samples = [];
  for (let i = 0; i < warmup + iterations; i++) {
    const start = performance.now();
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(elements / 256));
    pass.end();
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    const ms = performance.now() - start;
    if (i >= warmup) samples.push(ms);
  }
  buffer.destroy();
  device.destroy?.();
  const sorted = [...samples].sort((a, b) => a - b);
  const q = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return { supported: true, adapter: info, elements, iterations, samples, median: q(0.5), p25: q(0.25), p75: q(0.75), p95: q(0.95), min: sorted[0], max: sorted[sorted.length - 1] };
}

if (typeof window !== 'undefined') window.benchProbe = { runProbe };
