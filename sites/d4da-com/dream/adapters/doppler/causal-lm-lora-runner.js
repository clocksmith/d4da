// dream.doppler.causal-lm-lora.v0
//
// Runner for a Dream LoRA adapter applied on top of a Doppler causal LM.
//
// Two responsibilities:
//   1. Load and verify the adapter manifest + adapters.safetensors per layer/
//      module. The loader is Node-runnable so eval scripts and tests can read
//      tensor offsets and weight hashes without a GPUDevice.
//   2. Wire the per-layer LoRA matrices into Doppler's text pipeline through
//      its applyLoRA hook. The browser caller passes a baseProvider (an open
//      Doppler text pipeline on the declared baseModelId) and a GPUDevice.
//
// Receipts conform to schemas/runtime-receipt.json. backend=doppler,
// runClass=gpu_model_backed when WebGPU + LoRA both engage; degraded receipt
// for "useLora=false" runs (the base-only path). Refusal to apply LoRA when
// the base modelId mismatches is hard-failure under fallbackPolicy=blocked.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const RUNNER_ID = "dream.doppler.causal-lm-lora.v0";
export const RUNNER_VERSION = "v0";

function sha256OfBuffer(buf) { return createHash("sha256").update(buf).digest("hex"); }
function sha256HexOfJSON(obj) { return createHash("sha256").update(JSON.stringify(obj)).digest("hex"); }

function readFloat32LE(buf, offset, count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) out[i] = buf.readFloatLE(offset + i * 4);
  return out;
}

// ---- safetensors reader (fp32-only, matches what build-lora-adapter writes) ----
//
// Layout: [u64 LE header_len] [header_len bytes JSON header] [data section].
// Header is { tensor_name: { dtype, shape, data_offsets: [start, end] }, "__metadata__": {...} }.
// Offsets are relative to the start of the data section.
function parseSafetensors(buf) {
  if (buf.length < 8) throw new Error("safetensors: file too short");
  const headerLen = Number(buf.readBigUInt64LE(0));
  if (8 + headerLen > buf.length) throw new Error("safetensors: header longer than file");
  const headerJson = buf.subarray(8, 8 + headerLen).toString("utf-8");
  const header = JSON.parse(headerJson);
  const metadata = header.__metadata__ || {};
  const dataStart = 8 + headerLen;
  const tensors = new Map();
  for (const [name, entry] of Object.entries(header)) {
    if (name === "__metadata__") continue;
    if (entry?.dtype !== "F32") {
      throw new Error(`safetensors: tensor ${name} has unsupported dtype ${entry?.dtype}; runner only loads fp32`);
    }
    const [start, end] = entry.data_offsets;
    const slice = buf.subarray(dataStart + start, dataStart + end);
    const totalBytes = end - start;
    const elementCount = totalBytes / 4;
    tensors.set(name, {
      shape: entry.shape.slice(),
      dataOffsetInDataSection: start,
      dataOffsetInFile: dataStart + start,
      lengthBytes: totalBytes,
      values: readFloat32LE(slice, 0, elementCount),
      sha256: sha256OfBuffer(slice)
    });
  }
  return { metadata, dataSectionOffset: dataStart, tensors };
}

