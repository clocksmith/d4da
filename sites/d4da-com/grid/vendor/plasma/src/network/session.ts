import type {
  ComputeMessageEnvelope,
  ComputeMessageKind,
  ComputeMessagePayload,
  ErrorPayload,
  PeerIdentity,
  WebRtcSessionDescriptor,
} from "../../contracts/distributed-compute-task.v0.js";
import { createEnvelope, verifyEnvelopeHash } from "./protocol.js";
import type { EnvelopeTransport } from "./transport.js";

type Handler<T extends ComputeMessagePayload = ComputeMessagePayload> =
  (envelope: ComputeMessageEnvelope<T>) => void | Promise<void>;

export class ComputeSession {
  private sequence = 0;
  private readonly handlers = new Map<ComputeMessageKind, Handler[]>();
  private readonly seenMessages = new Set<string>();

  constructor(
    readonly descriptor: WebRtcSessionDescriptor,
    readonly localPeer: PeerIdentity,
    private readonly transport: EnvelopeTransport,
  ) {
    transport.onMessage((envelope) => this.receive(envelope));
  }

  on<T extends ComputeMessagePayload>(kind: ComputeMessageKind, handler: Handler<T>): void {
    const list = this.handlers.get(kind) ?? [];
    list.push(handler as Handler);
    this.handlers.set(kind, list);
  }

  async send<T extends ComputeMessagePayload>(
    kind: ComputeMessageKind,
    payload: T,
    opts: { taskId?: string; chunkId?: string; ackFor?: string } = {},
  ): Promise<ComputeMessageEnvelope<T>> {
    const envelope = await createEnvelope({
      kind,
      payload,
      sessionId: this.descriptor.sessionId,
      sender: this.localPeer,
      sequence: ++this.sequence,
      taskId: opts.taskId,
      chunkId: opts.chunkId,
      ackFor: opts.ackFor,
    });
    await this.transport.send(envelope);
    return envelope;
  }

  close(): void {
    this.transport.close();
  }

  private async receive(envelope: ComputeMessageEnvelope): Promise<void> {
    try {
      if (envelope.sessionId !== this.descriptor.sessionId) {
        throw new Error("session mismatch");
      }
      if (this.seenMessages.has(envelope.messageId)) return;
      this.seenMessages.add(envelope.messageId);
      await verifyEnvelopeHash(envelope);
      const handlers = this.handlers.get(envelope.kind) ?? [];
      for (const handler of handlers) await handler(envelope as ComputeMessageEnvelope<ComputeMessagePayload>);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const payload: ErrorPayload = { code: "malformed-message", detail };
      if (envelope.kind !== "error") {
        await this.send("error", payload, { taskId: envelope.taskId, chunkId: envelope.chunkId }).catch(() => undefined);
      }
    }
  }
}
