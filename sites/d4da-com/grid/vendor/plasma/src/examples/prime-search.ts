import type {
  ArtifactRef,
  DistributedComputeTask,
  PeerIdentity,
  WorkChunk,
} from "../../contracts/distributed-compute-task.v0.js";
import type { ChunkExecutor } from "../network/executor.js";
import { canonicalJsonBytes } from "../network/canonical.js";
import { hashCanonical, sha256Bytes } from "../network/hash.js";

export interface PrimeSearchTaskInput {
  taskId: string;
  coordinator: PeerIdentity;
  start: number;
  endExclusive: number;
  chunkSize: number;
  minExecutions?: number;
  minAgreeingExecutions?: number;
}

export interface PrimeRangeResult {
  workload: "prime-search.v0";
  chunkId: string;
  start: number;
  endExclusive: number;
  primes: number[];
}

export async function createPrimeSearchTask(input: PrimeSearchTaskInput): Promise<DistributedComputeTask> {
  assertSafeRange(input.start, input.endExclusive, "task range");
  assertPositiveInteger(input.chunkSize, "chunkSize");
  if (input.start >= input.endExclusive) throw new Error("start must be less than endExclusive");

  const chunks: WorkChunk[] = [];
  let ordinal = 0;
  for (let start = input.start; start < input.endExclusive; start += input.chunkSize) {
    const endExclusive = Math.min(start + input.chunkSize, input.endExclusive);
    chunks.push(await createPrimeWorkChunk(input.taskId, ordinal++, start, endExclusive));
  }

  const partitionBase = {
    partitionerId: "plasma-example-prime-range",
    partitionerVersion: "prime-search.v0",
    chunks,
    assemblyOrder: chunks.map((chunk) => chunk.chunkId),
  };
  const partition = {
    ...partitionBase,
    partitionHash: await hashCanonical(partitionBase),
  };
  const validation = {
    determinismClass: "bit-exact" as const,
    minExecutions: input.minExecutions ?? 2,
    minAgreeingExecutions: input.minAgreeingExecutions ?? 2,
    requireReferenceExecution: false,
  };
  const base = {
    contractVersion: "distributed-compute-task.v0" as const,
    taskId: input.taskId,
    taskKind: "benchmark-workload" as const,
    coordinator: input.coordinator,
    policyHash: await hashCanonical(validation),
    inputArtifacts: [],
    tensors: [],
    partition,
    validation,
    transport: {
      preferred: "webrtc-datachannel" as const,
      fallback: ["local" as const],
      ordered: true,
      reliable: true,
      maxMessageBytes: 256 * 1024,
    },
    deadlines: {
      assignmentTimeoutMs: 30_000,
      executionTimeoutMs: 120_000,
      validationTimeoutMs: 30_000,
    },
  };
  return {
    ...base,
    taskHash: await hashCanonical(base),
  };
}

export function createPrimeChunkExecutor(): ChunkExecutor {
  return async ({ chunk }) => {
    const startedAt = nowMs();
    const { start, endExclusive } = rangeFromChunk(chunk);
    const result = computePrimeRange(chunk.chunkId, start, endExclusive);
    const bytes = canonicalJsonBytes(result);
    const outputHash = await sha256Bytes(bytes);
    const outputArtifact: ArtifactRef = {
      refId: `${chunk.chunkId}:prime-result`,
      mediaType: "application/vnd.plasma.prime-search-result+json",
      byteLength: bytes.byteLength,
      hash: outputHash,
    };
    return {
      outputHash,
      outputArtifact,
      metrics: {
        computeMs: Math.max(0, nowMs() - startedAt),
        transferOutBytes: bytes.byteLength,
      },
    };
  };
}

export function computePrimeRange(chunkId: string, start: number, endExclusive: number): PrimeRangeResult {
  assertSafeRange(start, endExclusive, "prime range");
  const primes: number[] = [];
  for (let n = Math.max(2, start); n < endExclusive; n++) {
    if (isPrime(n)) primes.push(n);
  }
  return {
    workload: "prime-search.v0",
    chunkId,
    start,
    endExclusive,
    primes,
  };
}

export function isPrime(n: number): boolean {
  assertNonNegativeSafeInteger(n, "n");
  if (n < 2) return false;
  if (n === 2) return true;
  if (n % 2 === 0) return false;
  const limit = Math.floor(Math.sqrt(n));
  for (let d = 3; d <= limit; d += 2) {
    if (n % d === 0) return false;
  }
  return true;
}

function rangeFromChunk(chunk: WorkChunk): { start: number; endExclusive: number } {
  const range = chunk.ranges.find((r) => r.dimension === 0);
  if (!range) throw new Error(`chunk ${chunk.chunkId} is missing dimension 0 range`);
  assertSafeRange(range.start, range.endExclusive, `chunk ${chunk.chunkId} range`);
  return { start: range.start, endExclusive: range.endExclusive };
}

async function createPrimeWorkChunk(taskId: string, ordinal: number, start: number, endExclusive: number): Promise<WorkChunk> {
  const chunkBase = {
    chunkId: `${taskId}:prime:${ordinal}`,
    taskId,
    ordinal,
    inputTensorRefs: [],
    outputTensorRef: `${taskId}:prime:${ordinal}:output`,
    ranges: [{ dimension: 0, start, endExclusive }],
    dependencyChunkIds: [],
  };
  return {
    ...chunkBase,
    chunkHash: await hashCanonical(chunkBase),
  };
}

function assertSafeRange(start: number, endExclusive: number, label: string): void {
  assertNonNegativeSafeInteger(start, `${label}.start`);
  assertNonNegativeSafeInteger(endExclusive, `${label}.endExclusive`);
}

function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive safe integer`);
  }
}

function assertNonNegativeSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative safe integer`);
  }
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
