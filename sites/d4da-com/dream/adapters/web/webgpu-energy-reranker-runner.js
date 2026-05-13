import { sha256HexBytes, sha256HexJSON } from "../../core/util/hash.js";

export const RUNNER_ID = "dream.webgpu.energy-reranker.v0";

const GPU_MAP_READ = 0x0001;
const GPU_COPY_SRC = 0x0004;
const GPU_COPY_DST = 0x0008;
const GPU_UNIFORM = 0x0040;
const GPU_STORAGE = 0x0080;

const SHADER_WGSL = /* wgsl */ `
struct Params {
  numCandidates: u32,
  inputDim: u32,
};

@group(0) @binding(0) var<storage, read> weights: array<f32>;
@group(0) @binding(1) var<storage, read> biasBuf: array<f32, 1>;
@group(0) @binding(2) var<storage, read> features: array<f32>;
@group(0) @binding(3) var<storage, read_write> energies: array<f32>;
@group(0) @binding(4) var<uniform> params: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let cid = gid.x;
  if (cid >= params.numCandidates) { return; }
  var sum: f32 = biasBuf[0];
  for (var j: u32 = 0u; j < params.inputDim; j = j + 1u) {
    sum = sum + weights[j] * features[cid * params.inputDim + j];
  }
  energies[cid] = sum;
}
`.trim();

async function fetchJSON(url) {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`webgpu-energy-reranker: fetch failed ${res.status} ${url}`);
  return await res.json();
}

