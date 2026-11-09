# Doppler paired-run UI deployment — 2026-11-09

Deployed demo source `7e174eab5f346c9dba7698704143cdda5a4f2d4c`
at https://d4da.com/doppler/ using the demo-only sync and Firebase world target.
Hosted runtime remains `ca685808ed0c208583a8cf1780c74ed4ae8bf501` (0.6.33).

World hosting contract, publication hygiene and hosted browser contract passed.
The hosted browser contract uses mocked generation and existing numerical sample
playback. No model/GPU qualification campaign ran.

The live public page was checked without inference or download of model weights:
- A legacy automatic-example preference does not fetch any activity sample.
- Initial state: editable sky prompt, empty answer, no unrelated grid.
- Explicit example: recorded Qwen prompt `Say hello in one word.`, answer
  `Hello!`, Activation changes grid and Qwen source identity shown together.
- Desktop and 390px screenshots; no horizontal overflow or browser errors.

Canonical tests also cover recording-off runs, stale example fetch cancellation,
offline file text pairing and fixed loading anchors at 320, 390 and 1280px.

Component: D4DA Doppler hosting; canonical UI owner `doppler.demo`.
Intent: preserved.
Boundary effects: refreshed demo assets only; runtime and other apps preserved.
