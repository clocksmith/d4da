import { isObj } from "../util/helpers.js";
import { sha256HexJSON } from "../util/hash.js";
import {
  taskContractShapeKey,
  componentShapeKey,
  situationWindowKey,
  stageOutputKey
} from "./task-contract-shape.js";
import { createStageCache, withStageCache } from "./stage-cache.js";
import {
  createCoverageTelemetry,
  bindTelemetryToShape
} from "./coverage-telemetry.js";

// graph-reduction.js
//
// In-session graph reduction substrate. Composes the three primitives:
//   - task-contract-shape.js (structural fingerprint)
//   - stage-cache.js          (durable per-stage memoization)
//   - coverage-telemetry.js   (deterministic-ratio metric)
//
// The shape: stage providers are wrapped so that on a TaskContract whose
// fingerprint has been seen before with the same policy/env context, the
// cached output is reused instead of re-running the LLM/diffusion model.
//
// Coverage tracks how often this happens. The architecture target is
// `coverage.isAtTarget({ targetRatio: 0.9 })` — once 90% of stages on real
// runs are served from cache, the deterministic substrate is carrying its
// weight and frontier-LLM calls are reserved for genuinely novel intents.

const DEFAULT_STAGES = Object.freeze([
  "intent_projector",
  "concept_decomposition",
  "selection_priors",
  "component_synthesis",
  "component_admission",
  "compose",
  "experience_choreography",
  "ui_compose",
  "theme_select"
]);

export const GRAPH_REDUCTION_DEFAULT_STAGES = DEFAULT_STAGES;

export function createGraphReductionLayer({
  cache = null,
  telemetry = null,
  policyHash = null,
  envCapsHash = null,
  situationFrame = null,
  resolutionMinutes = 15,
  // Invalidation keys: when the model, prompt-contract schema, or shipped
  // task-frame asset changes, every stage cache entry produced under the
  // old version must be ignored. These hashes are folded into the base
  // context key so a version bump causes a cache miss everywhere without
  // requiring an explicit `clear()` call.
  modelVersionsHash = null,    // diffusion model + projector model + ranker model bundle
  schemaVersionsHash = null,   // task-contract.json + compose-profile.json + effect-graph.json
  assetManifestHash = null,    // shipped task-frame asset hash
  promptContractVersion = null, // prompt-envelope schema version (string label)
  // Audit / receipts: when supplied, finalize() emits a stage-coverage
  // summary into the receipt and audit log so every run leaves an
  // auditable trace of what was served from cache vs. recomputed.
  auditLog = null
} = {}) {
  const sharedCache = cache || createStageCache();
  const sharedTelemetry = telemetry || createCoverageTelemetry();
  const versionEnvelope = Object.freeze({
    modelVersionsHash: String(modelVersionsHash || ""),
    schemaVersionsHash: String(schemaVersionsHash || ""),
    assetManifestHash: String(assetManifestHash || ""),
    promptContractVersion: String(promptContractVersion || "")
  });
  const baseContextKey = sha256HexJSON({
    policyHash: String(policyHash || ""),
    envCapsHash: String(envCapsHash || ""),
    situationWindow: situationWindowKey(situationFrame || {}, { resolutionMinutes }),
    versions: versionEnvelope
  });

  // Per-task-contract scope. Call enterContract(taskContract) before
  // wrapping providers so the wrap functions inherit the shape key.
  function enterContract(taskContract) {
    if (!isObj(taskContract)) {
      throw new Error("enterContract: taskContract required");
    }
    const shapeKey = taskContractShapeKey(taskContract);
    const tBound = bindTelemetryToShape(sharedTelemetry, shapeKey);
    // Per-context counters so finalize() can report this run's coverage
    // without diffing the global telemetry counters.
    const perStage = new Map();
    let runHits = 0;
    let runMisses = 0;
    function bumpStage(stage, kind) {
      const k = String(stage || "");
      if (!k) return;
      const row = perStage.get(k) || { hits: 0, misses: 0 };
      row[kind] += 1;
      perStage.set(k, row);
    }
    const tHooked = Object.freeze({
      observeHit: (e = {}) => { runHits += 1; bumpStage(e.stage, "hits"); tBound.observeHit(e); },
      observeMiss: (e = {}) => { runMisses += 1; bumpStage(e.stage, "misses"); tBound.observeMiss(e); },
      recordRun: (e = {}) => tBound.recordRun(e)
    });
    return Object.freeze({
      shapeKey,
      taskContract,
      telemetry: tBound,
      wrapStage(provider, { stageName, methodName = "run", componentId = null } = {}) {
        const stage = String(stageName || "");
        if (!stage) throw new Error("wrapStage: stageName required");
        return withStageCache({
          cache: sharedCache,
          stageName: stage,
          methodName,
          telemetry: tHooked,
          provenance: {
            stage,
            shapeKey,
            policyHash: String(policyHash || ""),
            envCapsHash: String(envCapsHash || "")
          },
          keyFor: (input = {}) => {
            // Per-component scoping: when the stage outputs are tied to a
            // specific component (synthesis proposals, ui_compose), we
            // include the component shape key for finer-grained reuse.
            const compKey = componentId
              ? componentShapeKey(taskContract, componentId)
              : null;
            return stageOutputKey({
              stageName: stage,
              shapeKey,
              contextKey: sha256HexJSON({
                base: baseContextKey,
                ...(compKey ? { component: compKey } : {}),
                inputHash: hashStageInput(input)
              })
            });
          }
        })(provider);
      },
      // finalize defaults to the per-context counters captured by the
      // hook above. Callers may override stagesRun/stagesHit/runtimeMs
      // when they have more accurate timing or when stages ran outside
      // the wrap/withStageCache path.
      finalize({ stagesRun = null, stagesHit = null, runtimeMs = null } = {}) {
        const totalStages = Number.isFinite(stagesRun) ? Math.max(0, Number(stagesRun)) : runHits + runMisses;
        const totalHits = Number.isFinite(stagesHit) ? Math.max(0, Number(stagesHit)) : runHits;
        sharedTelemetry.recordRun({
          shapeKey,
          stagesRun: totalStages,
          stagesHit: totalHits,
          runtimeMs
        });
        const perStageOut = {};
        for (const [stage, row] of perStage.entries()) {
          const total = row.hits + row.misses;
          perStageOut[stage] = {
            hits: row.hits,
            misses: row.misses,
            ratio: total ? Number((row.hits / total).toFixed(6)) : 0
          };
        }
        const summary = {
          shapeKey,
          stagesRun: totalStages,
          stagesHit: totalHits,
          stagesMissed: Math.max(0, totalStages - totalHits),
          ratio: totalStages > 0 ? Number((totalHits / totalStages).toFixed(6)) : 0,
          perStage: perStageOut,
          baseContextKey,
          versions: versionEnvelope,
          runtimeMs: Number.isFinite(runtimeMs) ? runtimeMs : null
        };
        auditLog?.recordGraphReduction?.(summary);
        return Object.freeze(summary);
      }
    });
  }

  return Object.freeze({
    cache: sharedCache,
    telemetry: sharedTelemetry,
    enterContract,
    coverage: () => sharedTelemetry.globalCoverage(),
    isAtTarget: (opts = {}) => sharedTelemetry.isAtTarget(opts)
  });
}

