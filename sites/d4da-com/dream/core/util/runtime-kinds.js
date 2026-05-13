// Closed taxonomy of Dream model execution kinds.
//
// Schema: schemas/runtime-kind.json. Verifier: scripts/verify-model-runtime.js.

export const RUNTIME_KINDS = Object.freeze([
  "webgpu_transformer_required",
  "webgpu_tensor_required",
  "webgpu_tensor_diffusion",
  "webgpu_energy_reranker",
  "webgpu_graph_generator",
  "webgpu_tensor_mlp",
  "doppler_causal_lm_lora",
  "doppler_energy_head_webgpu_auto_cpu_fallback",
  "cpu_js_mlp",
  "cpu_js_linear",
  "cpu_js_structured_decoder",
  "wasm_compute",
  "static_template"
]);

const KIND_SET = new Set(RUNTIME_KINDS);

export function isRuntimeKind(value) {
  return typeof value === "string" && KIND_SET.has(value);
}

export function runtimeKindForModel({ stageId = "", model = {} } = {}) {
  const runtimeKind = String(model?.runtimeKind || "").trim();
  const modelType = String(model?.modelType || "").trim();
  const modelId = String(model?.modelId || "").trim();

  if (isRuntimeKind(runtimeKind)) return runtimeKind;

  if (
    runtimeKind === "doppler_embedding_prefill" ||
    runtimeKind === "doppler_ar_prefill_one_token_classifier" ||
    modelType === "embedding" ||
    modelType === "structured_json_head"
  ) {
    return "webgpu_transformer_required";
  }
  if (
    runtimeKind === "doppler_gpu_tensor" ||
    runtimeKind === "doppler_generative_uigraph_composer" ||
    runtimeKind === "webgpu_tensor_model" ||
    modelType === "generative_uigraph_head" ||
    modelType === "webgpu_tensor_head"
  ) {
    return "webgpu_tensor_required";
  }
  if (
    runtimeKind === "doppler_energy_head_cpu_optional" ||
    runtimeKind === "doppler_energy_row_head" ||
    modelType === "energy_row_head" ||
    modelType === "energy-row-head"
  ) {
    return "doppler_energy_head_webgpu_auto_cpu_fallback";
  }
  if (
    runtimeKind === "bounded_readout_task_contract_projector" ||
    runtimeKind === "ui_feature_linear_energy" ||
    modelType === "task_contract_projection_head" ||
    modelType === "ui-ebrm-linear" ||
    modelType.endsWith("-linear")
  ) {
    return "cpu_js_linear";
  }
  if (
    runtimeKind === "cpu_js_structured_decoder" ||
    modelType === "concept_graph_decomposer" ||
    modelType === "concept-graph-decomposer"
  ) {
    return "cpu_js_structured_decoder";
  }
  if (modelType.endsWith("-diffusion")) return "cpu_js_mlp";
  if (runtimeKind === "static_template_lookup") return "static_template";
  if (runtimeKind === "whisper_cpp_wasm" || runtimeKind === "tesseract_wasm") {
    return "wasm_compute";
  }
  if (stageId === "ui_compose" && modelId === "ui-composer-diffusion-v0") {
    return "cpu_js_mlp";
  }
  return "";
}

export const RUNTIME_KIND_REQUIREMENTS = Object.freeze({
  webgpu_transformer_required: {
    requiresShardBinaries: true,
    requiresTokenizer: true,
    requiresWebGPU: true,
    cpuFallbackAllowed: false
  },
  webgpu_tensor_required: {
    requiresTensorWeights: true,
    requiresWebGPU: true,
    cpuFallbackAllowed: false
  },
  webgpu_tensor_diffusion: {
    requiresTensorWeights: true,
    requiresWebGPU: true,
    cpuFallbackAllowed: false
  },
  webgpu_energy_reranker: {
    requiresTensorWeights: true,
    requiresWebGPU: true,
    cpuFallbackAllowed: false
  },
  webgpu_graph_generator: {
    requiresTensorWeights: true,
    requiresWebGPU: true,
    cpuFallbackAllowed: false
  },
  webgpu_tensor_mlp: {
    requiresTensorWeights: true,
    requiresWebGPU: true,
    cpuFallbackAllowed: false
  },
  doppler_causal_lm_lora: {
    requiresBaseModel: true,
    requiresLoraAdapterTensors: true,
    requiresWebGPU: true,
    cpuFallbackAllowed: false
  },
  doppler_energy_head_webgpu_auto_cpu_fallback: {
    requiresModelJson: true,
    requiresDiffusionHeadsLayers: true,
    prefersWebGPU: true,
    cpuFallbackAllowed: true
  },
  cpu_js_mlp: {
    requiresModelJson: true,
    requiresDiffusionHeadsLayers: true,
    cpuFallbackAllowed: true,
    requiresWebGPU: false
  },
  cpu_js_linear: {
    requiresModelJson: true,
    requiresLinearWeights: true,
    cpuFallbackAllowed: true,
    requiresWebGPU: false
  },
  cpu_js_structured_decoder: {
    requiresModelJson: true,
    requiresStructuredDecoder: true,
    cpuFallbackAllowed: true,
    requiresWebGPU: false
  },
  wasm_compute: {
    requiresWasmAsset: true,
    cpuFallbackAllowed: true,
    requiresWebGPU: false
  },
  static_template: {
    requiresDeterministicLookupTable: true,
    cpuFallbackAllowed: true,
    requiresWebGPU: false
  }
});
