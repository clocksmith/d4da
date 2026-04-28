# 11 - Refresh loop: why future evidence is cheap

## Purpose

Lean into the operational advantage: evidence refreshes from the Doppler
contract, not from a bespoke port.

## Slide content

- New model version, prompt, or kernel path.
- Doppler emits a new closed Program Bundle: manifest, execution-v1 graph,
  constrained JS, reachable WGSL closure, artifacts, and reference transcript.
- The Doe Cerebras lane re-ingests the bundle and re-emits HostPlan, CSL,
  simulator/hardware runner config, receipts, and parity bind.
- Unsupported kernels or missing evidence fail as explicit blockers rather than
  silently falling back.
- Unsupported kernels stay out of the claim until landed.
- Refresh moves the receipt across execution targets; it does not rewrite the
  model.

## Visual spec

- Circular flow with four nodes.
- Doppler node in `doppler.red`; Doe Cerebras node in `doe.blue`; receipt
  node in `doe.purple`; Cerebras node in `cerebras.orange`.
- Gold identity spine remains visible through the loop.

## Scope guard

- Refresh is cheap only if the Doppler Program Bundle is complete and closed.
- New unsupported kernels still need body-op/emitter work.

## Evidence sources

- [Doe Doppler ingest boundary](https://github.com/doe-gpu/doe/blob/main/docs/doppler-ingest.md)
- [Doe Cerebras evidence bundle](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-evidence-bundle.md)
- [Doppler Program Bundle contract](https://github.com/clocksmith/doppler/blob/main/docs/integration/program-bundle.md)
