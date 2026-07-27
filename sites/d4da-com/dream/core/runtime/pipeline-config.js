import { cloneJSON, isObj } from "../util/helpers.js";

export const PIPELINE_COMPARISON_FIELDS = Object.freeze([
  "behavior",
  "artifact",
  "modelClass",
  "implementationKind",
  "aiKind",
  "outputSpaceKind",
  "artifactStatus",
  "fallbackPolicy"
]);

export const PIPELINE_DEBT_KINDS = Object.freeze([
  "openness_placeholder",
  "silent_fallback",
  "demo_path_in_core",
  "declared_alternative",
  "dual_artifact_scaffold"
]);

export const PIPELINE_ACCEPTANCE_REQUIREMENT_IDS = Object.freeze([
  "frame_refs_into_shipped_asset",
  "learned_capability_mask_over_manifest_envelopes",
  "source_expectation_from_input",
  "continuous_controls_scalars",
  "uncertainty_decoded",
  "span_pointers_into_input_text",
  "output_hash_commits_over_readouts",
  "no_long_form_json_decode",
  "deterministic_assembly",
  "open_vocabulary_atoms",
  "schema_valid_uigraph_over_primitives",
  "no_static_template_fallback",
  "continuous_controls_affect_layout",
  "role_data_control_inputs_in_provenance",
  "deterministic_uigraph_assembly",
  "no_canonical_consumer_reads_intent_posterior",
  "task_contract_canonical_engine_artifact",
  "reverse_adapter_legacy_only"
]);

function deepFreeze(value) {
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
    return Object.freeze(value);
  }
  if (isObj(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    return Object.freeze(value);
  }
  return value;
}

function currentView({
  behavior,
  artifact,
  modelClass,
  implementationKind,
  aiKind,
  outputSpaceKind,
  artifactStatus = "shipped",
  fallbackPolicy = "fail_fast",
  ...runtime
}) {
  return {
    behavior,
    artifact,
    modelClass,
    implementationKind,
    aiKind,
    outputSpaceKind,
    artifactStatus,
    fallbackPolicy,
    ...runtime
  };
}

function debt(kind, reason, retirementCondition, since = "2026-04-29") {
  return { kind, reason, retirementCondition, since };
}

function debtByKind(stage, kind) {
  return (stage?.debts || []).find((d) => d?.kind === kind) || null;
}

