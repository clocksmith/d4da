import { sha256HexBytes, sha256HexJSON } from "../util/hash.js";
import { isObj } from "../util/helpers.js";
import { buildIntentPosterior } from "./intent-posterior.js";
import { buildTaskContract } from "./task-contract-adapter.js";
import { buildLegacyIntentPosteriorFromTaskContract } from "./_legacy/task-contract-intent-posterior-adapter.js";

// UnifiedEncoder: Phase 3 seam for the shared-encoder + multi-head target
// architecture. Semantically: one encoder prefill produces (embedding,
// designIntent, taskContract) in a single pass.
//
// Canonical path (default app + tests through `intentProjectorProvider`):
//   embed -> intentProjectorProvider.project -> TaskContract (open intent space).
//   The legacy six-profile IntentPosterior is back-derived purely for audit
//   compatibility via `buildLegacyIntentPosteriorFromTaskContract`. It is NOT
//   read by downstream stages on this path.
//
// Legacy compat path (only when callers explicitly inject
// `intentPosteriorHeadProvider` and not `intentProjectorProvider`):
//   embed -> IPH.infer -> IntentPosterior -> task-contract-adapter.buildTaskContract.
//   This is retained for explicit research / compatibility wiring; new code
//   should use the canonical projector path. See docs/vision-value.md §1.1
//   "Intent Space vs Effect Authority" for why categorical-only heads are
//   architectural debt against the open-intent commitment.
//
// No model inference lives here directly — all model calls are delegated to
// injected providers so tests can run with pure-data fixtures.

function toHashObject(hex) {
  return { alg: "sha256", hex: String(hex || "") };
}

function ensureFiniteFloat32(vec, label) {
  if (!(vec instanceof Float32Array)) throw new Error(`${label}: expected Float32Array`);
  for (let i = 0; i < vec.length; i++) {
    if (!Number.isFinite(vec[i])) throw new Error(`${label}: non-finite value at index ${i}`);
  }
}

function normalizeHash(value, label) {
  if (isObj(value) && value.alg === "sha256" && typeof value.hex === "string") return value;
  if (typeof value === "string" && value) return toHashObject(value);
  throw new Error(`${label}: sha256 hash required`);
}

function normalizeEmbeddingResult(input, label = "unified-encoder: queryEmbedding") {
  if (!isObj(input)) throw new Error(`${label} object required`);
  const queryEmbedding = input.queryEmbedding instanceof Float32Array
    ? input.queryEmbedding
    : (input.embedding instanceof Float32Array ? input.embedding : null);
  ensureFiniteFloat32(queryEmbedding, label);
  const embedModelId = String(input.embedModelId || input.modelId || "");
  if (!embedModelId) throw new Error(`${label}.embedModelId required`);
  const embedModelHash = normalizeHash(input.embedModelHash ?? input.modelHash, `${label}.embedModelHash`);
  const queryEmbeddingHash = input.queryEmbeddingHash
    ? normalizeHash(input.queryEmbeddingHash, `${label}.queryEmbeddingHash`)
    : toHashObject(
        sha256HexBytes(
          new Uint8Array(
            queryEmbedding.buffer.slice(
              queryEmbedding.byteOffset,
              queryEmbedding.byteOffset + queryEmbedding.byteLength
            )
          )
        )
      );
  return {
    queryEmbedding,
    embedModelId,
    embedModelHash,
    queryEmbeddingHash,
    dim: queryEmbedding.length,
    ...(input.promptHash ? { promptHash: normalizeHash(input.promptHash, `${label}.promptHash`) } : {})
  };
}

async function resolveQueryEmbedding({ intentText, embedProvider, queryEmbeddingInput, nowIso }) {
  if (queryEmbeddingInput != null) return normalizeEmbeddingResult(queryEmbeddingInput);
  if (!embedProvider || typeof embedProvider.embed !== "function") {
    throw new Error("unified-encoder: embedProvider.embed required");
  }
  const embedRes = await embedProvider.embed({ text: String(intentText || ""), nowIso });
  return normalizeEmbeddingResult(embedRes);
}

