# D4DA vision

Decision date: 2026-09-05. Product direction: **shared forecasting rooms,
financial research first, with a general time-series core**.

**Bring your series. Forecast together. Reproduce every update.**

## Exploration restored (owner direction, 2026-11-07)

Restore the earlier cross-domain chart and discovery experience at the app's
front door. A visitor should see usable captured data, compare dates and patterns,
search other sources, and import local series without first creating a room.
Forecasting rooms remain available for investigations; the September room
contracts below still apply there. Source dates, provenance and the distinction
between captured examples and current retrieval remain explicit. This is a
presentation/product expansion, not evidence of forecast quality or peer custody.

## The product

A room holds one question, the observations relevant to it, competing forecasts,
and a record of what changed. A researcher can use it alone, invite colleagues,
or keep an independent copy. A useful update includes its data vintage, input
cutoff, model, uncertainty, and explanation of why it differs from the prior run.

The first audience is a small financial or macro research group that currently
passes files, charts, and notebooks around to revise an outlook. The first
template investigates the next weekly U.S. Lower 48 natural-gas storage change
using a qualified direct EIA source. This is a selected experiment, not evidence
that an external customer has adopted it.

The interface has four main actions:

1. **Open a room:** define the question, target period, and outcome rule.
2. **Add streams:** bring authorized data with units, calendars, and revisions.
3. **Compare forecasts:** show competent baselines, one qualified model, and
   explicit scenarios with their uncertainty and exact inputs.
4. **Share or fork:** collaborate on the investigation or export a permitted,
   independently usable copy.

The experience should remain useful without a wallet, a cloud inference account,
or a contribution obligation. User control over sharing is part of the product.

## Why the archive still matters

The earlier product direction emphasized a decentralized historical archive.
This decision expands the application into streaming investigations and
forecasting while preserving the archive's essential role.

History consists of immutable versions, not a fiction that publishers never
revise data. A new release can update the room without changing the evidence
behind yesterday's forecast. An absent publisher should not destroy a permitted
copy of a completed investigation.

The archive is therefore the durable data and evidence substrate beneath a
living room. Historical replay, source-vintage evidence, authorized custody, and
portable exports remain core requirements. The previous archive-only direction
is preserved in Git history at baseline
`13697f72f14c7e9bf9eb9ac1ab1e4f67bde29613`; it no longer prohibits the
user-approved streaming and forecasting work.

## The longer-term destination

Make an investigation portable in the way a file is portable: another person can
open its permitted inputs, reproduce its transformations, challenge its forecast,
and continue it without relying on the original author's machine or a single
inference vendor.

Forecasts can become subscribable streams. A downstream investigation can use a
forecast as an explicitly typed input and retain its issue time, horizon,
uncertainty, and lineage. Reviewed discoveries can propose new experiments.
They must earn influence through later outcomes.

Financial questions provide the first concrete use case. The underlying system
should support other time series through domain-specific templates, not through
financial assumptions embedded in storage or peer protocols.

## Three benefits to prove separately

| Proposed benefit | Observable result | Evidence that is insufficient |
| --- | --- | --- |
| Shared availability | Authorized peers preserve and reconstruct exact datasets or permitted models after an origin becomes unavailable. | Peer count, an inventory claim, or transfers that silently fall back to the origin. |
| Shared execution | Optional complete-job providers deliver accepted useful forecasts within a measured total cost/resource budget. | Kernel speed, signed identities, or replicas without acceptance and cost accounting. |
| Better decisions from history | Admitted outcomes improve later held-out assignments or model choices beyond competent controls. | A growing ledger, advertised reputation, or retrospective selection of winning examples. |

Additional capacity must not be mistaken for smarter routing. Better transfer
reliability must not be mistaken for forecast skill. A model improvement must not
be credited to P2P without a comparison that isolates its contribution.

## Goals and failure conditions

The implementation goals are the six gates in [TODO](TODO.md), with contracts in
[SPEC](SPEC.md). The most consequential external outcome is an unrelated room
owner voluntarily returning for the next release and using the retained
investigation. Free adoption counts. Payment is not a technical milestone.

Measure whether a room makes updates easier to reproduce, disagreement easier
to resolve, and permitted data or execution more available. Keep the current
notebook/file-sharing workflow and competent baselines in the comparison.

| Finding | Consequence |
| --- | --- |
| People try a room but do not return for subsequent releases. | Reconsider the question and workflow before expanding network infrastructure. |
| A model loses to a simple or domain baseline. | Keep the stronger baseline and reject the claimed forecasting advantage. |
| Peers add cost without valued availability, capacity, or independence. | Do not make P2P the benefit claimed for that workload. |
| History fails against a competent selector or depends on future leakage. | Reject the proposed learning advantage. |
| Needed rights or source vintages cannot be established. | Change the source/template; cryptography cannot supply missing permission or history. |
| Participation depends on trapped evidence, non-exportable reputation, or hidden subsidies. | Reject that retention mechanism. |

These findings narrow the claims supported by a given experiment. They are not
permission to discard adverse results.

## Boundaries

D4DA owns time-series semantics, room experience, rights-aware data custody,
forecast contracts, and evaluation. Reusable peer/job protocols can support it
through narrow interfaces. A separately qualified model package or GPU provider
can improve execution; neither is required to prove the room's usefulness.

D4DA does not own exchange connectivity or order execution. It does not promise
market-data entitlements, forecast alpha, continuous browser availability, or
honest hardware. Existing optional settlement remains Base-only with its
existing economic constraints; settlement deployment does not gate a free room.

## What is true today

There is useful code across the six existing layers, but no qualified complete
forecasting-room product or independent network episode in the inspected
evidence. Selected tests pass; type checking fails at a known Arrow boundary.
[STATUS](STATUS.md) records both findings and their limits. Research references
are in [forecasting-room research](research/2026-09-05-forecast-rooms.md). A
candidate room type from Reploid, not adopted, is in
[Research Room-1](research/2026-12-11-reploid-room-1-candidate.md).

Ambition belongs here. Implementation contracts belong in SPEC. Completed
behavior requires evidence.
