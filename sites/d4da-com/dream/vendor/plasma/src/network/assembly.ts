import type {
  AssemblyManifest,
  DistributedComputeTask,
  ExecutionReceipt,
  ValidationReceipt,
} from "../../contracts/distributed-compute-task.v0.js";
import { hashCanonical } from "./hash.js";

export async function assembleValidatedTask(input: {
  task: DistributedComputeTask;
  executionReceipts: ExecutionReceipt[];
  validationReceipts: ValidationReceipt[];
}): Promise<AssemblyManifest> {
  const executionById = new Map(input.executionReceipts.map((r) => [r.receiptId, r]));
  const validationByChunk = new Map(input.validationReceipts.map((r) => [r.chunkId, r]));
  const acceptedChunks = [];
  const rejectedChunks = [];
  for (const chunkId of input.task.partition.assemblyOrder) {
    const validation = validationByChunk.get(chunkId);
    const execution = validation?.acceptedReceiptId ? executionById.get(validation.acceptedReceiptId) : undefined;
    if (validation?.validationStatus === "accepted" && execution?.status === "accepted" && execution.outputHash) {
      acceptedChunks.push({
        chunkId,
        executionReceiptId: execution.receiptId,
        validationReceiptId: validation.receiptId,
        outputHash: execution.outputHash,
      });
    } else {
      rejectedChunks.push({ chunkId, reason: validation?.validationStatus ?? "missing-validation" });
    }
  }
  const status: AssemblyManifest["status"] =
    rejectedChunks.length === 0 ? "complete" : acceptedChunks.length > 0 ? "partial" : "failed";
  const base = {
    manifestVersion: "assembly-manifest.v0" as const,
    taskId: input.task.taskId,
    taskHash: input.task.taskHash,
    partitionHash: input.task.partition.partitionHash,
    acceptedChunks,
    rejectedChunks,
    status,
  };
  return {
    ...base,
    assemblyHash: await hashCanonical(base),
  };
}
