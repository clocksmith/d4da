import type {
  ExecutionReceipt,
  PeerIdentity,
  ValidationReceipt,
} from "../../contracts/distributed-compute-task.v0.js";
import { randomId } from "./protocol.js";

export type CreditEventKind =
  | "assignment"
  | "execution-accepted"
  | "execution-rejected"
  | "validation-accepted"
  | "validation-rejected"
  | "disagreement-penalty"
  | "timeout-penalty"
  | "protocol-penalty";

export interface CreditEvent {
  eventId: string;
  peer: PeerIdentity;
  kind: CreditEventKind;
  taskId?: string;
  chunkId?: string;
  amount: number;
  reason: string;
  recordedAt: string;
}

export interface CreditAccount {
  peerId: string;
  balance: number;
  earned: number;
  penalized: number;
}

export class CreditLedger {
  private readonly accounts = new Map<string, CreditAccount>();
  private readonly events: CreditEvent[] = [];

  account(peer: PeerIdentity | string): CreditAccount {
    const peerId = typeof peer === "string" ? peer : peer.peerId;
    const existing = this.accounts.get(peerId);
    if (existing) return existing;
    const created = { peerId, balance: 0, earned: 0, penalized: 0 };
    this.accounts.set(peerId, created);
    return created;
  }

  record(event: Omit<CreditEvent, "eventId" | "recordedAt">): CreditEvent {
    const full: CreditEvent = {
      ...event,
      eventId: randomId("credit"),
      recordedAt: new Date().toISOString(),
    };
    const account = this.account(event.peer);
    account.balance += full.amount;
    if (full.amount >= 0) account.earned += full.amount;
    else account.penalized += Math.abs(full.amount);
    this.events.push(full);
    return full;
  }

  creditExecution(
    receipt: ExecutionReceipt,
    accepted: boolean,
    rejection: "disagreement" | "quorum-missing" | "other" = "other",
  ): CreditEvent {
    const computeMs = receipt.metrics.computeMs ?? 0;
    const transferKb = (receipt.metrics.transferInBytes + receipt.metrics.transferOutBytes) / 1024;
    if (accepted) {
      return this.record({
        peer: receipt.peer,
        kind: "execution-accepted",
        taskId: receipt.taskId,
        chunkId: receipt.chunkId,
        amount: 1 + Math.log1p(computeMs + transferKb) / 10,
        reason: "accepted execution receipt",
      });
    }
    // Disagreement means the peer disagreed with the winning group —
    // that's a slashable fault. Quorum-missing means the whole chunk
    // failed to attract enough executors — no-fault for this peer, no
    // reward.
    const kind: CreditEventKind = rejection === "disagreement" ? "disagreement-penalty" : "execution-rejected";
    const amount = rejection === "disagreement" ? -1 : 0;
    return this.record({
      peer: receipt.peer,
      kind,
      taskId: receipt.taskId,
      chunkId: receipt.chunkId,
      amount,
      reason: rejection === "disagreement"
        ? "execution disagreed with quorum"
        : "execution not credited (quorum not reached)",
    });
  }

  creditValidation(receipt: ValidationReceipt): CreditEvent {
    const accepted = receipt.validationStatus === "accepted";
    return this.record({
      peer: receipt.validator,
      kind: accepted ? "validation-accepted" : "validation-rejected",
      taskId: receipt.taskId,
      chunkId: receipt.chunkId,
      amount: accepted ? 0.25 : 0,
      reason: accepted ? "validation receipt accepted" : "validation rejected chunk",
    });
  }

  penalize(peer: PeerIdentity, kind: Extract<CreditEventKind, "timeout-penalty" | "protocol-penalty" | "disagreement-penalty">, reason: string): CreditEvent {
    return this.record({ peer, kind, amount: kind === "protocol-penalty" ? -2 : -1, reason });
  }

  listEvents(): readonly CreditEvent[] {
    return this.events;
  }

  listAccounts(): CreditAccount[] {
    return Array.from(this.accounts.values()).sort((a, b) => b.balance - a.balance);
  }
}
