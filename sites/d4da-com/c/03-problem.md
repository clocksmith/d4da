# 03 - Why Cerebras needs a different contract

## Purpose

Explain why the Cerebras path is not just "run an ONNX model somewhere else."

## Slide content

- Cerebras spatial compute is a complete-program target: layout code,
  per-PE programs, compile parameters, exported symbols, RPC entrypoints,
  memcpy channels, fabric colors, reductions, and host I/O must line up.
- Opaque operator graphs preserve op signatures but hide the body and runtime
  placement facts Cerebras needs.
- **What op-graph compilers must guess, the Program Bundle hands over:**
  per-PE layout, memcpy channels, fabric colors, reduction shapes, and
  symbol/launch ordering arrive as declared contract — not as facts a
  downstream compiler has to recover from incomplete op-graph signatures.
- Op-graph compilers can recover bodies through pattern matching or retracing.
  The value here is not body recovery; it is that the source program is closed
  and identity-pinned by Doppler from the start, not reconstructed downstream.
- Doppler + the Doe Cerebras lane preserve both:
  - program identity from Doppler's closed Program Bundle
  - body/launch/receipt shape through the Doe Cerebras lowering

## Visual spec

- Left: opaque op box in `contrast.gray`, label `MatMul(...)`.
- Right: exposed body contract in `doe.blue`, with slots `axes`, `bindings`,
  `reduction`, `launch`, `symbols`, `h2d/d2h`.
- Destination PE grid uses `cerebras.orange`.

## Scope guard

- Do not say ONNX is useless.
- Do not claim performance.

## Evidence sources

- [Doe CSL architecture](https://github.com/doe-gpu/doe/blob/main/docs/csl-architecture.md)
- [Doe TSIR schema implementation](https://github.com/doe-gpu/doe/blob/main/runtime/zig/src/tsir/schema.zig)
- [Doppler Program Bundle contract](https://github.com/clocksmith/doppler/blob/main/docs/integration/program-bundle.md)
