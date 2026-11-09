# Hosted Doppler runtime repair publication

This publication updates the hosted runtime from `ca685808` to `5054ea23`,
matching the already hosted demo source. The generated snapshot includes the
RMSNorm and Qwen GQA backward-softmax barriers, their registered shader digests,
the earlier FFN dtype repair, and the intervening committed loader/tokenizer and
execution refactors. It is a complete runtime snapshot, not a two-line patch.
MiniCPM and LFM2 catalog records retain the bounded evidence and published
artifact identities already approved upstream. This publication adds no model
qualification and changes no precision policy or Gemma production guards.

The source demo remains at 838 modules and 9,973,179 bytes. The hosted shell is
838 modules and 9,990,332 bytes, leaving 9,668 bytes under the unchanged
10,000,000-byte limit. Its module ceiling remains 838. `release.json` binds the
exact runtime inventory; `shell-budget.json` identifies the hosted shell.

## Candidate checks

- `node scripts/sync-world-doppler.mjs --doppler-only`
- `node scripts/check-world-doppler.mjs`
- `node scripts/check-publication-hygiene.mjs sites/d4da-com`
- From Doppler: `node tools/generate-demo-shell-manifest.js --root ../d4da/sites/d4da-com/doppler --url-prefix /doppler --cache-prefix doppler-world-shell- --check`
- From Doppler: `DOPPLER_DEMO_ORIGIN=http://127.0.0.1:8876 DOPPLER_DEMO_ENTRYPOINT=/doppler/ DOPPLER_BROWSER_CHANNEL=chrome node tools/demo-contract-smoke.js`

The last command exercises mocked execution; its stdout receipt is retained as
`candidate-controls.json`. It checks the actual hosted wrapper and shell identity.
The separate `candidate-physical.json` records real Chrome 157 / Apple Metal work
against the generated hosted files. The browser imported both operator regression
helpers from the hosted `tests/kernels/` and executed them with the hosted runtime:
48 F16 RMSNorm dispatches across immediate/recorded modes; 48 recomputed-softmax
dispatches plus six complete backward calls. These pass their existing numerical
and repeatability checks. This does not reproduce backward-softmax corruption or
the historical Gemma NaN. The earlier upstream fused controls establish the
RMSNorm repeatability repair separately.

The actual UI then acquired Qwen 3.5 0.8B, generated `1,2,3,4,5`, and captured
240 layer-output frames covering all 24 layers in prefill and decode. Its token
IDs match the earlier live smoke, with the same weight manifest. Live captions
advanced during generation. The saved recording opened in another browser
context offline with no model loaded. Screenshots and geometry checks cover
1280, 390 and 320 pixels; these are viewport checks, not physical-phone evidence.
The full recording remains a local diagnostic artifact, identified by its SHA-256
in the receipt, rather than a new model or hosted demonstration asset.

The first physical harness attempt completed both operator checks but stopped at
an obsolete `status-text` selector before the model-load check. The corrected
harness uses `model-select-status`; its successful result is retained separately.
`harness-selector-failure.json` preserves that failure, with only the machine-local
workspace prefix normalized. No runtime source was changed for this harness error.

Only the owned Doppler copy was synchronized. Publication uses the existing
Firebase `world` target, which republishes the world tree; no other sibling copy,
application target, provider service or GPU limit is changed.

Component: D4DA hosting surfaces / `doppler.demo` / `doppler.runtime-source`.
Intent: preserved.
Acceptance evidence: commands and scoped receipts above; live verification is
recorded separately after publication.
Boundary effects: D4DA serves the pinned Doppler runtime snapshot.

## Production verification

Published D4DA `2f34abb` to the existing world target, Hosting version
`637771e2fa002e5e`. `deployment.json` retains the live-channel identity.
`live-bytes.json` verifies all 56 changed served files byte-for-byte against that
commit. The production release binds both runtime and demo to Doppler `5054ea23`.

`live-controls.json` records the same hosted UI contract against
`https://d4da.com/doppler/`, including worker startup, with mocked execution.
`live-physical.json` separately repeats the two actual shader regressions, fresh
Qwen acquisition and generation, 240 layer frames, viewport checks and offline
standalone replay against production. Generated token IDs match the candidate.
These bounded Chrome / Apple Metal checks add no other model, device, answer
quality or performance qualification. The source-level backward race and the
historical NaN evidence retain the limits stated above.
