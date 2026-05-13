import { sha256HexBytes, sha256HexJSON } from "../../core/util/hash.js";

const LAYER_NAMES = Object.freeze([
  "denoiser.layer0",
  "denoiser.layer1",
  "denoiser.layer2"
]);

const GPU_MAP_READ = 0x0001;
const GPU_COPY_SRC = 0x0004;
const GPU_COPY_DST = 0x0008;
const GPU_UNIFORM = 0x0040;
const GPU_STORAGE = 0x0080;

async function fetchJSON(url) {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`webgpu-mlp-diffusion: fetch failed ${res.status} ${url}`);
  return await res.json();
}

async function fetchBytes(url) {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`webgpu-mlp-diffusion: fetch failed ${res.status} ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

function positiveInt(value, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${label} must be a positive integer`);
  return n;
}

function architectureFromManifest(manifest) {
  const arch = manifest?.architecture || {};
  const layerDims = Array.isArray(arch.layerDims) ? arch.layerDims.map(Number) : [];
  if (layerDims.length !== 4) {
    throw new Error("webgpu-mlp-diffusion: manifest.architecture.layerDims must have 4 entries");
  }
  const [inputDim, hidden0, hidden1, outputDim] = layerDims.map((v, i) => positiveInt(v, `layerDims[${i}]`));
  const featureDim = positiveInt(arch.featureDim ?? outputDim, "architecture.featureDim");
  const conditionDim = positiveInt(arch.conditionDim ?? (inputDim - outputDim - 1), "architecture.conditionDim");
  const timestepDim = positiveInt(arch.timestepDim ?? 1, "architecture.timestepDim");
  if (timestepDim !== 1) throw new Error("webgpu-mlp-diffusion: only timestepDim=1 is supported");
  if (featureDim !== outputDim) throw new Error("webgpu-mlp-diffusion: featureDim must equal outputDim");
  if (inputDim !== outputDim + timestepDim + conditionDim) {
    throw new Error("webgpu-mlp-diffusion: inputDim must equal outputDim + timestepDim + conditionDim");
  }
  return { inputDim, hidden0, hidden1, outputDim, featureDim, conditionDim, timestepDim, layerDims };
}

function shaderWgslForArchitecture(arch) {
  const w0 = arch.hidden0 * arch.inputDim;
  const w1 = arch.hidden1 * arch.hidden0;
  const w1Offset = w0;
  const w2Offset = w0 + w1;
  const b1Offset = arch.hidden0;
  const b2Offset = arch.hidden0 + arch.hidden1;

  return /* wgsl */ `
struct Params {
  numCandidates: u32,
  numTimesteps: u32,
  blend: f32,
  oneMinusBlend: f32,
};

@group(0) @binding(0) var<storage, read> weightsBuf: array<f32>;
@group(0) @binding(1) var<storage, read> biasesBuf: array<f32>;
@group(0) @binding(2) var<storage, read> conditionVec: array<f32>;
@group(0) @binding(3) var<storage, read> timestepsBuf: array<f32>;
@group(0) @binding(4) var<storage, read> features: array<f32>;
@group(0) @binding(5) var<storage, read_write> outputBuf: array<f32>;
@group(0) @binding(6) var<uniform> params: Params;

const INPUT_DIM: u32 = ${arch.inputDim}u;
const FEATURE_DIM: u32 = ${arch.featureDim}u;
const COND_DIM: u32 = ${arch.conditionDim}u;
const HIDDEN_0: u32 = ${arch.hidden0}u;
const HIDDEN_1: u32 = ${arch.hidden1}u;
const W0_OFFSET: u32 = 0u;
const W1_OFFSET: u32 = ${w1Offset}u;
const W2_OFFSET: u32 = ${w2Offset}u;
const B0_OFFSET: u32 = 0u;
const B1_OFFSET: u32 = ${b1Offset}u;
const B2_OFFSET: u32 = ${b2Offset}u;

fn silu(x: f32) -> f32 {
  if (x >= 30.0) { return x; }
  if (x <= -30.0) { return 0.0; }
  let sig: f32 = 1.0 / (1.0 + exp(-x));
  return x * sig;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let cid: u32 = gid.x;
  if (cid >= params.numCandidates) { return; }

  var x_t: array<f32, ${arch.outputDim}>;
  for (var j: u32 = 0u; j < FEATURE_DIM; j = j + 1u) {
    x_t[j] = features[cid * FEATURE_DIM + j];
  }

  for (var t: u32 = 0u; t < params.numTimesteps; t = t + 1u) {
    let timestep: f32 = timestepsBuf[t];

    var fullInput: array<f32, ${arch.inputDim}>;
    for (var j: u32 = 0u; j < FEATURE_DIM; j = j + 1u) { fullInput[j] = x_t[j]; }
    fullInput[FEATURE_DIM] = timestep;
    let condLen: u32 = arrayLength(&conditionVec);
    var condOffset: u32 = 0u;
    if (condLen >= params.numCandidates * COND_DIM) {
      condOffset = cid * COND_DIM;
    }
    for (var j: u32 = 0u; j < COND_DIM; j = j + 1u) {
      fullInput[FEATURE_DIM + 1u + j] = conditionVec[condOffset + j];
    }

    var h0: array<f32, ${arch.hidden0}>;
    for (var i: u32 = 0u; i < HIDDEN_0; i = i + 1u) {
      var sum: f32 = biasesBuf[B0_OFFSET + i];
      for (var k: u32 = 0u; k < INPUT_DIM; k = k + 1u) {
        sum = sum + weightsBuf[W0_OFFSET + i * INPUT_DIM + k] * fullInput[k];
      }
      h0[i] = silu(sum);
    }

    var h1: array<f32, ${arch.hidden1}>;
    for (var i: u32 = 0u; i < HIDDEN_1; i = i + 1u) {
      var sum: f32 = biasesBuf[B1_OFFSET + i];
      for (var k: u32 = 0u; k < HIDDEN_0; k = k + 1u) {
        sum = sum + weightsBuf[W1_OFFSET + i * HIDDEN_0 + k] * h0[k];
      }
      h1[i] = silu(sum);
    }

    var pred: array<f32, ${arch.outputDim}>;
    for (var i: u32 = 0u; i < FEATURE_DIM; i = i + 1u) {
      var sum: f32 = biasesBuf[B2_OFFSET + i];
      for (var k: u32 = 0u; k < HIDDEN_1; k = k + 1u) {
        sum = sum + weightsBuf[W2_OFFSET + i * HIDDEN_1 + k] * h1[k];
      }
      pred[i] = clamp(sum, 0.0, 1.0);
    }

    for (var j: u32 = 0u; j < FEATURE_DIM; j = j + 1u) {
      x_t[j] = clamp((x_t[j] * params.oneMinusBlend) + (pred[j] * params.blend), 0.0, 1.0);
    }
  }

  for (var j: u32 = 0u; j < FEATURE_DIM; j = j + 1u) {
    outputBuf[cid * FEATURE_DIM + j] = x_t[j];
  }
}
`.trim();
}

