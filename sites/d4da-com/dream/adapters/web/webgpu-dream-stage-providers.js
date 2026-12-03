import { sha256HexJSON, sha256HexString } from "../../core/util/hash.js";
import { clamp01, cloneJSON, isObj, toFinite } from "../../core/util/helpers.js";
import { sigmoid } from "../../core/models/linear.js";
import {
  scoreLinearHeadByFeatureMap,
  validateLinearEbrmModel
} from "../../core/ebrm/linear-model.js";
import { composeWithLinearEbrm } from "../../core/runtime/compose-with-ebrm.js";
import {
  buildBridgeDenoiserConditionVector,
  buildDiffusionBridgeFeatureVector,
  validateDiffusionBridgeModel
} from "../../core/runtime/energy-bridge-model.js";
import {
  alignSynthesisFeaturesByModelOrder,
  buildSeededSynthesisProposalRows,
  buildSynthesisDenoiserConditionVector,
  proposalFromScoredSynthesisRow,
  validateSynthesisMixerModel
} from "../../core/runtime/synthesis-model.js";
import { intentControlsFromTaskContract } from "../../core/runtime/task-contract-adapter.js";
import {
  applyControls,
  buildConditionVector,
  decodeUIGraphVector,
  deterministicNoise
} from "../../core/runtime/ui-composer.js";
import { assertUIGraphPlacement } from "../../core/runtime/uigraph-shape.js";
import { createWebMlpDiffusionRunner } from "./webgpu-mlp-diffusion-runner.js";
import { createWebEnergyRerankerRunner } from "./webgpu-energy-reranker-runner.js";

async function fetchJSON(url, label) {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`${label}: fetch failed ${res.status} ${url}`);
  return await res.json();
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeHash(value, label) {
  if (typeof value === "string" && value) return { alg: "sha256", hex: String(value) };
  if (isObj(value) && typeof value.hex === "string" && value.hex) return { alg: "sha256", hex: String(value.hex) };
  throw new Error(`${label}: expected sha256 hash string/object`);
}

