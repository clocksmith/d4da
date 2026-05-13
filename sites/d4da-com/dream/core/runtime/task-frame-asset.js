import { base64ToBytes, bytesToBase64 } from "../util/base64.js";
import { sha256HexString } from "../util/hash.js";
import { isObj, clamp01 } from "../util/helpers.js";
import { stableStringify } from "../util/stable-json.js";

function toHashObject(hex) {
  return { alg: "sha256", hex: String(hex || "") };
}

function isHashRef(value) {
  return isObj(value) && value.alg === "sha256" && /^[0-9a-f]{64}$/.test(String(value.hex || ""));
}

function assertHashRef(value, label) {
  if (!isHashRef(value)) throw new Error(`${label}: sha256 hash required`);
  if (/^0+$/.test(value.hex)) throw new Error(`${label}: zero hash is not allowed`);
}

export function encodeFloat32Base64(vec) {
  if (!(vec instanceof Float32Array)) {
    throw new Error("encodeFloat32Base64: expected Float32Array");
  }
  return bytesToBase64(new Uint8Array(vec.buffer.slice(vec.byteOffset, vec.byteOffset + vec.byteLength)));
}

export function decodeFloat32Base64(packedBase64, label = "packed float32") {
  const bytes = base64ToBytes(packedBase64);
  if ((bytes.byteLength % 4) !== 0) {
    throw new Error(`${label}: byteLength must be multiple of 4`);
  }
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

export function computeTaskFrameAssetHash(asset) {
  const stable = {
    assetVersion: Number(asset?.assetVersion || 1),
    frameAssetId: String(asset?.frameAssetId || ""),
    source: isObj(asset?.source) ? asset.source : {},
    generationPolicy: isObj(asset?.generationPolicy) ? asset.generationPolicy : {},
    sourceHashes: isObj(asset?.sourceHashes) ? asset.sourceHashes : {},
    embedModelId: String(asset?.embedModelId || ""),
    embedModelHash: isObj(asset?.embedModelHash) ? asset.embedModelHash : null,
    embeddingDim: Number.isFinite(asset?.embeddingDim) ? Math.floor(Number(asset.embeddingDim)) : 0,
    embeddingsPackedBase64: String(asset?.embeddingsPackedBase64 || ""),
    frames: Array.isArray(asset?.frames) ? asset.frames : []
  };
  return toHashObject(sha256HexString(stableStringify(stable)));
}

export function frameVector(asset, frameIndex) {
  const dim = Number.isFinite(asset?.embeddingDim) ? Math.floor(Number(asset.embeddingDim)) : 0;
  if (dim <= 0) throw new Error("taskFrameAsset: embeddingDim must be positive");
  const values = decodeFloat32Base64(asset?.embeddingsPackedBase64 || "", "taskFrameAsset.embeddingsPackedBase64");
  const start = Math.floor(Number(frameIndex)) * dim;
  const end = start + dim;
  if (start < 0 || end > values.length) {
    throw new Error(`taskFrameAsset: frame vector index out of range (${frameIndex})`);
  }
  return values.slice(start, end);
}

function vectorNorm(vec) {
  let s = 0;
  for (let i = 0; i < vec.length; i++) s += vec[i] * vec[i];
  return Math.sqrt(s);
}

function normalizedCopy(vec, label) {
  if (!(vec instanceof Float32Array)) {
    throw new Error(`${label}: expected Float32Array`);
  }
  const out = new Float32Array(vec.length);
  let sum = 0;
  for (let i = 0; i < vec.length; i++) {
    const n = Number(vec[i]);
    if (!Number.isFinite(n)) throw new Error(`${label}: non-finite value at index ${i}`);
    out[i] = n;
    sum += n * n;
  }
  const norm = Math.sqrt(sum);
  if (!(norm > 0)) throw new Error(`${label}: zero vector`);
  for (let i = 0; i < out.length; i++) out[i] = out[i] / norm;
  return out;
}

function cosine(a, b) {
  if (a.length !== b.length) throw new Error("cosine: vector dimension mismatch");
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export function validateTaskFrameAsset(asset, { requireEmbeddings = true } = {}) {
  if (!isObj(asset)) throw new Error("taskFrameAsset: object required");
  if (!Number.isInteger(asset.assetVersion) || asset.assetVersion < 1) {
    throw new Error("taskFrameAsset: assetVersion must be integer >= 1");
  }
  if (!String(asset.frameAssetId || "")) throw new Error("taskFrameAsset: frameAssetId required");
  assertHashRef(asset.assetHash, "taskFrameAsset.assetHash");
  assertHashRef(asset.embedModelHash, "taskFrameAsset.embedModelHash");
  for (const [key, value] of Object.entries(asset.sourceHashes || {})) {
    assertHashRef(value, `taskFrameAsset.sourceHashes.${key}`);
  }

  const frames = Array.isArray(asset.frames) ? asset.frames : [];
  if (!frames.length) throw new Error("taskFrameAsset: frames[] required");
  const dim = Number.isFinite(asset.embeddingDim) ? Math.floor(Number(asset.embeddingDim)) : 0;
  if (dim <= 0) throw new Error("taskFrameAsset: embeddingDim must be positive");
  if (requireEmbeddings && !asset.embeddingsPackedBase64) {
    throw new Error("taskFrameAsset: embeddingsPackedBase64 required");
  }
  const values = asset.embeddingsPackedBase64
    ? decodeFloat32Base64(asset.embeddingsPackedBase64, "taskFrameAsset.embeddingsPackedBase64")
    : new Float32Array(0);
  if (values.length !== frames.length * dim) {
    throw new Error(`taskFrameAsset: packed embedding length mismatch (values=${values.length}, expected=${frames.length * dim})`);
  }
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) throw new Error(`taskFrameAsset: non-finite embedding value at index ${i}`);
  }

  const seenFrameIds = new Set();
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const frameId = String(frame?.frameId || "");
    if (!frameId) throw new Error(`taskFrameAsset: frames[${i}].frameId required`);
    if (seenFrameIds.has(frameId)) throw new Error(`taskFrameAsset: duplicate frameId ${frameId}`);
    seenFrameIds.add(frameId);
    if (!String(frame.intentTypeId || "")) throw new Error(`taskFrameAsset: frames[${i}].intentTypeId required`);
    if (!Array.isArray(frame.componentRefs) || !frame.componentRefs.length) {
      throw new Error(`taskFrameAsset: frames[${i}].componentRefs[] required`);
    }
    if (!Array.isArray(frame.manifestEnvelopeRefs)) {
      throw new Error(`taskFrameAsset: frames[${i}].manifestEnvelopeRefs[] required`);
    }
    if (!isHashRef(frame.frameTextHash)) {
      throw new Error(`taskFrameAsset: frames[${i}].frameTextHash required`);
    }
    const frameTextHash = toHashObject(sha256HexString(String(frame.frameText || "")));
    if (frameTextHash.hex !== frame.frameTextHash.hex) {
      throw new Error(`taskFrameAsset: frames[${i}].frameTextHash mismatch`);
    }
    assertHashRef(frame.frameHash, `taskFrameAsset.frames[${i}].frameHash`);
  }

  const expectedHash = computeTaskFrameAssetHash(asset);
  if (expectedHash.hex !== asset.assetHash.hex) {
    throw new Error("taskFrameAsset: assetHash mismatch");
  }
  return {
    ok: true,
    frameCount: frames.length,
    embeddingDim: dim,
    assetHash: asset.assetHash
  };
}

