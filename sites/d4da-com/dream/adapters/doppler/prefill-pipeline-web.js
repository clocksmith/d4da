import { createPipeline } from "doppler-gpu/generation";
import { initDevice } from "doppler-gpu/tooling/device";
import {
  ensureModelCached,
  loadManifestFromStore,
  openModelStore,
} from "doppler-gpu/tooling/storage";
import { parseManifest } from "doppler-gpu/tooling/manifest";

const EMBEDDINGGEMMA_F32_FALLBACK_KERNEL_PATH = "embeddinggemma-f32-f32a";
const ENERGY_ROW_HEAD_MODEL_TYPES = new Set([
  "energy_row_head",
  "energy-row-head",
  "dream_energy_head",
  "dream-energy-head",
  "d1-to2-bridge-diffusion",
  "synthesis-mixer-diffusion",
  "ebrm-diffusion"
]);

async function fetchJSON(url) {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`prefillPipeline: fetch failed ${res.status} ${url}`);
  return await res.json();
}

function cacheErrorMessage(cacheResult, modelId) {
  const error = String(cacheResult?.error || "cache-install-failed");
  return `prefillPipeline: OPFS cache install failed for ${modelId} (${error})`;
}

async function loadManifestFromOpfs({
  modelId,
  openModelStore,
  loadManifestFromStore,
  parseManifest,
}) {
  await openModelStore(modelId);
  const manifestText = await loadManifestFromStore();
  if (!manifestText) {
    throw new Error(`prefillPipeline: cached manifest missing for ${modelId}`);
  }
  return parseManifest(manifestText);
}

function numberOrNull(v) {
  return Number.isFinite(v) ? Number(v) : null;
}

function shapeOf(tensors, names) {
  for (const n of names) {
    const s = tensors?.[n]?.shape;
    if (Array.isArray(s) && s.length) return s.map((x) => Number(x));
  }
  return null;
}

function inferNumLayers(tensors) {
  let maxLayer = -1;
  for (const k of Object.keys(tensors || {})) {
    const m = k.match(/(?:^|\.)layers\.(\d+)\./);
    if (!m) continue;
    const idx = Number(m[1]);
    if (Number.isFinite(idx) && idx > maxLayer) maxLayer = idx;
  }
  return maxLayer >= 0 ? (maxLayer + 1) : null;
}

function normalizeManifestArchitecture(manifest) {
  const m = manifest && typeof manifest === "object" ? manifest : null;
  if (!m) return manifest;
  if (m.architecture && typeof m.architecture === "object") return m;

  const tensors = m.tensors && typeof m.tensors === "object" ? m.tensors : null;
  if (!tensors) return m;

  const embed = shapeOf(tensors, ["embed_tokens.weight", "model.embed_tokens.weight"]);
  const qProj = shapeOf(tensors, ["layers.0.self_attn.q_proj.weight", "model.layers.0.self_attn.q_proj.weight"]);
  const kProj = shapeOf(tensors, ["layers.0.self_attn.k_proj.weight", "model.layers.0.self_attn.k_proj.weight"]);
  const gateProj = shapeOf(tensors, ["layers.0.mlp.gate_proj.weight", "model.layers.0.mlp.gate_proj.weight"]);
  const qNorm = shapeOf(tensors, ["layers.0.self_attn.q_norm.weight", "model.layers.0.self_attn.q_norm.weight"]);
  const kNorm = shapeOf(tensors, ["layers.0.self_attn.k_norm.weight", "model.layers.0.self_attn.k_norm.weight"]);

  const hiddenSize = numberOrNull(embed?.[1]) ?? numberOrNull(qProj?.[1]);
  const vocabSize = numberOrNull(embed?.[0]);
  const intermediateSize = numberOrNull(gateProj?.[0]);
  const headDim =
    numberOrNull(qNorm?.[0]) ??
    numberOrNull(kNorm?.[0]) ??
    numberOrNull(m?.inference?.attention?.queryPreAttnScalar);
  const qOut = numberOrNull(qProj?.[0]);
  const kOut = numberOrNull(kProj?.[0]);
  const numAttentionHeads = (headDim && qOut && qOut % headDim === 0) ? (qOut / headDim) : null;
  const numKeyValueHeads = (headDim && kOut && kOut % headDim === 0) ? (kOut / headDim) : null;
  const numLayers = inferNumLayers(tensors);
  const maxSeqLen =
    numberOrNull(m?.config?.text_config?.max_position_embeddings) ??
    numberOrNull(m?.config?.max_position_embeddings) ??
    numberOrNull(m?.inference?.rope?.yarnOriginalMaxPos) ??
    Math.max(1024, numberOrNull(m?.inference?.attention?.slidingWindow) ?? 0);

  const required = [numLayers, hiddenSize, intermediateSize, numAttentionHeads, numKeyValueHeads, headDim, vocabSize, maxSeqLen];
  if (required.some((v) => !Number.isFinite(v) || v <= 0)) {
    return m;
  }

  return {
    ...m,
    architecture: {
      numLayers,
      hiddenSize,
      intermediateSize,
      numAttentionHeads,
      numKeyValueHeads,
      headDim,
      vocabSize,
      maxSeqLen
    }
  };
}

