# 01 - Same program, browser to wafer

## Purpose

Open with the audience decision, not the architecture.

## Slide content

- **We have a Gemma 4 31B Program Bundle:** constrained Doppler JS, declared
  WGSL closure, execution-v1 graph, manifest identity, weights, tokenizer,
  prompt, and reference transcript.
- **Doppler is the product behind the contract:** browser-native WebGPU
  inference, kernels, KV cache, sampling, generation, and API surface.
- **The Doe Cerebras lane lowers that same contract toward Cerebras:**
  HostPlan, CSL, SdkLayout/SDK execution, receipts, and parity binding.
- **Ask:** choose one validation path:
  - Path A: provide endpoint access so we run with `--cmaddr`.
  - Path B: Cerebras runs the bundle and returns the hardware receipt.
- **Caption:** Gemma 4 31B runs on browser WebGPU and compiles cleanly
  against the WSE-3 simulator: 23/23 kernels, host-plan hash-linked. What's
  missing is real silicon for dispatch parity and tok/s.

## Visual spec

- Top line: `Request`.
- Three boxes: Doppler product + Program Bundle (`doppler.red`), Doe Cerebras
  lane lowering/evidence (`doe.blue` / `doe.purple`), Cerebras receipt
  (`cerebras.orange` / `cerebras.charcoal`).
- Two large buttons: `Path A: endpoint` and `Path B: assisted run`.

## Scope guard

- Do not imply both paths are required.
- Do not imply the deck presents all of Doe; it presents the Doe Cerebras lane.
- Do not imply hardware evidence exists until the receipt row is filled.

## Evidence sources

- [Doe Cerebras evidence bundle](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-evidence-bundle.md)
- [Doe Cerebras north star](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-north-star.md)
- [Doppler Program Bundle contract](https://github.com/clocksmith/doppler/blob/main/docs/integration/program-bundle.md)
