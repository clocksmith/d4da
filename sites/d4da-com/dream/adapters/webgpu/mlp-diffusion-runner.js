// Shared WebGPU runner for Dream fp32 MLP diffusion denoisers.
//
// Used by synthesis and UI composer GPU artifacts. The shader is generated
// from manifest architecture dimensions, so each artifact keeps explicit tensor
// shapes while sharing one audited loader/receipt surface.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

const LAYER_NAMES = Object.freeze([
  "denoiser.layer0",
  "denoiser.layer1",
  "denoiser.layer2"
]);

function sha256OfBuffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function sha256HexOfJSON(obj) {
  return createHash("sha256").update(JSON.stringify(obj)).digest("hex");
}

function readFloat32LE(buf, offset, count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) out[i] = buf.readFloatLE(offset + i * 4);
  return out;
}

function silu(x) {
  if (x >= 30) return x;
  if (x <= -30) return 0;
  const sig = 1 / (1 + Math.exp(-x));
  return x * sig;
}

function clamp01(x) {
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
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
    throw new Error("mlp-diffusion runner: manifest.architecture.layerDims must have 4 entries");
  }
  const [inputDim, hidden0, hidden1, outputDim] = layerDims.map((v, i) => positiveInt(v, `layerDims[${i}]`));
  const featureDim = positiveInt(arch.featureDim ?? outputDim, "architecture.featureDim");
  const conditionDim = positiveInt(arch.conditionDim ?? (inputDim - outputDim - 1), "architecture.conditionDim");
  const timestepDim = positiveInt(arch.timestepDim ?? 1, "architecture.timestepDim");
  if (timestepDim !== 1) throw new Error("mlp-diffusion runner: only timestepDim=1 is supported");
  if (featureDim !== outputDim) throw new Error("mlp-diffusion runner: featureDim must equal outputDim");
  if (inputDim !== outputDim + timestepDim + conditionDim) {
    throw new Error("mlp-diffusion runner: inputDim must equal outputDim + timestepDim + conditionDim");
  }
  return { inputDim, hidden0, hidden1, outputDim, featureDim, conditionDim, timestepDim, layerDims };
}

