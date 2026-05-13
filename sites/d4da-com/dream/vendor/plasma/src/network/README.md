# Plasma network layer

Reference TypeScript implementation of the policy services that sit
around `distributed-compute-task.v0`. The contract defines what a
receipt means; this layer decides who gets assigned, who gets paid,
and what happens when a peer misbehaves.

**None of this is part of the contract.** Every module here is
replaceable per deployment. A Protein-folding network with strict
attestation can swap the reputation book for an HSM-backed one; a
public demo can run with no reputation at all. The contract binds them
together; the policy does not.

## Modules

| File                        | Role                                                             |
| ---                         | ---                                                              |
| `canonical.ts`              | Canonical JSON encoding for hash-stable envelopes                |
| `hash.ts`                   | SHA-256 helpers, hash-equality assertion                         |
| `protocol.ts`               | Envelope creation + hash verification                            |
| `transport.ts`              | In-memory transport for tests                                    |
| `webrtc.ts`                 | `RTCDataChannel` adapter                                         |
| `session.ts`                | Channel routing (`plasma-control` / `-data` / `-receipts`)       |
| `peer-registry.ts`          | Online/stale/offline/banned tracking, admission check            |
| `reputation.ts`             | Local reputation book (assignments, receipts, timeouts, errors)  |
| `incentives.ts`             | Neutral credit ledger (auditable, non-token)                     |
| `adversarial-scheduler.ts`  | Redundant executors + separate validator, diversity-preferring   |
| `coordinator.ts`            | Task offer + chunk-assignment helpers                            |
| `executor.ts`               | Executor receipt emission                                        |
| `validator-node.ts`         | `chunk-validate` → `validation-result` handler                   |
| `validator.ts`              | Bit-exact / quorum receipt validation                            |
| `chunking.ts`               | Byte-level chunking with per-chunk SHA-256 before assembly       |
| `assembly.ts`               | Deterministic assembly manifests                                 |

## Invariants

The policy layer is free to be opinionated, but a few rules are
non-negotiable because they map to contract invariants:

1. **No peer validates its own execution.** `adversarial-scheduler.ts`
   excludes validators whose peerId appears in the chunk's executor
   set; `validator.ts` treats this as a protocol violation if the
   coordinator ignores the scheduler.
2. **Bytes are hashed before assembly.** `chunking.ts` verifies
   SHA-256 on every inbound chunk before `ArtifactAssembler` accepts
   it. Corrupted bytes can't enter the output buffer.
3. **Quorum credit is all-or-nothing per group.** `validator.ts`
   returns `agreedReceiptIds` covering every receipt in the winning
   group, not just the representative one. `reputation.ts` credits
   every honest executor in that set.
4. **Rejection reasons are distinguishable.** `incentives.ts` treats
   a disagreement (you diverged from quorum) as a slash, and a
   quorum-missing rejection (the whole chunk failed to attract peers)
   as no-fault. Lumping these was the prior bug.
5. **Errors are surfaced, not swallowed.** `validator-node.ts`
   catches validation failures and emits an `internal-error`
   envelope so the coordinator can reassign the chunk instead of
   hanging.

## Workloads are not the contract

It is deliberate that no scientific kernel lives in this layer. Prime
search, m3t4 simulation batches, protein-folding steps, molecular
docking poses, or WebGPU tensor tiles are each a *workload adapter*
layered on top. See `../examples/prime-search.ts` for the minimal
deterministic demo.

First production-grade adapters:

1. `m3t4.match_batch.v0` — exact deterministic simulation batches.
2. `plasma.prime_search.v0` — tiny public demo.
3. `doppler.webgpu_tensor_tile.v0` — tolerance-bounded WebGPU tiles.

Protein-folding and cancer-research adapters need domain kernels and
validation models; the network layer provides discovery, scheduling,
distribution, execution receipts, validation, incentives, and
assembly around them.

## Explicitly not done here

- **Durable reputation / ledger storage.** In-memory only; real
  deployments add persistence.
- **Global peer discovery backend.** `PeerRegistry` is local;
  discovery (signaling, DHT, bootstrap lists) is pluggable.
- **Sybil resistance and abuse operations.** The contract is
  reproducible; anti-abuse belongs to the product deployment.
- **Payout or token economics.** `CreditLedger` is neutral
  accounting — deployments layer economics on top.
- **Production scheduler persistence.** The reference scheduler is
  stateless across restarts.

The repo now has the reference logic those systems call into. The
next step for real peers is a browser worker page + a coordinator
API, built against these modules unmodified.
