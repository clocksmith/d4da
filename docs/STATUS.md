# D4DA evidence status

As of 2026-09-05. Inspected code baseline:
`13697f72f14c7e9bf9eb9ac1ab1e4f67bde29613`.

The approved direction is shared forecasting rooms, financial research first,
with a general time-series core. [SPEC](SPEC.md) owns the contracts. Current
implementation evidence follows; the original audit remains below as historical
adverse evidence.

## Implementation evidence: 2026-09-05

| Class | Evidence | Boundary |
| --- | --- | --- |
| Implemented behavior | [Room service](../src/rooms/room.ts), [forecast worker](../src/rooms/forecast-worker.ts), [Doppler executor](../src/rooms/doppler-executor.ts), [peer custody](../src/rooms/peers.ts), [updates](../src/rooms/updates.ts), [review](../src/rooms/review.ts), [complete jobs](../src/rooms/jobs.ts), and [room UI](../src/app/rooms/RoomApp.tsx). | Public sharing is optional. Private rooms cannot delegate. Typed forecast dependency graphs and evidence-informed selection remain incomplete. |
| Passing tests | [Final suite](status/2026-09-05-forecast-rooms/final-full-tests.txt): 80 files, 2,778 passing tests, seven skipped. [Security regressions](status/2026-09-05-forecast-rooms/final-security-tests.txt) cover ungranted result import, known revocations, delayed-signature/reordered/final-mutation cancellation, aggregate costs and atomic evidence failure. [Type checking](status/2026-09-05-forecast-rooms/final-type-check.txt) passed. | Job unit fixtures use a synthetic executor with real signing and room commits; they are not physical GPU proof. Later asset-tooling changes have separate clean-build and rejection checks below. |
| Physical application | [Built application](status/2026-09-05-forecast-rooms/application.json): real EIA history, three baselines, actual signed Chronos-Bolt Doppler Pack, reload, origin-disabled execution and portable export. | Chrome on this Mac; local qualification authority; no forecast-skill claim. |
| Worker/source composition | [Foundations](status/2026-09-05-forecast-rooms/foundations.json): actual DuckDB worker UTF-8/null/metadata handling, corrections, retractions, temporal selection and live bounded EIA source bridge. | The EIA fetch was unchanged. It is not a new source version or historical first-release proof. |
| Physical custody | [Revalidated corruption/recovery](status/2026-09-05-forecast-rooms/peer-custody-revalidated.json): actual WebRTC, two signing providers, corrupt-chunk rejection, provider loss, origin-disabled reconstruction and Doppler execution. Rejected bytes and their room scope are retained in the original artifact directory. | Dev-module composition on three browser contexts, one machine/operator. No independent operators, public NAT coverage or application-host independence established. |
| Connected room | [UI collaboration](status/2026-09-05-forecast-rooms/collaboration.json): invitations, reconstruction, new observation, automatic comparison, immutable earlier run, retrospective review and synchronization. | Synthetic inputs; no financial predictive-value claim. |
| Complete peer execution | [Jobs/local control](status/2026-09-05-forecast-rooms/complete-jobs-and-local-control.json): two complete Doppler executions, all-quantile agreement, original Poolday records, requester acceptance, synchronization/export and fresh local reproduction on the identical frozen run. | Local preparation plus execution: 1,888 ms; peer wall time: 2,226.8 ms. Local latency wins. Replication/preparation are counted; energy, relay traffic and review costs are unmeasured. No capacity advantage established on one machine. |
| Clean installation and distribution | [Clean browser episode](status/2026-09-05-forecast-rooms/clean-jobs-adverse.json) passes the complete UI job/fault journey after `npm ci` and build with no model cache/private key. A [later clean release](status/2026-09-05-forecast-rooms/clean-release-comparison.json) has identical source/public-file inventories and 108 byte-identical outputs, matching the browser-tested output hash. [Install](status/2026-09-05-forecast-rooms/clean-release-install.txt) and [build](status/2026-09-05-forecast-rooms/clean-release-build.txt) logs are retained. | Node/npm/tar on the same Mac. The timestamped build receipt is excluded from its own output inventory. Final asset-tooling changes are covered by paired builds; the browser episode ran the identical distribution outputs, not that later tooling source. |
| Adverse evidence | Retained [base64](status/2026-09-05-forecast-rooms/rejected-large-base64.json), [component lifetime](status/2026-09-05-forecast-rooms/rejected-peer-panel-lifetime.json), [label](status/2026-09-05-forecast-rooms/rejected-form-label.json), [duplicate connection](status/2026-09-05-forecast-rooms/rejected-duplicate-connection.json), and [dev reload](status/2026-09-05-forecast-rooms/rejected-dev-reload.json) failures. | Subsequent passes do not erase rejected episodes. |
| Actual job rejection | [Browser fault episode](status/2026-09-05-forecast-rooms/jobs-adverse.json) rejects a damaged provider receipt, rejects a fully signed disagreeing output, and cancels a missing result without accepting those attempts. Actual worker-returned adapters report Apple / Metal 3, with no unexpected page or worker errors. | The disagreeing output is deliberately injected after actual model execution. It does not establish a physical numerical divergence. Missing-result cancellation does not prove pre-execution or in-flight GPU cancellation; those races have separate unit coverage. |
| Adverse release evidence | The [advert-refresh comparison](status/2026-09-05-forecast-rooms/rejected-advert-refresh.json) failed before the intended disagreement oracle. The [distribution comparison](status/2026-09-05-forecast-rooms/rejected-distribution-mismatch.json) found six extra public diagnostic files. Both are preserved after repair. The [extra-asset check](status/2026-09-05-forecast-rooms/extra-asset-check.json) now verifies build preparation rejects an unexpected public model file. | Diagnostic originals were retained outside the served model under their [retention manifest](status/2026-09-05-forecast-rooms/release-diagnostics-retention.json); required Pack evidence remains in the pinned model archive. |
| External adoption / paid use | Neither established by these repository checks. | Free voluntary retention counts; implementer-operated browsers are not external customers. |

