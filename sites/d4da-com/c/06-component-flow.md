# 06 - Component flow: Doppler → host plan → Doe → TSIR → CSL

## Purpose

Left-to-right system-level pipeline diagram. Names the actual files and tools
at each stage so reviewers can map every box to source. Complements 04a
(primitive mapping) by showing the *artifacts* that flow between stages,
not just the architectural symmetry.

## Slide content

Five columns, left to right:

**1. Doppler authoring** (`doppler.red`)
- `src/gpu/kernels/*.wgsl` — per-thread math
- `src/gpu/kernels/*.js` — dispatch geometry + bindings
- `src/inference/pipelines/text/*.js` — execution graph (`host_entrypoint` phases)
- `src/config/conversion/<family>/<model>.json` — architecture spec

**2. Program Bundle** (`accent.gold`)
Closed artifact: manifest hash, execution-v1 graph, WGSL closure, weights,
tokenizer, reference transcript. Identity-pinned.

**3. Doe ingest** (`doe.blue`)
- `runtime/zig/src/csl_host_plan_tool.zig` — reads bundle, builds host plan
- `runtime/zig/src/doe_wgsl/` — WGSL → TSIR frontend (extracts semantic body ops)
- `host-plan.json` — ordered launch list with kernel keys, shapes, bindings

**4. TSIR + emit** (`doe.blue` / `doe.purple`)
- `runtime/zig/src/tsir/schema.zig` — semantic body op enum (`rms_norm`, `attention_scores`, `matmul`, …)
- `runtime/zig/src/tsir/emit_kernel_body.zig` + family files (`emit_kernel_body_attention.zig`, etc.) — per-op CSL emit
- `runtime/zig/src/tsir/reference_interpreter.zig` — host-side parity oracle

**5. CSL program** (`cerebras.orange`)
- `compile/<kernel>/pe_program.csl` — per-PE math, one per kernel class (Gemma: 17 classes)
- `compile/<kernel>/layout.csl` — PE grid + fabric routing
- `simulator-plan.json` — simfabric run config

Edges between columns labeled with what crosses the boundary:

```
Doppler  ──closed contract──▶  Bundle
Bundle   ──manifest + WGSL closure──▶  Doe ingest
Doe      ──semantic body ops──▶  TSIR
TSIR     ──pe_program + layout emit──▶  CSL
CSL      ──compile targets──▶  cslc → simfabric / hardware
```

## Visual spec

- Five columns left-to-right, equal width.
- Column 1: 4 stacked nodes in `doppler.red` (WGSL files, JS sidecars, pipeline JS, conversion config).
- Column 2: single tall node in `accent.gold` — Program Bundle, identity-spine emphasis.
- Column 3: 2 nodes in `doe.blue` (host-plan tool, doe_wgsl frontend).
- Column 4: 3 nodes in `doe.blue` (schema, emit_kernel_body family, reference_interpreter).
- Column 5: stack of `cerebras.orange` nodes — multiple `pe_program.csl` cards (one per kernel class), one `layout.csl`, one `simulator-plan.json`.
- Horizontal arrows between columns in `accent.gold`, labeled with the artifact crossing the boundary.
- Bottom strip: `simfabric` (`doe.purple`) and `hardware receipt` (`cerebras.orange`) as terminal sinks fed by the CSL column.

## Scope guard

- Do not imply this is a one-pass automatic pipeline — the host plan tool requires kernel-path rules, TSIR semantic schema is hand-curated per body op, and emit family files are written kernel-class by kernel-class.
- Do not imply every Doppler kernel goes through TSIR — some (texture sampling, atomics on storage) have no TSIR coverage and stay explicit blockers or lower direct WGSL→CSL.
- Do not present the CSL output as runnable on hardware without `cslc` compile + `cs_python` execution.

## Evidence sources

- [Doe host-plan tool](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/csl_host_plan_tool.zig)
- [Doe TSIR schema](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/schema.zig)
- [Doe TSIR body emitter](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/emit_kernel_body.zig)
- [Doe reference interpreter](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/reference_interpreter.zig)
- [Doppler kernel registry](https://github.com/clocksmith/doppler/tree/main/src/gpu/kernels)
- [Doppler Program Bundle contract](https://github.com/clocksmith/doppler/blob/main/docs/integration/program-bundle.md)
