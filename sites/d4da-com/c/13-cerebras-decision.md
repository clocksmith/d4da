# 13 - Cerebras decision

## Purpose

End with the concrete next step.

## Slide content

- **Decision requested:** choose one validation path.
- **Path A:** provide endpoint access; we run the bundle with the Cerebras SDK.
- **Path B:** Cerebras runs the packed bundle and returns the hardware receipt.
- **Success output:** hardware receipt or explicit blocker tied to the same
  Doppler Program Bundle and Doe Cerebras identity chain.

## Visual spec

- Two large side-by-side path cards.
- Path A and Path B both point to one `hardware receipt` node in
  `cerebras.orange`.
- Gold hash spine connects the receipt back to the Doppler contract.

## Scope guard

- Do not bury the ask in backup material.
- Do not promise timeline or performance.

## Evidence sources

- [Doe Cerebras evidence bundle](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-evidence-bundle.md)
- [Doe CSL SDK driver](https://github.com/doe-gpu/doe/blob/main/runtime/zig/tools/csl_sdk_driver.py)
