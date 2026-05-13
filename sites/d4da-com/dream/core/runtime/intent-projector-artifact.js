import { createIntentProjectorProvider } from "./intent-projector.js";
import { validateTaskFrameAsset } from "./task-frame-asset.js";
import { isObj } from "../util/helpers.js";

const MODEL_ID = "intent-controls-task-contract-projector-v1";
const MODEL_TYPE = "task_contract_projection_head";
const PROVIDER_KIND = "intentProjectorProvider.project";

function assertObject(value, label) {
  if (!isObj(value)) throw new Error(`${label}: object required`);
}

function assertString(value, label) {
  if (!String(value || "")) throw new Error(`${label}: non-empty string required`);
}

function normalizeHash(value, label) {
  if (isObj(value) && value.alg === "sha256" && /^[0-9a-f]{64}$/.test(String(value.hex || ""))) {
    return { alg: "sha256", hex: String(value.hex) };
  }
  if (typeof value === "string" && /^[0-9a-f]{64}$/.test(value)) {
    return { alg: "sha256", hex: value };
  }
  throw new Error(`${label}: sha256 hash required`);
}

function assertModelIdentity(manifest, weights, projectorConfig) {
  assertString(manifest.modelId, "intent projector manifest.modelId");
  if (manifest.modelId !== MODEL_ID) {
    throw new Error(`intent projector manifest.modelId must be ${MODEL_ID}`);
  }
  if (manifest.modelType !== MODEL_TYPE) {
    throw new Error(`intent projector manifest.modelType must be ${MODEL_TYPE}`);
  }
  if (manifest.providerKind !== PROVIDER_KIND) {
    throw new Error(`intent projector manifest.providerKind must be ${PROVIDER_KIND}`);
  }
  if (weights.modelId !== manifest.modelId) {
    throw new Error("intent projector weights.modelId must match manifest.modelId");
  }
  if (projectorConfig.modelId !== manifest.modelId) {
    throw new Error("intent projector projectorConfig.modelId must match manifest.modelId");
  }
}

function normalizeFrameRows(weights) {
  const rows = weights?.frameRowsById;
  if (!isObj(rows)) throw new Error("intent projector weights.frameRowsById required");
  const out = {};
  for (const [frameId, row] of Object.entries(rows)) {
    assertObject(row, `intent projector weights.frameRowsById.${frameId}`);
    const effectTypes = Array.isArray(row.effectTypes)
      ? Array.from(new Set(row.effectTypes.map(String).filter(Boolean))).sort((a, b) => a.localeCompare(b))
      : [];
    if (!effectTypes.length) {
      throw new Error(`intent projector weights.frameRowsById.${frameId}.effectTypes required`);
    }
    out[String(frameId)] = {
      effectTypes,
      sourceExpectation: isObj(row.sourceExpectation)
        ? {
            kind: String(row.sourceExpectation.kind || "self_contained"),
            required: !!row.sourceExpectation.required
          }
        : { kind: "self_contained", required: false },
      controls: {
        density: Number(row.controls?.density)
      },
      uncertainty: {
        intent: Number(row.uncertainty?.intent),
        capability: Number(row.uncertainty?.capability),
        overall: Number(row.uncertainty?.overall)
      }
    };
  }
  return out;
}

function normalizeReadoutModel({ manifest, weights, projectorConfig, artifactHashes = {} }) {
  assertObject(manifest, "intent projector manifest");
  assertObject(weights, "intent projector weights");
  assertObject(projectorConfig, "intent projector projectorConfig");
  assertModelIdentity(manifest, weights, projectorConfig);
  if (manifest.artifactStatus !== "shipped") {
    throw new Error("intent projector manifest.artifactStatus must be shipped");
  }
  if (projectorConfig.architectural?.decodeMode !== "bounded_readouts") {
    throw new Error("intent projector projectorConfig.architectural.decodeMode must be bounded_readouts");
  }
  if (projectorConfig.architectural?.noLongFormJsonDecode !== true) {
    throw new Error("intent projector projectorConfig.architectural.noLongFormJsonDecode must be true");
  }

  const frameRowsById = normalizeFrameRows(weights);
  const frameRanker = isObj(weights.heads?.frame_retrieval_ranker)
    ? weights.heads.frame_retrieval_ranker
    : {};

  return {
    modelId: manifest.modelId,
    manifestVersion: String(manifest.manifestVersion || "intent-projector.manifest.v1"),
    frameRowsById,
    frameRanker,
    artifactHashes
  };
}

export function createArtifactIntentProjectorProvider({
  taskFrameAsset,
  manifest,
  weights,
  projectorConfig,
  artifactHashes = {},
  topK = 2
} = {}) {
  validateTaskFrameAsset(taskFrameAsset);
  const readoutModel = normalizeReadoutModel({
    manifest,
    weights,
    projectorConfig,
    artifactHashes
  });
  const weightsHash = artifactHashes.weights ? normalizeHash(artifactHashes.weights, "intent projector weights hash") : null;
  const projectorConfigHash = artifactHashes.projectorConfig
    ? normalizeHash(artifactHashes.projectorConfig, "intent projector projectorConfig hash")
    : null;
  const projectorHash = weightsHash || projectorConfigHash || null;
  return createIntentProjectorProvider({
    taskFrameAsset,
    topK,
    readoutModel,
    projectorId: readoutModel.modelId,
    projectorVersion: "v1",
    projectorSource: {
      ...(projectorHash ? { hash: projectorHash } : {}),
      ...(weightsHash ? { weightsHash } : {}),
      ...(projectorConfigHash ? { projectorConfigHash } : {})
    }
  });
}

export { MODEL_ID as INTENT_PROJECTOR_V1_MODEL_ID };