function shaderWgslForArchitecture(arch) {
  const w0 = arch.hidden0 * arch.inputDim;
  const w1 = arch.hidden1 * arch.hidden0;
  const w2 = arch.outputDim * arch.hidden1;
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
    for (var j: u32 = 0u; j < COND_DIM; j = j + 1u) {
      fullInput[FEATURE_DIM + 1u + j] = conditionVec[j];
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

function concatFloatArrays(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Array(total);
  let at = 0;
  for (const part of parts) {
    for (const v of part) out[at++] = v;
  }
  return out;
}

export async function loadMlpDiffusionArtifact({ modelBasePath, expectedRunnerId = null } = {}) {
  if (!modelBasePath) throw new Error("loadMlpDiffusionArtifact: modelBasePath required");
  const manifestPath = path.join(modelBasePath, "manifest.json");
  const tensorsPath = path.join(modelBasePath, "tensors.bin");
  const manifest = JSON.parse(await readFile(manifestPath, "utf-8"));
  if (expectedRunnerId && manifest.runnerId !== expectedRunnerId) {
    throw new Error(`runnerId mismatch: manifest=${manifest.runnerId} expected=${expectedRunnerId}`);
  }
  if (manifest.backend !== "webgpu") throw new Error(`backend mismatch: manifest=${manifest.backend} expected=webgpu`);

  const architecture = architectureFromManifest(manifest);
  const tensorsBuf = await readFile(tensorsPath);
  const tensorsSha = sha256OfBuffer(tensorsBuf);
  if (manifest.tensorsBinSha256 && manifest.tensorsBinSha256 !== tensorsSha) {
    throw new Error(`tensors.bin sha256 mismatch: declared=${manifest.tensorsBinSha256} actual=${tensorsSha}`);
  }
  if (manifest.tensorsBinSizeBytes && manifest.tensorsBinSizeBytes !== tensorsBuf.length) {
    throw new Error(`tensors.bin size mismatch: declared=${manifest.tensorsBinSizeBytes} actual=${tensorsBuf.length}`);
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
    const slice = tensorsBuf.subarray(off.offset, off.offset + off.lengthBytes);
    const declaredHash = manifest.weightHashes?.[name];
    if (declaredHash && declaredHash !== sha256OfBuffer(slice)) throw new Error(`tensor ${name} sha256 mismatch`);
    return readFloat32LE(slice, 0, total);
  }

  const layerTensors = LAYER_NAMES.map((base) => ({
    weight: readTensor(`${base}.weight`),
    bias: readTensor(`${base}.bias`)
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
    shaderSha256: createHash("sha256").update(shaderWgsl).digest("hex")
  };
}

export function denoiseMlpTensorMathJs({ tensors, architecture, features, conditionVec, timesteps, blend }) {
  if (!Array.isArray(features)) throw new Error("denoiseMlpTensorMathJs: features must be an array");
  if (features.length === 0) return [];
  if (features.length % architecture.featureDim !== 0) {
    throw new Error(`denoiseMlpTensorMathJs: features length must be a multiple of ${architecture.featureDim}`);
  }
  if (!Array.isArray(conditionVec) || conditionVec.length !== architecture.conditionDim) {
    throw new Error(`denoiseMlpTensorMathJs: conditionVec length must be ${architecture.conditionDim}`);
  }
  if (!Array.isArray(timesteps) || !timesteps.length) throw new Error("denoiseMlpTensorMathJs: timesteps required");
  const numCandidates = features.length / architecture.featureDim;
  const out = new Array(features.length);
  const oneMinus = 1 - blend;

  for (let cid = 0; cid < numCandidates; cid++) {
    const x = new Array(architecture.featureDim);
    for (let j = 0; j < architecture.featureDim; j++) x[j] = Number(features[cid * architecture.featureDim + j] || 0);
    for (const timestep of timesteps) {
      let cur = [...x, Number(timestep), ...conditionVec];
      for (let li = 0; li < tensors.layers.length; li++) {
        const layer = tensors.layers[li];
        const isLast = li === tensors.layers.length - 1;
        const inDim = cur.length;
        const next = new Array(layer.bias.length);
        for (let i = 0; i < layer.bias.length; i++) {
          let sum = layer.bias[i];
          const base = i * inDim;
          for (let k = 0; k < inDim; k++) sum += layer.weight[base + k] * cur[k];
          next[i] = isLast ? clamp01(sum) : silu(sum);
        }
        cur = next;
      }
      for (let j = 0; j < architecture.featureDim; j++) x[j] = clamp01((x[j] * oneMinus) + (cur[j] * blend));
    }
    for (let j = 0; j < architecture.featureDim; j++) out[cid * architecture.featureDim + j] = x[j];
  }
  return out;
}

export async function denoiseMlpWebGPU({ device, artifact, features, conditionVec, timesteps, blend }) {
  if (!device || typeof device.createBuffer !== "function") {
    throw new Error("denoiseMlpWebGPU: GPUDevice required (no CPU fallback under fallbackPolicy=blocked)");
  }
  const { tensors, architecture, shaderWgsl } = artifact;
  const numCandidates = features.length / architecture.featureDim;

  function storageBuffer(values, usage = 0x80 | 0x4) {
    const buf = device.createBuffer({ size: values.length * 4, usage });
    device.queue.writeBuffer(buf, 0, new Float32Array(values));
    return buf;
  }

  const weightsBuf = storageBuffer(tensors.weightsConcat);
  const biasesBuf = storageBuffer(tensors.biasesConcat);
  const conditionBuf = storageBuffer(conditionVec);
  const timestepsBuf = storageBuffer(timesteps);
  const featuresBuf = storageBuffer(features);
  const outputBuf = device.createBuffer({ size: numCandidates * architecture.featureDim * 4, usage: 0x80 | 0x8 });
  const paramsBuf = device.createBuffer({ size: 16, usage: 0x40 | 0x4 });
  const paramsAB = new ArrayBuffer(16);
  const paramsU32 = new Uint32Array(paramsAB);
  const paramsF32 = new Float32Array(paramsAB);
  paramsU32[0] = numCandidates;
  paramsU32[1] = timesteps.length;
  paramsF32[2] = blend;
  paramsF32[3] = 1 - blend;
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
  const readBuf = device.createBuffer({ size: numCandidates * architecture.featureDim * 4, usage: 0x1 | 0x8 });
  encoder.copyBufferToBuffer(outputBuf, 0, readBuf, 0, numCandidates * architecture.featureDim * 4);
  device.queue.submit([encoder.finish()]);
  await readBuf.mapAsync(0x1);
  const result = new Float32Array(readBuf.getMappedRange().slice(0));
  readBuf.unmap();
  return Array.from(result);
}

export async function createMlpDiffusionRunner({ modelBasePath, expectedRunnerId = null, stage = "unknown", device = null, backend = null } = {}) {
  const artifact = await loadMlpDiffusionArtifact({ modelBasePath, expectedRunnerId });
  const requested = backend || (device ? "webgpu" : "tensor_math_js");
  const requirement = artifact.manifest.backendRequirement || "webgpu_required";
  if (requested === "tensor_math_js" && requirement === "webgpu_required") {
    throw new Error(`${artifact.manifest.runnerId}: backendRequirement=webgpu_required but no GPUDevice provided. CPU fallback is blocked under product fallbackPolicy.`);
  }
  const usingDegradedFallback = requested === "tensor_math_js" && requirement !== "webgpu_required";

  return {
    runnerId: artifact.manifest.runnerId,
    runnerVersion: artifact.manifest.runnerVersion,
    artifact,
    async denoise({ features, conditionVec, timesteps, blend }) {
      const ts = Array.isArray(timesteps) && timesteps.length ? timesteps : artifact.manifest.sampler.timesteps;
      const sortedTs = ts.slice().sort((a, b) => b - a);
      const bl = Number.isFinite(blend) ? blend : artifact.manifest.sampler.blend;
      if (requested === "webgpu") {
        return denoiseMlpWebGPU({ device, artifact, features, conditionVec, timesteps: sortedTs, blend: bl });
      }
      return denoiseMlpTensorMathJs({ tensors: artifact.tensors, architecture: artifact.architecture, features, conditionVec, timesteps: sortedTs, blend: bl });
    },
    emitReceipt({ features, conditionVec, timesteps, blend, denoised, gateId = null, gatePassed = null, sampling = null }) {
      return {
        stage,
        modelId: artifact.manifest.modelId,
        artifactHash: artifact.manifest.artifactHash,
        runnerId: artifact.manifest.runnerId,
        backend: requested === "webgpu" ? "webgpu" : "cpu_js",
        dtype: artifact.manifest.dtype,
        quantization: artifact.manifest.quantization,
        inputHash: sha256HexOfJSON({ features, conditionVec, timesteps, blend }),
        outputHash: sha256HexOfJSON({ denoised }),
        sampling: {
          seed: sampling?.seed ?? null,
          candidateCount: features.length / artifact.architecture.featureDim,
          timestepCount: Array.isArray(timesteps) ? timesteps.length : artifact.manifest.sampler.timesteps.length,
          samplerType: artifact.manifest.sampler.type,
          blend: Number.isFinite(blend) ? blend : artifact.manifest.sampler.blend
        },
        gate: gateId ? { passed: !!gatePassed, gateId } : undefined,
        runClass: requested === "webgpu" ? "gpu_model_backed" : (usingDegradedFallback ? "degraded_cpu_fallback" : "baseline_cpu"),
        modelBacked: requested === "webgpu",
        promotionEligible: requested === "webgpu",
        fallbackTriggered: usingDegradedFallback ? {
          triggered: true,
          reason: "GPUDevice unavailable in caller",
          fromBackend: "webgpu",
          toBackend: "cpu_js"
        } : undefined
      };
    }
  };
}