function normalizeManifestTensorRoles(manifest) {
  const m = manifest && typeof manifest === "object" ? manifest : null;
  const tensors = m?.tensors && typeof m.tensors === "object" ? m.tensors : null;
  if (!m || !tensors) return m || manifest;

  let changed = false;
  const outTensors = {};

  for (const [name, meta] of Object.entries(tensors)) {
    if (!meta || typeof meta !== "object") {
      outTensors[name] = meta;
      continue;
    }
    let next = meta;

    // Legacy convert-core manifests may omit group for known head/embed roles.
    if (meta.role === "embedding" && meta.group == null) {
      const isEmbedName = name === "embed_tokens.weight" || name === "model.embed_tokens.weight";
      if (isEmbedName) {
        next = { ...next, group: "embed" };
        changed = true;
      }
    }

    if (meta.role === "norm" && meta.group == null) {
      const isHeadNorm = name === "norm.weight" || name === "model.norm.weight";
      if (isHeadNorm) {
        next = { ...next, group: "head" };
        changed = true;
      }
    }

    if (meta.role === "lm_head" && meta.group == null) {
      const isLmHead = name === "lm_head.weight" || name === "model.lm_head.weight";
      if (isLmHead) {
        next = { ...next, group: "head" };
        changed = true;
      }
    }

    outTensors[name] = next;
  }

  if (!changed) return m;
  return { ...m, tensors: outTensors };
}

function normalizeManifestInferenceDefaults(manifest) {
  const m = manifest && typeof manifest === "object" ? manifest : null;
  if (!m) return manifest;
  const inference = (m.inference && typeof m.inference === "object") ? m.inference : {};
  const attention = (inference.attention && typeof inference.attention === "object")
    ? inference.attention
    : {};

  let changed = false;
  const nextAttention = { ...attention };
  if (typeof nextAttention.causal !== "boolean") {
    // Embedding models are non-causal by default; text generation models are causal by default.
    nextAttention.causal = String(m.modelType || "").toLowerCase() === "embedding" ? false : true;
    changed = true;
  }

  if (!changed) return m;
  return {
    ...m,
    inference: {
      ...inference,
      attention: nextAttention
    }
  };
}

function hasExplicitRuntimeKernelPath(runtimeConfig) {
  return typeof runtimeConfig?.inference?.kernelPath === "string"
    && runtimeConfig.inference.kernelPath.trim().length > 0;
}

function resolveManifestPresetId(manifest) {
  const presetId = String(manifest?.inference?.presetId || "").trim().toLowerCase();
  if (presetId) {
    return presetId;
  }
  const modelType = String(manifest?.modelType || "").trim().toLowerCase();
  const modelId = String(manifest?.modelId || "").trim().toLowerCase();
  if (modelType === "embedding" && modelId.includes("embeddinggemma")) {
    return "embeddinggemma";
  }
  return "";
}

function supportsEmbeddingKernelFallback(manifest) {
  return resolveManifestPresetId(manifest) === "embeddinggemma";
}

function shouldRetryWithEmbeddingKernelFallback({ manifest, runtimeConfig, errorMessage }) {
  const msg = String(errorMessage || "");
  const unsupportedKernel = msg.includes("requires unsupported GPU features");
  if (!unsupportedKernel) return false;
  if (!supportsEmbeddingKernelFallback(manifest)) return false;
  if (hasExplicitRuntimeKernelPath(runtimeConfig)) return false;
  return true;
}