function readFloat32LE(bytes, offset, count) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, count * 4);
  const out = new Array(count);
  for (let i = 0; i < count; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

function concatFloatArrays(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Array(total);
  let at = 0;
  for (const part of parts) {
    for (const v of part) out[at++] = v;
  }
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

export async function loadWebMlpDiffusionArtifact({ modelBaseUrl, expectedRunnerId = null } = {}) {
  const base = String(modelBaseUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("loadWebMlpDiffusionArtifact: modelBaseUrl required");
  const manifest = await fetchJSON(`${base}/manifest.json`);
  if (expectedRunnerId && manifest.runnerId !== expectedRunnerId) {
    throw new Error(`runnerId mismatch: manifest=${manifest.runnerId} expected=${expectedRunnerId}`);
  }
  if (manifest.backend !== "webgpu") throw new Error(`backend mismatch: manifest=${manifest.backend} expected=webgpu`);
  const architecture = architectureFromManifest(manifest);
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

  const layerTensors = LAYER_NAMES.map((baseName) => ({
    weight: readTensor(`${baseName}.weight`),
    bias: readTensor(`${baseName}.bias`)
  }));
  const shaderWgsl = shaderWgslForArchitecture(architecture);
  return {
    manifest,
    architecture,
    tensors: {
      layers: layerTensors,
      weightsConcat: concatFloatArrays(layerTensors.map((layer) => layer.weight)),
      biasesConcat: concatFloatArrays(layerTensors.map((layer) => layer.bias))
    },
    artifactHash: manifest.artifactHash,
    shaderWgsl,
    shaderSha256: sha256HexBytes(new TextEncoder().encode(shaderWgsl))
  };
}

export async function denoiseWebMlpDiffusion({ device, artifact, features, conditionVec, timesteps, blend } = {}) {
  if (!device || typeof device.createBuffer !== "function") {
    throw new Error("denoiseWebMlpDiffusion: GPUDevice required");
  }
  const { tensors, architecture, shaderWgsl } = artifact;
  if (!Array.isArray(features) || features.length === 0 || features.length % architecture.featureDim !== 0) {
    throw new Error(`denoiseWebMlpDiffusion: features length must be a positive multiple of ${architecture.featureDim}`);
  }
  const ts = Array.isArray(timesteps) && timesteps.length ? timesteps : artifact.manifest?.sampler?.timesteps;
  if (!Array.isArray(ts) || !ts.length) throw new Error("denoiseWebMlpDiffusion: timesteps required");
  const numCandidates = features.length / architecture.featureDim;
  if (
    !Array.isArray(conditionVec) ||
    (conditionVec.length !== architecture.conditionDim && conditionVec.length !== architecture.conditionDim * numCandidates)
  ) {
    throw new Error(
      `denoiseWebMlpDiffusion: conditionVec length must be ${architecture.conditionDim} ` +
      `or ${architecture.conditionDim * numCandidates}`
    );
  }

  function storageBuffer(values, usage = GPU_STORAGE | GPU_COPY_DST) {
    const buf = device.createBuffer({ size: values.length * 4, usage });
    device.queue.writeBuffer(buf, 0, new Float32Array(values));
    return buf;
  }

  const weightsBuf = storageBuffer(tensors.weightsConcat);
  const biasesBuf = storageBuffer(tensors.biasesConcat);
  const conditionBuf = storageBuffer(conditionVec);
  const timestepsBuf = storageBuffer(ts);
  const featuresBuf = storageBuffer(features);
  const outputBuf = device.createBuffer({ size: numCandidates * architecture.featureDim * 4, usage: GPU_STORAGE | GPU_COPY_SRC });
  const paramsBuf = device.createBuffer({ size: 16, usage: GPU_UNIFORM | GPU_COPY_DST });
  const paramsAB = new ArrayBuffer(16);
  const paramsU32 = new Uint32Array(paramsAB);
  const paramsF32 = new Float32Array(paramsAB);
  paramsU32[0] = numCandidates;
  paramsU32[1] = ts.length;
  paramsF32[2] = Number.isFinite(blend) ? blend : Number(artifact.manifest?.sampler?.blend || 0.65);
  paramsF32[3] = 1 - paramsF32[2];
  device.queue.writeBuffer(paramsBuf, 0, paramsAB);

  const module = device.createShaderModule({ code: shaderWgsl });
  const pipeline = await device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint: "main" } });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: weightsBuf } },
      { binding: 1, resource: { buffer: biasesBuf } },
      { binding: 2, resource: { buffer: conditionBuf } },
      { binding: 3, resource: { buffer: timestepsBuf } },
      { binding: 4, resource: { buffer: featuresBuf } },
      { binding: 5, resource: { buffer: outputBuf } },
      { binding: 6, resource: { buffer: paramsBuf } }
    ]
  });

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(numCandidates / 64));
  pass.end();
  const readBuf = device.createBuffer({ size: numCandidates * architecture.featureDim * 4, usage: GPU_MAP_READ | GPU_COPY_DST });
  encoder.copyBufferToBuffer(outputBuf, 0, readBuf, 0, numCandidates * architecture.featureDim * 4);
  device.queue.submit([encoder.finish()]);
  await readBuf.mapAsync(GPU_MAP_READ);
  const result = new Float32Array(readBuf.getMappedRange().slice(0));
  readBuf.unmap();
  return Array.from(result);
}

