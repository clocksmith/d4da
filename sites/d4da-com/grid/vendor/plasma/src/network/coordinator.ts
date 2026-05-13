import type {
  AssemblyManifest,
  ChunkResultPayload,
  ChunkAssignment,
  ChunkAssignPayload,
  DistributedComputeTask,
  DisagreementRecord,
  ExecutionReceipt,
  PeerIdentity,
  TaskOfferPayload,
  ValidationResultPayload,
  ValidationReceipt,
  WorkChunk,
} from "../../contracts/distributed-compute-task.v0.js";
import { assembleValidatedTask } from "./assembly.js";
import { hashCanonical } from "./hash.js";
import { randomId } from "./protocol.js";
import type { ComputeSession } from "./session.js";
import { validateExecutionReceipts } from "./validator.js";

export class CoordinatorNode {
  private readonly executionReceipts: ExecutionReceipt[] = [];
  private readonly validationReceipts: ValidationReceipt[] = [];
  private readonly disagreements: DisagreementRecord[] = [];

  constructor(readonly peer: PeerIdentity) {}

  attach(session: ComputeSession): void {
    session.on<ChunkResultPayload>("chunk-result", (envelope) => {
      this.recordExecutionReceipt(envelope.payload.receipt);
    });
    session.on<ValidationResultPayload>("validation-result", (envelope) => {
      this.recordValidationReceipt(envelope.payload.receipt);
      if (envelope.payload.disagreement) this.disagreements.push(envelope.payload.disagreement);
    });
  }

  async offerTask(session: ComputeSession, task: DistributedComputeTask, requestedRole: "executor" | "validator" | "both" = "both"): Promise<void> {
    const payload: TaskOfferPayload = { task, requestedRole };
    await session.send("task-offer", payload, { taskId: task.taskId });
  }

  async assignChunk(session: ComputeSession, task: DistributedComputeTask, chunk: WorkChunk, peer: PeerIdentity): Promise<ChunkAssignment> {
    const assignmentBase = {
      assignmentId: randomId("asg"),
      taskId: task.taskId,
      chunkId: chunk.chunkId,
      peer,
      assignedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + task.deadlines.executionTimeoutMs).toISOString(),
    };
    const assignment: ChunkAssignment = {
      ...assignmentBase,
      assignmentHash: await hashCanonical(assignmentBase),
    };
    const payload: ChunkAssignPayload = {
      assignment,
      chunk,
      inputArtifacts: task.inputArtifacts,
      inputTensors: task.tensors.filter((t) => chunk.inputTensorRefs.includes(t.refId)),
      kernel: task.kernel,
    };
    await session.send("chunk-assign", payload, { taskId: task.taskId, chunkId: chunk.chunkId });
    return assignment;
  }

  recordExecutionReceipt(receipt: ExecutionReceipt): void {
    this.executionReceipts.push(receipt);
  }

  recordValidationReceipt(receipt: ValidationReceipt): void {
    this.validationReceipts.push(receipt);
  }

  async validateChunk(task: DistributedComputeTask, chunk: WorkChunk): Promise<ValidationReceipt> {
    const receipts = this.executionReceipts.filter((r) => r.taskId === task.taskId && r.chunkId === chunk.chunkId);
    const { receipt, disagreement } = await validateExecutionReceipts({
      taskId: task.taskId,
      chunk,
      validator: this.peer,
      policy: task.validation,
      receipts,
    });
    this.validationReceipts.push(receipt);
    if (disagreement) this.disagreements.push(disagreement);
    return receipt;
  }

  async assemble(task: DistributedComputeTask): Promise<AssemblyManifest> {
    return assembleValidatedTask({
      task,
      executionReceipts: this.executionReceipts,
      validationReceipts: this.validationReceipts,
    });
  }

  getExecutionReceipts(): readonly ExecutionReceipt[] {
    return this.executionReceipts;
  }

  getValidationReceipts(): readonly ValidationReceipt[] {
    return this.validationReceipts;
  }

  getDisagreements(): readonly DisagreementRecord[] {
    return this.disagreements;
  }
}
