# 07 - Why the usual paths are weaker

## Purpose

Position against alternatives without caricaturing them.

## Slide content

| Path | What it is good at | Cerebras disadvantage |
|---|---|---|
| PyTorch tracing | flexible development | eager traces are not the declared source identity; spatial layout and memory-bounds context the compiler needs is discarded at trace time |
| ONNX | portable signatures | op bodies and placement facts are opaque; a spatial compiler must infer per-PE residency from signatures alone |
| llama.cpp | efficient CPU/GPU kernels | backend kernels are the product, not a portable source contract |
| Spatial compiler IRs (XLA, IREE, MLIR, Triton) | shared lowering frameworks for accelerators | not source-program contracts; recover signatures and ops, but not Doppler's closed JS/WGSL identity |
| Custom CSL rewrite | direct hardware control | loses same-program identity unless separately proven |
| Doppler + Doe Cerebras lane | inference product contract plus lowering receipts | requires covered kernels and hardware validation |

Every alternatives row above the Doppler row discards exactly the placement
context — per-PE residency, memcpy channels, fabric colors, reduction shapes
— that a spatial compiler then has to recover by guessing. The Doppler
contract removes that recovery step from Cerebras's onboarding path.

## Visual spec

- One comparison table.
- Alternatives use `contrast.gray`.
- Doppler plus Doe Cerebras lane row is split `doppler.red` + `doe.blue`.
- Cerebras concern column uses `cerebras.orange` accents.

## Scope guard

- Do not claim alternatives are bad products.
- Do not claim Doppler + Doe Cerebras lane has no remaining work.
- Do not imply Program Bundle is arbitrary JavaScript.

## Evidence sources

- [Doe CSL architecture](https://github.com/doe-gpu/doe/blob/main/docs/csl-architecture.md)
- [Doe Cerebras north star](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-north-star.md)
- [Doppler architecture](https://github.com/clocksmith/doppler/blob/main/docs/architecture.md)
- [Doppler Program Bundle contract](https://github.com/clocksmith/doppler/blob/main/docs/integration/program-bundle.md)
