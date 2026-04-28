# 05 - Why the WGSL+JS shape lowers cleanly to CSL

## Purpose

State the structural reason the Doppler kernel surface lowers to CSL, beyond
"WGSL is text." Both WebGPU and WSE-3 expose **explicit-parallel SIMT**: write
what one unit does, declare topology separately, framework fans out the work.
The lowering is mechanical because the source already declares what an
implicit-execution stack would force the compiler to recover by inference.

## Slide content

Side-by-side mapping of the load-bearing primitives:

| Doppler WebGPU | PyTorch eager | Doe-CSL WSE-3 | Why it lowers |
|---|---|---|---|
| [`kernel.wgsl`](https://github.com/clocksmith/doppler/blob/main/src/gpu/kernels/rmsnorm.wgsl) — per-thread math | opaque cuDNN / ATen call; body never surfaces | [`pe_program.csl`](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/emit_kernel_body_attention.zig) — per-PE math | Both write what one unit does. Framework runs many in parallel. |
| [`kernel.js`](https://github.com/clocksmith/doppler/blob/main/src/gpu/kernels/rmsnorm.js) — dispatch + bindings | eager Python `model(x)` — runtime decides launch | [`layout.csl`](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/doe_wgsl/emit_csl_matmul.zig#L43) + host plan | Topology declared separately from math. Lowering preserves the split. |
| [`subgroupAdd`](https://github.com/clocksmith/doppler/blob/main/src/gpu/kernels/softmax_subgroup.wgsl#L82), `subgroupBroadcast` | no exposed primitive; reductions buried in NCCL | [`mpi_x.broadcast`](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/doe_wgsl/emit_csl_matmul.zig#L61) (`collectives_2d`) | Cheap intra-region collectives. Same primitive, different scale. |
| [`GPUBuffer`](https://github.com/clocksmith/doppler/blob/main/src/gpu/kernels/rmsnorm.js#L48) + usage flags + `Float32Array` | `torch.tensor` — allocator-managed, lifetime dynamic | [`var x: [N]f32 = @zeros(...)`](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/emit_kernel_body_attention.zig#L113) + `@export_memcpy` | No implicit allocation. Lifetime, dtype, visibility static. |
| [`@compute @workgroup_size(...)`](https://github.com/clocksmith/doppler/blob/main/src/gpu/kernels/rmsnorm.wgsl#L115) | `model.forward(x)` — entry point is whichever Python you ran | [`task fn compute()`](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/doe_wgsl/emit_csl_matmul.zig#L170) + `@bind_local_task` | One named entry, declared launch shape. Not implicit graph traversal. |

The deep contrast: PyTorch eager allocates and dispatches as Python runs —
implicit by construction. Lowering an implicit-execution stack to a spatial
backend means *recovering* topology by trace analysis. Lowering an
explicit-parallel stack means re-emitting code that already declared it.

## Visual spec

- Four-column comparison table dominates the slide.
- Doppler header in `doppler.red`; PyTorch header in `contrast.gray`; Doe-CSL
  header in `doe.blue`.
- "Why it lowers" column accents in `accent.gold` for the matched-primitive rows.

## Scope guard

- Do not claim WGSL and CSL are syntactically similar; they aren't.
- Do not claim the lowering is fully automatic; the host-plan tool still picks kernel variants for the target.
- Do not imply every WGSL feature has a CSL equivalent (texture sampling, `subgroupBallot`, atomics on storage buffers — not in scope).
- Do not present this as a performance argument. It is an authoring/lowering argument.

## Evidence sources

- [Doe TSIR body emitter](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/emit_kernel_body.zig)
- [Doe CSL host-plan tool](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/csl_host_plan_tool.zig)
- [Doppler kernel registry](https://github.com/clocksmith/doppler/tree/main/src/gpu/kernels)
- [Doppler architecture](https://github.com/clocksmith/doppler/blob/main/docs/architecture.md)
