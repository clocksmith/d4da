# 12 - Limits and non-claims

## Purpose

Keep the pitch credible.

## Slide content

- Not a performance claim: simfabric measures correctness; tok/s requires
  real silicon.
- Not hardware-validated: Gemma 4 31B 23/23 is compiled; Qwen 3.6 27B has
  17 of 19 compile targets in hand. WSE hardware receipt is what's asked.
- Bounded TSIR coverage: cross-backend canary + emit covers named supported
  kernels. New ops stay out of the claim until landed.
- Same identity is necessary but not sufficient; parity still needs receipts.
- Real-weight pinning is source identity, not Cerebras execution evidence.
- Hardware validation is the decision this deck asks Cerebras to help close.

## Visual spec

- Six-row checklist.
- Use `contrast.gray` warning markers.
- Use small color chips for scope: Doppler product/contract, Doe Cerebras
  lowering, Doe Cerebras evidence, Cerebras hardware.

## Scope guard

- Do not weaken this slide for presentation polish.
- If a limitation becomes solved, move it to slide 08 with receipt evidence.

## Evidence sources

- [Doe Cerebras north star](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-north-star.md)
- [Doe Cerebras CSL status](https://github.com/doe-gpu/doe/blob/main/docs/status/cerebras-csl.md)
- [Doe parity receipt schema](https://github.com/doe-gpu/doe/blob/main/config/doe-parity-receipt.schema.json)