function createMulberry32(seed) {
  let t = seed >>> 0;
  return function next() {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeCandidateId(candidate) {
  const explicit = String(candidate?.candidateId || "").trim();
  if (explicit) return explicit;
  const componentId = String(candidate?.componentId || "").trim();
  const version = String(candidate?.version || "").trim();
  return componentId && version ? `${componentId}@${version}` : "";
}

function normalizeBridgeCandidate(candidate, datasetId = "") {
  const candidateId = normalizeCandidateId(candidate);
  const [componentIdFromId, versionFromId] = candidateId.includes("@")
    ? candidateId.split("@")
    : ["", ""];
  return {
    candidateId,
    componentId: String(candidate?.componentId || componentIdFromId || ""),
    version: String(candidate?.version || versionFromId || ""),
    score: clamp01(candidate?.score),
    stage: String(candidate?.stage || "bridge"),
    datasetId: String(candidate?.datasetId || datasetId || ""),
    displayName: String(candidate?.displayName || candidate?.componentId || ""),
    tags: safeArray(candidate?.tags).map(String),
    effectsEnvelope: safeArray(candidate?.effectsEnvelope || candidate?.effects?.envelope).map(String)
  };
}

function candidatePoolFromRegistry({ componentRegistry, policy, envCaps }) {
  if (!componentRegistry || typeof componentRegistry.listAdmissible !== "function") {
    throw new Error("webgpu bridge provider: componentRegistry.listAdmissible required");
  }
  const { manifests } = componentRegistry.listAdmissible({ policy, envCaps });
  const out = [];
  for (const manifest of safeArray(manifests)) {
    if (!manifest) continue;
    const ports = safeArray(manifest?.ports);
    const inPorts = ports
      .filter((p) => String(p?.direction || "").toLowerCase() === "in")
      .map((p) => ({ portId: String(p?.portId || ""), type: String(p?.type || "") }));
    const outPorts = ports
      .filter((p) => String(p?.direction || "").toLowerCase() === "out")
      .map((p) => ({ portId: String(p?.portId || ""), type: String(p?.type || "") }));
    out.push({
      candidateId: `${String(manifest?.componentId || "")}@${String(manifest?.version || "")}`,
      componentId: String(manifest?.componentId || ""),
      version: String(manifest?.version || ""),
      displayName: String(manifest?.displayName || manifest?.componentId || ""),
      tags: safeArray(manifest?.tags).map(String),
      effectsEnvelope: safeArray(manifest?.effects?.envelope).map(String),
      inPorts,
      outPorts
    });
  }
  return out;
}

function alignFeatureVector(model, featureMap) {
  return safeArray(model.featureIds).map((id) => clamp01(toFinite(featureMap.get(String(id)), 0)));
}

function dot(weights, features) {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += Number(weights[i] || 0) * Number(features[i] || 0);
  return sum;
}

function noisyFeatureVector({ baseVec, head, seedMaterial }) {
  const rngSeed = parseInt(sha256HexJSON(seedMaterial).slice(0, 8), 16) >>> 0;
  const rng = createMulberry32(rngSeed);
  const initNoiseScale = Number(head?.sampler?.initNoiseScale || 0);
  return {
    rngSeed,
    vector: baseVec.map((v) => clamp01(v + (((rng() * 2) - 1) * initNoiseScale)))
  };
}

function modelHashFromManifest(manifest) {
  return normalizeHash(manifest?.modelHash || manifest?.artifactHash, "webgpu provider modelHash");
}

export async function createWebgpuDiffusionBridgeProvider({
  modelBaseUrl,
  sourceModelUrl,
  device = null
} = {}) {
  const [sourceModel, runner] = await Promise.all([
    fetchJSON(sourceModelUrl, "webgpu bridge source model"),
    createWebMlpDiffusionRunner({
      modelBaseUrl,
      expectedRunnerId: "dream.webgpu.bridge-diffusion.v0",
      stage: "selection_priors",
      device
    })
  ]);
  const validated = validateDiffusionBridgeModel(sourceModel, { allowLinearizedDiffusion: true });
  const head = validated.diffusionHead;
  if (!head) throw new Error("webgpu bridge provider: source model missing diffusion head");
  const providerModelId = String(runner.manifest?.modelId || "dream-d1-to2-bridge-gpu-v1");
  const providerModelHash = modelHashFromManifest(runner.manifest);

  return {
    modelId: providerModelId,
    modelHash: providerModelHash,
    hasWebgpuTensorModel: true,

    async infer({
      intentText,
      nowIso,
      policy,
      envCaps,
      taskContract,
      componentRegistry,
      candidatePool = null,
      datasetId = ""
    } = {}) {
      if (!isObj(taskContract)) throw new Error("webgpu bridge provider: taskContract object required");
      if (!isObj(policy)) throw new Error("webgpu bridge provider: policy object required");
      if (!isObj(envCaps)) throw new Error("webgpu bridge provider: envCaps object required");
      const pool = safeArray(candidatePool).length
        ? safeArray(candidatePool)
        : candidatePoolFromRegistry({ componentRegistry, policy, envCaps });
      if (!pool.length) throw new Error("webgpu bridge provider: candidate pool must not be empty");

      const conditionVec = buildBridgeDenoiserConditionVector({
        taskContract,
        conditionFeatureIds: head.inputSchema.conditionFeatureIds,
        labels: { isGoldSeed: false, isHardNegative: false }
      });
      const rowState = [];
      const initialFlat = [];
      for (const candidate of pool) {
        const cid = normalizeCandidateId(candidate);
        const componentId = String(candidate?.componentId || "");
        const version = String(candidate?.version || "");
        if (!cid || !componentId || !version) continue;
        const featureMap = buildDiffusionBridgeFeatureVector({
          taskContract,
          policy,
          envCaps,
          candidate,
          datasetId
        });
        const baseVec = alignFeatureVector(validated, featureMap);
        const seedMaterial = {
          stage: "d1_to2_bridge",
          modelId: providerModelId,
          candidateId: cid,
          intentText: String(intentText || ""),
          policy: {
            network: String(policy?.modes?.network || ""),
            execution: String(policy?.modes?.execution || "")
          },
          envSupportedEffectTypes: safeArray(envCaps?.supportedEffectTypes).map(String).sort()
        };
        const noisy = noisyFeatureVector({ baseVec, head, seedMaterial });
        rowState.push({ candidate, featureMap, rngSeed: noisy.rngSeed });
        initialFlat.push(...noisy.vector);
      }

      if (!rowState.length) throw new Error("webgpu bridge provider: no valid candidate rows");
      const timesteps = head.sampler.timesteps.slice().sort((a, b) => b - a);
      const blend = head.sampler.blend;
      const denoisedFlat = await runner.denoise({
        features: initialFlat,
        conditionVec,
        timesteps,
        blend
      });
      const receipt = runner.emitReceipt({
        features: initialFlat,
        conditionVec,
        timesteps,
        blend,
        denoised: denoisedFlat,
        sampling: { seed: sha256HexJSON({ intentText, nowIso, rowCount: rowState.length }).slice(0, 8) }
      });

      const scored = rowState.map((row, i) => {
        const start = i * head.outputDim;
        const scoreVec = denoisedFlat.slice(start, start + head.outputDim).map((v) => Number(Number(v).toFixed(9)));
        const score = sigmoid(dot(validated.weights, scoreVec) + validated.bias);
        const diffusionInference = {
          mode: "webgpu_tensor_diffusion_sampler",
          samplerType: head.sampler.type,
          scheduleType: String(head?.artifactContract?.scheduleType || "vp"),
          timesteps,
          steps: timesteps.length,
          seed: row.rngSeed,
          outputHash: {
            alg: "sha256",
            hex: sha256HexJSON({ seed: row.rngSeed, timesteps, sampledVector: scoreVec })
          },
          targetSchemaHash: head.artifactContract.targetSchemaHash,
          conditionSchemaHash: head.artifactContract.conditionSchemaHash,
          modelHash: providerModelHash,
          artifactHash: runner.manifest.artifactHash
        };
        return {
          candidate: normalizeBridgeCandidate(row.candidate, datasetId),
          score: Number(score.toFixed(9)),
          featureMap: row.featureMap,
          diffusionInference
        };
      });

      scored.sort((a, b) => (b.score - a.score) || a.candidate.candidateId.localeCompare(b.candidate.candidateId));
      const admissiblePrimitivePool = scored.slice(0, validated.maxPool).map((row) => ({
        ...row.candidate,
        score: row.score,
        stage: "bridge",
        diffusionInference: row.diffusionInference
      }));
      const density = clamp01(taskContract?.designIntent?.density);
      const dynamicTopK = Math.max(
        1,
        Math.min(
          validated.defaultTopK,
          Math.round(2 + (density * Math.max(0, validated.defaultTopK - 2)))
        )
      );
      const seedConstraints = {
        schemaVersion: 1,
        strategy: "topk_min_score",
        topK: dynamicTopK,
        minScore: validated.minScore,
        stages: ["bridge"]
      };
      const goldSeedSet = [];
      for (const row of admissiblePrimitivePool) {
        if (goldSeedSet.length >= seedConstraints.topK) break;
        if (row.score < seedConstraints.minScore) continue;
        goldSeedSet.push(row.candidateId);
      }
      if (!goldSeedSet.length && admissiblePrimitivePool.length) goldSeedSet.push(admissiblePrimitivePool[0].candidateId);
      const hardNegativeSeedSet = admissiblePrimitivePool
        .filter((row) => !goldSeedSet.includes(row.candidateId))
        .slice(0, Math.max(0, seedConstraints.topK - goldSeedSet.length))
        .map((row) => row.candidateId);
      const createdAt = String(nowIso || new Date().toISOString());

      return {
        schemaVersion: 1,
        bridgeModelId: providerModelId,
        bridgeModelHash: providerModelHash,
        createdAt,
        intentTextHash: { alg: "sha256", hex: sha256HexString(String(taskContract?.goal || intentText || "")) },
        admissiblePrimitivePool,
        goldSeedSet,
        hardNegativeSeedSet,
        seedConstraints,
        constraints: seedConstraints,
        provenance: {
          bridgeType: "d1_to2_seed_selector",
          modelId: providerModelId,
          sampling: {
            mode: "webgpu_tensor_diffusion_sampler",
            samplerType: head.sampler.type,
            scheduleType: String(head?.artifactContract?.scheduleType || "vp"),
            targetSchemaHash: head.artifactContract.targetSchemaHash,
            conditionSchemaHash: head.artifactContract.conditionSchemaHash,
            receipt
          },
          outputHash: {
            alg: "sha256",
            hex: sha256HexJSON({ pool: admissiblePrimitivePool, goldSeedSet, seedConstraints })
          }
        }
      };
    }
  };
}

export async function createWebgpuUIComposerProvider({
  modelBaseUrl,
  device = null
} = {}) {
  const runner = await createWebMlpDiffusionRunner({
    modelBaseUrl,
    expectedRunnerId: "dream.webgpu.ui-composer-graph.v0",
    stage: "ui_compose",
    device
  });
  const providerModelId = String(runner.manifest?.modelId || "ui-composer-graph-webgpu-v1");
  const providerModelHash = modelHashFromManifest(runner.manifest);

  return {
    modelId: providerModelId,
    modelHash: providerModelHash,
    hasWebgpuTensorModel: true,
    hasDiffusionModel: true,

    async compose({
      cgNode,
      controls,
      dataSchema,
      seed = 0,
      intentText = "",
      conceptGraph = null
    } = {}) {
      if (!isObj(cgNode)) throw new Error("webgpu ui composer: cgNode required");
      const componentId = String(cgNode.componentId || "");
      const nodeId = String(cgNode.nodeId || "");
      const outputDim = runner.artifact.architecture.outputDim;
      const conditionVec = buildConditionVector(componentId, controls, dataSchema, intentText, conceptGraph);
      const initSeed = parseInt(
        sha256HexJSON({ componentId, controls, intentText: String(intentText || ""), seed: Number(seed) || 0 }).slice(0, 8),
        16
      ) >>> 0;
      const init = deterministicNoise(outputDim, initSeed, Number(runner.manifest?.sampler?.initNoiseScale || 0.15));
      const timesteps = safeArray(runner.manifest?.sampler?.timesteps).slice().sort((a, b) => b - a);
      const blend = Number(runner.manifest?.sampler?.blend || 0.65);
      const denoised = await runner.denoise({
        features: init,
        conditionVec,
        timesteps,
        blend
      });
      let root = decodeUIGraphVector(denoised, outputDim);
      if (isObj(controls)) root = applyControls(root, controls);
      const provenance = {
        modelId: providerModelId,
        modelHash: providerModelHash,
        inferenceMethod: "webgpu_tensor_diffusion",
        receipt: runner.emitReceipt({
          features: init,
          conditionVec,
          timesteps,
          blend,
          denoised,
          sampling: { seed: initSeed }
        })
      };
      const graph = assertUIGraphPlacement({
        uiGraphId: `uig_${sha256HexJSON({ nodeId, componentId, root }).slice(0, 12)}`,
        cgNodeId: nodeId,
        root: cloneJSON(root),
        provenance
      });
      graph.uiGraphId = `uig_${sha256HexJSON({ nodeId, componentId, root: graph.root }).slice(0, 12)}`;
      return graph;
    }
  };
}

export async function createWebgpuSynthesisProvider({
  modelBaseUrl,
  sourceModelUrl,
  device = null,
  maxCandidates = 16
} = {}) {
  const [sourceModel, runner] = await Promise.all([
    fetchJSON(sourceModelUrl, "webgpu synthesis source model"),
    createWebMlpDiffusionRunner({
      modelBaseUrl,
      expectedRunnerId: "dream.webgpu.synthesis-diffusion.v0",
      stage: "component_synthesis",
      device
    })
  ]);
  const validated = validateSynthesisMixerModel(sourceModel, { allowLinearizedDiffusion: true });
  const head = validated.diffusionHead;
  if (!head) throw new Error("webgpu synthesis provider: source model missing diffusion head");
  const providerModelId = String(runner.manifest?.modelId || "dream-synthesis-mixer-gpu-v1");
  const providerModelHash = modelHashFromManifest(runner.manifest);

  return {
    modelId: providerModelId,
    modelHash: providerModelHash,
    hasWebgpuTensorModel: true,

    async synthesize({
      nowIso,
      intentText,
      policy,
      envCaps,
      componentRegistry,
      taskContract,
      conceptGraph,
      intentControls,
      seeds,
      selectionPriors,
      seedSetHash,
      seedPolicyHash
    } = {}) {
      const resolvedControls = taskContract
        ? intentControlsFromTaskContract(taskContract)
        : (intentControls || null);
      const salt = sha256HexJSON({
        nowIso: String(nowIso || ""),
        priorsId: selectionPriors?.priorsId || null,
        seedSetHash: seedSetHash?.hex || null,
        seedPolicyHash: seedPolicyHash?.hex || null
      });
      const rows = buildSeededSynthesisProposalRows({
        seeds,
        intentControls: resolvedControls,
        policy,
        envCaps,
        componentRegistry,
        model: validated,
        maxSeedsForMerge: 4,
        salt
      });
      if (!rows.length) {
        return {
          schemaVersion: 1,
          candidates: [],
          provenance: {
            modelId: providerModelId,
            modelHash: providerModelHash,
            outputHash: {
              alg: "sha256",
              hex: sha256HexJSON({ candidates: [] })
            }
          }
        };
      }

      const initialFlat = [];
      const conditionFlat = [];
      const rowState = [];
      for (const row of rows) {
        const featureVec = alignSynthesisFeaturesByModelOrder({
          model: validated,
          featureMap: row.featureMap
        }).map((v) => clamp01(v));
        const conditionVec = buildSynthesisDenoiserConditionVector({
          featureMap: row.featureMap,
          conditionFeatureIds: head.inputSchema.conditionFeatureIds
        });
        const noisy = noisyFeatureVector({
          baseVec: featureVec,
          head,
          seedMaterial: row.seedMaterial
        });
        rowState.push({ row, rngSeed: noisy.rngSeed });
        initialFlat.push(...noisy.vector);
        conditionFlat.push(...conditionVec);
      }

      const timesteps = head.sampler.timesteps.slice().sort((a, b) => b - a);
      const blend = head.sampler.blend;
      const denoisedFlat = await runner.denoise({
        features: initialFlat,
        conditionVec: conditionFlat,
        timesteps,
        blend
      });
      const receipt = runner.emitReceipt({
        features: initialFlat,
        conditionVec: conditionFlat,
        timesteps,
        blend,
        denoised: denoisedFlat,
        sampling: {
          seed: sha256HexJSON({
            intentText: String(intentText || ""),
            seedIds: safeArray(seeds).map((seed) => String(seed?.candidateId || "")).filter(Boolean)
          }).slice(0, 8)
        }
      });

      const proposals = rowState.map((state, i) => {
        const start = i * head.outputDim;
        const scoreVec = denoisedFlat.slice(start, start + head.outputDim).map((v) => Number(Number(v).toFixed(9)));
        const score = sigmoid(dot(validated.weights, scoreVec) + validated.bias);
        const diffusionInference = {
          mode: "webgpu_tensor_diffusion_sampler",
          samplerType: head.sampler.type,
          scheduleType: String(head?.artifactContract?.scheduleType || "vp"),
          timesteps,
          steps: timesteps.length,
          seed: state.rngSeed,
          outputHash: {
            alg: "sha256",
            hex: sha256HexJSON({ seed: state.rngSeed, timesteps, sampledVector: scoreVec })
          },
          targetSchemaHash: head.artifactContract.targetSchemaHash,
          conditionSchemaHash: head.artifactContract.conditionSchemaHash,
          modelHash: providerModelHash,
          artifactHash: runner.manifest.artifactHash
        };
        return proposalFromScoredSynthesisRow({
          row: state.row,
          score,
          diffusionInference
        });
      });

      const modelMaxCandidates = Number.isFinite(validated?.maxCandidates)
        ? Number(validated.maxCandidates)
        : Number.POSITIVE_INFINITY;
      const cap = Math.max(
        1,
        Math.min(64, Math.min(Math.floor(Number(maxCandidates) || 16), Math.floor(modelMaxCandidates)))
      );
      const minScore = clamp01(validated?.minScore);
      const ranked = proposals
        .sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId))
        .filter((proposal) => proposal.score >= minScore)
        .slice(0, cap);

      return {
        schemaVersion: 1,
        candidates: ranked,
        provenance: {
          modelId: providerModelId,
          modelHash: providerModelHash,
          sourceModelId: validated.modelId,
          sourceModelHash: validated.modelHash || null,
          promptHash: {
            alg: "sha256",
            hex: sha256HexJSON({
              task: "dream.e_synth.webgpu_diffusion_sampler",
              intentText: String(intentText || ""),
              seedIds: safeArray(seeds).map((seed) => String(seed?.candidateId || "")).filter(Boolean),
              minScore,
              cap
            })
          },
          sampling: {
            mode: "webgpu_tensor_diffusion_sampler",
            samplerType: head.sampler.type,
            scheduleType: String(head?.artifactContract?.scheduleType || "vp"),
            targetSchemaHash: head.artifactContract.targetSchemaHash,
            conditionSchemaHash: head.artifactContract.conditionSchemaHash,
            receipt
          },
          outputHash: {
            alg: "sha256",
            hex: sha256HexJSON({
              candidateIds: ranked.map((r) => r.candidateId),
              scores: ranked.map((r) => r.score),
              diffusionOutputs: ranked.map((r) => ({
                candidateId: r.candidateId,
                outputHash: r?.diffusionInference?.outputHash?.hex || null
              }))
            })
          }
        }
      };
    }
  };
}

