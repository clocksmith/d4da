# Doppler quiet progress deployment — 2026-11-09

Component: D4DA-hosted Doppler demo.
Intent: changed as requested: one animated loading/generation indicator, less routine metadata, previous section-heading removal honored.
Boundary effects: `/doppler/` presentation only. The published runtime remains `ca685808ed0c208583a8cf1780c74ed4ae8bf501`; demo source is `589f6ee9807871c8337e3bbaa9c192ac7e3307e3`.

The hosted public-API contract journey passed with controlled execution fixtures: loading, streaming, branches, cancellation, error visibility, recording/playback, live activation changes, import/export, reduced motion and responsive controls. This is browser presentation evidence, not a new model or GPU qualification.

Direct production boot checks at 1280 and 390 pixels found zero page errors and zero horizontal overflow, a default prompt, one progress indicator, no repeated readiness/loading bars, and visually hidden section headings. Six changed public resources matched the prepared bytes. See `live.json`, screenshots and `live-contract.log`.

The initial instruction was mistakenly applied to Reploid. That change was reverted and redeployed in `15330d845`; the earlier single-model-picker repair remains. The live Reploid bundle again matches `a128d5f24`, confirmed by `live.json`. No unrelated runtime edits or provider services were changed.
