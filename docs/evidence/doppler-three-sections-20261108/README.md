# Doppler three-section deployment

Production: https://d4da.com/doppler/

The first three-section deployment was pinned to Doppler `b3869fc3`, with Dialogue, Model activity
and Precision effects. Only `/doppler/` assets changed in this deployment. The
Firebase world target republishes the hosting tree; no other sibling source
synchronization was run. Runtime source bytes retain the previously checked
inventory digest recorded in `release.json`.

`preview-controls.json` and `live-controls.json` record the existing browser
contract checks against the preview and production URLs. Their generation is
explicitly mocked. They exercise model controls, token alternatives, stop,
import/export and standalone grid playback, precision views, contrast and
responsive layouts. A passing UI contract is not a hardware or performance
qualification. `physical.json` records actual Chrome 145 / Apple Metal production execution:
Qwen 0.8B imported into OPFS, generated `Hello!`, and captured 72/72 prefill/decode
frames with zero gaps or browser errors. `grid.png` shows the resulting grid.
This bounded smoke is separate from a full hardware qualification campaign.

The layout retains the supplied revision's model naming, duplicate-card removal,
mutually exclusive grid/timing controls, shared file opener and last-message
precision fallback. No additional heatmap types were implemented or implied.
The supplied generic source commit message was preserved; main was not rewritten.

Component: D4DA hosting surfaces / `doppler.demo`.
Intent: preserved for this deployment of the supplied UI revision.
Acceptance: Doppler reachability/shell checks, D4DA hosting/privacy checks,
preview and production browser controls, plus the separately recorded physical
check. Boundary effects: D4DA hosts the pinned Doppler UI/runtime; Reploid and
Jupiter services were not modified.

## Catalog-label follow-up

The follow-up deployment pins `75b822de`, restoring published catalog labels,
including configuration suffixes. `catalog-label-followup.json` checks all six
rendered picker entries against the deployed catalog, the three section headings,
and horizontal overflow at 1280 and 390 pixels, with no page errors. This is a
rendered UI check without inference; the physical result above remains bound to
its original `b3869fc3` release. The focused model-label test and hosted preview
browser contract also passed before this deployment. In-progress activity-grid
source edits that appeared afterward were not staged, synchronized or deployed.
