import type {
  ChunkAssignment,
  ChunkAssignPayload,
  ChunkResultPayload,
  ExecutionReceipt,
  PeerIdentity,
  RuntimeObservation,
  TaskAcceptPayload,
  TaskOfferPayload,
  TaskRejectPayload,
  WorkChunk,
} from "../../contracts/distributed-compute-task.v0.js";
import { hashCanonical } from "./hash.js";
import { randomId } from "./protocol.js";
import type { ComputeSession } from "./session.js";

export type ChunkExecutor = (input: {
  assignment: ChunkAssignment;
  chunk: WorkChunk;
  payload: ChunkAssignPayload;
}) => Promise<{
  outputHash: ExecutionReceipt["outputHash"];
  outputArtifact?: ExecutionReceipt["outputArtifact"];
  metrics?: Partial<ExecutionReceipt["metrics"]>;
}>;

export class ExecutorNode {
  constructor(
    readonly peer: PeerIdentity,
    readonly runtime: RuntimeObservation,
    private readonly executeChunk: ChunkExecutor,
    private readonly options: {
      maxAcceptedChunks?: number;
      acceptTask?: (payload: TaskOfferPayload) => boolean | string;
    } = {},
  ) {}

  attach(session: ComputeSession): void {
    session.on<TaskOfferPayload>("task-offer", async (envelope) => {
      const verdict = this.options.acceptTask?.(envelope.payload) ?? true;
      if (verdict === true) {
        const payload: TaskAcceptPayload = {
          taskId: envelope.payload.task.taskId,
          role: envelope.payload.requestedRole === "validator" ? "validator" : "executor",
          maxAcceptedChunks: this.options.maxAcceptedChunks ?? 1,
        };
        await session.send("task-accept", payload, { taskId: payload.taskId, ackFor: envelope.messageId });
        return;
      }
      const payload: TaskRejectPayload = {
        taskId: envelope.payload.task.taskId,
        reason: "task-admission-failed",
        detail: typeof verdict === "string" ? verdict : undefined,
      };
      await session.send("task-reject", payload, { taskId: payload.taskId, ackFor: envelope.messageId });
    });
    session.on<ChunkAssignPayload>("chunk-assign", async (envelope) => {
      const receipt = await this.run(envelope.payload);
      const payload: ChunkResultPayload = { receipt };
      await session.send("chunk-result", payload, {
        taskId: receipt.taskId,
        chunkId: receipt.chunkId,
        ackFor: envelope.messageId,
      });
    });
  }

  async run(payload: ChunkAssignPayload): Promise<ExecutionReceipt> {
    const startedAt = new Date().toISOString();
    try {
      const result = await this.executeChunk({
        assignment: payload.assignment,
        chunk: payload.chunk,
        payload,
      });
      const base = {
        receiptVersion: "execution-receipt.v0" as const,
        receiptId: randomId("exec"),
        taskId: payload.assignment.taskId,
        chunkId: payload.chunk.chunkId,
        assignmentId: payload.assignment.assignmentId,
        peer: this.peer,
        runtime: this.runtime,
        startedAt,
        completedAt: new Date().toISOString(),
        inputHash: payload.chunk.chunkHash,
        outputHash: result.outputHash,
        outputArtifact: result.outputArtifact,
        status: "accepted" as const,
        metrics: {
          computeMs: result.metrics?.computeMs,
          transferInBytes: result.metrics?.transferInBytes ?? 0,
          transferOutBytes: result.metrics?.transferOutBytes ?? 0,
        },
      };
      return { ...base, traceHash: await hashCanonical(base) };
    } catch (err) {
      const base = {
        receiptVersion: "execution-receipt.v0" as const,
        receiptId: randomId("exec"),
        taskId: payload.assignment.taskId,
        chunkId: payload.chunk.chunkId,
        assignmentId: payload.assignment.assignmentId,
        peer: this.peer,
        runtime: this.runtime,
        startedAt,
        completedAt: new Date().toISOString(),
        inputHash: payload.chunk.chunkHash,
        status: "error" as const,
        errorCode: err instanceof Error ? err.message : String(err),
        metrics: { transferInBytes: 0, transferOutBytes: 0 },
      };
      return { ...base, traceHash: await hashCanonical(base) };
    }
  }
}
