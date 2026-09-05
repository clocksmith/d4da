# D4DA architecture

This document separates the inspected implementation from the target extension.
[SPEC](SPEC.md) owns the proposed persisted and execution contracts;
[STATUS](STATUS.md) owns dated evidence; [TODO](TODO.md) owns implementation gates.

## Current six-layer map

Baseline: `13697f72f14c7e9bf9eb9ac1ab1e4f67bde29613`, inspected 2026-09-05.
The paths below contain implementation, not proof that every composed boundary
is correct or deployed.

| Layer | Current owner and code | Boundary still to establish |
| --- | --- | --- |
| 1. Network | [WebRTC](../src/network/webrtc.ts), [mesh/discovery](../src/network/index.ts), [transfers](../src/network/transfer.ts), [settlement](../src/settlement/) | Authorized application acceptance, resumable multi-custodian artifacts, independent availability. |
| 2. Catalog | [Catalog](../src/catalog/index.ts) and [verified-data helpers](../src/network/verified-data.ts) | Rights across announce/serve/accept/export; versioned source and schema authority. |
| 3. Storage | [Database API](../src/lib/db.ts), [DuckDB implementation](../src/lib/db_internal.ts), [content store](../src/lib/content-store.ts), [workers](../src/workers/) | Knowledge-cutoff selection, revision lineage, immutable input snapshots, atomic room commits. |
| 4. Execution | DuckDB queries/ASOF joins, [time-series utilities](../src/lib/timeseries.ts), [rendering Governor](../src/platform/governor.ts) | Qualified forecast runners, evaluation, update dependencies, complete-job acceptance. The Governor currently adjusts rendering detail. |
| 5. Transport | [Arrow bridge](../src/lib/bridge.ts) and transferable worker buffers | Versioned room/control contracts and bounded binary custody. Some current conversions allocate; the whole path is not proven zero-copy. |
| 6. Presentation | [Application controller](../src/app/main/controller.ts), [renderer](../src/lib/renderer.ts), [plugin host](../src/plugins/host.ts), [components](../src/components/) | Room/question UI, permissioned sharing, forecast comparisons, review and replay views. |

The application currently wires mesh data request/response handlers; this is
more than an unconnected transport library. However, the response handler does
not make verification mandatory before resolving a pending application's data
request. The current composed acceptance boundary needs a code fix.

The database schema contains event and ingest timestamps. Current ASOF behavior
is an event-time alignment operation; it does not by itself select the
information available before a historical release. The distinction is part of
the target storage contract, not a completed feature.

Plugin data subscriptions and update hooks exist. They are not yet a complete
source-version -> committed room -> new forecast -> reviewed outcome loop.

## Target flow

~~~text
authorized source / file / peer
  -> acquisition + rights checks
  -> immutable stream versions and artifacts
  -> historical-cutoff input snapshot
  -> room experiment
  -> local qualified runner OR authorized complete-job provider
  -> bounded output acceptance
  -> immutable forecast + later outcome/review
  -> explicit subscription/update or scoped decision proposal
~~~

D4DA must remain useful locally. Peer custody improves availability; remote
execution can add capacity; admitted history may improve later decisions.
Each can fail to produce a worthwhile benefit without invalidating the others.

## Module responsibilities

These are proposed responsibility boundaries, not claims that the named new
modules or exports already exist. Choose concrete file placement during the
owning gate and keep one implementation for each contract.

| Responsibility | Owning layer | Inputs and outputs |
| --- | --- | --- |
| Source adapter | Catalog/storage | Publisher/file bytes and release evidence -> descriptor, rights record, acquisition, observation revisions. |
| Version and snapshot store | Storage | Validated records/artifacts + cutoff -> immutable stream head and materialized input snapshot. |
| Room service | Execution/presentation boundary | Question, policy, branches, experiments -> accepted room view and update events. |
| Custody service | Network/catalog/storage | Authorized manifest/range request -> verified artifacts and transfer evidence. |
| Forecast runner adapter | Execution | Frozen request -> explicit support report, result, lifecycle/cost evidence. |
| Outcome/review service | Execution | Accepted run + eligible outcome + review authority -> scored review and correction lineage. |
| History selector adapter | Execution/network boundary | Admitted scoped records + eligible candidates -> reproducible decision and evidence references. |
| Room presentation | Presentation | Read-only view/subscriptions -> user actions dispatched through services. |

UI code observes state and submits explicit actions. It does not concatenate SQL,
write accepted peer bytes directly, or determine a forecast's identity. DuckDB
runs in a worker. Arrow and transferable buffers carry bulk data across the
worker boundary; bounded JSON is appropriate for small control records.

## Storage and migration

