# D4DA architecture

This document maps the implementation and separates its remaining extensions.
[SPEC](SPEC.md) owns persisted and execution requirements; [STATUS](STATUS.md)
owns dated evidence; [TODO](TODO.md) owns the six implementation gates.

## Current six-layer map

Updated 2026-09-06 UTC. The original baseline and its failures remain in
[STATUS](STATUS.md). This map identifies ownership; qualifications and deployment
are separate evidence.

| Layer | Current owner and code | Boundary still to establish |
| --- | --- | --- |
| 1. Network | [Network bootstrap](../src/network/bootstrap.ts), [mesh adapter](../src/rooms/mesh-transport.ts), [signed signaling client](../src/network/room-network-client.ts), [room custody](../src/rooms/peers.ts), [legacy series exchange](../src/network/series-exchange.ts) | Public signed signaling, TURN/UDP, TCP and TLS, controlled relay restart and Chrome freeze/resume have captured application checks. Independent networks and physical phones remain unqualified; the public checks use two contexts on one Mac. |
| 2. Catalog | [Source registry](../src/data/source-registry.ts), [feed catalog](../src/data/feed-catalog.ts), [fetcher dispatch](../src/data/fetchers/registry.ts), [room policy](../src/rooms/policy.ts), [model inventory](../src/rooms/model.ts) | Source permission declarations are retained; original EIA release editions require separate evidence. |
| 3. Storage | [Room store](../src/rooms/store.ts), [versions/snapshots](../src/rooms/room.ts), [portable validation](../src/rooms/portable.ts), [DuckDB worker](../src/lib/db_internal.ts) | Signed chronology is not a trusted external clock. The legacy explorer and room store have distinct persistence contracts. |
| 4. Execution | [Forecasts](../src/rooms/forecast.ts), [Doppler worker](../src/rooms/forecast-worker.ts), [experiments](../src/rooms/experiments.ts), [updates](../src/rooms/updates.ts), [complete jobs](../src/rooms/jobs.ts), [selection](../src/rooms/selection.ts), [reviews](../src/rooms/review.ts) | Typed subscriptions and domain selection execute; improved held-out decisions and history-based provider routing require separate evidence. |
| 5. Transport | [Room frames](../src/rooms/peer-wire.ts), original Poolday envelopes, [Arrow bridge](../src/lib/bridge.ts), transferable worker buffers | Bounded controls and byte reconstruction are implemented; total relay/framing/energy costs are not fully measured. |
| 6. Presentation | [RoomApp](../src/app/rooms/RoomApp.tsx), existing [explorer controller](../src/app/main/controller.ts), [room chart](../src/app/rooms/ForecastChart.tsx), [GPU/Canvas renderer](../src/lib/webgpu-renderer.ts), [plugins](../src/plugins/host.ts) | Four room actions work in the qualified browser. Returning external room owners remain an adoption test. |

The legacy explorer delegates acceptance to `series-exchange.ts`. Its composition
regressions exercise the real mesh handler, request binding, signed-payload
verification and accepted registry path, with a synthetic transport. Invalid
responses do not consume a request ID before a later valid response arrives.
This is separate evidence from physical room custody.

Room temporal selection resolves immutable revisions before materializing a
snapshot. It does not use DuckDB ASOF alignment as a substitute for acquisition
and source-release cutoffs. Observation updates trigger new comparisons;
explicit reviews then survive room synchronization. Admitted outcomes can choose
the next model through a frozen decision in the signed run. They do not yet
choose complete-job providers. [SPEC](SPEC.md) defines paired eligibility,
first-numeric outcome rules, revocation, forecast-head ordering and typed input
rights; [STATUS](STATUS.md) reports whether the mechanisms improve outcomes.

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

The current owners above implement these responsibilities for the supported
room profile. Provider-history routing remains an extension. Keep one validator
for each accepted contract.

| Responsibility | Owning layer | Inputs and outputs |
| --- | --- | --- |
| Source adapter | Catalog/storage | Publisher/file bytes and release evidence -> descriptor, rights record, acquisition, observation revisions. |
| Version and snapshot store | Storage | Validated records/artifacts + cutoff -> immutable stream head and materialized input snapshot. |
| Room service | Execution/presentation boundary | Question, policy, branches, experiments -> accepted room view and update events. |
| Custody service | Network/catalog/storage | Authorized manifest/range request -> verified artifacts and transfer evidence. |
| Forecast runner adapter | Execution | Frozen request -> explicit support report, result, lifecycle/cost evidence. |
| Outcome/review service | Execution | Accepted run + eligible outcome + review authority -> scored review and correction lineage. |
| Domain selector | Execution | Admitted scoped outcomes + matched model candidates -> reproducible decision inside the signed run. Provider routing remains separate. |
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

The legacy explorer stores DuckDB at `opfs://d4da/explorer.duckdb`. Independent
dedicated workers acquire a Web Lock for each request, register the database and
WAL, open the current file, execute, checkpoint, and release both handles before
acknowledging. This permits concurrent clients and owner replacement without
assuming SharedWorker can create DuckDB's nested worker. Statistics retain
producer identity so simultaneous clients do not overwrite each other.

Temporal ASOF requests resolve revisions and sort each side in DuckDB under that
same ownership lock, then perform a linear ordered merge in the worker. Event
bounds and limits apply to left output events; right predecessors before the
window remain eligible. Arrow conversion preserves nulls, slices, chunks and
exact integer limits. This is a different execution algorithm from the earlier
SQL ASOF operator; retained benchmark comparisons identify both.

RoomStore uses a separate IndexedDB transaction contract. A Web Lock serializes
mutations across tabs; accepted records, artifacts and outbox entries commit
together. Neither storage mechanism qualifies browser eviction, power loss, or
permanent retention by itself.

