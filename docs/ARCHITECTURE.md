# D4DA architecture

This document maps the implementation and separates its remaining extensions.
[SPEC](SPEC.md) owns persisted and execution requirements; [STATUS](STATUS.md)
owns dated evidence; [TODO](TODO.md) owns the six implementation gates.

## Current six-layer map

Updated 2026-09-05. The original baseline and its failures remain in
[STATUS](STATUS.md). This map identifies ownership; qualifications and deployment
are separate evidence.

| Layer | Current owner and code | Boundary still to establish |
| --- | --- | --- |
| 1. Network | [Mesh adapter](../src/rooms/mesh-transport.ts), [room custody](../src/rooms/peers.ts), existing [mesh/discovery](../src/network/index.ts) | Public authorized reconstruction works in local browser tests; independent operators and broader NAT/relay conditions remain unqualified. |
| 2. Catalog | [Room policy](../src/rooms/policy.ts), [CSV](../src/rooms/csv.ts), [model inventory](../src/rooms/model.ts), existing [catalog](../src/catalog/index.ts) | Source permission declarations are retained; original EIA release editions require separate evidence. |
| 3. Storage | [Room store](../src/rooms/store.ts), [versions/snapshots](../src/rooms/room.ts), [portable validation](../src/rooms/portable.ts), [DuckDB worker](../src/lib/db_internal.ts) | Signed chronology is not a trusted external clock. The legacy explorer and room store have distinct persistence contracts. |
| 4. Execution | [Forecasts](../src/rooms/forecast.ts), [Doppler worker](../src/rooms/forecast-worker.ts), [updates](../src/rooms/updates.ts), [complete jobs](../src/rooms/jobs.ts), [reviews](../src/rooms/review.ts) | Typed forecast/scenario dependencies, admitted-history selection and causal improvement remain incomplete. |
| 5. Transport | [Room frames](../src/rooms/peer-wire.ts), original Poolday envelopes, [Arrow bridge](../src/lib/bridge.ts), transferable worker buffers | Bounded controls and byte reconstruction are implemented; total relay/framing/energy costs are not fully measured. |
| 6. Presentation | [RoomApp](../src/app/rooms/RoomApp.tsx), existing [explorer controller](../src/app/main/controller.ts), [renderer](../src/lib/renderer.ts), [plugins](../src/plugins/host.ts) | Four room actions work in the qualified browser. Returning external room owners remain an adoption test. |

The legacy explorer now uses mandatory signed response acceptance. Its pure
contract regressions do not yet cover every hostile case through the actual
mesh-handler-to-storage composition. Do not transfer room-custody proof to that
separate interface.

Room temporal selection resolves immutable revisions before materializing a
snapshot. It does not use DuckDB ASOF alignment as a substitute for acquisition
and source-release cutoffs. Observation updates trigger new comparisons;
explicit reviews then survive room synchronization. Reviews do not yet choose
subsequent providers or models.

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

The current owners above implement these responsibilities except the history
selector, which remains a target. Keep one validator for each accepted contract.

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

`RoomService.mutate` serializes room changes and accepts a cancellation signal
and optional artifacts. State, result outbox and required job evidence commit in
one IndexedDB transaction. Cancellation before transaction completion aborts
that transaction; it cannot undo an already completed acceptance. Historical
permission resolution rejects an old grant when a newer policy was already in
force. A bound policy hash orders records sharing a millisecond timestamp;
neither policy signatures nor claimed times establish an external clock.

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
