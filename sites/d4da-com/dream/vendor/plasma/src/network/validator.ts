import type {
  DisagreementRecord,
  ExecutionReceipt,
  PeerIdentity,
  ValidationPolicy,
  ValidationStatus,
  ValidationReceipt,
  WorkChunk,
} from "../../contracts/distributed-compute-task.v0.js";
import { hashCanonical } from "./hash.js";
import { randomId } from "./protocol.js";

export interface ValidateResult {
  receipt: ValidationReceipt;
  disagreement?: DisagreementRecord;
  // Every receipt whose output was in the winning quorum group. The
  // contract's acceptedReceiptId field is a single representative; this
  // plural list lets the policy layer credit every honest executor, not
  // just the first one the validator picked.
  agreedReceiptIds: string[];
  rejectionReason?: "quorum-missing" | "hash-mismatch";
}

export async function validateExecutionReceipts(input: {
  taskId: string;
  chunk: WorkChunk;
  validator: PeerIdentity;
  policy: ValidationPolicy;
  receipts: ExecutionReceipt[];
}): Promise<ValidateResult> {
  const accepted = input.receipts.filter((r) => r.status === "accepted" && r.outputHash);
  const groups = new Map<string, ExecutionReceipt[]>();
  for (const receipt of accepted) {
    const key = `${receipt.outputHash!.algorithm}:${receipt.outputHash!.value.toLowerCase()}`;
    groups.set(key, [...(groups.get(key) ?? []), receipt]);
  }
  const [, bestGroup] = Array.from(groups.entries()).sort((a, b) => b[1].length - a[1].length)[0] ?? ["", []];
  const quorumMet = bestGroup.length >= input.policy.minAgreeingExecutions &&
    accepted.length >= input.policy.minExecutions;
  const validationStatus: ValidationStatus = quorumMet ? "accepted" : "rejected";
  const hasSplit = groups.size > 1;
  const disagreement = hasSplit
    ? await makeDisagreement(input.taskId, input.chunk.chunkId, input.receipts)
    : undefined;
  const agreedReceiptIds = quorumMet ? bestGroup.map((r) => r.receiptId) : [];
  const acceptedReceipt = bestGroup[0];
  const receiptBase = {
    receiptVersion: "validation-receipt.v0" as const,
    receiptId: randomId("val"),
    taskId: input.taskId,
    chunkId: input.chunk.chunkId,
    validator: input.validator,
    validationStatus,
    comparedReceiptIds: input.receipts.map((r) => r.receiptId),
    acceptedReceiptId: validationStatus === "accepted" ? acceptedReceipt?.receiptId : undefined,
    disagreementRecordId: disagreement?.disagreementRecordId,
  };
  return {
    receipt: {
      ...receiptBase,
      validationHash: await hashCanonical(receiptBase),
    },
    disagreement,
    agreedReceiptIds,
    rejectionReason: quorumMet ? undefined : (hasSplit ? "hash-mismatch" : "quorum-missing"),
  };
}

async function makeDisagreement(
  taskId: string,
  chunkId: string,
  receipts: ExecutionReceipt[],
): Promise<DisagreementRecord> {
  const base = {
    disagreementRecordId: randomId("dis"),
    taskId,
    chunkId,
    receiptIds: receipts.map((r) => r.receiptId),
    reason: "hash-mismatch" as const,
    evidenceHashes: await Promise.all(receipts.map((r) => hashCanonical(r))),
    recordedAt: new Date().toISOString(),
  };
  return base;
}