// hashStageInput — picks out the deterministic, structural fields of a
// stage input. The TaskContract is already covered by the enterContract
// scope, so we only hash the *additional* inputs the stage was given (the
// posterior, retrieved priors, situation frame, etc.) to avoid spurious
// misses when the same shape sees a different revisionRef or createdAt.
function hashStageInput(input) {
  if (!isObj(input)) return "";
  const reduced = {};
  for (const key of Object.keys(input).sort()) {
    if (NOISY_KEYS.has(key)) continue;
    const value = input[key];
    if (value instanceof Float32Array) {
      // Embedding vectors are inputs to the projector; hash by content
      // bytes-prefix so two equal embeddings collide while different
      // queries don't.
      reduced[key] = `f32[${value.length}]:${shortBytesHash(value)}`;
      continue;
    }
    if (value && typeof value === "object" && typeof value.byteLength === "number" && typeof value.slice === "function") {
      reduced[key] = `bytes[${value.byteLength}]`;
      continue;
    }
    reduced[key] = stripNoise(value);
  }
  return sha256HexJSON(reduced);
}

const NOISY_KEYS = new Set([
  "nowIso",
  "createdAt",
  "revisionRef",
  "intentRevisionBinding",
  "auditLog",
  "onFrame",
  "monotonicNow",
  "logger",
  // taskContract is already represented by the shapeKey in the cache key
  // hierarchy. Including its full content here would defeat generalization
  // (every distinct goal text would miss). Drop it from the per-input hash.
  "taskContract",
  // contractId is per-instance; it should never affect cache scoping.
  "contractId"
]);

function stripNoise(value) {
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(stripNoise);
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (NOISY_KEYS.has(key)) continue;
    out[key] = stripNoise(value[key]);
  }
  return out;
}

function shortBytesHash(typedArr) {
  // Hash the first 256 bytes for a quick fingerprint; collisions on
  // distinct-but-prefix-equal vectors are acceptable for cache scoping
  // (the false-positive cost is one extra cache entry).
  const len = Math.min(256, typedArr.byteLength || 0);
  if (!len) return "0";
  const view = new Uint8Array(typedArr.buffer, typedArr.byteOffset, len);
  let acc = 0xcbf29ce484222325n;
  for (let i = 0; i < view.length; i++) {
    acc ^= BigInt(view[i]);
    acc = (acc * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return acc.toString(16).padStart(16, "0");
}

export { DEFAULT_STAGES };
