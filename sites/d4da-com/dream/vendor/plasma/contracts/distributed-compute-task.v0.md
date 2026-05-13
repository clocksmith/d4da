# Distributed Compute Task v0

## 1. Normative Scope

`distributed-compute-task.v0` defines a contract for peer-to-peer distributed
parallel compute where untrusted peers may execute work over WebRTC and WebGPU,
return receipts, and have their outputs validated before assembly.

This contract is implementation-neutral. It does not define signaling servers,
peer discovery storage, kernel libraries, model formats, economics, or UI. It
defines the task, chunk, receipt, validation, disagreement, and assembly
semantics that those runtimes must obey.

The canonical artifacts are:

1. `plasma/contracts/distributed-compute-task.v0.d.ts`
   Machine-readable type contract.
2. This file
   Operational semantics.
3. `plasma/lean/Plasma/DistributedComputeTask.lean`
   Proof scaffold for boundary-critical invariants.

## 2. Design Goal

The contract supports this execution shape:

```text
coordinator creates content-addressed task
  -> partitions task into independent chunks
  -> assigns chunks to peers over WebRTC or another transport
  -> peers execute with WebGPU or CPU reference runtime
  -> peers emit execution receipts
  -> validators compare receipts against policy
  -> accepted chunks assemble in canonical order
  -> final output receives an assembly receipt
```

The trust model is public-untrusted by default. A peer may be fast, slow,
offline, stale, malicious, numerically divergent, or honest-but-incompatible.
Correctness must come from local verification, replication, tolerance policy,
and deterministic assembly, not from peer honesty.

## 3. Explicit Claim Boundary

This contract does not claim "bit-identical WebGPU everywhere."

Each task declares one `determinismClass`:

1. `bit-exact`
   Outputs must match by exact output hash. Appropriate for discrete simulation,
   integer kernels, byte transforms, and CPU-reference replay.
2. `tolerance-bounded`
   Outputs may differ numerically but must satisfy the declared
   `NumericTolerancePolicy`. Appropriate for cross-device WebGPU `f32` work.
3. `replicated-quorum`
   No single output is trusted without enough agreeing executions. Appropriate
   for public peers when no reference runtime is available.

Claims must be phrased as:

> content-addressed, replayable, validated distributed compute under a declared
> determinism class.

Do not claim universal deterministic WebGPU compute without specifying the
class, adapter set, runtime versions, and validation policy.

## 4. WebRTC Protocol Surface

The wire protocol is `plasma-compute-webrtc.v0`.

It uses three logical data channels:

1. `plasma-control`
   Ordered, reliable. Carries handshake, capability advertisements, task offers,
   assignments, cancellation, heartbeat, and error messages.
2. `plasma-data`
   Ordered and reliable by default. Carries input and output artifact byte
   ranges. Runtimes may use unordered delivery only when every payload includes
   byte offsets and hashes.
3. `plasma-receipts`
   Ordered, reliable. Carries execution receipts, peer-subassignment receipts,
   validation receipts, disagreement records, and assembly manifests.

Every message uses `ComputeMessageEnvelope`:

```ts
{
  protocolVersion: "plasma-compute-webrtc.v0",
  messageId,
  kind,
  sessionId,
  taskId?,
  chunkId?,
  sender,
  sentAt,
  sequence,
  ackFor?,
  payloadHash,
  payload,
  signature?
}
```

`payloadHash` is computed over canonical JSON for control/receipt payloads and
over payload bytes for data payloads. If `signature` is present, it signs:

```text
protocolVersion | messageId | sessionId | sequence | payloadHash
```

Unsigned sessions are allowed only under a local or known-peer policy. Public
untrusted peer sessions should require signatures or an equivalent authenticated
channel.

## 5. WebRTC Session Handshake

A session is admitted only after this sequence:

1. Signaling exchange creates `WebRtcSessionDescriptor`.
2. Both sides open `plasma-control`.
3. Initiator sends `hello`.
4. Responder sends `hello-ack`.
5. Each side sends `capability-advertisement`.
6. Coordinator sends `task-offer`.
7. Peer returns `task-accept` or `task-reject`.

No `chunk-assign` may be sent before the task is accepted.

Session admission fails if:

1. protocol versions do not overlap
2. session hash does not match local descriptor
3. peer identity violates policy
4. task admission fails
5. required runtime surface is unsupported

Signaling server behavior, ICE storage, TURN policy, and peer discovery are
outside this contract. The session descriptor only records the evidence needed
to bind a WebRTC connection to task execution.

## 6. Required Task Admission

A `DistributedComputeTask` is admissible only if all checks pass:

1. `contractVersion = "distributed-compute-task.v0"`.
2. `taskHash` is computed from canonical JSON over the task with volatile fields
   excluded.