## Network and collaboration

The room adapter owns authenticated, rights-scoped inventories and requests,
exact manifest identities, multi-source chunk retrieval, persisted resume and
bounded rejection evidence. Its WebRTC implementation is shared with the legacy
explorer, with unsigned legacy signaling/discovery disabled for room connections.
Discovery and transport are replaceable; artifact acceptance remains independent.

`room-network-protocol.ts` is the shared browser/Node schema and signature
authority. `room-network-client.ts` owns per-session RTC configuration, leased
invitation channels, signed retries and acknowledgments. The room adapter applies
offer/answer/restart records to the actual peer connection. Mesh retains a
temporarily disconnected connection, withdraws its usable capacity, refreshes
configuration for ICE restart and recovers on visible/online/page resume. Tracker
adoption retains the actual connection for lifecycle and selected-candidate stats.

`server/room-network.mjs` serves bounded, ephemeral signaling at
`/api/room-network`. Signals expire after at most 120 seconds; accepted room data
is never committed through this endpoint. A signaling ACK means its consumer
applied a connection record. Durable room acceptance uses the separate store
transaction and update protocol. Mailboxes and delivery dispositions are in
memory, with one configured cloud service instance; browser retries can recover
a service restart while their invitation and outbox leases remain valid.

The unchanged Reploid TURN REST issuer is retained under
`server/vendor/reploid-turn/` with its license, source revision and file hashes.
It is a separate source dependency from the Poolday forecasting SDK. D4DA's
signed request proves possession of a peer key, with bounded credential issuance;
it does not establish an independent person, honest hardware or Sybil resistance.
The shared secret remains on the servers. Clients receive expiring credentials;
new connections/restarts refresh expired configuration. There is no claim of
continuous execution while a browser is suspended.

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
| Doppler | Pinned Chronos-Bolt tiny F32 through the signed Pack forecasting interface | Actual Chrome/WebGPU qualification and package custody are retained in STATUS. The local qualification release expires on 2026-10-05; broader hosts and a maintained second release need their own evidence. |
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

Dream/Grid synchronization retains exact input bytes, file inventories, source
revision and transformation recipe before accepting a copy. `--from` replays a
retained input without a mutable neighboring checkout. Hosted distribution copies
remain intentional route artifacts. Benchmark, Playwright and qualification
commands retain distinct attempts with code/inputs, outcomes, errors and hashes;
historical failures are not deduplication candidates.

## Document history

This replaces the earlier architecture narrative as the current map. That
narrative mixed proposed APIs with implemented surfaces and described stronger
readiness than the inspected code/checks support. Its exact prior contents
remain in Git at `13697f72f14c7e9bf9eb9ac1ab1e4f67bde29613`.
Implementation claims now require the dated evidence in [STATUS](STATUS.md).

## Captured starter rooms and visual execution

`src/rooms/starter-catalog.json` pins six additional source captures; the existing
EIA descriptor/fixture remains the owner of natural-gas history. `starters.ts`
verifies source and transformed byte digests before publishing through
`RoomService`. Weekly oil and currency values are the last reported observation
in each completed Friday-ending week. Missing weeks are rejected, not filled.
Unknown historical release instants remain unknown. Weather is reanalysis;
Bitcoin attention is Wikipedia traffic, not a price series.

`npm run prepare:starters` reconstructs explorer examples offline from the same
captured source bytes. Build and clean-install preparation validate those
captures. `scripts/prepare-room-starters.mjs` without flags explicitly derives
normalized room assets after a maintainer updates a source capture and its pin.
The separate `seed:generate` command fetches a broader catalog; its output is
not the authority for these release examples.

`StarterRooms` previews these captures before room creation. `ForecastChart`
uses WebGPU for observed lines and a separate Canvas overlay for axes, hover,
forecast medians and intervals. Canvas 2D handles unsupported/failed GPU setup;
a lost device triggers a separate fallback canvas because a canvas cannot change
context types. Float64 source values remain unchanged; GPU uploads subtract
local origins before Float32 conversion. The renderer honors line width through
instanced triangle segments, and the chart culls to the visible date range.

Advanced model, provenance, automation and connection controls remain available
through disclosures. The sharing and automation components retain their mounted
lifetime across room tabs. Local room loading completes before the starter
preview is mounted, preventing incidental source fetches on a stored-room reload.
`npm run qualify:rooms:ui` exercises the composed UI; peer and typed-stream
qualification retains its separate workload and acceptance records.

### Starter-source updates

`src/rooms/source-requests.ts` derives seven fixed requests from the existing
catalog and EIA identity. `server/room-source.ts` serves bounded source bytes with
per-source request coalescing, a five-minute cache, a retrieval receipt and no
caller-supplied origin. `source-data.ts` shares publisher parsing and completed
calendar-period derivation between offline captures and room updates, using the
existing RFC 4180 CSV parser. Captured bytes and their hashes remain unchanged.

`source-updates.ts` binds the target descriptor to a configured source, verifies
receipt identity/freshness/hash, and publishes through `RoomService.publish`.
Corrections and new periods create immutable versions; unchanged observations
retain acquisition evidence without creating versions. Retrieval failures are
recorded in the existing room failure records. Imported source URLs never execute.
The older explorer fetchers keep their interfaces; their legacy numeric-point
results do not silently replace a room's exact source artifacts and calendars.

Every configured starter offers manual refresh and optional polling while open.
The existing `RoomUpdates` subscription produces new forecasts when accepted
inputs change. Five-minute browser timers are subject to suspension; background
continuity is not promised. Financial series keep their configured cadence;
weather requests allow five days for reanalysis publication, and Wikipedia uses
completed UTC days. Unknown publication instants remain explicitly unknown.
