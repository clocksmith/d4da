# 08 - Identity chain: from Doppler contract to receipt

## Purpose

Show exactly where identity is needed and why it matters.

## Slide content

1. Doppler contract identity: manifest hash, execution graph hash, expanded
   step hash, WGSL digests, weight shard hashes, weight-format metadata,
   tokenizer, prompt, reference transcript.
2. Doe Cerebras lowering identity: HostPlan hash, compile target hashes,
   emitted CSL, runner version.
3. Receipt identity: WebGPU transcript, simfabric transcript, hardware receipt,
   parity bind.

## Visual spec

- One horizontal hash spine in `accent.gold`.
- Doppler source nodes use `doppler.red`.
- Doe Cerebras lowering uses `doe.blue`.
- Receipt node uses `cerebras.orange` because the visible endpoint is the
  hardware receipt.

## Scope guard

- Identity is not correctness by itself.
- Numeric parity still needs receipts and comparison.

## Evidence sources

- [Doe CSL reference parity schema](https://github.com/doe-gpu/doe/blob/main/config/doe-csl-reference-parity.schema.json)
- [Doe CSL transcript runner](https://github.com/doe-gpu/doe/blob/main/bench/tools/run_doe_csl_int4ple_transcript.py)
- [Doppler Program Bundle schema](https://github.com/clocksmith/doppler/blob/main/src/config/schema/program-bundle.schema.js)
