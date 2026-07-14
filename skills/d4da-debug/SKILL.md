---
name: d4da-debug
description: Diagnose and fix D4DA failures across source ingestion, attestations, content-addressed storage, DuckDB or OPFS queries, workers, P2P transfer, world synchronization, visualization, privacy gates, and deployed Firebase surfaces.
---

# D4DA Debugging

## Trace The Data

Capture the source URL and revision, payload hash, attestation, catalog entry,
storage key, temporal coordinates, query, peer or API path, and rendered output.
Then trace:

```text
source -> attestation -> catalog -> storage -> query worker
       -> API/P2P transfer -> visualization -> hosted evidence
```

## Failure Ladders

- Missing data: plugin fetch -> normalization -> attestation -> catalog publish
- Wrong historical value: event time -> system time -> ASOF query -> result row
- Storage loss: content hash -> OPFS/IndexedDB write -> reload -> integrity check
- Frozen UI: worker request -> worker response -> state update -> canvas/DOM
- Peer failure: signaling -> transport -> requested hash -> verified bytes
- World drift: source repo sync -> generated world files -> hygiene gate -> deploy

Patch the first broken contract and add a fixture or browser regression that
uses the original identity. Run `npm test` and `npm run check`; add E2E,
benchmark, or remote smoke evidence when the failure crosses those surfaces.