function withEmbeddingKernelFallback(runtimeConfig) {
  return deepMerge(runtimeConfig, {
    inference: {
      kernelPath: EMBEDDINGGEMMA_F32_FALLBACK_KERNEL_PATH,
      compute: { activationDtype: "f32" },
      kvcache: { kvDtype: "f32" },
      session: {
        compute: {
          defaults: {
            activationDtype: "f32",
            mathDtype: "f32",
            accumDtype: "f32",
            outputDtype: "f32"
          }
        },
        kvcache: {
          kvDtype: "f32"
        }
      }
    }
  });
}

function isEnergyRowHeadModelType(modelType) {
  const normalized = String(modelType || "").trim().toLowerCase();
  return ENERGY_ROW_HEAD_MODEL_TYPES.has(normalized);
}

function backfillPipelineManifest(pipeline, sourceManifest) {
  const src = sourceManifest && typeof sourceManifest === "object" ? sourceManifest : {};
  const existing = pipeline?.manifest && typeof pipeline.manifest === "object" ? pipeline.manifest : {};
  pipeline.manifest = {
    ...src,
    ...existing
  };
}

function attachPipelineModelSource(pipeline, metadata) {
  pipeline.__dreamModelSource = {
    sourceKind: "same_origin_rdrr",
    transport: "opfs_import",
    modelId: String(metadata?.modelId || ""),
    modelBaseUrl: String(metadata?.modelBaseUrl || ""),
    manifestUrl: String(metadata?.manifestUrl || ""),
    cacheState: String(metadata?.cacheState || ""),
    verifyHashes: Boolean(metadata?.verifyHashes),
    refreshPolicy: "remote_manifest_fingerprint_then_shard_reimport",
  };
}

