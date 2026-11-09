# Live Model paths and playback separation — 2026-11-08

Surface: https://d4da.com/doppler/.
Final demo source 9c2ef782; hosting source 6ba7a57. Runtime ca685808, version 0.6.33,
remains unchanged. Only the demo and its wrapper were synchronized.

Model paths opens by default, showing recorded layer structure and capture-backed
stage magnitudes. Token playback, captured boundary updates and static snapshots
are distinct groups. Weights, quantization error and whole-prompt attention have
no playback controls. Colors remain opaque and keyed; missing stages stay empty.

Final live checks passed at 1280/390/320: paths default, layer count, moving captured
playback, snapshot control suppression, opaque heatmaps, persisted recording and
example opt-outs, and no browser errors. See live-ui.json. Hosting contract and
publication hygiene passed; Firebase deployment completed.

The physical 9cb27453 run used the same runtime and diagram logic before the final
presentation-label clarification. Qwen 0.8B changed the visible path 48 times during
three-token generation: 72 layer captures, 576 activity captures, zero gaps, zero
browser errors. The receipt records exact artifact/browser/build identities. This
is short streaming evidence, not broad model or numerical qualification.