3. Every `ArtifactRef`, `TensorRef`, and `WebGpuKernelRef` uses a supported
   content hash.
4. Every `WorkChunk.chunkHash` is derived from:
   - `taskId`
   - `ordinal`
   - `inputTensorRefs`
   - `outputTensorRef`
   - `ranges`
   - `dependencyChunkIds`
   - `dispatch`
   - `kernel` when present
5. `PartitionPlan.assemblyOrder` contains every `chunkId` exactly once.
6. `ValidationPolicy.minAgreeingExecutions <= minExecutions`.
7. `tolerance-bounded` tasks define a `NumericTolerancePolicy`.
8. `bit-exact` tasks must not define a non-zero numeric tolerance.
9. `transport.preferred = "webrtc-datachannel"` when the task is intended for
   browser P2P execution.
10. If `ValidationPolicy.requiredTransport` is set, receipts over any other
   transport are ineligible for validation success.
11. If `ValidationPolicy.requirePeerSubassignment = true`, every accepted
   parent receipt must link to an accepted `PeerSubassignment` for the remote
   executor.
12. No chunk may declare side effects outside its output artifact.

Admission failure means no chunk assignment may be issued.

## 7. Work Distribution API

The coordinator API has five normative operations:

1. `createTask`
   Create a content-addressed `DistributedComputeTask` with task hash,
   partition plan, validation policy, and deadlines.
2. `offerTask`
   Send a `task-offer` to a peer with requested role:
   `executor`, `validator`, or `both`.
3. `assignChunk`
   Send a `chunk-assign` containing `ChunkAssignment`, `WorkChunk`, input
   artifact refs, tensor refs, and kernel ref.
4. `issuePeerSubassignment`
   For WebRTC data-plane proof tasks, issue a first-class
   `PeerSubassignment` to the remote peer before the requester can count that
   peer's result. The subassignment binds parent assignment, pair/session,
   requester, peer, task, chunk, input hash, deadline, and subassignment hash.
5. `assemble`
   Produce `AssemblyManifest` from accepted validation receipts.

The executor API has three normative operations:

1. `advertiseCapability`
   Send runtime, adapter, dtype, transport, capacity, and capability hash.
2. `acceptTask`
   Admit or reject a task locally under peer policy.
3. `runChunk`
   Execute the assigned chunk and emit `ExecutionReceipt`.

The validator API has one normative operation:

1. `validateChunk`
   Compare one or more execution receipts against `ValidationPolicy` and emit
   `ValidationReceipt`, optionally with `DisagreementRecord`.

These APIs can be implemented as methods, HTTP endpoints, worker messages, or
WebRTC handlers. The contract requires the message semantics, not the code
shape.

## 8. Message State Machine

Valid happy path:

```text
hello
  -> hello-ack
  -> capability-advertisement
  -> task-offer
  -> task-accept
  -> chunk-assign
  -> chunk-input*
  -> chunk-input-ack*
  -> chunk-progress*
  -> chunk-result
  -> chunk-validate
  -> validation-result
  -> assembly-manifest
```

Failure paths:

- `task-reject` ends peer participation for that task.
- `chunk-cancel` invalidates an assignment unless a result was already accepted.
- `error` must include a stable code and may trigger retry with another peer.
- `disagreement` must be preserved and linked from validation.

Messages with unknown `taskId`, unknown `chunkId`, bad `payloadHash`, invalid
signature, or invalid sequence must be rejected and recorded as protocol errors.

## 9. Transport Rules

WebRTC is a transport, not an authority.

For `webrtc-datachannel` tasks:

1. The default channel must be ordered and reliable.
2. If unordered or unreliable delivery is used, every payload must carry:
   - `taskId`
   - `chunkId`
   - byte range
   - payload hash
   - total payload byte length
3. Peers may use signaling servers, relays, TURN, or direct peer discovery, but
   those mechanisms are outside this contract.
4. A transport failure is not a compute failure. The coordinator may retry the
   same chunk with another peer using the same `chunkHash`.
5. A peer must never promote partially received bytes into an input artifact
   unless the artifact hash verifies.
6. If a task requires peer subassignments, the requester cannot count an
   informal peer result. The remote peer must receive a server/coordinator-issued
   `PeerSubassignment`, sign a receipt or subreceipt against that ID, and the
   parent receipt must link to the accepted peer subassignment.

## 10. WebGPU Execution Rules

For `RuntimeSurface = "browser-webgpu"`, `"node-webgpu"`, or `"doe-webgpu"`:

