// Phase 3: lane batching primitive. A lane that wants to evaluate K alternate
// candidates in a single provider call wraps its provider with batchedRun().
// The orchestrator runs the lane once per wave; the lane internally fans out
// the K candidates into one provider invocation when the provider declares
// `batched: true` (and supports a `runBatch` method), and falls back to
// sequential per-candidate calls otherwise.
//
// This keeps the orchestrator unaware of batching shape: lanes own the batch
// contract with their providers, and the orchestrator only schedules one lane
// per wave entry as today.

import { isObj } from "../util/helpers.js";

export function batchedRun({ provider, candidates, perCandidateArgs, fallbackMethod }) {
  if (!isObj(provider)) {
    throw new Error("batchedRun: provider object required");
  }
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new Error("batchedRun: candidates[] required and non-empty");
  }
  const sequentialMethod = String(fallbackMethod || "");
  if (provider.batched === true && typeof provider.runBatch === "function") {
    return Promise.resolve(provider.runBatch({
      candidates,
      perCandidateArgs: perCandidateArgs || {}
    }));
  }
  if (!sequentialMethod || typeof provider[sequentialMethod] !== "function") {
    throw new Error(
      `batchedRun: provider lacks runBatch (batched=${provider.batched ? "true" : "false"}) ` +
      `and fallbackMethod "${sequentialMethod}" is not a function`
    );
  }
  return Promise.all(
    candidates.map((candidate) => provider[sequentialMethod]({
      ...(perCandidateArgs || {}),
      candidate
    }))
  );
}

// Default candidate-batch size for graph-policy-net compose lanes. Phase 3
// targets 4–8 alternate CGs per wave; below 4 the batch overhead dominates
// per-candidate cost, above 8 the single-batch GPU/CPU pass risks overrunning
// the typing-clock window.
export const DEFAULT_LANE_BATCH_SIZE = 6;

export function chunkCandidatesForBatch(candidates, size = DEFAULT_LANE_BATCH_SIZE) {
  if (!Array.isArray(candidates)) {
    throw new Error("chunkCandidatesForBatch: candidates[] required");
  }
  const n = Math.max(1, Math.floor(Number(size) || DEFAULT_LANE_BATCH_SIZE));
  const out = [];
  for (let i = 0; i < candidates.length; i += n) {
    out.push(candidates.slice(i, i + n));
  }
  return out;
}
