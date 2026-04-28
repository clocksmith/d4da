# 09 - How one kernel maps to spatial compute

## Purpose

Use one concrete example instead of four separate walkthroughs.

## Slide content

Four panes:

```wgsl
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g) {
  let d = g.x;
  // sum across d, divide,
  // multiply by weight
}
```

```text
body: rms_norm
axes: [d]
bindings: x, w -> y
reduction: sum_sq over d
epsilon: 1e-6
```

```csl
fn compute() void {
  for (range(d)) |i| {
    sum_sq += x[i] * x[i];
  }
  inv = 1.0 / sqrt(sum_sq/D + eps);
  for (range(d)) |i| {
    y[i] = x[i] * inv * w[i];
  }
}
```

```text
each PE owns hidden chunk
fabric reduce for sum_sq
local divide + multiply
no cross-PE write traffic
```

Same kernel, same axis `d in [0, hidden_size)`, four stages of one lowering.
Different from a backend in the Doe sense: Vulkan, Metal, and CSL backends all
consume TSIR.

## Visual spec

- Four compact panes: WGSL (`doppler.red`), TSIR (`doe.blue`), CSL
  (`doe.blue`), PE grid (`cerebras.orange`).
- Highlight `d in [0, hidden_size)` across all panes.

## Scope guard

- Do not imply all kernels are this simple.
- Do not claim performance from the mapping.

## Evidence sources

- [Doe real TSIR rmsnorm fixture](https://github.com/doe-gpu/doe/tree/main/runtime/zig/tests/tsir/real/rmsnorm)
- [Doe TSIR body emitter](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/emit_kernel_body.zig)
