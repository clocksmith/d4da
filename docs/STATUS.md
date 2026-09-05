# D4DA evidence status

As of 2026-09-05. Inspected code baseline:
`13697f72f14c7e9bf9eb9ac1ab1e4f67bde29613`.

The approved direction is shared forecasting rooms, financial research first,
with a general time-series core. [SPEC](SPEC.md) describes the implementation
target. This documentation change does not implement that target or resolve
the defects below.

## Evidence classes

| Class | Inspected evidence | Limit |
| --- | --- | --- |
| Implemented source behavior | WebRTC/discovery, catalog, content storage, DuckDB query paths, Arrow transport, charts, plugin data subscriptions, and settlement code exist. | A source path is not proof of a correct complete room or independent network. See [architecture](ARCHITECTURE.md). |
| Passing tests | Four selected Vitest suites: 155 tests passed, exit 0. | WebRTC uses mocked connections; database tests do not establish the actual DuckDB worker composition. This was not the complete test suite. |
| Adverse executed evidence | `npm run type-check` failed, exit 2, at Arrow UTF-8 vector assignments in `src/lib/db_internal.ts`, baseline lines 273 and 277. | A production build was not run. Passing selected tests does not override this failure. |
| Source-traced adverse findings | Response acceptance, serving authorization/signature enforcement, and historical-cutoff gaps described below. | No hostile browser reproduction was performed during this review. |
| Physical hardware / browser / network | No new physical inference, browser benchmark, NAT traversal, independently operated peer transfer, or origin-disabled recovery episode was run. | Existing test definitions do not establish these results. |
| External adoption | No inspected artifact established an unrelated recurring room owner or returning independent contributing operators. | Private commercial and user records were outside the review. |
| Paid use / revenue | None established by this review. | Payment is not a prerequisite for technical qualification or voluntary adoption. |
| Proposed architecture | Forecast rooms, complete historical information sets, resumable multi-custodian artifacts, forecasting runners, continuous forecast updates, and admitted-history selection. | These are requirements, not completed integrations. |

The command output is retained in [baseline checks](status/2026-09-05-checks.md).
No dependency installation, production build, deployment, or model benchmarking
was performed for that review. No runtime code is changed by the specification
update.

## Source-traced blockers

### 1. Verification is not the application acceptance boundary

The mesh response handler attempts packet verification when a packet is present,
but subsequently calls `handleP2PDataResponse` with the separate data arrays even
when verification is absent or fails. A successful packet check also does not
establish that those separate arrays are its exact payload. The pending-request
helper resolves by message ID without enforcing the saved request's series
identity at that point. See [response handler](../src/app/main/controller.ts#L1191)
and [request resolution](../src/app/main/controller.ts#L684).

Required fix: bind request, stream/version, expected digest, sender authority,
and accepted bytes in one fail-closed application path. Exercise the actual
composition, including a valid envelope over different arrays. This document
does not substitute for that fix.

### 2. Sharing and signing enforcement are incomplete

Announcement checks a shareable flag, but the serving handler can answer from
the verified registry, displayed data, or database without an equivalent visible
check in that handler. Receipt signing can return an empty signature after a
missing wallet or signing failure. Packet verification initializes signature
validity to true when no signature is supplied. See
[announcement and serving](../src/app/main/controller.ts#L1143),
[receipt signing](../src/network/transfer.ts#L51), and
[packet verification](../src/network/verified-data.ts#L257).

Required fix: enforce data rights and recipient authority at every serving and
acceptance path; distinguish local unsigned data from admitted shared records;
provide wallet-free peer identity without treating an empty signature as proof.

### 3. Two timestamps do not provide historical information sets

The points table has event and ingest times, but inspected series/ASOF queries
filter/join on event time without selecting the revisions available at a declared
knowledge cutoff. The FRED fetcher uses observation-date bounds and records
current fetch time, rather than selecting source vintages through that interface.
See [schema and queries](../src/lib/db_internal.ts#L108),
[ASOF selection](../src/lib/db_internal.ts#L221), and
[FRED acquisition](../src/data/fetchers/fred.ts#L143).

Required fix: implement the two explicit replay modes in [SPEC](SPEC.md#5-historical-information-sets),
including revisions, retractions, release-time uncertainty, and exact input
snapshots. A later download cannot become evidence that a room had the data
earlier.

### 4. Current hashes and chunks have narrower meaning

The series hash helper rounds timestamps/values into a formatted representation;
it is not an exact file/Arrow byte digest. WebRTC chunking reassembles messages
within a connection; it does not establish persisted reconstruction from multiple
custodians. See [series hashing](../src/network/verified-data.ts#L107) and
[WebRTC framing](../src/network/webrtc.ts#L526).

Required fix: separate raw-byte, semantic-record, and legacy identities, and
implement verified multi-source custody under a trusted manifest. Legacy data
must not receive a new identity or stronger verification label silently.

## What has not been established

A bounded source/test search found forecast-related references chiefly in
imported weather forecasts and catalog content. It did not find a d4da forecast
engine, qualified time-series foundation-model runner, or shared workroom
implementation at this baseline. This is not a claim about every historical
branch.

Reploid was separately inspected at
`7e41c75b8360abd48f3e5d9014cf58aa0f5a19e6`. Its signed control and complete-job
records are candidate reusable boundaries. Its adapter transfer and advertised
reputation fields do not establish d4da base-data custody or admitted-history
routing. No tests or adoption evidence transfer from Reploid to d4da by naming
an integration. Neither a forecasting Doppler Pack nor a Doe advantage was
qualified by this review.

## Evidence to retain during implementation

Each gate in [TODO](TODO.md) must retain its code/package identity, command and
environment, exact inputs/model, comparator, acceptance rules, output artifacts,
cost measurements, missing measurements, and adverse results. A status update
links those artifacts and names whether it proves a helper, real composition,
physical host, or external episode. Do not replace failures with a later passing
summary; append the repair and regression evidence.
