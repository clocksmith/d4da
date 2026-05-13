import type {
  ChunkValidatePayload,
  ErrorPayload,
  PeerIdentity,
  ValidationResultPayload,
} from "../../contracts/distributed-compute-task.v0.js";
import type { ComputeSession } from "./session.js";
import { validateExecutionReceipts, type ValidateResult } from "./validator.js";

export class ValidatorNode {
  constructor(readonly peer: PeerIdentity) {}

  attach(session: ComputeSession): void {
    session.on<ChunkValidatePayload>("chunk-validate", async (envelope) => {
      const { task, chunk, receipts } = envelope.payload;
      let result: ValidateResult;
      try {
        result = await validateExecutionReceipts({
          taskId: task.taskId,
          chunk,
          validator: this.peer,
          policy: task.validation,
          receipts,
        });
      } catch (err) {
        // Surface the failure so the coordinator can reassign the
        // chunk instead of waiting on a silent validator. Without this
        // an assembly bug or malformed receipt stalls the whole task.
        const detail = err instanceof Error ? err.message : String(err);
        const payload: ErrorPayload = { code: "internal-error", detail: `validate failed: ${detail}` };
        await session.send("error", payload, {
          taskId: task.taskId,
          chunkId: chunk.chunkId,
          ackFor: envelope.messageId,
        }).catch(() => undefined);
        return;
      }
      const payload: ValidationResultPayload = {
        receipt: result.receipt,
        disagreement: result.disagreement,
      };
      await session.send("validation-result", payload, {
        taskId: task.taskId,
        chunkId: chunk.chunkId,
        ackFor: envelope.messageId,
      });
    });
  }
}
