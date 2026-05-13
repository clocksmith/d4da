// dream.webgpu.energy-reranker.v0
//
// WebGPU runner for the compose_ebrm primary product stage. Loads a
// safetensors-style packed binary (tensors.bin) referenced by manifest.json,
// dispatches a per-candidate dot product to compute energy scores, and
// records receipts conforming to schemas/runtime-receipt.json.
//
// Two backends share the same loader and one binary:
//   * "webgpu"        — real WebGPU compute pass; the production path.
//   * "tensor_math_js" — pure-JS fp32 dot product; the parity oracle used
//                        by tests and by Node-only consumers (eval, gates).
//
// fallbackPolicy is read from the manifest; under "blocked", the loader
// throws if WebGPU is unavailable. Under "allowed_degraded", a missing
// device flips the receipt to runClass=degraded_cpu_fallback.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const RUNNER_ID = "dream.webgpu.energy-reranker.v0";
export const RUNNER_VERSION = "v0";

// WGSL shader. Each thread handles one candidate. Loads weights[28] + bias[1]
// from storage buffers, computes a dot product against the candidate's
// features, writes the energy. Bound at workgroup_size(64).
//
// Shader is intentionally a string here so it ships with the artifact and
// can be hashed/audited without a separate .wgsl file. Tests treat the
// string as opaque; the JS-tensor-math backend produces the parity oracle.
export const SHADER_WGSL = /* wgsl */ `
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

export const SHADER_SHA256 = createHash("sha256").update(SHADER_WGSL).digest("hex");

function readFloat32LE(buf, offset, count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = buf.readFloatLE(offset + i * 4);
  }
  return out;
}

function sha256OfBuffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

// Load and verify the artifact. Returns the loaded tensors plus the manifest
// (so callers can read seedPolicy/batchingPolicy and emit a receipt).
export async function loadEnergyRerankerArtifact({ modelBasePath } = {}) {
  if (!modelBasePath) throw new Error("loadEnergyRerankerArtifact: modelBasePath required");
  const manifestPath = path.join(modelBasePath, "manifest.json");
  const tensorsPath = path.join(modelBasePath, "tensors.bin");
  const manifest = JSON.parse(await readFile(manifestPath, "utf-8"));

  if (manifest.runnerId !== RUNNER_ID) {
    throw new Error(`runnerId mismatch: manifest=${manifest.runnerId} runner=${RUNNER_ID}`);
  }
  if (manifest.backend !== "webgpu") {
    throw new Error(`backend mismatch: manifest=${manifest.backend} expected=webgpu`);
  }

  const tensorsBuf = await readFile(tensorsPath);
  const tensorsSha = sha256OfBuffer(tensorsBuf);
  if (manifest.tensorsBinSha256 && manifest.tensorsBinSha256 !== tensorsSha) {
    throw new Error(
      `tensors.bin sha256 mismatch: declared=${manifest.tensorsBinSha256} actual=${tensorsSha}`
    );
  }
  if (manifest.tensorsBinSizeBytes && manifest.tensorsBinSizeBytes !== tensorsBuf.length) {
    throw new Error(
      `tensors.bin size mismatch: declared=${manifest.tensorsBinSizeBytes} actual=${tensorsBuf.length}`
    );
  }

  // Per-tensor extraction using manifest tensorOffsets.
  const offsets = manifest.tensorOffsets || {};
  function readTensor(name, expectedShape) {
    const off = offsets[name];
    if (!off) throw new Error(`tensor offset missing for ${name}`);
    const total = expectedShape.reduce((a, b) => a * b, 1);
    if (off.lengthBytes !== total * 4) {
      throw new Error(
        `tensor ${name} length mismatch: declared=${off.lengthBytes} expected=${total * 4} (fp32 of shape ${expectedShape.join("x")})`
      );
    }
    const slice = tensorsBuf.subarray(off.offset, off.offset + off.lengthBytes);
    const declaredHash = manifest.weightHashes?.[name];
    const actualHash = sha256OfBuffer(slice);
    if (declaredHash && declaredHash !== actualHash) {
      throw new Error(`tensor ${name} sha256 mismatch: declared=${declaredHash} actual=${actualHash}`);
    }
    return readFloat32LE(slice, 0, total);
  }

  const weights = readTensor("linear.weights", manifest.tensorShapes["linear.weights"]);
  const bias = readTensor("linear.bias", manifest.tensorShapes["linear.bias"]);

  return {
    manifest,
    tensors: { weights, bias },
    inputDim: manifest.tensorShapes["linear.weights"][0],
    artifactHash: manifest.artifactHash,
    shaderSha256: SHADER_SHA256
  };
}

// Pure-JS tensor-math backend. Used for parity testing and in Node consumers
// that cannot dispatch WebGPU. Numerically identical to the WebGPU shader
// for fp32 arithmetic on this dot-product op.
export function scoreTensorMathJs({ tensors, inputDim, features }) {
  if (!Array.isArray(features)) throw new Error("scoreTensorMathJs: features must be an array");
  if (features.length === 0) return [];
  if (features.length % inputDim !== 0) {
    throw new Error(`scoreTensorMathJs: features.length=${features.length} not a multiple of inputDim=${inputDim}`);
  }
  const numCandidates = features.length / inputDim;
  const { weights, bias } = tensors;
  const energies = new Array(numCandidates);
  for (let cid = 0; cid < numCandidates; cid++) {
    let sum = bias[0];
    const base = cid * inputDim;
    for (let j = 0; j < inputDim; j++) {
      sum += weights[j] * features[base + j];
    }
    energies[cid] = sum;
  }
  return energies;
}

// WebGPU dispatch. Requires `device` (a GPUDevice) to be passed in by the
// caller — typically obtained from initDevice() in the host app. This module
// does not import navigator.gpu; the caller wires the device.
export async function scoreWebGPU({ device, tensors, inputDim, features }) {
  if (!device || typeof device.createBuffer !== "function") {
    throw new Error("scoreWebGPU: GPUDevice required (no CPU fallback under fallbackPolicy=blocked)");
  }
  const numCandidates = features.length / inputDim;

  const weightsBuf = device.createBuffer({
    size: tensors.weights.length * 4,
    usage: 0x80 /* STORAGE */ | 0x4 /* COPY_DST */
  });
  device.queue.writeBuffer(weightsBuf, 0, new Float32Array(tensors.weights));

  const biasBuf = device.createBuffer({
    size: tensors.bias.length * 4,
    usage: 0x80 | 0x4
  });
  device.queue.writeBuffer(biasBuf, 0, new Float32Array(tensors.bias));

  const featuresBuf = device.createBuffer({
    size: features.length * 4,
    usage: 0x80 | 0x4
  });
  device.queue.writeBuffer(featuresBuf, 0, new Float32Array(features));

  const energiesBuf = device.createBuffer({
    size: numCandidates * 4,
    usage: 0x80 | 0x8 /* COPY_SRC */
  });

  const paramsBuf = device.createBuffer({
    size: 8,
    usage: 0x40 /* UNIFORM */ | 0x4
  });
  device.queue.writeBuffer(paramsBuf, 0, new Uint32Array([numCandidates, inputDim]));

  const module = device.createShaderModule({ code: SHADER_WGSL });
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module, entryPoint: "main" }
  });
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

  const readBuf = device.createBuffer({
    size: numCandidates * 4,
    usage: 0x1 /* MAP_READ */ | 0x8 /* COPY_DST */
  });
  encoder.copyBufferToBuffer(energiesBuf, 0, readBuf, 0, numCandidates * 4);
  device.queue.submit([encoder.finish()]);

  await readBuf.mapAsync(0x1);
  const result = new Float32Array(readBuf.getMappedRange().slice(0));
  readBuf.unmap();
  return Array.from(result);
}

function sha256HexOfJSON(obj) {
  return createHash("sha256").update(JSON.stringify(obj)).digest("hex");
}

// Top-level runner factory. Returns an object exposing score(features, opts)
// and emitReceipt({features, energies, gateId, gatePassed}).
export async function createEnergyRerankerRunner({ modelBasePath, device = null, backend = null } = {}) {
  const artifact = await loadEnergyRerankerArtifact({ modelBasePath });
  const { manifest, tensors, inputDim } = artifact;

  // Resolve backend. webgpu_required AND no device → throw. allowed_degraded
  // AND no device → tensor_math_js with a degraded receipt.
  const requested = backend || (device ? "webgpu" : "tensor_math_js");
  const requirement = manifest.backendRequirement || "webgpu_required";
  if (requested === "tensor_math_js" && requirement === "webgpu_required") {
    throw new Error(
      `${RUNNER_ID}: backendRequirement=webgpu_required but no GPUDevice provided. CPU fallback is blocked under product fallbackPolicy.`
    );
  }
  const usingDegradedFallback = requested === "tensor_math_js" && requirement !== "webgpu_required";

  return {
    runnerId: RUNNER_ID,
    runnerVersion: RUNNER_VERSION,
    artifact,

    async score({ features }) {
      if (requested === "webgpu") {
        return scoreWebGPU({ device, tensors, inputDim, features });
      }
      return scoreTensorMathJs({ tensors, inputDim, features });
    },

    emitReceipt({ features, energies, gateId = null, gatePassed = null }) {
      const inputHash = sha256HexOfJSON({ features, inputDim });
      return {
        stage: "compose",
        modelId: manifest.modelId,
        artifactHash: manifest.artifactHash,
        runnerId: RUNNER_ID,
        backend: requested === "webgpu" ? "webgpu" : "cpu_js",
        dtype: manifest.dtype,
        quantization: manifest.quantization,
        inputHash,
        sampling: { seed: null, candidateCount: features.length / inputDim },
        gate: gateId ? { passed: !!gatePassed, gateId } : undefined,
        runClass: requested === "webgpu" ? "gpu_model_backed" : (
          usingDegradedFallback ? "degraded_cpu_fallback" : "baseline_cpu"
        ),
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