// ---- public loader ----
//
// Returns the parsed manifest, tensors keyed by name, and a per-(layer,module)
// view that mirrors the structure Doppler's lora-apply expects: a Map of
// layerIdx -> { moduleName: { a: weightArray, b: weightArray, rank, scale } }.
export async function loadCausalLmLoraArtifact({ modelBasePath } = {}) {
  if (!modelBasePath) throw new Error("loadCausalLmLoraArtifact: modelBasePath required");
  const manifestPath = path.join(modelBasePath, "manifest.json");
  const safetensorsPath = path.join(modelBasePath, "adapters.safetensors");
  const manifest = JSON.parse(await readFile(manifestPath, "utf-8"));

  if (manifest.runnerId !== RUNNER_ID) {
    throw new Error(`runnerId mismatch: manifest=${manifest.runnerId} runner=${RUNNER_ID}`);
  }
  if (manifest.runtimeKind !== "doppler_causal_lm_lora") {
    throw new Error(`runtimeKind mismatch: ${manifest.runtimeKind}`);
  }

  const fileBuf = await readFile(safetensorsPath);
  const fileSha = sha256OfBuffer(fileBuf);
  if (manifest.tensorsBinSha256 && manifest.tensorsBinSha256 !== fileSha) {
    throw new Error(`adapters.safetensors sha256 mismatch: declared=${manifest.tensorsBinSha256} actual=${fileSha}`);
  }
  if (manifest.tensorsBinSizeBytes && manifest.tensorsBinSizeBytes !== fileBuf.length) {
    throw new Error(`adapters.safetensors size mismatch: declared=${manifest.tensorsBinSizeBytes} actual=${fileBuf.length}`);
  }

  const parsed = parseSafetensors(fileBuf);

  // Verify weight hashes match the manifest declaration.
  for (const [name, declaredHash] of Object.entries(manifest.weightHashes || {})) {
    const tensor = parsed.tensors.get(name);
    if (!tensor) throw new Error(`adapters.safetensors missing tensor ${name}`);
    if (tensor.sha256 !== declaredHash) {
      throw new Error(`tensor ${name} sha256 mismatch: declared=${declaredHash} actual=${tensor.sha256}`);
    }
    const declaredShape = manifest.tensorShapes?.[name];
    if (Array.isArray(declaredShape) && declaredShape.join(",") !== tensor.shape.join(",")) {
      throw new Error(`tensor ${name} shape mismatch: declared=${declaredShape.join("x")} actual=${tensor.shape.join("x")}`);
    }
  }

  // Build the per-(layer, module) lookup the Doppler applyLoRA path consumes.
  // Layer indices and module names come from Dream-built tensors
  // ("layer.<i>...") or Doppler-exported tensors ("layers.<i>...").
  const layers = new Map();
  for (const [name, tensor] of parsed.tensors) {
    const m = name.match(/^layers?\.(\d+)\.([a-z_]+)\.(lora_a|lora_b)$/i);
    if (!m) continue;
    const layerIdx = Number(m[1]);
    const moduleName = m[2].toLowerCase();
    const which = m[3] === "lora_a" ? "a" : "b";
    if (!layers.has(layerIdx)) layers.set(layerIdx, {});
    if (!layers.get(layerIdx)[moduleName]) {
      layers.get(layerIdx)[moduleName] = { rank: manifest.rank, scale: manifest.scale };
    }
    layers.get(layerIdx)[moduleName][which] = tensor.values;
    layers.get(layerIdx)[moduleName].targetModules = manifest.targetModules;
  }

  return {
    manifest,
    tensors: parsed.tensors,
    layers,
    artifactHash: manifest.artifactHash,
    metadata: parsed.metadata
  };
}