1. The WGSL source hash and `entryPoint` must match `WebGpuKernelRef`.
2. Adapter information must be recorded in `RuntimeObservation`.
3. Runtime feature and limit requirements must be checked before dispatch.
4. Wall-clock time may be recorded as metrics but must not affect output.
5. Randomness must be explicit input. Hidden runtime randomness is forbidden.
6. Device loss produces `status = "error"` and an `errorCode`; it must not
   produce an accepted receipt.
7. Readback bytes must be hashed before any validation decision.
8. Floating-point tasks must validate by declared tolerance unless the task is
   scoped to one exact backend/runtime pair and declares `bit-exact`.

## 10A. Derived Compute Extension

`derived-compute-extension.v0` is an optional extension for work whose output
is derived from another public artifact, frame, tensor, or admitted buffer
region. It exists to make shared-buffer and future fused-kernel claims
auditable. Without this extension, a task is sidecar distributed compute, even
if it runs near a renderer.

A derived-compute task must declare:

1. `sources`
   Public or redacted source artifacts. For m3t4, this may be a public replay
   artifact, public frame/checkpoint hash, render fixture, or synthetic test
   buffer. It must not be a private ranked config, hidden brain program, auth
   token, mutable Elo state, or non-public strategy input.
2. `bufferRegions`
   The exact byte ranges that a kernel may read or write, their owner
   (`renderer`, `compute`, or `coordinator`), access mode, lifetime, redaction
   mode, and optional region hash.
3. `outputs`
   Derived outputs with source ids, buffer region ids, producer kernel ref,
   output hash, validation policy, and external claim class:
   `advisory`, `display-only`, or `science-candidate`.
4. `policy`
   Booleans that make the boundary machine-checkable:
   `noPrivateInputs`, `noRankedAuthority`, `requireSourceHash`,
   `requireRegionHash`, and `allowSharedBuffers`.

A runtime may claim **Receipt-Verified Shared-Buffer Compute** only if every
shared region is declared in `bufferRegions`, every consumed source hash is
bound into `ExecutionReceipt.derived.sourceHashes`, and every derived output is
bound into `ExecutionReceipt.derived.outputHashes`.

A runtime may claim **Fused-Kernel Chaperoned Compute** only if one admitted
producer kernel produces both the game-visible output and the derived output,
and the execution receipt binds:

1. source artifact/frame hash
2. buffer region hashes before and/or after execution, according to access mode
3. producer kernel hash
4. game-visible output hash, when present
5. derived output hash
6. validation policy for both the game-visible and derived outputs

Shared-buffer derived compute is read-only by default. `read-write` regions
must be scoped to `single-dispatch` or `single-frame` unless a stricter runtime
policy admits a longer lifetime. No derived-compute receipt may grant ranked
authority, mutate authoritative game state, or turn a private input into a
public artifact by hashing it after the fact.

## 11. Validation Semantics

Validation produces a `ValidationReceipt` for each chunk.

### `bit-exact`

Accept if:

1. At least `minExecutions` receipts exist.
2. At least `minAgreeingExecutions` receipts have identical `outputHash`.
3. Runtime and adapter restrictions, if enabled, are satisfied.

Reject if hashes disagree and quorum cannot be reached before timeout.

### `tolerance-bounded`

Accept if:

1. At least `minExecutions` receipts exist.
2. The accepted output is compared against either:
   - a reference execution, or
   - the quorum median/majority output.
3. `maxAbsDiff`, `meanAbsDiff`, `maxRelDiff`, and `maxUlpDiff`, when present,
   are all within policy.
4. The validator records observed diff statistics.

Reject if any required tolerance check fails.

### `replicated-quorum`

Accept if:

1. At least `minAgreeingExecutions` receipts agree under the declared comparison
   rule.
2. Disagreeing receipts are recorded in `DisagreementRecord`.

This class is weaker than reference validation. It is acceptable for throughput
and exploratory workloads, but external claims must say quorum-validated.

## 12. Disagreement And Peer Handling

Every mismatch must produce a `DisagreementRecord` with stable evidence hashes.

Minimum disagreement reasons:

- `hash-mismatch`
- `tolerance-exceeded`
- `runtime-mismatch`
- `adapter-mismatch`
- `timeout`
- `malformed-receipt`

Peer reputation and quarantine are runtime policy, but runtimes must preserve
disagreement records so reputation can be recomputed by an independent auditor.

## 13. Assembly Semantics

Assembly is deterministic.

1. Chunks assemble only in `PartitionPlan.assemblyOrder`.
2. A chunk can enter `acceptedChunks` only if it has:
   - an `ExecutionReceipt` with `status = "accepted"`
   - a `ValidationReceipt` with `validationStatus = "accepted"`
   - an output hash matching the validation decision
3. If all chunks are accepted, `AssemblyManifest.status = "complete"`.
4. If any required chunk is rejected or missing after deadline,
   `AssemblyManifest.status = "partial"` or `"failed"`.