async function fetchBytes(url) {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`webgpu-energy-reranker: fetch failed ${res.status} ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

function readFloat32LE(bytes, offset, count) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, count * 4);
  const out = new Array(count);
  for (let i = 0; i < count; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

function requireWebGPU() {
  const gpu = globalThis?.navigator?.gpu;
  if (!gpu || typeof gpu.requestAdapter !== "function") {
    throw new Error("WebGPU is unavailable: navigator.gpu.requestAdapter is missing");
  }
  return gpu;
}

async function createDevice() {
  const adapter = await requireWebGPU().requestAdapter();
  if (!adapter) throw new Error("WebGPU adapter unavailable");
  const device = await adapter.requestDevice();
  if (!device || typeof device.createBuffer !== "function") {
    throw new Error("WebGPU device unavailable");
  }
  return device;
}

export async function loadWebEnergyRerankerArtifact({ modelBaseUrl } = {}) {
  const base = String(modelBaseUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("loadWebEnergyRerankerArtifact: modelBaseUrl required");
  const manifest = await fetchJSON(`${base}/manifest.json`);
  if (manifest.runnerId !== RUNNER_ID) {
    throw new Error(`runnerId mismatch: manifest=${manifest.runnerId} runner=${RUNNER_ID}`);
  }
  if (manifest.backend !== "webgpu") {
    throw new Error(`backend mismatch: manifest=${manifest.backend} expected=webgpu`);
  }
  const tensorsPath = String(manifest.tensorsBinPath || "tensors.bin");
  const tensorsBytes = await fetchBytes(`${base}/${tensorsPath}`);
  const tensorsSha = sha256HexBytes(tensorsBytes);
  if (manifest.tensorsBinSha256 && manifest.tensorsBinSha256 !== tensorsSha) {
    throw new Error(`tensors.bin sha256 mismatch: declared=${manifest.tensorsBinSha256} actual=${tensorsSha}`);
  }
  if (manifest.tensorsBinSizeBytes && manifest.tensorsBinSizeBytes !== tensorsBytes.byteLength) {
    throw new Error(`tensors.bin size mismatch: declared=${manifest.tensorsBinSizeBytes} actual=${tensorsBytes.byteLength}`);
  }
  const offsets = manifest.tensorOffsets || {};
  const shapes = manifest.tensorShapes || {};
  function readTensor(name) {
    const off = offsets[name];
    const shape = shapes[name];
    if (!off) throw new Error(`tensor offset missing for ${name}`);
    if (!Array.isArray(shape)) throw new Error(`tensor shape missing for ${name}`);
    const total = shape.reduce((a, b) => a * b, 1);
    if (off.lengthBytes !== total * 4) {
      throw new Error(`tensor ${name} length mismatch: declared=${off.lengthBytes} expected=${total * 4}`);
    }
    const slice = tensorsBytes.subarray(off.offset, off.offset + off.lengthBytes);
    const declaredHash = manifest.weightHashes?.[name];
    if (declaredHash && declaredHash !== sha256HexBytes(slice)) throw new Error(`tensor ${name} sha256 mismatch`);
    return readFloat32LE(tensorsBytes, off.offset, total);
  }
  const weights = readTensor("linear.weights");
  const bias = readTensor("linear.bias");
  const inputDim = Array.isArray(shapes["linear.weights"]) ? Number(shapes["linear.weights"][0]) : weights.length;
  if (!Number.isInteger(inputDim) || inputDim <= 0 || weights.length !== inputDim) {
    throw new Error("webgpu-energy-reranker: invalid linear.weights shape");
  }
  return {
    manifest,
    tensors: { weights, bias },
    inputDim,
    artifactHash: manifest.artifactHash,
    shaderSha256: sha256HexBytes(new TextEncoder().encode(SHADER_WGSL))
  };
}

export async function scoreWebEnergyReranker({ device, tensors, inputDim, features } = {}) {
  if (!device || typeof device.createBuffer !== "function") {
    throw new Error("scoreWebEnergyReranker: GPUDevice required");
  }
  if (!Array.isArray(features) || features.length === 0 || features.length % inputDim !== 0) {
    throw new Error(`scoreWebEnergyReranker: features length must be a positive multiple of ${inputDim}`);
  }
  const numCandidates = features.length / inputDim;
  const weightsBuf = device.createBuffer({ size: tensors.weights.length * 4, usage: GPU_STORAGE | GPU_COPY_DST });
  device.queue.writeBuffer(weightsBuf, 0, new Float32Array(tensors.weights));
  const biasBuf = device.createBuffer({ size: tensors.bias.length * 4, usage: GPU_STORAGE | GPU_COPY_DST });
  device.queue.writeBuffer(biasBuf, 0, new Float32Array(tensors.bias));
  const featuresBuf = device.createBuffer({ size: features.length * 4, usage: GPU_STORAGE | GPU_COPY_DST });
  device.queue.writeBuffer(featuresBuf, 0, new Float32Array(features));
  const energiesBuf = device.createBuffer({ size: numCandidates * 4, usage: GPU_STORAGE | GPU_COPY_SRC });
  const paramsBuf = device.createBuffer({ size: 8, usage: GPU_UNIFORM | GPU_COPY_DST });
  device.queue.writeBuffer(paramsBuf, 0, new Uint32Array([numCandidates, inputDim]));

  const module = device.createShaderModule({ code: SHADER_WGSL });
  const pipeline = await device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint: "main" } });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: weightsBuf } },
      { binding: 1, resource: { buffer: biasBuf } },
      { binding: 2, resource: { buffer: featuresBuf } },
      { binding: 3, resource: { buffer: energiesBuf } },
      { binding: 4, resource: { buffer: paramsBuf } }
    ]
  });

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(numCandidates / 64));
  pass.end();
  const readBuf = device.createBuffer({ size: numCandidates * 4, usage: GPU_MAP_READ | GPU_COPY_DST });
  encoder.copyBufferToBuffer(energiesBuf, 0, readBuf, 0, numCandidates * 4);
  device.queue.submit([encoder.finish()]);
  await readBuf.mapAsync(GPU_MAP_READ);
  const result = new Float32Array(readBuf.getMappedRange().slice(0));
  readBuf.unmap();
  return Array.from(result);
}

export async function createWebEnergyRerankerRunner({ modelBaseUrl, device = null } = {}) {
  const artifact = await loadWebEnergyRerankerArtifact({ modelBaseUrl });
  const resolvedDevice = device || await createDevice();
  if ((artifact.manifest.backendRequirement || "webgpu_required") !== "webgpu_required") {
    throw new Error(`webgpu-energy-reranker: unsupported backendRequirement=${artifact.manifest.backendRequirement}`);
  }
  return {
    runnerId: RUNNER_ID,
    runnerVersion: artifact.manifest.runnerVersion,
    manifest: artifact.manifest,
    artifact,
    device: resolvedDevice,
    async score({ features }) {
      return scoreWebEnergyReranker({
        device: resolvedDevice,
        tensors: artifact.tensors,
        inputDim: artifact.inputDim,
        features
      });
    },
    emitReceipt({ features, energies, gateId = null, gatePassed = null } = {}) {
      return {
        stage: "compose",
        modelId: artifact.manifest.modelId,
        artifactHash: artifact.manifest.artifactHash,
        runnerId: RUNNER_ID,
        backend: "webgpu",
        dtype: artifact.manifest.dtype,
        quantization: artifact.manifest.quantization,
        inputHash: sha256HexJSON({ features, inputDim: artifact.inputDim }),
        outputHash: sha256HexJSON({ energies }),
        sampling: { seed: null, candidateCount: Array.isArray(features) ? features.length / artifact.inputDim : 0 },
        gate: gateId ? { passed: !!gatePassed, gateId } : undefined,
        runClass: "gpu_model_backed",
        modelBacked: true,
        promotionEligible: true
      };
    }
  };
}