// ---- runner factory ----
//
// `baseProvider` is an open Doppler text pipeline on the declared baseModelId.
// In Node tests it is a stub that exposes only modelId + a generate() that
// returns deterministic placeholder text; in the browser it is the real
// Doppler pipeline created via createPipeline() in the prefill code path.
//
// The runner wires the loaded layers into baseProvider via the agreed hook
// `attachLoraAdapter({ adapterId, rank, scale, targetModules, layers })`.
// When the browser baseProvider is missing this hook, the runner falls back
// to base-only inference and emits a degraded receipt (because the LoRA
// path was unavailable, not because GPU was unavailable). Production runs
// reject this state under fallbackPolicy=blocked.
export async function createCausalLmLoraRunner({
  modelBasePath,
  baseProvider = null,
  device = null,
  backend = null
} = {}) {
  const artifact = await loadCausalLmLoraArtifact({ modelBasePath });
  const { manifest, layers } = artifact;

  if (baseProvider) {
    const baseId = baseProvider.modelId || baseProvider.manifest?.modelId;
    if (baseId && baseId !== manifest.baseModelId) {
      throw new Error(
        `${RUNNER_ID}: baseProvider.modelId=${baseId} does not match manifest.baseModelId=${manifest.baseModelId}`
      );
    }
  }

  const requested = backend || (device && baseProvider ? "doppler" : "tensor_math_js");
  const requirement = manifest.backendRequirement || "webgpu_required";
  if (requested !== "doppler" && requirement === "webgpu_required") {
    throw new Error(
      `${RUNNER_ID}: backendRequirement=webgpu_required but no GPUDevice + Doppler baseProvider provided. Use backend="tensor_math_js" only with allowed_degraded fallbackPolicy.`
    );
  }
  const degradedFallback = requested !== "doppler";
  const loraAttached = !!(baseProvider && typeof baseProvider.attachLoraAdapter === "function");
  if (baseProvider && !loraAttached && requirement === "webgpu_required") {
    throw new Error(
      `${RUNNER_ID}: baseProvider does not expose attachLoraAdapter; LoRA path is unavailable. Update Doppler integration to wire applyLoRA before retrying.`
    );
  }
  if (loraAttached) {
    await baseProvider.attachLoraAdapter({
      adapterId: manifest.modelId,
      rank: manifest.rank,
      scale: manifest.scale,
      targetModules: manifest.targetModules,
      layers
    });
  }

  return {
    runnerId: RUNNER_ID,
    runnerVersion: RUNNER_VERSION,
    artifact,
    isLoraAttached: loraAttached,

    // Generate text under one of two paths:
    //   useLora=true  -> baseProvider with the LoRA adapter active (production)
    //   useLora=false -> baseProvider without the adapter (the A/B compare side)
    // Both paths require baseProvider; tests stub it.
    async generate({ prompt, useLora = true, samplingOptions = {} } = {}) {
      if (!baseProvider) throw new Error(`${RUNNER_ID}.generate: baseProvider required`);
      if (typeof baseProvider.generate !== "function") {
        throw new Error(`${RUNNER_ID}.generate: baseProvider.generate not implemented`);
      }
      const adapterId = useLora ? manifest.modelId : null;
      const resp = await baseProvider.generate({ prompt, samplingOptions, loraAdapterId: adapterId });
      return resp;
    },

    emitReceipt({ prompt, response, useLora, gateId = null, gatePassed = null, sampling = null } = {}) {
      const inputHash = sha256HexOfJSON({ prompt, useLora, samplingPolicy: manifest.samplingPolicy });
      const outputHash = sha256HexOfJSON({ response: typeof response === "string" ? response : response?.text || "" });
      const isProductionPath = !degradedFallback && loraAttached && useLora;
      return {
        stage: "causal_lm_generate",
        modelId: manifest.modelId,
        baseModelId: manifest.baseModelId,
        artifactHash: manifest.artifactHash,
        runnerId: RUNNER_ID,
        backend: requested === "doppler" ? "doppler" : "cpu_js",
        dtype: manifest.dtype,
        quantization: manifest.quantization,
        inputHash,
        outputHash,
        sampling: {
          seed: sampling?.seed ?? null,
          samplingPolicy: manifest.samplingPolicy,
          loraActive: !!(useLora && loraAttached)
        },
        gate: gateId ? { passed: !!gatePassed, gateId } : undefined,
        runClass: isProductionPath ? "gpu_model_backed" : (
          degradedFallback ? "degraded_cpu_fallback" : "baseline_cpu"
        ),
        modelBacked: isProductionPath,
        promotionEligible: isProductionPath,
        fallbackTriggered: degradedFallback ? {
          triggered: true,
          reason: "no GPUDevice + Doppler baseProvider provided",
          fromBackend: "doppler",
          toBackend: "cpu_js"
        } : (loraAttached ? undefined : {
          triggered: true,
          reason: "baseProvider does not expose attachLoraAdapter",
          fromBackend: "doppler+lora",
          toBackend: "doppler-only"
        })
      };
    }
  };
}