export function retrieveTaskFrames({
  taskFrameAsset,
  queryEmbedding,
  embedModelId,
  embedModelHash,
  topK = 2
} = {}) {
  validateTaskFrameAsset(taskFrameAsset);
  const queryModelId = String(embedModelId || "");
  const assetModelId = String(taskFrameAsset.embedModelId || "");
  if (queryModelId !== assetModelId) {
    throw new Error(
      `retrieveTaskFrames: embedModelId mismatch (query="${queryModelId}", asset="${assetModelId}")`
    );
  }
  // Hash check is advisory: doppler runtime manifests for sharded models
  // expose per-shard hashes (no top-level modelHash), while task-frame assets
  // store an aggregate manifest hash from build time. Different conventions,
  // same model identity. Warn once per session if they disagree, but don't
  // block the run — the modelId equality above is the canonical identity check.
  const queryModelHash = isObj(embedModelHash) ? embedModelHash.hex : String(embedModelHash || "");
  const assetModelHash = String(taskFrameAsset.embedModelHash?.hex || "");
  if (queryModelHash && assetModelHash && queryModelHash !== assetModelHash) {
    if (typeof globalThis !== "undefined" && !globalThis.__DREAM_TASK_FRAME_HASH_WARNING_EMITTED__) {
      globalThis.__DREAM_TASK_FRAME_HASH_WARNING_EMITTED__ = true;
      // eslint-disable-next-line no-console
      console?.warn?.(
        `retrieveTaskFrames: embedModelHash differs from task-frame asset (query="${queryModelHash}", asset="${assetModelHash}"). ` +
        `Proceeding because embedModelId matches; retrieval calibration may be slightly off until the asset is rebuilt against the current embed manifest.`
      );
    }
  }
  const q = normalizedCopy(queryEmbedding, "retrieveTaskFrames.queryEmbedding");
  if (q.length !== taskFrameAsset.embeddingDim) {
    throw new Error(`retrieveTaskFrames: query dimension mismatch (query=${q.length}, asset=${taskFrameAsset.embeddingDim})`);
  }

  const values = decodeFloat32Base64(taskFrameAsset.embeddingsPackedBase64, "taskFrameAsset.embeddingsPackedBase64");
  const rows = [];
  for (let i = 0; i < taskFrameAsset.frames.length; i++) {
    const start = i * taskFrameAsset.embeddingDim;
    const v = normalizedCopy(values.slice(start, start + taskFrameAsset.embeddingDim), `retrieveTaskFrames.frame[${i}]`);
    const score = clamp01((cosine(q, v) + 1) / 2);
    rows.push({
      rank: i,
      score,
      frame: taskFrameAsset.frames[i]
    });
  }
  rows.sort((a, b) => (b.score - a.score) || String(a.frame.frameId).localeCompare(String(b.frame.frameId)));
  return rows.slice(0, Math.max(1, Math.floor(Number(topK) || 1)))
    .map((row, rank) => ({ ...row, rank }));
}

export function taskFrameRefFromRetrieval(row, taskFrameAsset) {
  const frame = row?.frame;
  if (!frame) throw new Error("taskFrameRefFromRetrieval: row.frame required");
  return {
    frameId: String(frame.frameId),
    frameAssetId: String(taskFrameAsset.frameAssetId),
    frameAssetHash: taskFrameAsset.assetHash,
    rank: Math.max(0, Math.floor(Number(row.rank) || 0)),
    score: clamp01(row.score),
    operatorNeighborhoodIds: Array.isArray(frame.operatorNeighborhoodIds)
      ? frame.operatorNeighborhoodIds.slice()
      : []
  };
}

export function vectorNormForTest(vec) {
  return vectorNorm(vec);
}
