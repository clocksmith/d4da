import type {
  DistributedComputeTask,
  PeerCapability,
  PeerIdentity,
  RuntimeSurface,
} from "../../contracts/distributed-compute-task.v0.js";
import type { ReputationBook, ReputationSnapshot } from "./reputation.js";

export type PeerRegistryStatus = "online" | "stale" | "offline" | "banned";

export interface PeerRegistryEntry {
  peer: PeerIdentity;
  capability: PeerCapability;
  status: PeerRegistryStatus;
  discoveredVia: "manual" | "signaling" | "bootstrap" | "local";
  lastSeenAt: string;
  reputation?: ReputationSnapshot;
}

export interface PeerCandidate extends PeerRegistryEntry {
  admissionReasons: string[];
}

export class PeerRegistry {
  private readonly entries = new Map<string, PeerRegistryEntry>();

  constructor(private readonly reputation?: ReputationBook) {}

  upsert(capability: PeerCapability, input: {
    status?: PeerRegistryStatus;
    discoveredVia?: PeerRegistryEntry["discoveredVia"];
    lastSeenAt?: string;
  } = {}): PeerRegistryEntry {
    const existing = this.entries.get(capability.peer.peerId);
    const entry: PeerRegistryEntry = {
      peer: capability.peer,
      capability,
      status: input.status ?? existing?.status ?? "online",
      discoveredVia: input.discoveredVia ?? existing?.discoveredVia ?? "signaling",
      lastSeenAt: input.lastSeenAt ?? new Date().toISOString(),
      reputation: this.reputation?.snapshot(capability.peer),
    };
    this.entries.set(capability.peer.peerId, entry);
    return entry;
  }

  mark(peer: PeerIdentity | string, status: PeerRegistryStatus): void {
    const peerId = typeof peer === "string" ? peer : peer.peerId;
    const entry = this.entries.get(peerId);
    if (entry) this.entries.set(peerId, { ...entry, status, lastSeenAt: new Date().toISOString() });
  }

  get(peer: PeerIdentity | string): PeerRegistryEntry | undefined {
    const peerId = typeof peer === "string" ? peer : peer.peerId;
    const entry = this.entries.get(peerId);
    if (!entry) return undefined;
    return {
      ...entry,
      reputation: this.reputation?.snapshot(entry.peer),
    };
  }

  list(): PeerRegistryEntry[] {
    return Array.from(this.entries.values(), (entry) => ({
      ...entry,
      reputation: this.reputation?.snapshot(entry.peer),
    }));
  }

  pruneStale(nowMs = Date.now(), staleAfterMs = 120_000): void {
    for (const entry of this.entries.values()) {
      if (entry.status === "banned") continue;
      const ageMs = nowMs - Date.parse(entry.lastSeenAt);
      if (ageMs > staleAfterMs) this.mark(entry.peer, "stale");
    }
  }

  candidatesFor(task: DistributedComputeTask, role: "executor" | "validator" | "both" = "executor"): PeerCandidate[] {
    return this.list()
      .map((entry) => admissionCheck(entry, task, role))
      .filter((candidate): candidate is PeerCandidate => candidate !== null)
      .sort((a, b) => (b.reputation?.score01 ?? 0.5) - (a.reputation?.score01 ?? 0.5));
  }
}

export function admissionCheck(
  entry: PeerRegistryEntry,
  task: DistributedComputeTask,
  role: "executor" | "validator" | "both",
): PeerCandidate | null {
  if (entry.status !== "online") return null;
  if (!entry.capability.transports.includes(task.transport.preferred)) return null;
  // Kernel tasks need *some* WebGPU surface; accept any `*-webgpu`
  // runtime so new adapters (wgpu-native, metal-webgpu, etc) admit
  // without a code change.
  if (task.kernel && !hasWebGpuSurface(entry.capability.runtimeSurfaces)) return null;
  if (task.tensors.some((tensor) => !entry.capability.supportedDTypes.includes(tensor.dtype))) return null;
  // Distributed contract: a peer only ever holds chunks, not the whole
  // task. Enforce per-chunk capacity only; `maxTaskBytes` is reserved
  // for single-peer local runs. maxChunkBytes is compared against the
  // largest artifact byte-length because an artifact boundary is the
  // tightest envelope the peer must hold in memory at once.
  if (entry.capability.maxChunkBytes < maxChunkBytes(task)) return null;
  const reasons = [`role:${role}`, `transport:${task.transport.preferred}`];
  if (task.kernel) reasons.push("kernel:webgpu");
  return { ...entry, admissionReasons: reasons };
}

function hasWebGpuSurface(surfaces: RuntimeSurface[]): boolean {
  return surfaces.some((s) => String(s).endsWith("-webgpu"));
}

function maxChunkBytes(task: DistributedComputeTask): number {
  if (task.inputArtifacts.length === 0) return 0;
  return Math.max(...task.inputArtifacts.map((artifact) => artifact.byteLength));
}