export async function createWebDopplerPipelineFromModelUrl({
  modelBaseUrl,
  verifyHashes = true,
  onProgress = null,
  runtimeConfigOverride = null
} = {}) {
  const base = String(modelBaseUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("createWebDopplerPipelineFromModelUrl: modelBaseUrl required");

  const manifestUrl = `${base}/manifest.json`;
  const remoteManifest = await fetchJSON(manifestUrl);
  if (!remoteManifest?.modelId) {
    throw new Error(`prefillPipeline: manifest missing modelId (${manifestUrl})`);
  }
  // Energy-row-head models (bridge / synthesis-mixer / EBRM / ui-composer)
  // are tiny JSON artifacts; the OPFS cache pipeline assumes LLM shape
  // (quantization / tensorsFile / shards) and rejects them. Skip the cache
  // for these and load the manifest directly from the network.
  const remoteModelType = String(remoteManifest?.modelType || "").trim().toLowerCase();
  const isSmallEnergyHead = isEnergyRowHeadModelType(remoteModelType);
  let cacheResult;
  if (isSmallEnergyHead) {
    cacheResult = { cached: true, fromCache: false, cacheState: "skipped-energy-head" };
  } else {
    cacheResult = await ensureModelCached(remoteManifest.modelId, base);
    if (!cacheResult?.cached) {
      throw new Error(cacheErrorMessage(cacheResult, remoteManifest.modelId));
    }
  }
  const cacheStage = cacheResult.cacheState === "manifest-refresh"
    ? "cache-refresh"
    : (cacheResult.fromCache ? "cache-hit" : "cache-import");
  const cacheMessage = cacheResult.cacheState === "manifest-refresh"
    ? `Refreshed cached manifest for ${remoteManifest.modelId}`
    : (cacheResult.fromCache
      ? `Using OPFS cache for ${remoteManifest.modelId}`
      : `Imported ${remoteManifest.modelId} into OPFS`);
  onProgress?.({
    stage: cacheStage,
    progress: 0.05,
    message: cacheMessage,
  });
  let manifest = isSmallEnergyHead
    ? remoteManifest
    : await loadManifestFromOpfs({
        modelId: remoteManifest.modelId,
        openModelStore,
        loadManifestFromStore,
        parseManifest,
      });
  const modelType = String(manifest?.modelType || "").trim().toLowerCase();
  const runtimeConfig = {
    loading: {
      shardCache: {
        verifyHashes: !!verifyHashes
      }
    },
    shared: {
      debug: { enabled: false }
    }
  };
  const resolvedRuntimeConfig = runtimeConfigOverride
    ? deepMerge(runtimeConfig, runtimeConfigOverride)
    : runtimeConfig;

  if (isEnergyRowHeadModelType(modelType)) {
    try {
      await initDevice();
    } catch {
      // Energy-row-head pipelines can run CPU-only when WebGPU is unavailable.
    }
    const pipeline = await createPipeline(manifest, {
      runtimeConfig: resolvedRuntimeConfig,
      onProgress
    });
    backfillPipelineManifest(pipeline, manifest);
    attachPipelineModelSource(pipeline, {
      modelId: manifest?.modelId,
      modelBaseUrl: base,
      manifestUrl,
      cacheState: cacheResult?.cacheState,
      verifyHashes,
    });
    if (!pipeline.manifest.modelHash) {
      pipeline.manifest.modelHash = manifest?.modelHash || null;
    }
    return pipeline;
  }

  manifest = normalizeManifestArchitecture(manifest);
  manifest = normalizeManifestTensorRoles(manifest);
  manifest = normalizeManifestInferenceDefaults(manifest);
  await openModelStore(manifest.modelId);
  const device = await initDevice();

  async function createWith({ manifest: m, runtimeConfig: rc }) {
    return await createPipeline(m, {
      gpu: { device },
      runtimeConfig: rc,
      onProgress
    });
  }

  let pipeline = null;
  try {
    pipeline = await createWith({ manifest, runtimeConfig: resolvedRuntimeConfig });
  } catch (e) {
    const msg = String(e?.message || e || "");

    if (shouldRetryWithEmbeddingKernelFallback({
      manifest,
      runtimeConfig: resolvedRuntimeConfig,
      errorMessage: msg
    })) {
      onProgress?.({
        stage: "compat",
        message: `Retrying with kernelPath=${EMBEDDINGGEMMA_F32_FALLBACK_KERNEL_PATH} for device compatibility`
      });
      const fallbackRuntimeConfig = withEmbeddingKernelFallback(resolvedRuntimeConfig);
      pipeline = await createWith({ manifest, runtimeConfig: fallbackRuntimeConfig });
      pipeline.__dreamKernelFallback = {
        reason: "unsupported_gpu_features",
        kernelPath: EMBEDDINGGEMMA_F32_FALLBACK_KERNEL_PATH
      };
    } else {
      const missingEmbeddingPipeline =
        manifest?.modelType === "embedding" &&
        msg.includes('No pipeline registered for modelType "embedding"');
      if (!missingEmbeddingPipeline) throw e;

      // Compatibility path for older Doppler builds that don't register an
      // explicit "embedding" pipeline type. EmbeddingGemma still runs on the
      // transformer pipeline for prefill/embedding extraction.
      const compatManifest = { ...manifest, modelType: "transformer" };
      try {
        pipeline = await createWith({ manifest: compatManifest, runtimeConfig: resolvedRuntimeConfig });
      } catch (compatError) {
        const compatMsg = String(compatError?.message || compatError || "");
        if (!shouldRetryWithEmbeddingKernelFallback({
          manifest: compatManifest,
          runtimeConfig: resolvedRuntimeConfig,
          errorMessage: compatMsg
        })) {
          throw compatError;
        }
        onProgress?.({
          stage: "compat",
          message: `Retrying compatibility load with kernelPath=${EMBEDDINGGEMMA_F32_FALLBACK_KERNEL_PATH}`
        });
        const fallbackRuntimeConfig = withEmbeddingKernelFallback(resolvedRuntimeConfig);
        pipeline = await createWith({ manifest: compatManifest, runtimeConfig: fallbackRuntimeConfig });
        pipeline.__dreamKernelFallback = {
          reason: "unsupported_gpu_features",
          kernelPath: EMBEDDINGGEMMA_F32_FALLBACK_KERNEL_PATH
        };
      }
      pipeline.__dreamCompatModelType = {
        requested: String(manifest?.modelType || ""),
        loadedAs: "transformer"
      };
    }
  }

  // Match what Dream expects to log from DopplerInferenceProvider.prefill provenance.
  backfillPipelineManifest(pipeline, manifest);
  attachPipelineModelSource(pipeline, {
    modelId: manifest?.modelId,
    modelBaseUrl: base,
    manifestUrl,
    cacheState: cacheResult?.cacheState,
    verifyHashes,
  });
  if (!pipeline.manifest.modelHash) {
    pipeline.manifest.modelHash = manifest?.shards?.[0]?.hash || null;
  }

  return pipeline;
}

function deepMerge(base, override) {
  if (!override || typeof override !== "object") return base;
  if (!base || typeof base !== "object") return override;

  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (Array.isArray(value)) {
      out[key] = value.slice();
      continue;
    }
    if (value && typeof value === "object") {
      out[key] = deepMerge(base[key], value);
      continue;
    }
    out[key] = value;
  }
  return out;
}
