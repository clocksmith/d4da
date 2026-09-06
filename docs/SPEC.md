# D4DA forecasting rooms specification

Status: implementation target, approved product direction; not a shipped API.
Decision date: 2026-09-05.

**Bring your series. Forecast together. Reproduce every update.**

This document owns the product and persisted-contract requirements for shared
forecasting rooms. [VISION](VISION.md) explains the destination;
[ARCHITECTURE](ARCHITECTURE.md) maps implementation ownership;
[TODO](TODO.md) defines six implementation gates; [STATUS](STATUS.md) separates
code, tests, failures, and unproved behavior. Requirements below do not establish
that the current implementation satisfies them.

## 1. Product and first room

D4DA is a local-first investigation space for time series, initially for small
financial and macro research groups. Its reusable unit is a **room**: one
question, authorized data, competing forecasts, and a replayable history of
what changed. A room must be useful to one person before anyone contributes
storage or computation.

The initial template investigates the **next weekly change in U.S. Lower 48
working natural gas storage**, measured in billion cubic feet (Bcf). Use a
qualified direct EIA source. Pin geography, seasonal conventions, reporting
period, release calendar, methodology, and outcome revision policy before
collecting an evaluation. The exact dataset identifier and connector request
remain implementation decisions to verify against the publisher; this spec
does not invent a working endpoint.

For this template, score the first published estimate of the next reporting
period's storage change. Later revisions receive separate revised-outcome
scores and never overwrite the original score. If change is derived from
levels, pin the two level vintages and the subtraction rule. Prefer the
publisher's explicitly defined change series when qualified. Handle unusual
release schedules and methodology changes explicitly.

| User action | Required experience |
| --- | --- |
| Open a room | See the question, target period, current observations, next expected outcome, and unresolved data problems. |
| Add a stream | Import a file or connect an authorized source; confirm units, calendar, provenance, and sharing permissions. |
| Compare forecasts | Compare a simple baseline, a competent domain baseline, one qualified model, and an optional explicit scenario. See uncertainty and input cutoff. |
| Share or fork | Invite a collaborator, contribute an experiment or correction, or export an independent copy with its permitted evidence. |

The first flow requires no wallet, staking, marketplace configuration, peer
reputation management, or cloud inference account. A model that cannot run on
the current host must show an explicit unsupported state, a usable baseline,
and separately authorized alternatives. An imported reference result is labeled
as imported; it does not count as browser execution.

The general core supports observations, revisions, calendars, units, horizons,
and scoring rules. Finance-specific logic belongs in templates. Other domains
can add their own templates without pretending their data-generating processes
or scoring rules are interchangeable.

### Non-goals for this contract

- Order execution, investment recommendations, exchange-grade latency, or HFT.
- A global public data marketplace or mandatory token economy.
- Layer-split inference, distributed attention, or shared model KV state.
- Automatic execution of arbitrary code received through a room.
- Automatic causal conclusions, guaranteed forecast skill, or hardware honesty
  inferred from signatures or agreement.
- A new GPU runtime or a requirement that every related project be installed.

## 2. Terms and invariants

**Observation** means a measurement or a publisher's reported estimate.
**Forecast** means a prediction issued using a declared information set.
**Scenario** means an explicitly assumed future input or conditional result.
They have distinct types in storage, APIs, plots, and exports.

**Stream** is a stable semantic identity. **Stream version** is an immutable
publication of its data and metadata. **Room view** is a locally materialized
selection of accepted versions and experiments. **Custody** means holding and
serving permitted bytes; an inventory advertisement is only a claim of custody.

The following invariants apply to every gate that exercises their boundary:

1. A digest establishes byte or record identity, not source truth or rights.
2. A signature establishes control of a key over a particular statement.
   It does not establish an independent operator, honest hardware, or correctness.
3. Accepted data is the exact data checked by the acceptance path. Separate
   unsigned arrays cannot inherit a packet's verification result.
4. Missing rights, missing required signatures, invalid dates, unsupported
   schemas, and unresolved version conflicts fail closed at shared acceptance.
5. A correction creates a new immutable record. It cannot alter an old input
   snapshot, run, result, or score.
6. Data availability, accepted execution capacity, and better decisions from
   history are evaluated independently.
7. Export and exit remain possible within the underlying data/model rights.
   Evidence or reputation cannot be held hostage to preserve participation.

## 3. Record identities and encoding

