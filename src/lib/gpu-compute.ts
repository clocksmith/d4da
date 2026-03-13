/**
 * GPU Compute Infrastructure
 *
 * Doe-inspired API for WebGPU compute dispatch.
 * Provides typed-array-in/typed-array-out workflows with automatic
 * buffer lifecycle, binding inference, and CPU fallback.
 *
 * Design borrowed from @simulatte/webgpu (Fawn/Doe) —
 * string-based usage tokens, inferred bind groups, one-shot routines.
 *
 * @see gpu-animation.ts for the original D4DA compute pattern this extends.
 */

// =============================================================================
// Types
// =============================================================================

export type DoeUsage = 'uniform' | 'storageRead' | 'storageReadWrite' | 'readback';

export interface DoeBufferOptions {
  usage: DoeUsage;
  label?: string;
}

export interface DoeKernel {
  dispatch(options: { workgroups: number | [number] | [number, number] | [number, number, number] }): Promise<void>;
  destroy(): void;
}

export interface DoeComputeOnceOptions<T extends Float32Array | Uint32Array> {
  code: string;
  entryPoint?: string;
  inputs: (ArrayBufferView | { data: ArrayBufferView; usage?: DoeUsage })[];
  output: { type: { new (n: number): T; BYTES_PER_ELEMENT: number }; size: number };
  workgroups: number | [number] | [number, number] | [number, number, number];
}

// =============================================================================
// Usage → GPUBufferUsageFlags
// =============================================================================

function usageFlags(usage: DoeUsage): GPUBufferUsageFlags {
  switch (usage) {
    case 'uniform':
      return GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    case 'storageRead':
      return GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    case 'storageReadWrite':
      return GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    case 'readback':
      return GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST;
  }
}

function bindingAccess(usage: DoeUsage): GPUBufferBindingType {
  switch (usage) {
    case 'uniform': return 'uniform';
    case 'storageRead': return 'read-only-storage';
    case 'storageReadWrite': return 'storage';
    case 'readback': return 'read-only-storage';
  }
}

// =============================================================================
// Device Singleton
// =============================================================================

let cachedDevice: GPUDevice | null = null;
let devicePromise: Promise<GPUDevice | null> | null = null;

/**
 * Get or create a shared GPUDevice. Returns null if WebGPU unavailable.
 */
export async function getGPUDevice(): Promise<GPUDevice | null> {
  if (cachedDevice) return cachedDevice;
  if (devicePromise) return devicePromise;

  devicePromise = (async () => {
    if (typeof navigator === 'undefined' || !navigator.gpu) return null;
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return null;
      cachedDevice = await adapter.requestDevice();
      cachedDevice.lost.then(() => { cachedDevice = null; devicePromise = null; });
      return cachedDevice;
    } catch {
      return null;
    }
  })();

  return devicePromise;
}

/**
 * Check if WebGPU compute is available (synchronous hint).
 */
export function hasWebGPUCompute(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

// =============================================================================
// Buffer Helpers (Doe-style)
// =============================================================================

function createBuffer(device: GPUDevice, data: ArrayBufferView, usage: DoeUsage): GPUBuffer {
  // Align to 4 bytes (WebGPU requirement)
  const byteLength = Math.max(4, Math.ceil(data.byteLength / 4) * 4);
  const buffer = device.createBuffer({
    size: byteLength,
    usage: usageFlags(usage),
  });
  device.queue.writeBuffer(buffer, 0, data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
  return buffer;
}

function createOutputBuffer(device: GPUDevice, size: number): { output: GPUBuffer; staging: GPUBuffer } {
  const alignedSize = Math.max(4, Math.ceil(size / 4) * 4);
  return {
    output: device.createBuffer({
      size: alignedSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    }),
    staging: device.createBuffer({
      size: alignedSize,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    }),
  };
}

// =============================================================================
// Workgroup Normalization
// =============================================================================

function normalizeWorkgroups(wg: number | [number] | [number, number] | [number, number, number]): [number, number, number] {
  if (typeof wg === 'number') return [wg, 1, 1];
  if (wg.length === 1) return [wg[0], 1, 1];
  if (wg.length === 2) return [wg[0], wg[1], 1];
  return wg;
}

// =============================================================================
// One-Shot Compute (Doe Routines style)
// =============================================================================

/**
 * Run a compute shader with typed arrays in, typed array out.
 * Buffers are created and destroyed automatically.
 *
 * Usage:
 * ```ts
 * const result = await computeOnce({
 *   code: MY_WGSL_SHADER,
 *   inputs: [dataA, dataB, { data: params, usage: 'uniform' }],
 *   output: { type: Float32Array, size: 4 * numResults },
 *   workgroups: [Math.ceil(numResults / 256)],
 * });
 * ```
 */
export async function computeOnce<T extends Float32Array | Uint32Array>(
  options: DoeComputeOnceOptions<T>,
): Promise<T | null> {
  const device = await getGPUDevice();
  if (!device) return null;

  const { code, entryPoint = 'main', inputs, output, workgroups } = options;
  const buffers: GPUBuffer[] = [];

  try {
    // Create shader + pipeline
    const module = device.createShaderModule({ code });
    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint },
    });

    // Create input buffers (binding 0..N-1)
    const entries: GPUBindGroupEntry[] = [];
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i]!;
      const isWrapped = input && typeof input === 'object' && 'data' in input && 'usage' in input;
      const data = isWrapped ? (input as { data: ArrayBufferView }).data : (input as ArrayBufferView);
      const usage: DoeUsage = isWrapped ? ((input as { usage?: DoeUsage }).usage ?? 'storageRead') : 'storageRead';

      const buf = createBuffer(device, data, usage);
      buffers.push(buf);
      entries.push({ binding: i, resource: { buffer: buf } });
    }

    // Create output buffer (binding N)
    const { output: outBuf, staging } = createOutputBuffer(device, output.size);
    buffers.push(outBuf, staging);
    entries.push({ binding: inputs.length, resource: { buffer: outBuf } });

    // Bind group
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries,
    });

    // Dispatch
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    const [x, y, z] = normalizeWorkgroups(workgroups);
    pass.dispatchWorkgroups(x, y, z);
    pass.end();

    // Readback
    encoder.copyBufferToBuffer(outBuf, 0, staging, 0, output.size);
    device.queue.submit([encoder.finish()]);

    await staging.mapAsync(GPUMapMode.READ);
    const mappedBuf = staging.getMappedRange();
    // Copy bytes out before unmapping
    const resultData = new output.type(output.size / output.type.BYTES_PER_ELEMENT);
    new Uint8Array(resultData.buffer).set(new Uint8Array(mappedBuf).subarray(0, resultData.byteLength));
    staging.unmap();

    return resultData;
  } finally {
    for (const buf of buffers) buf.destroy();
  }
}