The [evidence manifest](status/2026-09-05-forecast-rooms/manifest.json) contains
report/log hashes and original artifact locations. Earlier reports have limited
source identification; missing evidence is not backfilled. The new
[build command](../scripts/build-rooms.mjs) records source/output inventories,
verifies the prepared package assets, inventories public files, rejects input
changes during compilation and supplies a build receipt to subsequent
collaboration qualifications. [The final receipt](status/2026-09-05-forecast-rooms/final-build-receipt.json)
retains those exact inventories. Earlier reports are not retroactively given
stronger provenance.

The [model distribution](../vendor/forecast-model.json) retains a pinned
33,303,411-byte archive containing model bytes, source provenance, kernels and
release artifacts, with no private signing key. This local qualification release
expires on **2026-10-05**; execution fails closed afterwards. A maintained release
update is necessary before that boundary.

The [read-only background audit](status/2026-09-05-forecast-rooms/repository-audit.md)
scored the initial inspected repository 5.7/10. Its follow-up findings drove
permission, cancellation, atomic evidence, cost-binding and harness repairs.
Those original scores were not recomputed after the fixes. The narrow Poolday
SDK also passed its retained [actual Verification Worker](status/2026-09-05-forecast-rooms/poolday-verification-worker.json)
static checks and [charter check](status/2026-09-05-forecast-rooms/poolday-charters.txt);
those checks are not runtime or adoption evidence.

Remaining gaps include causal admitted-history selection, typed forecast
subscriptions/scenarios, broader complete-job cancellation/provider-loss qualification,
complete network/resource accounting, production source-bridge hosting and
broader host/device qualification. The six gates are not all closed.

## Original audit: evidence classes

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
