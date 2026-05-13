import type { ComputeMessageEnvelope, WebRtcChannelName } from "../../contracts/distributed-compute-task.v0.js";
import { channelForKind, decodeEnvelope, encodeEnvelope } from "./protocol.js";

export interface EnvelopeTransport {
  send(envelope: ComputeMessageEnvelope): Promise<void>;
  onMessage(handler: (envelope: ComputeMessageEnvelope) => void | Promise<void>): void;
  close(): void;
}

export interface DataChannelLike {
  readonly label: string;
  readonly readyState: string;
  readonly bufferedAmount?: number;
  bufferedAmountLowThreshold?: number;
  send(data: string | ArrayBuffer | Blob | ArrayBufferView): void;
  close(): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  addEventListener(type: "open" | "close" | "error" | "bufferedamountlow", listener: (event: Event) => void): void;
}

export class DataChannelEnvelopeTransport implements EnvelopeTransport {
  private handler: ((envelope: ComputeMessageEnvelope) => void | Promise<void>) | null = null;

  constructor(private readonly channels: Record<WebRtcChannelName, DataChannelLike>) {
    for (const channel of Object.values(channels)) {
      channel.addEventListener("message", (event: MessageEvent) => {
        void this.receive(event.data);
      });
    }
  }

  async send(envelope: ComputeMessageEnvelope): Promise<void> {
    const channel = this.channels[channelForKind(envelope.kind)];
    if (!channel) throw new Error(`missing channel for ${envelope.kind}`);
    await waitForChannelOpen(channel);
    await waitForBufferedAmountLow(channel);
    channel.send(encodeEnvelope(envelope));
  }

  onMessage(handler: (envelope: ComputeMessageEnvelope) => void | Promise<void>): void {
    this.handler = handler;
  }

  close(): void {
    for (const channel of Object.values(this.channels)) channel.close();
  }

  private async receive(data: unknown): Promise<void> {
    const text = await wireDataToString(data);
    const envelope = decodeEnvelope(text);
    await this.handler?.(envelope);
  }
}

export class MemoryEnvelopeTransport implements EnvelopeTransport {
  private peer: MemoryEnvelopeTransport | null = null;
  private handler: ((envelope: ComputeMessageEnvelope) => void | Promise<void>) | null = null;
  private closed = false;

  static pair(): [MemoryEnvelopeTransport, MemoryEnvelopeTransport] {
    const a = new MemoryEnvelopeTransport();
    const b = new MemoryEnvelopeTransport();
    a.peer = b;
    b.peer = a;
    return [a, b];
  }

  async send(envelope: ComputeMessageEnvelope): Promise<void> {
    if (this.closed) throw new Error("transport closed");
    if (!this.peer || this.peer.closed) throw new Error("peer transport unavailable");
    await this.peer.handler?.(envelope);
  }

  onMessage(handler: (envelope: ComputeMessageEnvelope) => void | Promise<void>): void {
    this.handler = handler;
  }

  close(): void {
    this.closed = true;
  }
}

async function wireDataToString(data: unknown): Promise<string> {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(data));
  if (ArrayBuffer.isView(data)) return new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  if (typeof Blob !== "undefined" && data instanceof Blob) return data.text();
  throw new Error("unsupported data channel payload");
}

async function waitForChannelOpen(channel: DataChannelLike): Promise<void> {
  if (channel.readyState === "open") return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`channel ${channel.label} open timeout`)), 10_000);
    channel.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function waitForBufferedAmountLow(channel: DataChannelLike, threshold = 1_000_000): Promise<void> {
  if ((channel.bufferedAmount ?? 0) <= threshold) return;
  channel.bufferedAmountLowThreshold = Math.min(channel.bufferedAmountLowThreshold ?? threshold, threshold);
  await new Promise<void>((resolve) => channel.addEventListener("bufferedamountlow", () => resolve()));
}
