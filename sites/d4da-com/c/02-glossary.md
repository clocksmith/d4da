# 02 - Quick glossary alignment

## Purpose

Define the words a Cerebras reviewer must know before any later slide becomes
useful. Program Bundle, TSIR, HostPlan, CSL, and simfabric appear on every
following slide; defining them first prevents the audience from spending the
contract slides cognitively catching up.

## Slide content

- **Program Bundle:** Doppler's closed portable model-program artifact:
  manifest, execution graph, constrained JS, declared WGSL, artifacts, and
  reference transcript.
- **CSL:** Cerebras Software Language, the code emitted for PE-grid execution.
- **TSIR:** the shared semantic IR for supported kernels: explicit axes,
  bindings, reductions, body op, and emitters for CSL plus reference/WebGPU/
  MSL/SPIR-V/DXIL sanity checks.
- **HostPlan:** ordered launch plan with symbols, compile targets, tensor
  bindings, and identity hashes.
- **simfabric:** Cerebras SDK simulator; useful for bounded evidence, not a
  substitute for hardware.

## Visual spec

- Five definition cards.
- Program Bundle card uses `doppler.red`.
- TSIR and HostPlan cards use `doe.blue`; TSIR card includes small backend
  chips labeled `ref`, `WebGPU`, `MSL`, `SPIR-V`, `DXIL`, `CSL`.
- simfabric card uses `doe.purple` feeding `cerebras.orange`.
- CSL card uses `cerebras.orange`.

## Scope guard

- Keep definitions short enough to read on first encounter.
- Do not make simfabric look like hardware.
- Do not imply every Doppler kernel has already migrated to TSIR.

## Evidence sources

- [Doe CSL architecture](https://github.com/doe-gpu/doe/blob/main/docs/csl-architecture.md)
- [Doe TSIR source tree](https://github.com/doe-gpu/doe/tree/main/runtime/zig/src/tsir)
- [Doppler Program Bundle contract](https://github.com/clocksmith/doppler/blob/main/docs/integration/program-bundle.md)
