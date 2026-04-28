# 04 - The fit: Doppler plus Doe Cerebras lane

## Purpose

State why Doppler as an inference product and the Doe Cerebras lane compose
well for Cerebras.

## Slide content

- **Doppler contributes the real product:** browser-native WebGPU inference,
  kernels, KV cache, sampling, generation, OpenAI-compatible API behavior, and
  the portable Program Bundle: manifest-owned execution-v1 graph, constrained
  JS entrypoints, declared WGSL module closure, weights, tokenizer/input
  identity, and browser reference transcript.
- **The Doe Cerebras lane contributes the retargeting discipline:** bundle
  ingest, WebGPU capture where useful, TSIR where semantic coverage exists,
  HostPlan, CSL emitters, SDK/simfabric/hardware runners, and parity receipts.
- **TSIR contributes independent semantic oracles:** supported kernels can run
  through Doe's reference interpreter and ordinary GPU emitters
  (WebGPU/MSL/SPIR-V) before the same body is debugged through CSL.
- **Same program, browser to wafer:** the Program Bundle that runs through
  WebGPU in a consumer browser is the same artifact this lane lowers to a
  Cerebras execution receipt. The source identity, kernel closure, weights,
  and reference transcript are identical at both ends; only the execution
  target changes. No retracing, no re-authoring.
- **Cerebras benefits:** the program arrives as a governed contract with
  exposed placement facts, cross-backend sanity checks, and replayable evidence
  instead of a one-off port.

## Visual spec

- Primary visual: a single vertical funnel — Doppler Program Bundle
  (`doppler.red`) → Doe Cerebras lowering (`doe.blue` / `doe.purple`) →
  Cerebras validation lane (`cerebras.orange`). This funnel must dominate.
- Subordinate the TSIR oracle fanout: render the `reference`, `WebGPU`, `MSL`,
  `SPIR-V`, `DXIL` chips small and muted in `doe.lightBlue`, attached as a side
  branch off the Doe lowering stage so they read as supporting cross-checks
  rather than a parallel target stack.
- Merge label on the funnel: `closed program bundle -> spatial lowering`.

## Scope guard

- Do not imply Doe owns the model source.
- Do not imply the whole Doe repo is in scope.
- Do not imply TSIR covers every current kernel.
- Do not present MSL/SPIR-V/WebGPU as deployment targets for Cerebras; they are
  semantic-debugging oracles.

## Evidence sources

- [Doe Doppler ingest boundary](https://github.com/doe-gpu/doe/blob/main/docs/doppler-ingest.md)
- [Doe CSL architecture](https://github.com/doe-gpu/doe/blob/main/docs/csl-architecture.md)
- [Doe TSIR body emitter](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/emit_kernel_body.zig)
- [Doe TSIR reference interpreter](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/reference_interpreter.zig)
- [Doppler Program Bundle contract](https://github.com/clocksmith/doppler/blob/main/docs/integration/program-bundle.md)
