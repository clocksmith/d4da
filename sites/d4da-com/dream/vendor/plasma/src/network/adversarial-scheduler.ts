import type {
  DistributedComputeTask,
  PeerIdentity,
  WorkChunk,
} from "../../contracts/distributed-compute-task.v0.js";
import type { PeerCandidate, PeerRegistry } from "./peer-registry.js";

export interface ScheduledChunk {
  chunk: WorkChunk;
  executors: PeerIdentity[];
  validators: PeerIdentity[];
  riskNotes: string[];
}

export interface SchedulingPlan {
  taskId: string;
  chunks: ScheduledChunk[];
  unscheduledChunks: Array<{ chunk: WorkChunk; reason: string }>;
}

export interface SchedulingOptions {
  maxExecutorsPerChunk?: number;
  validatorsPerChunk?: number;
  minPeerScore01?: number;
  preferDistinctTrustTiers?: boolean;
  preferDistinctAdapters?: boolean;
}

export function scheduleAdversarial(task: DistributedComputeTask, registry: PeerRegistry, options: SchedulingOptions = {}): SchedulingPlan {
  const executorsNeeded = Math.max(
    task.validation.minExecutions,
    task.validation.minAgreeingExecutions,
    options.maxExecutorsPerChunk ?? task.validation.minExecutions,
  );
  const validatorsNeeded = options.validatorsPerChunk ?? (task.validation.requireReferenceExecution ? 2 : 1);
  const minPeerScore01 = options.minPeerScore01 ?? 0.15;
  const executorPool = registry.candidatesFor(task, "executor")
    .filter((candidate) => (candidate.reputation?.score01 ?? 0.5) >= minPeerScore01);
  const validatorPool = registry.candidatesFor(task, "validator")
    .filter((candidate) => (candidate.reputation?.score01 ?? 0.5) >= minPeerScore01);
  const chunks: ScheduledChunk[] = [];
  const unscheduledChunks: SchedulingPlan["unscheduledChunks"] = [];

  for (const chunk of task.partition.chunks) {
    const executors = chooseDiversePeers(executorPool, executorsNeeded, {
      taskId: task.taskId,
      chunkId: chunk.chunkId,
      preferDistinctAdapters: options.preferDistinctAdapters ?? true,
      preferDistinctTrustTiers: options.preferDistinctTrustTiers ?? true,
    });
    const executorIds = new Set(executors.map((candidate) => candidate.peer.peerId));
    const validators = chooseDiversePeers(
      validatorPool.filter((candidate) => !executorIds.has(candidate.peer.peerId)),
      validatorsNeeded,
      {
        taskId: task.taskId,
        chunkId: `${chunk.chunkId}:validator`,
        preferDistinctAdapters: options.preferDistinctAdapters ?? true,
        preferDistinctTrustTiers: options.preferDistinctTrustTiers ?? true,
      },
    );

    if (executors.length < executorsNeeded) {
      unscheduledChunks.push({ chunk, reason: `only ${executors.length}/${executorsNeeded} eligible executors` });
      continue;
    }
    if (validators.length < validatorsNeeded) {
      unscheduledChunks.push({ chunk, reason: `only ${validators.length}/${validatorsNeeded} eligible validators` });
      continue;
    }

    chunks.push({
      chunk,
      executors: executors.map((candidate) => candidate.peer),
      validators: validators.map((candidate) => candidate.peer),
      riskNotes: riskNotes(executors, validators),
    });
  }

  return { taskId: task.taskId, chunks, unscheduledChunks };
}

function chooseDiversePeers(candidates: PeerCandidate[], count: number, input: {
  taskId: string;
  chunkId: string;
  preferDistinctTrustTiers: boolean;
  preferDistinctAdapters: boolean;
}): PeerCandidate[] {
  const selected: PeerCandidate[] = [];
  const remaining = [...candidates].sort((a, b) => candidateScore(b, input) - candidateScore(a, input));
  while (selected.length < count && remaining.length > 0) {
    let bestIndex = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const diversityPenalty = selected.reduce((sum, peer) => {
        let penalty = 0;
        if (input.preferDistinctTrustTiers && peer.peer.trustTier === candidate.peer.trustTier) penalty += 0.08;
        if (input.preferDistinctAdapters && adapterKey(peer) === adapterKey(candidate)) penalty += 0.12;
        return sum + penalty;
      }, 0);
      const score = candidateScore(candidate, input) - diversityPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }
    selected.push(remaining.splice(bestIndex, 1)[0]);
  }
  return selected;
}

function candidateScore(candidate: PeerCandidate, input: { taskId: string; chunkId: string }): number {
  const reputation = candidate.reputation?.score01 ?? 0.5;
  const capacity = Math.min(1, candidate.capability.maxConcurrentChunks / 8);
  return (0.75 * reputation) + (0.15 * capacity) + (0.1 * stableJitter(candidate.peer.peerId, input.taskId, input.chunkId));
}

function riskNotes(executors: PeerCandidate[], validators: PeerCandidate[]): string[] {
  const notes: string[] = [];
  if (new Set(executors.map(adapterKey)).size < executors.length) notes.push("executor-adapter-overlap");
  if (new Set(executors.map((peer) => peer.peer.trustTier)).size < executors.length) notes.push("executor-trust-tier-overlap");
  if (validators.some((validator) => executors.some((executor) => executor.peer.peerId === validator.peer.peerId))) {
    notes.push("validator-also-executor");
  }
  return notes;
}

function adapterKey(candidate: PeerCandidate): string {
  const adapter = candidate.capability.adapter;
  return [
    adapter?.vendor ?? "unknown",
    adapter?.architecture ?? "unknown",
    adapter?.backend ?? "unknown",
    candidate.capability.runtimeSurfaces.join("+"),
  ].join("|");
}

function stableJitter(...parts: string[]): number {
  let hash = 2166136261;
  for (const part of parts.join("|")) {
    hash ^= part.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0xffffffff;
}
