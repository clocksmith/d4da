import type {
  ContentHash,
  PeerIdentity,
  WebRtcChannelName,
  WebRtcSessionDescriptor,
} from "../../contracts/distributed-compute-task.v0.js";
import { hashCanonical, sha256Bytes } from "./hash.js";
import { DataChannelEnvelopeTransport, type DataChannelLike } from "./transport.js";

export const PLASMA_DATA_CHANNELS: Record<WebRtcChannelName, RTCDataChannelInit> = {
  "plasma-control": { ordered: true },
  "plasma-data": { ordered: true },
  "plasma-receipts": { ordered: true },
};

export function createPlasmaDataChannels(pc: RTCPeerConnection): Record<WebRtcChannelName, RTCDataChannel> {
  return {
    "plasma-control": pc.createDataChannel("plasma-control", PLASMA_DATA_CHANNELS["plasma-control"]),
    "plasma-data": pc.createDataChannel("plasma-data", PLASMA_DATA_CHANNELS["plasma-data"]),
    "plasma-receipts": pc.createDataChannel("plasma-receipts", PLASMA_DATA_CHANNELS["plasma-receipts"]),
  };
}

export async function collectPlasmaDataChannels(
  pc: RTCPeerConnection,
  timeoutMs = 10_000,
): Promise<Record<WebRtcChannelName, RTCDataChannel>> {
  const channels = new Map<WebRtcChannelName, RTCDataChannel>();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for plasma data channels")), timeoutMs);
    pc.addEventListener("datachannel", (event) => {
      if (!isPlasmaChannelName(event.channel.label)) return;
      channels.set(event.channel.label, event.channel);
      if (channels.size === 3) {
        clearTimeout(timer);
        resolve({
          "plasma-control": channels.get("plasma-control")!,
          "plasma-data": channels.get("plasma-data")!,
          "plasma-receipts": channels.get("plasma-receipts")!,
        });
      }
    });
  });
}

export function createWebRtcEnvelopeTransport(
  channels: Record<WebRtcChannelName, RTCDataChannel | DataChannelLike>,
): DataChannelEnvelopeTransport {
  return new DataChannelEnvelopeTransport(channels);
}

export async function createWebRtcSessionDescriptor(input: {
  sessionId: string;
  coordinator: PeerIdentity;
  participant: PeerIdentity;
  taskId?: string;
  iceServers?: RTCIceServer[];
  offerSdp?: string;
  answerSdp?: string;
  expiresAt: string;
}): Promise<WebRtcSessionDescriptor> {
  const descriptorBase = {
    sessionId: input.sessionId,
    coordinator: input.coordinator,
    participant: input.participant,
    taskId: input.taskId,
    iceServersHash: input.iceServers ? await hashCanonical(input.iceServers) : undefined,
    offerSdpHash: input.offerSdp ? await hashText(input.offerSdp) : undefined,
    answerSdpHash: input.answerSdp ? await hashText(input.answerSdp) : undefined,
    dataChannels: [
      { name: "plasma-control" as const, ordered: true, reliable: true },
      { name: "plasma-data" as const, ordered: true, reliable: true },
      { name: "plasma-receipts" as const, ordered: true, reliable: true },
    ],
    expiresAt: input.expiresAt,
  };
  return {
    ...descriptorBase,
    sessionHash: await hashCanonical(descriptorBase),
  };
}

function isPlasmaChannelName(label: string): label is WebRtcChannelName {
  return label === "plasma-control" || label === "plasma-data" || label === "plasma-receipts";
}

async function hashText(text: string): Promise<ContentHash> {
  return sha256Bytes(new TextEncoder().encode(text));
}
