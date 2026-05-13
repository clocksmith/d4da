# Plasma Example Workloads

These files show how domain computations sit above the Plasma distributed
compute network layer. They are examples, not canonical protocol.

- `prime-search.ts`: deterministic integer-range prime search over
  `chunk-assign` / `chunk-result` receipts.

Recommended next adapters:

1. `m3t4.replay_verify.v1` plus public artifact / seed-sweep checks
   Verify public action logs, artifact bytes, frame hashes, checkpoint hashes,
   or public preset seed ranges. This is the safest m3t4 adapter class because
   it needs no hidden brain code.
2. `m3t4.match_batch.v0`
   Run deterministic public-bot match sweeps. This must not execute private
   ranked configs or hidden policy code in a browser peer.
3. `webgpu.benchmark_league.v0`
   Measure adapter capabilities, throughput, timeout rate, and numerical drift
   before assigning harder science workloads.

Scientific kernels such as protein folding, molecular docking, tensor tiles, or
model layers should follow the same shape: describe immutable inputs, partition
work into chunks, execute deterministically, validate receipts, then assemble
only accepted outputs.