export const DREAM_DEFAULT_PIPELINE_CONFIG = deepFreeze({
  schemaVersion: 1,
  pipelineConfigId: "dream.default-pipeline.v0",
  runtimeProfileId: "assistant_v0_localfirst_doppler",
  defaultStageBackend: "doppler",
  defaultComposeEngine: "energy_diffusion",
  autoStageProviderInjectionDefault: true,
  controls: {
    catalogBasePath: "assets/catalog/generalized",
    catalogManifestsLockPath: "assets/catalog/generalized/MANIFESTS.lock.json",
    catalogIndexPath: "assets/catalog-index/catalog.v0/index.json",
    taskFrameAssetPath: "assets/task-frames/task-frames.v0.json",
    opportunityRuleAssetPath: "assets/situation/opportunity-rules.v0.json",
    themeSpacePath: "assets/themes/theme-space.v0.json",
    iphRolloutEvalsPath: "assets/training/energy/intent-posterior/eval/rollout-gates.v0.json",
    iphRolloutThresholds: {
      maxCalibrationError: 0.08,
      minCapabilityPrecision: 0.9,
      minCapabilityRecall: 0.9,
      minPolicyPassRate: 0.995,
      maxP95LatencyMs: 350,
      minEndToEndAcceptRate: 0.85
    }
  },
  stages: {
    situation_frame: {
      stageId: "situation_frame",
      order: 0,
      runtimeDefault: true,
      goal: "Normalize local ambient context and detect active micro-experience opportunities before intent projection.",
      providerSeam: "buildSituationFrame + detectOpportunities",
      current: currentView({
        behavior: "Build a local SituationFrame from explicit text plus local ambient streams, then apply shipped opportunity rules to derive active micro-UX goals.",
        artifact: "dream.ambient.opportunity-rules.v0",
        modelClass: "deterministic",
        implementationKind: "deterministic_algorithm",
        aiKind: "none",
        outputSpaceKind: "structured_open_vocabulary",
        fallbackPolicy: "fail_fast",
        assetPath: "assets/situation/opportunity-rules.v0.json"
      }),
      targetSameAsCurrent: false,
      target: currentView({
        behavior: "Fuse local ambient streams, user-provided text, and authorized local providers into SituationFrame artifacts, then propose widgets through learned opportunity scoring plus explicit policy gates.",
        artifact: "dream.ambient.opportunity-rules.v0 + future learned opportunity scorer",
        modelClass: "hybrid",
        implementationKind: "deterministic_algorithm",
        aiKind: "opportunity_scorer",
        outputSpaceKind: "structured_open_vocabulary",
        fallbackPolicy: "fail_fast",
        assetPath: "assets/situation/opportunity-rules.v0.json"
      }),
      debts: []
    },
    query_embedding: {
      stageId: "query_embedding",
      order: 1,
      runtimeDefault: true,
      goal: "Encode the intent text into the same semantic vector space used by the shipped catalog index.",
      providerSeam: "embedProvider.embed",
      current: currentView({
        behavior: "Embed the user-provided intent text into the shipped catalog vector space.",
        artifact: "google-embeddinggemma-300m-q4k-ehf16-af32",
        modelClass: "neural",
        implementationKind: "model_inference",
        aiKind: "embedding_model",
        outputSpaceKind: "continuous_vector",
        model: {
          modelId: "google-embeddinggemma-300m-q4k-ehf16-af32",
          modelType: "embedding",
          modelFamily: "embeddinggemma",
          runtimeKind: "doppler_embedding_prefill",
          modelBasePath: "assets/models/google-embeddinggemma-300m-q4k-ehf16-af32",
          manifestPath: "assets/models/google-embeddinggemma-300m-q4k-ehf16-af32/manifest.json",
          runtimeBaseUrlTemplate: "https://huggingface.co/clocksmith/rdrr/resolve/a387fc42915f894df4548bf2dc2e4c3dbf564c25/models/{modelId}",
          availability: "download-on-demand",
          requiredForDefaultRun: true
        },
        runtimeConfigOverride: {
          inference: {
            compute: {
              activationDtype: "f32"
            },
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
            },
            generation: {
              embeddingMode: "mean"
            }
          }
        }
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    intent_posterior: {
      stageId: "intent_posterior",
      order: 2,
      runtimeDefault: true,
      goal: "Project embedded intent state into a schema-valid TaskContract using bounded readouts over shipped task frames.",
      providerSeam: "intentProjectorProvider.project",
      current: currentView({
        behavior: "Project intent through the canonical Open-Intent Projector Plan in docs/vision-value.md §3.1.",
        artifact: "intent-controls-task-contract-projector-v1",
        modelClass: "hybrid",
        implementationKind: "model_inference",
        aiKind: "task_contract_projection_head",
        outputSpaceKind: "structured_open_vocabulary",
        artifactStatus: "shipped",
        fallbackPolicy: "fail_fast",
        model: {
          modelId: "intent-controls-task-contract-projector-v1",
          modelType: "task_contract_projection_head",
          headRole: "intent_projector",
          modelFamily: "intent-controls",
          runtimeKind: "bounded_readout_task_contract_projector",
          modelBasePath: "assets/models/intent-controls-task-contract-projector-v1",
          manifestPath: "assets/models/intent-controls-task-contract-projector-v1/manifest.json",
          availability: "repo",
          requiredForDefaultRun: true,
          allowedModelTypes: [
            "task_contract_projection_head",
            "task-contract-projection-head",
            "dream_task_contract_projector",
            "dream-task-contract-projector"
          ]
        },
        availableModels: [
          {
            modelId: "intent-controls-diffusion-v0-neural",
            modelType: "structured_json_head",
            headRole: "intent_posterior",
            modelFamily: "intent-controls",
            runtimeKind: "webgpu_transformer_required",
            modelBasePath: "assets/models/intent-controls-diffusion-v0-neural",
            manifestPath: "assets/models/intent-controls-diffusion-v0-neural/manifest.json",
            availability: "external",
            requiredForDefaultRun: false,
            legacyOnly: true,
            allowedModelTypes: [
              "structured_json_head",
              "structured-json-head",
              "dream_structured",
              "dream-structured",
              "dream_intent_posterior_head",
              "dream-intent-posterior-head",
              "intent_posterior_head",
              "intent-posterior-head"
            ]
          }
        ],
        runtimeConfigOverride: {}
      }),
      targetSameAsCurrent: false,
      target: currentView({
        behavior: "Project intent through the canonical Open-Intent Projector Plan in docs/vision-value.md §3.1.",
        artifact: "intent-controls-task-contract-projector-v1",
        modelClass: "hybrid",
        implementationKind: "model_inference",
        aiKind: "task_contract_projection_head",
        outputSpaceKind: "structured_open_vocabulary",
        artifactStatus: "shipped",
        fallbackPolicy: "fail_fast",
        model: {
          modelId: "intent-controls-task-contract-projector-v1",
          modelType: "task_contract_projection_head",
          headRole: "intent_projector",
          modelFamily: "intent-controls",
          runtimeKind: "bounded_readout_task_contract_projector",
          modelBasePath: "assets/models/intent-controls-task-contract-projector-v1",
          manifestPath: "assets/models/intent-controls-task-contract-projector-v1/manifest.json",
          availability: "repo",
          requiredForDefaultRun: true,
          allowedModelTypes: [
            "task_contract_projection_head",
            "task-contract-projection-head",
            "dream_task_contract_projector",
            "dream-task-contract-projector"
          ]
        },
        acceptanceGate: {
          gateId: "intent-controls-task-contract-projector-v1.acceptance.v0",
          contractRequirements: [
            "frame_refs_into_shipped_asset",
            "learned_capability_mask_over_manifest_envelopes",
            "source_expectation_from_input",
            "continuous_controls_scalars",
            "uncertainty_decoded",
            "span_pointers_into_input_text",
            "output_hash_commits_over_readouts",
            "no_long_form_json_decode",
            "deterministic_assembly",
            "open_vocabulary_atoms"
          ],
          testRefs: [
            "tests/intent-projector-contract.test.js",
            "tests/intent-projector-goldens.test.js"
          ],
          artifactManifestExpectation: {
            artifactId: "runtime.iph.task_contract_projector_v1",
            familyId: "intent-posterior",
            familyVersion: "v0",
            ownedArtifactClass: "runtime-model",
            modelId: "intent-controls-task-contract-projector-v1",
            modelClass: "hybrid",
            providerKind: "intentProjectorProvider.project",
            modelType: "task_contract_projection_head",
            runtimeKind: "bounded_readout_task_contract_projector",
            headRole: "intent_projector",
            modelBasePath: "assets/models/intent-controls-task-contract-projector-v1",
            manifestPath: "assets/models/intent-controls-task-contract-projector-v1/manifest.json",
            acceptanceSummaryPath: "assets/training/energy/intent-posterior/eval/intent-projector-acceptance.summary.v0.json",
            requiredHashFields: [
              "manifest.sha256",
              "weights.sha256",
              "projectorConfig.sha256",
              "acceptanceSummary.sha256"
            ]
          }
        }
      }),
      dualArtifactRetirement: {
        gateId: "intent-posterior.dual-artifact-retirement.v0",
        contractRequirements: [
          "no_canonical_consumer_reads_intent_posterior",
          "task_contract_canonical_engine_artifact",
          "reverse_adapter_legacy_only"
        ],
        testRefs: [
          "tests/intent-posterior-dual-artifact-retirement.test.js"
        ]
      },
      debts: []
    },
    concept_decomposition: {
      stageId: "concept_decomposition",
      order: 3,
      runtimeDefault: true,
      goal: "Decompose the TaskContract into a typed ConceptGraph of concepts, parts, and relations.",
      providerSeam: "decomposeTaskContract",
      current: currentView({
        behavior: "Emit a schema-valid ConceptGraph from TaskContract state using the loaded concept-graph-decomposer-v0 artifact when present and the locked decomposition ruleset otherwise.",
        artifact: "concept-graph-decomposer-v0 + decomposition-rules.v0",
        modelClass: "hybrid",
        implementationKind: "model_inference_or_deterministic_rules",
        aiKind: "concept_graph_decomposer",
        outputSpaceKind: "structured_graph",
        fallbackPolicy: "declared_alternative",
        model: {
          modelId: "concept-graph-decomposer-v0",
          modelType: "concept_graph_decomposer",
          headRole: "concept_decomposition",
          modelFamily: "concept-graph",
          runtimeKind: "cpu_js_structured_decoder",
          modelBasePath: "assets/models/concept-graph-decomposer-v0",
          manifestPath: "assets/models/concept-graph-decomposer-v0/manifest.json",
          availability: "repo",
          requiredForDefaultRun: false,
          allowedModelTypes: [
            "concept_graph_decomposer",
            "concept-graph-decomposer"
          ]
        },
        ruleset: {
          path: "assets/concept-graph/decomposition-rules.v0.json",
          vocabularyPath: "assets/concept-graph/part-vocabulary.v0.json"
        }
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    selection_priors: {
      stageId: "selection_priors",
      order: 4,
      runtimeDefault: true,
      goal: "Build the candidate pool and priors that seed synthesis and composition.",
      providerSeam: "diffusionBridgeProvider.infer",
      current: currentView({
        behavior: "Two first-class profiles select the implementation by which provider is wired: bridge (WebGPU tensor diffusion via dream-d1-to2-bridge-gpu-v1, 3-layer MLP denoiser with iterative_neural_x0 sampler over 4 timesteps) or index_retrieval (embed-first catalog retrieval with mandatory rerank). Under fallbackPolicy=blocked the bridge runtime hard-errors when no GPUDevice is available.",
        artifact: "dream-d1-to2-bridge-gpu-v1",
        modelClass: "hybrid",
        implementationKind: "model_inference_or_explicit_profile",
        aiKind: "bridge_energy_head_or_embed_retrieval",
        outputSpaceKind: "structured_graph",
        fallbackPolicy: "fail_fast",
        defaultProfile: "bridge",
        profiles: [
          {
            profileId: "bridge",
            implementation: "webgpu_bridge_diffusion",
            requires: { provider: "diffusionBridgeProvider" }
          },
          {
            profileId: "index_retrieval",
            implementation: "embed_first_retrieve_then_rerank",
            requires: { provider: "componentIndex" }
          }
        ],
        model: {
          modelId: "dream-d1-to2-bridge-gpu-v1",
          modelType: "webgpu-tensor-diffusion",
          headRole: "bridge_seed",
          modelFamily: "d1-to2-bridge",
          runtimeKind: "webgpu_tensor_diffusion",
          modelBasePath: "assets/models/d1-to2-bridge-gpu-v1",
          manifestPath: "assets/models/d1-to2-bridge-gpu-v1/manifest.json",
          availability: "repo",
          requiredForDefaultRun: true,
          allowedModelTypes: [
            "webgpu-tensor-diffusion",
            "webgpu_tensor_diffusion"
          ]
        },
        availableModels: [
          {
            modelId: "dream-d1-to2-bridge-diffusion-v0",
            modelType: "energy_row_head",
            modelFamily: "d1-to2-bridge",
            headRole: "bridge_seed",
            runtimeKind: "doppler_energy_head_webgpu_auto_cpu_fallback",
            modelBasePath: "assets/models/d1-to2-bridge-diffusion-v0",
            manifestPath: "assets/models/d1-to2-bridge-diffusion-v0/manifest.json",
            availability: "repo",
            requiredForDefaultRun: false,
            note: "Demoted to baseline/regression-detector role. MLP denoiser weights (3-layer 42->96->64->32 SiLU) ported verbatim from model.json into dream-d1-to2-bridge-gpu-v1; numerical parity asserted in tests/bridge-gpu-parity.test.js."
          }
        ],
        indexRetrieval: {
          algorithm: "embed_first_retrieve_then_rerank",
          indexPath: "assets/catalog-index/catalog.v0/index.json",
          retrievalModeDefault: "bruteforce",
          rerankModeDefault: "linear",
          topKDefault: 64,
          rerankTopKDefault: 16,
          structuredPriorsTopKDefault: 8,
          mandatoryRerank: true
        }
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    component_synthesis: {
      stageId: "component_synthesis",
      order: 5,
      runtimeDefault: true,
      goal: "Propose synthetic candidate components from deterministic seeds and prior context.",
      providerSeam: "synthesisProvider.synthesize",
      current: currentView({
        behavior: "Use a WebGPU tensor diffusion denoiser (dream-synthesis-mixer-gpu-v1) to score deterministic synth proposals derived from seed candidates and prior context. Under fallbackPolicy=blocked the synthesis runtime hard-errors when no GPUDevice is available.",
        artifact: "dream-synthesis-mixer-gpu-v1",
        modelClass: "hybrid",
        implementationKind: "model_inference",
        aiKind: "synthesis_energy_head",
        outputSpaceKind: "structured_graph",
        model: {
          modelId: "dream-synthesis-mixer-gpu-v1",
          modelType: "webgpu-tensor-diffusion",
          headRole: "synthesis_rank",
          modelFamily: "synthesis-mixer",
          runtimeKind: "webgpu_tensor_diffusion",
          modelBasePath: "assets/models/synthesis-mixer-gpu-v1",
          manifestPath: "assets/models/synthesis-mixer-gpu-v1/manifest.json",
          availability: "repo",
          requiredForDefaultRun: true,
          allowedModelTypes: [
            "webgpu-tensor-diffusion",
            "webgpu_tensor_diffusion"
          ]
        },
        availableModels: [
          {
            modelId: "dream-synthesis-mixer-diffusion-v0",
            modelType: "energy_row_head",
            headRole: "synthesis_rank",
            modelFamily: "synthesis-mixer",
            runtimeKind: "doppler_energy_head_webgpu_auto_cpu_fallback",
            modelBasePath: "assets/models/synthesis-mixer-diffusion-v0",
            manifestPath: "assets/models/synthesis-mixer-diffusion-v0/manifest.json",
            availability: "repo",
            requiredForDefaultRun: false,
            note: "Demoted to baseline/regression-detector role. MLP denoiser weights (60->192->128->40 SiLU) ported verbatim into dream-synthesis-mixer-gpu-v1; numerical parity asserted in tests/synthesis-gpu-parity.test.js."
          }
        ]
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    component_admission: {
      stageId: "component_admission",
      order: 6,
      runtimeDefault: true,
      goal: "Admit or reject synthesized candidates by schema, lineage, policy, and environment checks.",
      providerSeam: "SynthesisAdmissionRegistry.admitCandidates",
      current: currentView({
        behavior: "Deterministically admit or reject synthesized candidates by schema, lineage, policy, and environment checks.",
        artifact: "none",
        modelClass: "deterministic",
        implementationKind: "deterministic_algorithm",
        aiKind: "none",
        outputSpaceKind: "deterministic_algorithm"
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    compose: {
      stageId: "compose",
      order: 7,
      runtimeDefault: true,
      goal: "Compose, score, refine, and freeze the committed CompositionGraph.",
      providerSeam: "energyComposeRegistry.compose",
      current: currentView({
        behavior: "Use a WebGPU energy reranker (dream-ebrm-gpu-v1) over a 28-feature linear projection. The linear scoring head is dispatched as a per-candidate dot product on a real WebGPU device; under fallbackPolicy=blocked the runtime hard-errors when no device is available.",
        artifact: "dream-ebrm-gpu-v1",
        modelClass: "hybrid",
        implementationKind: "model_inference",
        aiKind: "compose_energy_head",
        outputSpaceKind: "structured_graph",
        fallbackPolicy: "fail_fast",
        defaultEngine: "energy_diffusion",
        availableEngines: ["energy_diffusion", "heuristic"],
        model: {
          modelId: "dream-ebrm-gpu-v1",
          modelType: "webgpu-energy-reranker",
          headRole: "compose_energy",
          modelFamily: "ebrm",
          runtimeKind: "webgpu_energy_reranker",
          modelBasePath: "assets/models/ebrm-gpu-v1",
          manifestPath: "assets/models/ebrm-gpu-v1/manifest.json",
          availability: "repo",
          requiredForDefaultRun: true,
          headRoleNote: "compose_energy",
          allowedModelTypes: [
            "webgpu-energy-reranker",
            "webgpu_energy_reranker"
          ]
        },
        availableModels: [
          {
            modelId: "dream-ebrm-diffusion-v0",
            modelType: "energy_row_head",
            modelFamily: "ebrm",
            headRole: "compose_energy",
            runtimeKind: "doppler_energy_head_webgpu_auto_cpu_fallback",
            modelBasePath: "assets/models/ebrm-diffusion-v0",
            manifestPath: "assets/models/ebrm-diffusion-v0/manifest.json",
            availability: "repo",
            requiredForDefaultRun: false,
            note: "Demoted to baseline/regression-detector role. Linear weights ported verbatim into dream-ebrm-gpu-v1; numerical parity asserted in tests/ebrm-gpu-parity.test.js. Diffusion denoiser MLP retained for training/eval workflows."
          }
        ]
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    experience_choreography: {
      stageId: "experience_choreography",
      order: 8,
      runtimeDefault: true,
      goal: "Derive presentation choreography from committed CG, TaskContract, and ConceptGraph.",
      providerSeam: "choreographComposition",
      current: currentView({
        behavior: "Deterministically map design intent archetype and view scope into an ExperienceGraph containing landmarks, discovery path, reveal wiring, viewport layers, motion beats, and affordances.",
        artifact: "experience-graph-rules.v0",
        modelClass: "deterministic",
        implementationKind: "deterministic_algorithm",
        aiKind: "none",
        outputSpaceKind: "structured_graph",
        fallbackPolicy: "fail_fast"
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    ui_compose: {
      stageId: "ui_compose",
      order: 9,
      runtimeDefault: true,
      goal: "Create UIGraphs for committed CG nodes using the configured UI composer.",
      providerSeam: "uiComposerProvider.compose",
      current: currentView({
        behavior: "Default runtime uses the WebGPU graph-generator artifact ui-composer-graph-webgpu-v1. The artifact runs the placement-aware UI graph denoiser as WebGPU tensor inference and decodes the output vector into a schema-valid UIGraph over the primitive vocabulary; missing model/inference failure is fail-fast.",
        artifact: "ui-composer-graph-webgpu-v1",
        modelClass: "hybrid",
        implementationKind: "model_inference",
        aiKind: "graph_generator_ui_composer",
        outputSpaceKind: "structured_graph",
        fallbackPolicy: "fail_fast",
        model: {
          modelId: "ui-composer-graph-webgpu-v1",
          modelType: "generative_uigraph_head",
          headRole: "ui_compose",
          modelFamily: "ui-composer",
          runtimeKind: "webgpu_graph_generator",
          modelBasePath: "assets/models/ui-composer-graph-webgpu-v1",
          manifestPath: "assets/models/ui-composer-graph-webgpu-v1/manifest.json",
          availability: "repo",
          requiredForDefaultRun: true,
          allowedModelTypes: [
            "generative_uigraph_head",
            "webgpu-graph-generator",
            "webgpu_graph_generator"
          ]
        },
        availableModels: [
          {
            modelId: "ui-composer-diffusion-v0",
            modelType: "energy_row_head",
            headRole: "ui_compose",
            modelFamily: "ui-composer",
            runtimeKind: "cpu_js_mlp",
            modelBasePath: "assets/models/ui-composer-diffusion-v0",
            manifestPath: "assets/models/ui-composer-diffusion-v0/manifest.json",
            availability: "repo",
            requiredForDefaultRun: false,
            note: "Demoted to baseline/regression-detector role. Placement-aware MLP denoiser weights (169->192->128->80 SiLU) ported verbatim into ui-composer-graph-webgpu-v1; numerical parity asserted in tests/ui-composer-gpu-parity.test.js."
          },
          {
            modelId: "ui-composer-static-v0",
            modelType: "static_template",
            runtimeKind: "static_template",
            availability: "repo",
            requiredForDefaultRun: false,
            note: "Legacy static-template composer; importable as `compose` but not selected by app.js."
          }
        ]
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    ui_energy: {
      stageId: "ui_energy",
      order: 10,
      runtimeDefault: false,
      goal: "Score UIGraph candidates for layout quality and binding validity when explicitly wired.",
      providerSeam: "scoreUIGraphEnergy",
      current: currentView({
        behavior: "Score UIGraph candidates with a 14-feature linear model when explicitly wired.",
        artifact: "dream-ui-ebrm-diffusion-v0",
        modelClass: "linear",
        implementationKind: "tooling_model",
        aiKind: "linear_energy_model",
        outputSpaceKind: "continuous_vector",
        model: {
          modelId: "dream-ui-ebrm-diffusion-v0",
          modelType: "ui-ebrm-linear",
          modelFamily: "ui-ebrm",
          runtimeKind: "ui_feature_linear_energy",
          modelBasePath: "assets/models/ui-ebrm-diffusion-v0",
          manifestPath: "assets/models/ui-ebrm-diffusion-v0/manifest.json",
          availability: "repo",
          requiredForDefaultRun: false
        }
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    compile_eg: {
      stageId: "compile_eg",
      order: 11,
      runtimeDefault: true,
      goal: "Compile committed CG into the explicit EffectGraph.",
      providerSeam: "compileCGtoEG",
      current: currentView({
        behavior: "Deterministically compile committed CG into an explicit EffectGraph.",
        artifact: "none",
        modelClass: "deterministic",
        implementationKind: "deterministic_algorithm",
        aiKind: "none",
        outputSpaceKind: "deterministic_algorithm"
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    check_policy: {
      stageId: "check_policy",
      order: 12,
      runtimeDefault: true,
      goal: "Validate EG against policy and emit Receipt or Trace.",
      providerSeam: "check",
      current: currentView({
        behavior: "Deterministically validate EG against policy and emit Receipt or Trace.",
        artifact: "none",
        modelClass: "deterministic",
        implementationKind: "deterministic_algorithm",
        aiKind: "none",
        outputSpaceKind: "deterministic_algorithm"
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    dispatch: {
      stageId: "dispatch",
      order: 13,
      runtimeDefault: true,
      goal: "Execute effects only through receipt-bound dispatch.",
      providerSeam: "EffectDispatcher.dispatch",
      current: currentView({
        behavior: "Execute effects only through receipt-bound dispatch.",
        artifact: "none",
        modelClass: "deterministic",
        implementationKind: "deterministic_algorithm",
        aiKind: "none",
        outputSpaceKind: "deterministic_algorithm"
      }),
      targetSameAsCurrent: true,
      debts: []
    },
    hydrate: {
      stageId: "hydrate",
      order: 14,
      runtimeDefault: true,
      goal: "Bind outcomes back into the CG and render the hydrated experience.",
      providerSeam: "bindEffectOutcomesToCG",
      current: currentView({
        behavior: "Bind effect outcomes back into the CG and render the hydrated experience.",
        artifact: "none",
        modelClass: "deterministic",
        implementationKind: "deterministic_algorithm",
        aiKind: "none",
        outputSpaceKind: "deterministic_algorithm"
      }),
      targetSameAsCurrent: true,
      debts: []
    }
  }
});

function rawPipelineConfigStage(stageId, config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  const stage = config?.stages?.[String(stageId || "")] || null;
  if (!stage) throw new Error(`pipelineConfigStage: unknown stageId (${String(stageId || "")})`);
  return stage;
}

export function stageCurrent(stage) {
  return stage?.current || {};
}

export function stageTarget(stage) {
  if (stage?.targetSameAsCurrent === true) return stageCurrent(stage);
  return stage?.target || {};
}

function compatibilityOpenness(stage) {
  const placeholderDebt = debtByKind(stage, "openness_placeholder");
  const current = stageCurrent(stage);
  return {
    outputSpaceKind: current.outputSpaceKind,
    placeholderForOpenness: !!placeholderDebt,
    ...(placeholderDebt
      ? {
          placeholderReason: placeholderDebt.reason,
          openReplacementPlan: placeholderDebt.retirementCondition
        }
      : {})
  };
}

function compatibilityStage(stage) {
  const current = stageCurrent(stage);
  return {
    ...stage,
    modelClass: current.modelClass,
    implementationKind: current.implementationKind,
    aiKind: current.aiKind,
    model: current.model,
    availableModels: current.availableModels,
    runtimeConfigOverride: current.runtimeConfigOverride,
    indexRetrieval: current.indexRetrieval,
    defaultProfile: current.defaultProfile,
    profiles: current.profiles,
    defaultEngine: current.defaultEngine,
    availableEngines: current.availableEngines,
    controlPath: current.controlPath,
    openness: compatibilityOpenness(stage)
  };
}

export function pipelineConfigStage(stageId, config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  return compatibilityStage(rawPipelineConfigStage(stageId, config));
}

export function clonePipelineConfig(config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  return cloneJSON(config);
}

export function pipelineConfigStages(config = DREAM_DEFAULT_PIPELINE_CONFIG, { compatibility = false } = {}) {
  const stages = Object.values(config?.stages || {}).sort((a, b) => a.order - b.order);
  return compatibility ? stages.map(compatibilityStage) : stages;
}

export function pipelineStageDeltas(stage) {
  if (stage?.targetSameAsCurrent === true) return [];
  const current = stageCurrent(stage);
  const target = stageTarget(stage);
  const deltas = [];
  for (const field of PIPELINE_COMPARISON_FIELDS) {
    if (JSON.stringify(current?.[field]) !== JSON.stringify(target?.[field])) {
      deltas.push({
        field,
        current: current?.[field] ?? null,
        target: target?.[field] ?? null
      });
    }
  }
  return deltas;
}

export function pipelineDeltaStages(config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  return pipelineConfigStages(config)
    .map((stage) => ({ stage, deltas: pipelineStageDeltas(stage) }))
    .filter((row) => row.deltas.length > 0);
}

export function pipelineDebtStages(config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  const rows = [];
  for (const stage of pipelineConfigStages(config)) {
    for (const row of stage.debts || []) rows.push({ stageId: stage.stageId, ...row });
  }
  rows.sort((a, b) => (
    String(a.kind).localeCompare(String(b.kind)) ||
    String(a.since).localeCompare(String(b.since)) ||
    String(a.stageId).localeCompare(String(b.stageId))
  ));
  return rows;
}

export function pipelineAcceptanceGates(config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  const rows = [];
  for (const stage of pipelineConfigStages(config)) {
    const target = stageTarget(stage);
    if (target?.acceptanceGate) {
      rows.push({
        stageId: stage.stageId,
        scope: "target",
        ...target.acceptanceGate
      });
    }
    if (stage?.dualArtifactRetirement) {
      rows.push({
        stageId: stage.stageId,
        scope: "dualArtifactRetirement",
        ...stage.dualArtifactRetirement
      });
    }
  }
  rows.sort((a, b) => (
    String(a.stageId).localeCompare(String(b.stageId)) ||
    String(a.scope).localeCompare(String(b.scope)) ||
    String(a.gateId).localeCompare(String(b.gateId))
  ));
  return rows;
}

export function opennessPlaceholderStages(config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  return pipelineDebtStages(config)
    .filter((row) => row.kind === "openness_placeholder")
    .map((row) => {
      const stage = rawPipelineConfigStage(row.stageId, config);
      return {
        stageId: row.stageId,
        outputSpaceKind: stageCurrent(stage).outputSpaceKind,
        placeholderReason: row.reason || "",
        openReplacementPlan: row.retirementCondition || ""
      };
    });
}

const selectionCurrent = stageCurrent(rawPipelineConfigStage("selection_priors"));
export const DEFAULT_SELECTION_PRIORS_TOP_K =
  selectionCurrent.indexRetrieval.topKDefault;
export const DEFAULT_SELECTION_PRIORS_RERANK_TOP_K =
  selectionCurrent.indexRetrieval.rerankTopKDefault;
export const DEFAULT_SELECTION_PRIORS_STRUCTURED_TOP_K =
  selectionCurrent.indexRetrieval.structuredPriorsTopKDefault;
export const DEFAULT_SELECTION_PRIORS_RETRIEVAL_MODE =
  selectionCurrent.indexRetrieval.retrievalModeDefault;
export const DEFAULT_SELECTION_PRIORS_RERANK_MODE =
  selectionCurrent.indexRetrieval.rerankModeDefault;

export function runtimeAssetPathsFromPipelineConfig(config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  const paths = [];
  const push = (relPath) => {
    const value = String(relPath || "").trim();
    if (value && !paths.includes(value)) paths.push(value);
  };

  for (const stage of pipelineConfigStages(config)) {
    const model = stageCurrent(stage).model;
    if (model?.requiredForDefaultRun) push(model.manifestPath);
  }

  push(config?.controls?.themeSpacePath);
  push(config?.controls?.catalogIndexPath);
  push(config?.controls?.catalogManifestsLockPath);
  return paths;
}

export function conditionalRuntimeAssetPathsFromPipelineConfig(config = DREAM_DEFAULT_PIPELINE_CONFIG) {
  return [
    config?.controls?.iphRolloutEvalsPath,
    config?.controls?.taskFrameAssetPath
  ]
    .map((v) => String(v || "").trim())
    .filter(Boolean);
}