The schemas in this document are proposed contracts. Their validators, public
TypeScript interfaces, fixtures, and migration code still need implementation.
Use one versioned schema namespace, beginning with `d4da.room/v1` and analogous
`d4da.stream-version/v1`, `d4da.forecast-run/v1` identifiers. The exact registry
must be committed alongside the first validators, not duplicated in plugins.

### Canonical data

- JSON records use UTF-8 and [RFC 8785 JCS](https://www.rfc-editor.org/rfc/rfc8785).
  Reject duplicate keys, invalid Unicode, non-finite numbers, and unsupported
  values before signing. Do not silently normalize identifiers or strings.
- Record identity is SHA-256 of the JCS payload including its schema identifier.
  Store a lowercase `sha256:` digest. Exclude derived IDs and signature bytes
  from that payload to avoid circular identities and signature-dependent IDs.
- Raw artifact identity is SHA-256 of the exact bytes. A semantic record hash
  and an Arrow/file hash are different fields and must never be substituted.
- Integer counts must fit the chosen schema's safe integer range. Financial
  decimals requiring exactness use canonical decimal strings or declared scaled
  integers encoded as strings. Float64 arrays are derived numerical views with
  an explicit conversion, precision, and missing-value policy.
- Instants use UTC RFC 3339 strings with explicit precision. A date-only release
  is represented as date precision with a time zone or bounded interval; it is
  never silently promoted to a known midnight release instant.

### Signed statements

Shared authoritative records use a detached envelope binding `recordHash`,
`schema`, `issuerKeyId`, `roomId`, `policyEpoch`, `signatureDomain`, and
`createdAt`. Ephemeral control messages additionally bind recipient, request
ID, nonce, and expiry. Durable records remain verifiable after a message expires;
whether they can influence current decisions is a separate policy question.

Use WebCrypto ECDSA P-256/SHA-256 as the initial wallet-free signing profile,
with explicit public-key and signature encodings and conformance vectors before
interop. Reploid uses that primitive, but its canonicalization and envelope are
not presumed to equal this contract. At an adapter boundary, retain and verify
the original Reploid statement with its own verifier, then reference its digest.
Never reinterpret an existing signature under a new schema or domain. Base
wallet identities, if linked, are separately signed bindings and optional.

Local drafts may be unsigned and labeled as such. Shared acceptance requires
the relevant signatures and authority checks. Signing failure does not produce
a successful empty-signature receipt.

## 4. Core records

Fields below are required unless marked optional. Hash references refer to
immutable records, not a mutable URL or a display label. Large arrays live in
bounded binary artifacts referenced by records.

| Record | Required fields and meaning |
| --- | --- |
| Room | `schema`, `roomId`, `title`, `question`, `ownerKeyId`, `policyHead`, `targetSpecHash`, `defaultBranch`, `createdAt`. Titles are display text; identity is stable. |
| Room policy | `roomId`, `epoch`, `previousPolicyHash`, membership and per-action grants, authorized stream publishers, allowed model runners, sharing defaults, resource ceilings, owner signature. |
| Target specification | Target stream/dimensions/unit, horizon and calendar, issue schedule, outcome source and revision rule, metrics, missing-outcome treatment, acceptance-contract hash. |
| Rights record | Source and issuer, license/permission reference and retained text digest where permitted, dataset scope, permitted uses and recipients, derivative/model-training/export/serve permissions, validity interval, attribution, revocation or correction references. Unknown permission is not permission. |
| Stream descriptor | `streamId`, kind (`observation`, `forecast`, or `scenario`), name, dimensions, value encoding, unit, event calendar, frequency or irregularity, source identity, rights hash, publisher keys, transformation lineage. |
| Stream version | Descriptor hash, sequence, previous version hash, publisher, source release metadata, rights hash, schema hash, row/chunk manifest, checkpoint or delta designation, superseded/retracted observation references. |
| Acquisition record | Artifact/version hash, acquiring key, local receive and commit instants, source/peer path, verification decision, request binding, source release evidence if available. Acquisition is distinct from publication. |
| Input snapshot | Exact version/chunk/revision references, selection query hash, transform hashes, cutoff mode and time, availability evidence, actual materialized input digest, calendar/unit conversions, exclusions. |
| Experiment specification | Target hash, input selectors, model/baseline identity, preprocessing, hyperparameters, covariate roles, update policy, resource budget, acceptance rules, evaluation protocol. Changes create a new version. |
| Forecast run | Experiment and input snapshot hashes, issue time, horizon, model/weights/config/runtime identities, seed if applicable, numerical policy, requested outputs, execution mode, cost ceilings. |
| Forecast result | Run hash, attempt ID, output artifact hash, exact execution identity, start/end times, diagnostics and failures, measured costs, provider statement where remote, acceptance decision reference. |
| Outcome and review | Referenced run/result, outcome stream version, metric definitions and values, reviewer authority, accepted/rejected/disputed decision, reasons, evidence references, applicability scope, expiry for decision use, supersession/revocation references. |

Provider selection and admitted execution evidence must extend the reused
Poolday assignment, result, acceptance, and routing records when that integration
is active. A d4da forecast review supplies domain outcomes and references those
records; it must not create a competing provider reputation ledger.

### Observation revision

Each row or revision record identifies:

~~~text
observationId       stable within stream + dimensions + event period
revisionId          immutable revision identity
eventStart/eventEnd calendar-aware measurement period
sourceRelease       known instant, bounded interval, or explicitly unknown
sourceVintageId     publisher revision identity, when provided
value               typed value; absent only for a declared missing/retracted row
quality             reported / estimated / missing / retracted, plus source flags
supersedes          prior revisionId, or null for the first revision
sourceEvidenceHash  retained release artifact reference
~~~

Acquisition records carry local receipt/commit times instead of modifying a
publisher's row after download. A retraction removes that observation from later
accepted views according to policy; it does not resurrect the previous value or
erase earlier snapshots. Conflicting branches are quarantined until an
authorized resolution names the chosen lineage. Peer arrival order cannot
decide scientific or financial truth.

## 5. Historical information sets

An event time says when something happened. It does not say when a forecaster
could know it. An ASOF join on event time alone cannot establish an information
set. Support two explicitly named evaluation modes:

- **Room-observed replay:** select only revisions durably committed to the
  relevant room branch by cutoff `C`. Retain the commit/acquisition evidence.
  A historical dataset imported today was not observed by this room last year.
- **Source-vintage replay:** select only revisions demonstrated to be publicly
  available from the publisher by `C`. This is reconstructed history, labeled
  separately from prospective operation. Unknown release timing excludes a
  revision from strict claims unless a declared conservative bound establishes
  eligibility.

For each observation, filter eligible revisions first, then select the latest
authorized revision within that information set. Do not select the newest
revision first and merely filter event dates. Apply retractions within the same
cutoff. The resulting snapshot pins the selected revisions and materialized
bytes, so later queries need not recreate a mutable selection.

Availability claims from a peer's clock are assertions. They do not independently
prove publication before a deadline. Prospective experiments retain accepted
run/input commitments before the outcome is released; retrospective experiments
describe their source-vintage evidence and its limits. No blockchain timestamp
is required to use a room.

Covariates are classified as historical observed, genuinely known future, or
scenario assumed. Weather observed after issue time is not a known-future
covariate; a weather forecast issued before cutoff is a forecast input with its
own lineage. Imputation, scaling, feature selection, analog retrieval, and model
selection fit only the eligible training window. Pin all parameters.

## 6. Room collaboration and portability

### Membership and branches

Keep membership roles small: owner/admin, contributor, reviewer, reader. Grants
are action-scoped: reading data does not automatically grant serving it to
others, executing remote jobs, inviting members, or admitting review evidence.
The policy records the allowed dataset/model scopes and recipient classes.

The initial policy history is a signed, monotonically increasing owner-authorized
chain, beginning at epoch 1. Concurrent policy heads are conflicts requiring
explicit owner resolution. Do not merge access control with a text CRDT.
Stream publications likewise have one authorized sequence per publisher branch,
beginning at sequence 1 with no previous version. Corrections from another
contributor are proposals until the authorized publisher or review policy
admits them.

Experiments and notes can branch freely. A merge imports referenced experiments
and accepted records; it does not average observations, silently reconcile units,
or declare every imported review authoritative. CRDT support may be used for
notes, presence, and layout after evaluating an existing library. Numerical data,
rights, permissions, and forecast identity use explicit versioned records.

### Sharing controls

Local work is private by default. The sharing action names the room, selected
datasets, recipients, and whether it permits bytes, derived outputs, complete
jobs, or each separately. Credentials, API keys, and local file paths are never
included in exports or peer advertisements.

Private room inventories and payloads require authenticated, encrypted delivery
and scoped discovery. WebRTC encrypts transport, but application servers,
signaling, storage, exports, and relay-visible metadata need their own threat
model. Private multi-party sharing stays disabled until a reviewed encryption,
key distribution, rotation, and recovery profile is implemented and qualified.
Use established cryptographic implementations; do not invent a handshake here.
Local private use and explicitly authorized public-data rooms do not depend on
completing that profile.

Check rights and current room authority when advertising, requesting, serving,
accepting, executing, and exporting. Long transfers recheck authorization before
commit. Revocation blocks future grants/serves and causes affected local views
to apply policy; it cannot recall plaintext a previous authorized recipient kept.
An offline peer may retain an older policy view. Shared leases expire, and
renewal requires the current policy head; no promise of instantaneous global
revocation is made.

### Export and fork

A portable room manifest includes the question, policy snapshot, permitted data
and model references, exact input snapshots, experiments, runs, results, review
history, version relationships, and a completeness inventory. Support a full
permitted bundle and a metadata-only bundle. The latter clearly identifies
missing artifacts and cannot claim offline reproducibility.

Import validates bounds, paths, schemas, digests, signatures, and rights before
materialization. It never executes imported code or contacts external URLs
without an explicit retrieval/execution decision. Reject path traversal,
oversized archives, unsupported compression, and decompression bombs. A fork
creates a new room identity and policy, retains lineage to the source, and
does not inherit authority to redistribute restricted data.

## 7. Streaming and revision updates

Streaming means new accepted batches update a versioned investigation. It does
not imply tick-level latency or recomputation on every message.

~~~text
source batch or revision
  -> acquire and validate
  -> persist immutable artifacts + acquisition evidence
  -> atomically commit stream head and room view
  -> announce version and missing ranges
  -> evaluate experiment dependencies and update policy
  -> commit a new forecast run/result
  -> retain the previous forecast and its inputs
~~~

Updates can append, correct, or retract observations. A version announcement
contains room/policy identity, stream/branch identity, sequence, previous version
hash, manifest hash, publisher statement, and an expiry for the advertisement.
Receivers request missing manifests and chunks; announcing a version does not
make it accepted data.

Duplicate version hashes are idempotent. A repeated sequence with a different
hash is a conflict. Out-of-order messages trigger gap repair. No view advances
until its required ancestry or an authorized complete checkpoint is verified.
A checkpoint names the state it covers and its chain anchors; it cannot erase
revision evidence required by retained runs.

Commit accepted artifacts, view changes, and an outgoing event record atomically,
or with a recoverable transaction protocol if stores differ. Send acknowledgments
after durable commit. Restart replays the outbox idempotently. A disconnected
peer exchanges accepted heads on reconnect, repairs gaps, and derives the same
view when it has the same records and policy. Wall-clock arrival order is not
the convergence rule.

Experiment update policies are explicit: manual, completed source release,
committed batch, or a declared material-change threshold. Coalesce bursts for
computation while preserving every accepted version. A running job keeps its
pinned input snapshot; later changes create a new run or cancel it under a
declared policy. They never mutate its inputs in place.

Forecast outputs can themselves be subscribed to as typed forecast streams.
They retain issue times, horizons, uncertainty, and model/input lineage. Check
the dependency DAG before accepting a new experiment; reject cycles and
unbounded automatic cascades. Forecast-as-covariate and scenario inputs require
explicit permission and cannot masquerade as observed future values.

The current bounded subscription profile uses signed
`d4da.forecast-experiment/v1` records: at most 32 definitions per room, four
covariates per definition, dependency depth eight, and 1–128 persisted attempts
per definition. Coalescing is declared between 0 and 5,000 ms. The experiment
hash and exact input heads identify an attempt; reload or duplicate announcements
must not spend that attempt again. Execution requires an explicit local start
after import or reload. A saved accepted result can be republished without
re-execution. Failed publication waits for changed inputs/policy or explicit
retry instead of looping.

Observed and scenario heads follow their verified sequence. Forecast heads
follow the original run's last input event, issue time, run hash, result hash,
and version hash. Publishing a recovered older result preserves evidence without
moving a dependent experiment back to an older forecast horizon. All peers use
the same ordering over their available, accepted records.

Forecast streams publish medians with a reference to the complete uncertainty
and execution record. A conditional experiment binds observed covariate history
and declared future scenario or forecast values to matching calendars, units,
variables, and horizons. The current conditional runner is seasonal regression
with ridge 0.1; its model identity differs from the unconditioned baseline.
Doppler Chronos-Bolt remains univariate. Conditional intervals assume the given
covariate medians and do not propagate covariate forecast uncertainty.

Derived stream rights are the intersection of every target and covariate input:
each permission must hold and the earliest expiry applies. Executable private
covariates can produce a local result without making it shareable. Replay checks
the original authority; a new execution, publication, or export also checks
current applicable rights. Metadata-only export is still an export.

## 8. Peer custody and transport

### Discovery and inventory

Reuse d4da's existing discovery and WebRTC surfaces behind a transport adapter.
A custody advertisement binds peer key, permitted audience, room/policy epoch,
manifest hashes, available chunk ranges, issued/expiry times, and serving limits.
Private stream names and content identifiers are not published to a global DHT.
An authorized requester receives only inventory it may discover.

An inventory is a leased claim. Challenge availability with actual permitted
retrievals and retain failures. Multiple keys or tabs do not establish multiple
operators. Internal tests can use separate processes; external proof records
independently controlled operators and their operational arrangements.

### Manifest and wire boundaries

The immutable manifest lists schema, encoding, total byte and row counts,
ordered chunk digests and sizes, and exact reconstruction order. Verify the
manifest against an already trusted version reference or authorized publisher
statement. Chunk hashes supplied by an untrusted sender do not establish the
desired artifact's identity.

Use bounded JSON control messages and binary bulk frames. Initial design defaults
are 1 MiB stored chunks and at most 16 KiB application frames, further reduced by
negotiated transport limits. These are proposed safety/interoperability defaults,
not measured optimal sizes. Stored chunks and wire frames are separate units.
Negotiate supported versions and ceilings before allocation; enforce per-message,
artifact, peer, room, decompression, and concurrent-transfer budgets.

Throttle sends using transport backpressure. A receiver can cancel, decline,
request ranges, or reduce its window. Do not assemble an unbounded JSON array on
the main thread. Retain the Arrow worker/buffer boundary where appropriate.

### Acceptance state machine

~~~text
announced -> authorized -> manifest_verified -> chunks_pending
         -> bytes_verified -> schema_validated -> committed -> receipt_issued

Any failing transition -> rejected or quarantined, with a bounded reason record.
Interruption -> resumable chunks_pending, never a partially accepted view.
~~~

Bind each response to request ID, requested room/stream/version, expected digest,
authorized sender or declared provider set, and current policy. Verify every
chunk before marking it complete, and the reconstructed artifact before commit.
Only the verified bytes may enter the database and application. A valid signature
over different arrays is insufficient.

Request different chunks from different authorized custodians. Resume from
verified persisted chunks after peer loss or process restart. Reject corrupt
contributions, retain their failure evidence, and retry another provider within
budget. Report the distinction between a corrupt chunk, unavailable peer,
authorization rejection, and local storage exhaustion.

For a fixed artifact: local exact cache -> authorized peers -> exact permitted
origin retrieval. Origin fallback must return the requested digest. It may not
substitute the latest data. An origin-disabled episode blocks every route to the
data/model origin and records attempted fallbacks. The application shell,
signaling, and relay availability are declared separately; disabling a dataset
host does not prove recovery of the application host.

### Availability and costs

Browser tabs can be frozen or discarded, local storage can be evicted, and NAT
traversal can require TURN. Keep signaling and relays replaceable; offer explicit
persistent seed roles for desktop or service operators. A browser-only room
cannot promise continuous availability merely because it once had peers.

Participants choose storage, bandwidth, job, and retention budgets and can leave.

Room seeding has an explicit expiring lease. The current UI offers 15 minutes,
one hour, or four hours; the service bounds a lease to at most 24 hours and checks
it during inventory construction and each served frame. Import/reload does not
renew it. A complete job preserves an existing manual lease or creates only a
bounded temporary lease, removed after that job. Browser persistence requests
report the browser's answer; they do not promise permanent retention.

Connection inspection records the selected ICE candidate types, protocol,
relay protocol when exposed, byte counters, and round-trip time. Missing browser
statistics remain unknown. A candidate inventory alone does not establish that
TURN carried the accepted work, and this inspection must not export IP addresses.

Room connection establishment uses signed `d4da.room-network-request/v1` requests
and `d4da.room-signal/v1` offer/answer/restart records through `/api/room-network`.
An invitation carries a 256-bit channel capability and an expiry bounded by its
seeding permission. Each endpoint proves possession of its peer signing key;
that identity is not account, operator or hardware attestation. Requests expire
within 30 seconds; signals within 120 seconds and no later than their channel.

The server bounds each request to 80 KiB, a destination to 16 signals, all queued
signals to 8 MiB and 512 destinations, and each poll response to eight signals and
500,000 encoded bytes. Clients bound response reads to 600,000 bytes, hold at most
four leased channels and 16 outgoing signals, and rotate batches of at most four
publications. A failed destination cannot suppress other channels' polls or ACKs.
Malformed entries are rejected without preventing later valid entries. Signal
ACKs follow the awaited connection consumer; terminal rejections are distinct.
Neither is an acknowledgment that room data was durably accepted.

RTC configuration is per session, validated after acquisition, and refreshed for
new connections or ICE recovery when required. The server retains the TURN shared
secret; the browser receives only expiring credentials. Explicit relay-only mode
fails if no configured relay is available. A previously configured relay cannot
silently degrade to direct-only behavior after configuration failure. Temporary
disconnection withdraws usable capacity and receives an eight-second grace period;
failed ICE and visible/online/page resume trigger bounded recovery. Pending
negotiations expire after 60 seconds and release their exchange state for retry.

Signaling uses bounded in-memory mailboxes and browser retry, not durable server
storage or exactly-once delivery. Deployment currently constrains the room service
to one instance. Process replacement can lose queued signals and delivery receipts;
live browsers retry within their remaining leases. Browser disposal, private-room
key recovery and permanent seed operation require separate contracts.

Show whether a room has fresh, tested replicas, stale advertisements, or no
known recovery path. Measure origin and peer bytes, relay bytes, retries,
verification, storage, startup, and coordination costs. Do not label relay-heavy
traffic serverless or assume peer delivery is cheaper than ordinary hosting.

Model files follow the same custody rules only when their license and executable
package contract permit it. Existing adapter transfer in another project is not
proof of base-model custody or d4da stream reconstruction.

## 9. Forecast execution and acceptance

### Supported execution interface

Define one worker-compatible forecast runner interface owned by d4da:

~~~ts
interface ForecastRunner {
  inspect(model: ModelReference): Promise<SupportReport>;
  prepare(request: PreparationRequest): Promise<PreparedForecastModel>;
  run(request: FrozenForecastRequest, signal: AbortSignal): Promise<ForecastResult>;
  dispose(): Promise<void>;
}
~~~

These type names are proposed, not existing exports. `SupportReport` identifies
host/backend, operations, supported dimensions/context/horizon, memory estimate,
rights restrictions, and reasons for refusal. Preparation pins weights, code,
preprocessing, numerical policy, and device/runtime requirements. Requests carry
the immutable input snapshot and experiment hashes. No hidden network fallback
or model substitution is allowed.

Start with last-value/seasonal-naive controls, a competent lag/calendar or
domain-specific baseline, and one selected model. Selection follows reference
parity, permitted production use, resource measurement, and prospective utility.
Chronos candidates and other research are discussed in
[research notes](research/2026-09-05-forecast-rooms.md); none is currently a
qualified d4da browser runner. Python is a pinned reference for qualification,
not an application inference backend.

The pretrained forecasting model executes through a real signed Doppler Pack.
Qualify its forecasting interface, operator coverage, device requirements, trust
setup, and output parity. Unsupported devices fail explicitly. Do not substitute
ONNX, a hosted model, or a Python inference service. Statistical baselines are
comparison controls; their availability does not establish Doppler model support.

### Numerical result contract

Bind output dimensions, event periods, units, horizon, point-estimate definition,
quantile levels, and missing-value policy to the request. Reject wrong lengths,
wrong units, invalid periods, NaN/infinity, unsupported shapes, and crossed
quantiles unless a declared preprocessing contract corrects and reports them.

Bit-identical output is required only for a qualified deterministic execution
profile. Otherwise compare using predeclared absolute/relative tolerances and
forecast-specific invariants. Retain hardware/backend identity, tolerances,
differences, and rejection reasons. Each attempt has a distinct identity; the
same run may have multiple qualified results. Arrival order does not decide
which result becomes the accepted reference.

Lifecycle requirements include cancellation, bounded memory, resource cleanup,
restart behavior, and explicit cold/warm model preparation costs. A run state
can be `blocked_missing_input`, `blocked_rights`, `unsupported_model`,
`queued`, `running`, `completed_unreviewed`, `accepted`, `rejected`, or
`cancelled`. A failure cannot be represented as an empty successful forecast.

### Optional complete-job execution

A shared job assigns a complete, bounded forecast to one or more declared
providers. Before dispatch, the requester authorizes the exact input and model
artifacts, recipient scope, resource budget, acceptance policy, and whether
redundant execution is permitted. Private inputs stay local without that grant.

Reuse Poolday's signed control, assignment, provider result, and requester
acceptance boundaries through a narrow adapter when available. Bulk time-series
custody remains d4da-owned. Verify the original protocol records; retain their
versions and identities. Do not import Reploid's entire application or agent
workflow to open a room.

Compare redundant results within the fixed acceptance contract. Agreement is
evidence of agreement, not an honest-hardware attestation or proof the model is
scientifically correct. Charge every replica, failed attempt, retry, transfer,
relay, and comparison to the experiment budget. Keep local execution in every
performance comparison, including cases where it wins.

## 10. Evaluation and reviewed history

### Forecast skill

Define target, issue cutoffs, eligible windows, outcome revision rule, selected
models, tuning budget, metrics, and stop conditions before scoring held-out data.
Use rolling-origin windows; keep overlapping horizons and regime dependence in
uncertainty estimates. Fit preprocessing and analog selection inside the same
cutoffs. Separate historical source-vintage replay from prospective results and
disclose unknown foundation-model pretraining overlap.

Report MAE and a justified scale-normalized metric where its denominator is
valid. For probabilistic forecasts report pinball loss or a specified CRPS
estimator, coverage, and interval width by horizon and relevant regime. Coverage
alone can be improved by uselessly wide intervals. Define zero denominators,
missing outcomes, excluded windows, and failed runs in advance. Retain all
eligible attempts. Financial forecasting scores are not trading returns.

### Historical analogs

An analog experiment may retrieve earlier completed episodes with similar
conditions. Restrict both the retrieval index and each candidate's observed
future to information available at issue time. Exclude overlapping target
episodes, duplicate series leakage, and future labels from feature construction.
Record the distance function, features, training window, chosen episodes,
diversity rules, and ablations. Visual resemblance does not establish causality.

Compare no retrieval, a competent simple analog baseline, and the proposed
retrieval method under the same model and compute budget. A research paper's
benchmark improvement is a reason to test a mechanism, not product evidence.

### Admission into later decisions

Separate three kinds of evidence:

| Evidence | May influence | Must not imply |
| --- | --- | --- |
| Transfer/job reliability | Provider availability, latency estimates, retry policy | Forecast accuracy or source truth |
| Scored forecast outcomes | Model/experiment choice within its evaluated scope | Hardware independence or universal skill |
| Reviewed investigation findings | Scoped hypotheses, feature or analog proposals | Automatic admission or established causality |

A review names its evidence, reviewer authority, applicable target/domain,
model/runtime/provider identities as relevant, observation window, expiry for
decision use, and correction/revocation chain. Current routing features derive
from admitted, unexpired records under a pinned policy. Advertising a reputation
number cannot create authoritative evidence. Cached summaries identify their
inputs and derivation version and can be recomputed after revocation.

The decision record binds candidate set, eligibility failures, admitted history
snapshot, selector version, selected assignment/model, reason, and later
outcome. When Poolday is used, extend its existing decision/routing records and
reference d4da domain outcomes. No parallel reputation database.

The implemented domain selector has four pinned modes: fixed candidate order,
rolling recent MAE, admitted-review MAE, and an admitted-history analog variant.
Candidates share exact input snapshots and the same first retained numeric
outcome revision. A missing placeholder may receive its first numeric estimate;
subsequent numeric corrections cannot silently replace that evaluation target.
Replicas do not add samples, and at most one information set per outcome period
enters a decision. Fewer than four paired periods falls back to candidate order.
The declared window is 4–128 periods. Analog distance uses the last eight
normalized context values and remains a separate ablation.

Decisions live inside signed runs and retain their candidate set, history hashes,
available-record closure, policy, cutoff, scores, and selection hash. Admission,
expiry, correction and revocation are resolved again for each new decision;
later changes must not rewrite an older decision's frozen information set.
Prospective eligibility requires completion before both retained publication
and a defensible source-publication lower bound. Day precision uses the start
of that day. Unknown release timing cannot establish prospective eligibility.
This domain selector does not yet choose complete-job providers.

### Causal comparison

Hold capacity, available data/models, hardware eligibility, workload order,
budgets, and acceptance rules fixed. Compare later held-out jobs with:

1. No-history scheduling using current capability and resource constraints.
2. A competent reliability scheduler using recent success, latency, queue/load,
   locality, and model readiness; give it an explicit exploration policy.
3. The proposed admitted-history selector, with the incremental evidence stated.

If the claim is better forecast selection, also include a competent rolling
recent-performance selector with equivalent tuning opportunity. Reliability
improvement and forecast-skill improvement are distinct outcomes.

Predeclare primary accepted-useful-work or forecast-quality metric, cost budget,
assignment/randomization or replay procedure, uncertainty calculation, failure
handling, and stopping rule. A fixed replay must model queue and transfer costs
honestly; live randomized comparisons must account for shared-resource
interference. Count verification, replicas, retries, downloads, relays, review
effort, and energy only where measured. Report missing measurements explicitly.
History earns influence only if the incremental benefit survives these controls.

## 11. Required proof episode and acceptance matrix

The first connected episode uses one qualified direct-source dataset and one
room. Retain a signed/versioned manifest of code, package, model, inputs,
machines, operators, policies, comparator settings, logs, and all outcomes.
Use a fresh receiver without the complete artifact in its cache. Require
accepted chunks from at least two authorized custodians after disabling the
data origin; inject a corrupt chunk, remove a serving peer, and finish recovery
within the predeclared budget. Declare any persistent seed, signaling, TURN,
application-host, or origin dependency.

Then commit a release/correction, issue a new forecast, disconnect/reconnect a
collaborator, and reproduce the same accepted data view. The previous forecast
must still resolve to its original input snapshot. Complete-job sharing and
history controls add separately admitted stages; their absence cannot be hidden
inside a successful file-transfer demonstration.

| Boundary | Positive check | Required adverse check |
| --- | --- | --- |
| Data acceptance | Verified requested bytes become queryable | Missing/invalid signature, wrong request/series/hash, valid envelope with different arrays, expired grant |
| Historical replay | Known revisions produce the frozen eligible view | Later correction, unknown release timing, retraction, future covariate leakage |
| Room export | Independent import resolves permitted inputs and run | Missing model/data, restricted export, unsafe archive, unsupported schema |
| Custody | Multiple authorized peers reconstruct exact bytes | Corrupt chunk, origin fallback attempt, disappearing peer, quota failure |
| Streaming | Duplicate/gap repair converges after reconnect | Conflicting same-sequence versions, crash before ACK, revoked publisher |
| Forecast runner | Reference parity and lifecycle checks pass | Wrong dimensions/units, quantile crossing, cancellation, unsupported device |
| Complete jobs | Accepted useful outputs within full budget | Bad result, correlated replicas, failed verification, local execution victory |
| History | Held-out benefit beyond both controls | Leakage, expired/revoked review, no gain, increased total cost |

Repository tests can establish composition and reproducibility. Separate
physical-browser/desktop episodes establish behavior on named hosts. Independent
operators and an unrelated room owner who returns for another release establish
external participation and adoption. Payment is not required for any of these
technical or voluntary-adoption proofs.

## 12. Implementation gates and open decisions

Implement the six gates in [TODO](TODO.md). Do not create a second roadmap here.
Gate 1 fixes the currently identified trust and temporal boundaries. Gate 2 is
already useful without a network. Gates 3 and 4 establish shared continuity.
Gates 5 and 6 are optional capacity and learning hypotheses, independently gated.

Before enabling the affected capability, record and validate these decisions:

- Exact EIA dataset, release calendar, revision evidence, redistribution scope,
  and reproducible connector request.
- First model/checkpoint, supported host, license snapshot, execution interface,
  reference outputs, and numerical/resource acceptance limits.
- Public schema IDs, canonicalization/signature vectors, key encodings, and
  migration from legacy rounded hashes or unsigned records.
- Private-room encryption/key lifecycle and policy freshness mechanism.
- Persistent seed, signaling/relay configuration, storage ceilings, and measured
  browser/native support matrix.
- Experiment-specific effect criterion, sample/stopping rule, and cost budget.

These are named qualification decisions with owning gates, not permission to
invent evidence or postpone correctness behind a more polished interface.
