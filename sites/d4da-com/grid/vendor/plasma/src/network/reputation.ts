import type {
  DisagreementRecord,
  ExecutionReceipt,
  PeerIdentity,
  ValidationReceipt,
} from "../../contracts/distributed-compute-task.v0.js";

export interface PeerReputation {
  peerId: string;
  assignedChunks: number;
  completedChunks: number;
  acceptedExecutions: number;
  rejectedExecutions: number;
  validationAccepts: number;
  validationRejects: number;
  disagreements: number;
  timeouts: number;
  protocolErrors: number;
  totalComputeMs: number;
  lastUpdatedAt?: string;
}

export interface ReputationSnapshot extends PeerReputation {
  reliability01: number;
  correctness01: number;
  validatorQuality01: number;
  penalty01: number;
  score01: number;
}

export class ReputationBook {
  private readonly peers = new Map<string, PeerReputation>();

  get(peer: PeerIdentity | string): PeerReputation {
    const peerId = typeof peer === "string" ? peer : peer.peerId;
    const existing = this.peers.get(peerId);
    if (existing) return existing;
    const created = initialReputation(peerId);
    this.peers.set(peerId, created);
    return created;
  }

  snapshot(peer: PeerIdentity | string): ReputationSnapshot {
    return scoreReputation(this.get(peer));
  }

  allSnapshots(): ReputationSnapshot[] {
    return Array.from(this.peers.values(), scoreReputation);
  }

  recordAssignment(peer: PeerIdentity): ReputationSnapshot {
    const rep = this.touch(peer.peerId);
    rep.assignedChunks += 1;
    return scoreReputation(rep);
  }

  recordExecution(
    receipt: ExecutionReceipt,
    validation?: ValidationReceipt,
    agreedReceiptIds?: readonly string[],
  ): ReputationSnapshot {
    const rep = this.touch(receipt.peer.peerId);
    if (receipt.status === "accepted") rep.completedChunks += 1;
    if (receipt.metrics.computeMs !== undefined) rep.totalComputeMs += receipt.metrics.computeMs;
    // Credit every executor whose output matched the winning quorum,
    // not only the representative receipt the validator happened to
    // cite. Fall back to acceptedReceiptId when agreedReceiptIds isn't
    // supplied, for older callers.
    const inQuorum = agreedReceiptIds
      ? agreedReceiptIds.includes(receipt.receiptId)
      : validation?.acceptedReceiptId === receipt.receiptId;
    if (validation?.validationStatus === "accepted" && inQuorum) {
      rep.acceptedExecutions += 1;
    } else if (validation?.validationStatus === "rejected") {
      rep.rejectedExecutions += 1;
    }
    return scoreReputation(rep);
  }

  recordValidation(receipt: ValidationReceipt): ReputationSnapshot {
    const rep = this.touch(receipt.validator.peerId);
    if (receipt.validationStatus === "accepted") rep.validationAccepts += 1;
    if (receipt.validationStatus === "rejected") rep.validationRejects += 1;
    return scoreReputation(rep);
  }

  recordDisagreement(record: DisagreementRecord, peers: PeerIdentity[] = []): void {
    for (const peer of peers) {
      const rep = this.touch(peer.peerId);
      rep.disagreements += 1;
      rep.lastUpdatedAt = record.recordedAt;
    }
  }

  recordTimeout(peer: PeerIdentity): ReputationSnapshot {
    const rep = this.touch(peer.peerId);
    rep.timeouts += 1;
    return scoreReputation(rep);
  }

  recordProtocolError(peer: PeerIdentity): ReputationSnapshot {
    const rep = this.touch(peer.peerId);
    rep.protocolErrors += 1;
    return scoreReputation(rep);
  }

  private touch(peerId: string): PeerReputation {
    const rep = this.get(peerId);
    rep.lastUpdatedAt = new Date().toISOString();
    return rep;
  }
}

export function initialReputation(peerId: string): PeerReputation {
  return {
    peerId,
    assignedChunks: 0,
    completedChunks: 0,
    acceptedExecutions: 0,
    rejectedExecutions: 0,
    validationAccepts: 0,
    validationRejects: 0,
    disagreements: 0,
    timeouts: 0,
    protocolErrors: 0,
    totalComputeMs: 0,
  };
}

export function scoreReputation(rep: PeerReputation): ReputationSnapshot {
  const reliability01 = ratio(rep.completedChunks + 1, rep.assignedChunks + 2);
  const correctness01 = ratio(rep.acceptedExecutions + 1, rep.acceptedExecutions + rep.rejectedExecutions + 2);
  const validatorQuality01 = ratio(rep.validationAccepts + 1, rep.validationAccepts + rep.validationRejects + 2);
  // Geometric decay so extra errors always cost something. k=0.7 per
  // protocol error means a single error costs ~30% of remaining trust
  // and the 10th error still matters (prior linear-clamp saturated at 3
  // protocol errors).
  const penalty01 = 1 - (
    Math.pow(0.8, rep.disagreements) *
    Math.pow(0.9, rep.timeouts) *
    Math.pow(0.7, rep.protocolErrors)
  );
  const score01 = clamp01((0.4 * reliability01) + (0.4 * correctness01) + (0.2 * validatorQuality01)) * (1 - penalty01);
  return {
    ...rep,
    reliability01,
    correctness01,
    validatorQuality01,
    penalty01,
    score01,
  };
}

function ratio(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return clamp01(numerator / denominator);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