5. The final `assemblyHash` is computed from:
   - task hash
   - partition hash
   - ordered accepted chunk hashes
   - rejected chunk ids and reasons
   - output artifact hash when present

No downstream side effect may consume the distributed output unless the assembly
status is `complete` or a policy explicitly allows partial results.

## 14. Replay Bundle

A `DistributedComputeReplayBundle` is the full evidence artifact:

1. Task contract.
2. Chunk assignments.
3. Execution receipts.
4. Validation receipts.
5. Disagreement records.
6. Assembly manifest.
7. Bundle hash.

An auditor with the input artifacts, kernel, and runtime can replay or
invalidate the bundle. Missing artifacts downgrade the bundle to metadata-only
evidence.

## 15. Suitable First Workloads

The first implementations should use workloads where outputs are cheap to
validate, chunks are independent, and failure is cheap. Do not start with full
protein folding, distributed LLM tensor inference, or private strategy
execution. Those combine scheduling, numeric drift, model/kernel loading,
trust, and assembly before the network has learned to punish bad receipts.

Recommended ladder:

| Rank | Workload | Why it fits | Validation | Product fit |
|---:|---|---|---|---|
| 1 | `m3t4.replay_verify.v1` plus public artifact / seed-sweep checks | Public action logs, artifact bytes, or public preset seed ranges; no hidden brain required | bit-exact replay/action/artifact/seed summary hash | Spectators verify public receipts and tournaments |
| 2 | `m3t4.match_batch.v0` | Deterministic, embarrassingly parallel sweeps, but safe only for public/non-secret policy kernels | bit-exact result hash | Meta-health, rankings, public tournaments |
| 3 | `webgpu.benchmark_league.v0` | Measures real browser GPU capability before harder assignments | deterministic fixtures plus tolerance checks | Scheduler hardware map and drift profile |
| 4 | `asset.tile_postprocess.v0` | Visual, parallel, useful, low-risk | hash plus pixel tolerance | Alpha keying, palette quantization, cleanup, parallax validation |
| 5 | `science.docking_pose_toy.v0` | Independent ligand/pose chunks without wet-lab claims | replicated quorum plus known controls | First science-looking adapter |
| 6 | `science.microscopy_tile_score.v0` | Image tiles parallelize naturally on browser GPUs | ensemble agreement plus reference tiles | Cancer-adjacent, browser-realistic workload |
| 7 | `science.drug_combo_sweep.v0` | Large parameter grids with independent seeds | statistical quorum and confidence intervals | Useful research shape with manageable validation |
| 8 | `science.contact_map_tile.v0` | Folding-adjacent but smaller than full folding | tolerance-bounded tile scores | Bridge toward protein workloads |
| 9 | `science.conformer_search_mini.v0` | Many short stochastic trajectories | replicated seeds plus energy sanity checks | Realistic, but validation is harder |
| 10 | `plasma.tensor_tile.v0` | Direct WebGPU/tensor contract fit | tolerance-bounded tensor comparison | Strong substrate proof; less product-visible |

For m3t4 specifically, public replay/artifact verification should come before
`m3t4.match_batch.v0`. Browser peers can inspect any code and inputs they run.
A match-batch adapter is safe only when it uses public bots, public policy
kernels, server-produced action logs, or a later attested/proof-carrying
runtime. It must not reintroduce hidden ranked brain code into the browser.

Shared-buffer or fused-kernel workloads should come after replay verification,
Device Witness, and at least one non-ranked synthetic buffer fixture using
`derived-compute-extension.v0`.

Avoid starting with:

- full protein folding
- browser-distributed LLM tensor inference
- hidden private-config evaluation
- ranked Elo mutation
- any workload where validation depends on trusting the executor

## 16. Cross-Project Placement

Plasma owns this contract.

Doppler may implement:

- WebGPU kernels
- model/tensor artifact references
- numeric tolerance validators
- peer artifact transport

m3t4 may implement:

- deterministic match-batch tasks
- action-log verification tasks
- replay/frame checkpoint verification tasks
- asset/render probe tasks for visual validation
- community verifier receipts

Reploid may implement:

- task orchestration
- evaluator promotion policies
- external harness scheduling

No project should bypass the receipt and validation boundary if it wants to
claim Plasma-compatible distributed compute.

## 17. Required Lean Invariants

Lean theorem coverage for v0 must include:

1. `accepted_chunk_requires_execution_and_validation`
2. `complete_assembly_requires_all_chunks_accepted`
3. `bit_exact_accept_requires_hash_agreement`
4. `tolerance_accept_requires_policy`
5. `disagreement_blocks_silent_accept`