export async function createWebMlpDiffusionRunner({
  modelBaseUrl,
  expectedRunnerId = null,
  stage = "unknown",
  device = null
} = {}) {
  const artifact = await loadWebMlpDiffusionArtifact({ modelBaseUrl, expectedRunnerId });
  const resolvedDevice = device || await createDevice();
  const requirement = artifact.manifest.backendRequirement || "webgpu_required";
  if (requirement !== "webgpu_required") {
    throw new Error(`webgpu-mlp-diffusion: unsupported backendRequirement=${requirement}`);
  }

  return {
    runnerId: artifact.manifest.runnerId,
    runnerVersion: artifact.manifest.runnerVersion,
    manifest: artifact.manifest,
    artifact,
    device: resolvedDevice,
    async denoise({ features, conditionVec, timesteps, blend }) {
      const ts = Array.isArray(timesteps) && timesteps.length
        ? timesteps.slice().sort((a, b) => b - a)
        : artifact.manifest.sampler.timesteps.slice().sort((a, b) => b - a);
      const bl = Number.isFinite(blend) ? blend : artifact.manifest.sampler.blend;
      return denoiseWebMlpDiffusion({
        device: resolvedDevice,
        artifact,
        features,
        conditionVec,
        timesteps: ts,
        blend: bl
      });
    },
    emitReceipt({ features, conditionVec, timesteps, blend, denoised, gateId = null, gatePassed = null, sampling = null } = {}) {
      return {
        stage,
        modelId: artifact.manifest.modelId,
        artifactHash: artifact.manifest.artifactHash,
        runnerId: artifact.manifest.runnerId,
        backend: "webgpu",
        dtype: artifact.manifest.dtype,
        quantization: artifact.manifest.quantization,
        inputHash: sha256HexJSON({ features, conditionVec, timesteps, blend }),
        outputHash: sha256HexJSON({ denoised }),
        sampling: {
          seed: sampling?.seed ?? null,
          candidateCount: Array.isArray(features) ? features.length / artifact.architecture.featureDim : 0,
          timestepCount: Array.isArray(timesteps) ? timesteps.length : artifact.manifest.sampler.timesteps.length,
          samplerType: artifact.manifest.sampler.type,
          blend: Number.isFinite(blend) ? blend : artifact.manifest.sampler.blend
        },
        gate: gateId ? { passed: !!gatePassed, gateId } : undefined,
        runClass: "gpu_model_backed",
        modelBacked: true,
        promotionEligible: true
      };
    }
  };
}
