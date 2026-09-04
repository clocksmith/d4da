---
name: d4da-debug
description: Diagnose a named D4DA ingestion, attestation, storage, query, worker, P2P, world, visualization, privacy, or deployment failure; repair it only when requested.
---

# D4DA Debugging

Diagnosis is read-only. Patch the identified owner only when the user's request includes implementation.

## Prerequisites

Supply a source identity or content hash, the failing data or rendering surface, the
expected historical value, and any relevant query, peer, API, or deployment identity.

## Procedure

1. Capture and trace the content identity through the data path below.
2. Stop at the first attestation, storage, query, peer, world, or projection mismatch.
3. Report that mismatch; only for a requested repair, patch the owning contract and
   run the focused fixture plus applicable repository checks.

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

When repair is requested, patch the first broken contract and add a fixture or browser regression that
uses the original identity. Run `npm test` and `npm run check`; add E2E,
benchmark, or remote smoke evidence when the failure crosses those surfaces.

## Validation

The original content hash or source identity survives the repaired path and the
focused test plus `npm run check` pass.

## Stop Conditions

Stop before publishing data, initiating peer transfer, or deploying without the
required authority. Stop if the source identity or expected historical value is
not available.

## Outputs

A content-identity trace naming the first broken boundary and, when repair was
authorized, the regression and check results that prove the corrected path.

## Side Effects

Diagnosis reads local state and runs local checks. Authorized repair may edit D4DA
and write test artifacts; publishing, peer transfer, and deployment remain excluded.