function featureArrayForIds({ featureMap, featureIds }) {
  return safeArray(featureIds).map((id) => Number(featureMap.get(String(id)) || 0));
}

export async function createWebgpuEnergyComposeProvider({
  modelBaseUrl,
  sourceModelUrl,
  device = null
} = {}) {
  const [sourceModel, runner] = await Promise.all([
    fetchJSON(sourceModelUrl, "webgpu compose source model"),
    createWebEnergyRerankerRunner({ modelBaseUrl, device })
  ]);
  const validated = validateLinearEbrmModel(sourceModel, { allowMissingDiffusionHead: true });
  const providerModelId = String(runner.manifest?.modelId || "dream-ebrm-gpu-v1");
  const providerModelHash = modelHashFromManifest(runner.manifest);
  const mainFeatureIds = safeArray(validated.featureIds).map(String);
  const treeFeatureIds = safeArray(validated.treeHead?.featureIds).map(String);
  const consistencyFeatureIds = safeArray(validated.consistencyHead?.featureIds).map(String);
  const localFeatureIds = safeArray(validated.localHead?.featureIds).map(String);

  const energyScorer = {
    async score({ featureMap } = {}) {
      if (!(featureMap instanceof Map)) {
        throw new Error("webgpu compose scorer: featureMap (Map) required");
      }
      const features = featureArrayForIds({ featureMap, featureIds: mainFeatureIds });
      const energies = await runner.score({ features });
      return {
        mainEnergy: Number(energies[0] || 0),
        treeHeadEnergy: treeFeatureIds.length
          ? Number(scoreLinearHeadByFeatureMap({ head: validated.treeHead, featureMap }))
          : 0,
        consistencyHeadEnergy: consistencyFeatureIds.length
          ? Number(scoreLinearHeadByFeatureMap({ head: validated.consistencyHead, featureMap }))
          : 0,
        receipt: runner.emitReceipt({ features, energies })
      };
    },
    async scoreLocal({ rows } = {}) {
      return {
        rows: safeArray(rows).map((row) => ({
          rowId: String(row?.rowId || ""),
          score: localFeatureIds.length
            ? Number(scoreLinearHeadByFeatureMap({ head: validated.localHead, featureMap: row?.featureMap }))
            : 0
        }))
      };
    }
  };

  return {
    modelId: providerModelId,
    modelHash: providerModelHash,
    hasWebgpuEnergyModel: true,

    async compose({
      intentText,
      nowIso,
      origin,
      policy,
      priors,
      componentRegistry,
      taskContract,
      conceptGraph,
      intentControls,
      synthesis
    } = {}) {
      if (!componentRegistry) throw new Error("webgpu energy compose provider: componentRegistry required");
      const resolvedIntentControls = taskContract
        ? intentControlsFromTaskContract(taskContract)
        : (intentControls || null);
      const composed = await composeWithLinearEbrm({
        intentText: String(intentText || ""),
        nowIso,
        origin: String(origin || ""),
        policy,
        priors: cloneJSON(priors),
        componentRegistry,
        linearModel: validated,
        intentControls: resolvedIntentControls,
        taskContract,
        conceptGraph,
        energyScorer,
        searchProfile: "auto"
      });
      const baseComposition = isObj(composed?.composition) ? composed.composition : {};
      return {
        ...composed,
        composition: {
          ...baseComposition,
          mode: "webgpu_energy_compose",
          modelId: providerModelId,
          modelHash: providerModelHash,
          sourceModelId: validated.modelId,
          sourceModelHash: validated.modelHash || null
        }
      };
    }
  };
}