Retain exact source artifacts when their rights permit. Store raw-byte hashes
separately from semantic-record hashes. The current series hash's rounded
representation cannot silently become an exact artifact digest.

Add versioned stream/observation revisions, acquisition records, source release
precision, room policy heads, immutable snapshots, runs, outcomes, and review
references. Keep numeric arrays in suitable binary storage with explicit value
encoding and calendars. Forecast/scenario streams remain typed differently from
observations.

Migration must preserve the legacy bytes/identifiers and expose missing
provenance. Do not infer unavailable source-release timestamps from event times
or treat unsigned legacy packets as verified new records. Recompute a new digest
only over known exact bytes and retain the relationship to the legacy identity.

Use parameterized queries for data access. Historical replay first selects
eligible revisions under the declared cutoff, then materializes an exact input
snapshot. Later corrections append history; they cannot mutate that snapshot.

Use transactions or a recoverable commit/outbox protocol across stores.
Acknowledgments follow durable acceptance. Restart may resume verified partial
transfers but may not expose an incomplete version as accepted data.

## Network and collaboration

Keep the existing WebRTC/discovery path behind an adapter. Add authenticated,
rights-scoped inventories and requests, exact manifest identities, multi-source
chunk retrieval, persisted resume, and bounded rejection evidence. Discovery
and transport are replaceable; the artifact and acceptance contracts are stable.

The room policy has an explicit authorized chain. Numerical conflicts and ACLs
are not text merges. An existing CRDT may support notes/presence/layout, but no
library has been selected or qualified for that role yet.

Signaling and TURN are operational dependencies. Browser storage and background
execution have lifecycle limits. Persistent seeds are explicit participant roles
with declared resource budgets; they are not implied by an open browser tab.

The peer custody service serves exact permitted bytes. It does not execute model
code. The forecast runner accepts only installed/qualified execution profiles.
Imports are data until an explicit authorized execution decision is made.

## External interfaces and ownership

| Component | Interface permitted here | Evidence required before using it |
| --- | --- | --- |
| Reploid / Poolday | Narrow signed control, complete-job assignment/result/acceptance, and routing-record adapter | Pinned protocol version, signature/canonicalization conformance, lifecycle and failure composition. Existing adapter transfer is not multi-source time-series custody. |
| Doppler | A selected forecasting model through a real signed Pack and supported execution interface | Exact model semantics, operations, host/device qualification, trust setup, reference parity, resource measurement. No such forecasting integration was established in this audit. |
| Doe | An optional GPU provider behind a qualified runner host boundary | An unchanged relevant application comparison showing material benefit and semantic/lifecycle acceptance. It is not a prerequisite for sharing. |
| Direct data publishers | Authorized connector/file acquisition | Dataset identity, source terms, revisions, calendars, exact retained inputs, and allowed redistribution/derivatives. |

D4DA owns its room/data/forecast semantics and must remain independently
installable. Do not require a private strategy repository, import another
application's full workflow, or create duplicate assignment/reputation records.
The source and tests in the respective owning project remain authoritative.

## Host and performance policy

The target is shared core behavior across supported browser and desktop hosts.
An isomorphic design is a requirement, not a claim of current native parity.
Publish a measured support matrix per release: browser/OS/device/backend,
storage capabilities, input/model limits, and unsupported states.

Preserve the 16 ms interactive frame budget as a rendering target. Measure
forecasts, parsing, transfers, and large queries off the main thread. The
rendering Governor remains responsible for rendering detail; a forecast
scheduler gets its own explicit workload/resource contract.

Earlier documents listed TTIP below 300 ms, query/ASOF latency below 100 ms,
startup below 2 seconds, and a 2 GB browser-memory budget. These are legacy
engineering targets, not results or universal guarantees. Any retained budget
must specify the workload, cold/warm state, data/model size, device, percentile,
and measurement method before a performance claim. Count startup and model
acquisition separately from steady execution.

## Operational and security boundaries

[SPEC](SPEC.md) defines rights, identity, revocation, data custody, execution
consent, and failure states. [SECURITY](SECURITY.md) records the threat model and
known gaps. Optional existing settlement remains on Base with weekly batching
and the 50/20/20/10 allocation contract. Settlement cannot authorize data sharing
or convert a signature into scientific truth.

Hosting routes and synchronization procedures are owned by
[hosting surfaces](hosting-surfaces.md). The forecasting-room specification does
not change those routes or deploy any service.

## Document history

This replaces the earlier architecture narrative as the current map. That
narrative mixed proposed APIs with implemented surfaces and described stronger
readiness than the inspected code/checks support. Its exact prior contents
remain in Git at `13697f72f14c7e9bf9eb9ac1ab1e4f67bde29613`.
Implementation claims now require the dated evidence in [STATUS](STATUS.md).
