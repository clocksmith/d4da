# Doppler heatmap deployment — 2026-11-08

Live surface: https://d4da.com/doppler/.

Demo source 0c0ff3ac2bfca4868c1dda585716b90b784957d7, hosted by commit 6853735.
Retained runtime ca685808ed0c208583a8cf1780c74ed4ae8bf501, version 0.6.33.

- Demo-only sync; no sibling runtime/catalog refresh.
- Hosted wrapper browser contract passed, including streamed-event UI checks.
- Hosting contract and publication hygiene passed before deployment.
- Firebase world deployment completed.
- Live checks: 1280/390/320 widths, no overflow, opaque keyed heatmaps,
  automatic digest-checked saved example, recording defaults on, both opt-outs
  persist, Details stays closed, no browser errors. See live-ui.json.
- Weight overview is a labeled block-magnitude summary with missing shapes
  explicitly excluded. It is not a whole-model importance map.

The UI checks replay retained numerical data; model execution is covered separately
by Doppler's reports/demo-heatmap-20261108/ physical receipt when present.