export async function encodeIntent({
  intentText,
  contextText,
  policy,
  envCaps,
  embedProvider,
  intentPosteriorHeadProvider,
  intentProjectorProvider = null,
  queryEmbeddingInput = null,
  samplingSeed = null,
  revisionRef,
  userPriorHash,
  nowIso
}) {
  if (typeof intentText !== "string") {
    throw new Error("unified-encoder: intentText required");
  }
  if (!isObj(revisionRef) || typeof revisionRef.sessionId !== "string" || !Number.isInteger(revisionRef.revision)) {
    throw new Error("unified-encoder: revisionRef required");
  }

  const queryEmbeddingState = await resolveQueryEmbedding({
    intentText,
    embedProvider,
    queryEmbeddingInput,
    nowIso
  });

  const useProjector = intentProjectorProvider != null;
  let intentPosterior = null;
  let taskContract = null;
  let readoutSet = null;

  if (useProjector) {
    if (!intentProjectorProvider || typeof intentProjectorProvider.project !== "function") {
      throw new Error("unified-encoder: intentProjectorProvider.project required");
    }
    const projected = await intentProjectorProvider.project({
      intentText,
      contextText,
      policy,
      envCaps,
      revisionRef,
      nowIso: typeof nowIso === "string" ? nowIso : undefined,
      queryEmbedding: queryEmbeddingState.queryEmbedding,
      embedModelId: queryEmbeddingState.embedModelId,
      embedModelHash: queryEmbeddingState.embedModelHash,
      queryEmbeddingHash: queryEmbeddingState.queryEmbeddingHash,
      ...(queryEmbeddingState.promptHash ? { promptHash: queryEmbeddingState.promptHash } : {})
    });
    if (!isObj(projected?.taskContract)) {
      throw new Error("unified-encoder: intentProjectorProvider.project must return { taskContract }");
    }
    taskContract = projected.taskContract;
    readoutSet = projected.readoutSet || null;
    intentPosterior = buildLegacyIntentPosteriorFromTaskContract({
      taskContract,
      queryEmbeddingState,
      intentText,
      nowIso
    });
  } else {
    if (!intentPosteriorHeadProvider || typeof intentPosteriorHeadProvider.infer !== "function") {
      throw new Error("unified-encoder: intentPosteriorHeadProvider.infer required");
    }
    intentPosterior = await buildIntentPosterior({
      intentText,
      envContext: envCaps ?? null,
      policyContext: policy ?? null,
      embedProvider,
      iphProvider: intentPosteriorHeadProvider,
      samplingSeed,
      nowIso: typeof nowIso === "string" ? nowIso : undefined,
      queryEmbeddingInput: {
        queryEmbedding: queryEmbeddingState.queryEmbedding,
        embedModelId: queryEmbeddingState.embedModelId,
        embedModelHash: queryEmbeddingState.embedModelHash,
        ...(queryEmbeddingState.promptHash ? { promptHash: queryEmbeddingState.promptHash } : {})
      }
    });

    taskContract = buildTaskContract({
      intentPosterior,
      revisionRef,
      policy,
      envCaps,
      userPriorHash,
      nowIso
    });
  }

  const outputHash = toHashObject(sha256HexJSON({
    posteriorId: intentPosterior.posteriorId,
    contractId: taskContract.contractId,
    outputHashOfContract: taskContract.provenance.outputHash.hex
  }));

  return Object.freeze({
    intentPosterior,
    taskContract,
    queryEmbedding: queryEmbeddingState,
    ...(readoutSet ? { readoutSet } : {}),
    provenance: Object.freeze({
      encoderId: useProjector
        ? "unified-encoder-task-contract-projector-v0"
        : "unified-encoder-phase1-shim",
      encoderVersion: "v0",
      sources: [
        { kind: "intent-posterior", id: intentPosterior.posteriorId },
        { kind: "task-contract", id: taskContract.contractId },
        ...(readoutSet ? [{ kind: "projector-readouts", id: readoutSet.outputHash?.hex || "" }] : [])
      ],
      outputHash
    })
  });
}
