import type {
  ComputeMessageEnvelope,
  ComputeMessageKind,
  ComputeMessagePayload,
  ContentHash,
  PeerIdentity,
  WebRtcChannelName,
} from "../../contracts/distributed-compute-task.v0.js";
import { canonicalJson } from "./canonical.js";
import { assertHashEqual, hashCanonical } from "./hash.js";

export const PROTOCOL_VERSION = "plasma-compute-webrtc.v0" as const;

export function channelForKind(kind: ComputeMessageKind): WebRtcChannelName {
  if (kind === "chunk-input" || kind === "chunk-input-ack") return "plasma-data";
  if (
    kind === "chunk-result" ||
    kind === "chunk-validate" ||
    kind === "validation-result" ||
    kind === "assembly-manifest" ||
    kind === "disagreement"
  ) return "plasma-receipts";
  return "plasma-control";
}

export async function createEnvelope<T extends ComputeMessagePayload>(input: {
  kind: ComputeMessageKind;
  sessionId: string;
  sender: PeerIdentity;
  sequence: number;
  payload: T;
  taskId?: string;
  chunkId?: string;
  ackFor?: string;
  messageId?: string;
  sentAt?: string;
  signature?: string;
}): Promise<ComputeMessageEnvelope<T>> {
  const payloadHash = await hashCanonical(input.payload);
  return {
    protocolVersion: PROTOCOL_VERSION,
    messageId: input.messageId ?? randomId("msg"),
    kind: input.kind,
    sessionId: input.sessionId,
    taskId: input.taskId,
    chunkId: input.chunkId,
    sender: input.sender,
    sentAt: input.sentAt ?? new Date().toISOString(),
    sequence: input.sequence,
    ackFor: input.ackFor,
    payloadHash,
    payload: input.payload,
    signature: input.signature,
  };
}

export async function verifyEnvelopeHash(envelope: ComputeMessageEnvelope): Promise<void> {
  if (envelope.protocolVersion !== PROTOCOL_VERSION) {
    throw new Error(`unsupported protocol version: ${envelope.protocolVersion}`);
  }
  const actual = await hashCanonical(envelope.payload);
  assertHashEqual(actual, envelope.payloadHash, "payloadHash");
}

export function encodeEnvelope(envelope: ComputeMessageEnvelope): string {
  return canonicalJson(envelope);
}

export function decodeEnvelope(data: string): ComputeMessageEnvelope {
  const value = JSON.parse(data) as ComputeMessageEnvelope;
  if (!value || value.protocolVersion !== PROTOCOL_VERSION || typeof value.kind !== "string") {
    throw new Error("not a plasma compute envelope");
  }
  return value;
}

export function signaturePreimage(envelope: ComputeMessageEnvelope): string {
  const hash = formatHash(envelope.payloadHash);
  return [
    envelope.protocolVersion,
    envelope.messageId,
    envelope.sessionId,
    String(envelope.sequence),
    hash,
  ].join("|");
}

export function formatHash(hash: ContentHash): string {
  return `${hash.algorithm}:${hash.value}`;
}

export function randomId(prefix: string): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues(bytes);
  if (bytes.every((b) => b === 0)) {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
