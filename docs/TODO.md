# D4DA implementation gates

Status: implementation in progress, 2026-09-06 UTC. Checked deltas below identify
implemented behavior with retained checks; they do not close every acceptance
condition or establish adoption. [SPEC](SPEC.md) owns the contracts; [STATUS](STATUS.md)
records current passes and preserves the originally failing type check.

The user-approved outcome is a shared forecasting room that preserves every
input and update. Keep the four-action product flow small. The plan has exactly
six gates; there are no speculative delivery dates or valuation thresholds.

## Gate 1. Trustworthy single-user replay

Prerequisite: preserve the inspected baseline and its adverse evidence.

Current: the Arrow worker, temporal selection and signed room contracts pass
retained checks. The actual legacy mesh-handler/verification/registry composition
now has hostile-response regressions. Explorer DuckDB persistence and concurrent
owners have a separate physical-browser proof; room records remain in IndexedDB.

Owned deltas:

- [x] Repair Arrow construction at the actual DuckDB string-column boundary in
  `src/lib/db_internal.ts`; verify UTF-8/nulls/metadata through the real worker,
  not just a type cast or shape fixture.
- [x] Make application response acceptance fail closed in
  `src/app/main/controller.ts`: bind message/request ID, room/series/version,
  expected digest, authorized sender, and the exact accepted bytes.
- [x] Enforce rights at announcement, serving, acceptance, execution, and export.
  Do not let fallback data sources bypass the checks.
- [x] Implement required wallet-free peer signatures without promoting unsigned
  legacy records or accepting signing failure as a valid receipt.
- [x] Separate exact artifact digests from semantic and legacy rounded hashes;
  implement canonicalization/signature conformance vectors and explicit migration.
- [x] Add observation revisions, acquisition/release evidence, and both
  room-observed and source-vintage cutoff selection modes.
- [x] Materialize immutable input snapshots with transformations, units,
  calendars, and exclusions.

Acceptance:

- The actual worker ingests and returns the qualified source fixture.
  `npm run type-check` and `npm run build` pass after the repair.
- The real mesh-handler-to-storage/application path rejects wrong-series,
  wrong-request, wrong-digest, invalid/missing-signature, expired/unauthorized,
  and valid-envelope/different-payload responses without accepted side effects.
- A correction and retraction arriving later cannot change a frozen earlier
  information set. Unknown release times cannot leak into strict vintage claims.
- Retain the original failures, repair diff, executed commands, and regression
  outputs. A documentation correction does not satisfy this gate.

## Gate 2. One useful forecasting room

Prerequisite: Gate 1's acceptance and temporal contracts.

Current: the EIA/CSV room, three baselines, actual signed Doppler Chronos-Bolt,
reload and portable clean-install reproduction work on the qualified Mac/Chrome
host. The source's first-published historical edition is not automatically known.
Typed scenarios, forecast streams and covariate execution now have a built-UI
episode. Independently retained use remains an external test.

Owned deltas:

- [x] Qualify one direct EIA dataset and connector for the Lower 48 weekly storage
  change template: request, license/permission snapshot, units, calendar,
  release/revision evidence, first-published outcome rule, and exact fixtures.
  The retained fixture is revised history; original publication editions remain
  unproved and cannot be inferred from event dates.
- [x] Implement Room, policy, target, experiment, run/result, and outcome records
  from SPEC with one validator authority.
- [x] Implement the four actions: open room, add streams, compare forecasts,
  share/fork. Keep the solo path free of wallet and network setup.
- [x] Implement simple and competent domain baselines plus one pinned model
  runner. Select the checkpoint/host through reference parity, license,
  lifecycle, memory/startup, and output acceptance checks.
- [x] Distinguish observed, forecast, and scenario inputs; pin preprocessing and
  model/runtime identities. Add cancellation and explicit unsupported states.
- [x] Restore working captured starter rooms, rotating-4 motion, interactive
  WebGPU/Canvas charts, and progressive disclosure without removing invitation
  entry, exact provenance, or the independent explorer.
- [x] Implement permitted full/metadata-only export and independent import.
  Importing an artifact must not execute its code or contact unapproved URLs.

Acceptance:

- Reproduce one issued forecast and its input cutoff from an export on a clean
  supported installation. Preserve baseline comparisons and model failures.
- Apply a new source release, issue a new run, and explain every changed input
  while the old run still resolves to its original snapshot.
- If the qualified model runs through a local reference host, say so. A browser
  model claim additionally requires the actual supported browser execution path.
- Record one external person's evaluation against their existing notebook/file
  workflow when available. Repository tests can complete technical checks;
  voluntary external retention remains separately unproved until observed.

## Gate 3. Peer-preserved room

Prerequisite: Gates 1–2 artifact, rights, and export contracts.

Current: real WebRTC recovery rejects corruption, retains rejected bytes, survives
a serving peer disappearing and reconstructs the model with the origin blocked.
The operator topology is three contexts on one machine, not independent people.

Owned deltas:

- [x] Add signed, scoped, expiring inventories and serving grants.
- [x] Implement trusted manifests, bounded binary frames, multi-source chunk
  retrieval, persisted resume, exact reconstruction, and atomic acceptance.
- [x] Add backpressure, cancellation, quota handling, corruption quarantine, and
  retained unavailability/authorization failures.
- [x] Provide explicit seed retention and measurable signaling/TURN dependence.
  Public-data sharing is qualified first; private sharing requires its own
  reviewed encryption/key lifecycle before enablement.
  Selected ICE statistics, expiring TURN credentials, signed automatic signaling
  and reconnect are implemented. The captured public deployment passes serial
  TURN/UDP, TCP and TLS Pack transfers, simultaneous reconnect and Chrome
  freeze/resume. An explicit public relay outage also recovers automatically.
  Exact source/build/service/relay records, the coturn upgrade and quota failures
  are retained in STATUS. WebKit has a narrower local room-transfer check.
  These checks use one Mac/operator; broader NATs, physical phones and independent
  operators remain unqualified.
- [x] Extend the artifact contract to permitted model bytes only when the model
  package, rights, and execution interface are qualified.

Acceptance:

- With the data origin blocked and a fresh receiver, reconstruct the exact
  permitted artifact using accepted chunks from at least two authorized peers.
- Reject injected corruption, lose a serving peer, resume, and finish within the
  declared budget without an undisclosed origin fallback.
- Retain artifact/package hashes, policy, cache state, per-peer contribution
  receipts, failure logs, timing/bytes, relays, and the actual operator topology.
- Separate a multi-process fixture from independently controlled operators.
  Recovery of the data origin does not prove application-host recovery.
- Count peer and ordinary-origin costs. Retain cases where peers are worse.

## Gate 4. Continuous updates

Prerequisite: Gates 1–3 accepted-version and custody boundaries.

Current: immutable observations, typed forecast/scenario inputs, bounded
subscriptions and durable attempt budgets execute through the shipped controls.
Protocol-owner tests cover disconnect, duplicate/reversed updates and conflicts;
the browser episode covers correction, reload and a real IndexedDB transaction
abort. This does not qualify power loss or every browser lifecycle.

Owned deltas:

- [x] Connect all seven starter sources to bounded live retrieval, manual refresh,
  optional polling and the existing immutable forecast-update flow. Preserve
  captured starting histories and exact source receipts.
- [x] Implement append/correct/retract announcements, sequence/ancestry checking,
  deduplication, gap recovery, checkpoints, and publisher-conflict handling.
- [x] Commit room views with a recoverable outbox; ACK only durable acceptance.
- [x] Implement dependency-driven forecast updates and burst coalescing that
  preserves every accepted version.
- [x] Keep running requests pinned; later data creates a new run or a declared
  cancellation, never an in-place input mutation.
- [x] Add typed forecast subscriptions with issue/horizon lineage, cycle
  rejection, and bounded cascade/resource limits.
- [x] Show current data, outdated forecasts, pending gaps, and rejected updates
  as distinct user-visible states.

Acceptance:

- Disconnect a collaborator; deliver duplicate, out-of-order, corrected, and
  conflicting updates; restart during a commit; reconnect and repair gaps.
- Participants with the same accepted records and policy derive the same data
  view, experiment/input identities, and dependency decisions.
- Numerical results obey their qualified tolerance profile; cross-device runs
  are not presumed bit-identical. Prior run/results remain independently readable.
- An external room owner returning for the next release is adoption evidence.
  Gate 5 or 6 is not required before observing that behavior.

## Gate 5. Optional complete-job sharing

Prerequisite: Qualified local runner from Gate 2 and accepted artifacts/consent.
Gate 4 supplies the continuous room episode but does not establish remote value.

Current: the built UI accepts two complete Doppler peer forecasts, retains the
original Poolday records, reproduces the same run locally and rejects receipt
corruption, signed disagreement and a missing result. Unit regressions cover
revocation, reordered cancellation, delayed signing and atomic evidence failures.
The local control wins latency on this single machine. Actual provider data-channel
loss after job submission now produces bounded failure without additional accepted
results. All cost categories and independent operators still need qualification.

Owned deltas:

- [x] Build a narrow, pinned Reploid/Poolday protocol adapter with signature and
  canonicalization compatibility checks; preserve original signed records.
- [x] Bind complete jobs to exact snapshots/model/config/runtime requirements,
  permitted recipients, resource ceilings, and requester acceptance policy.
- [x] Extend existing assignment/result/acceptance records with d4da domain
  references instead of inventing a parallel provider ledger.
- [x] Implement bounded result checks, optional redundancy, cancellation and
  explicit provider-loss failure. Private-input peer execution stays disabled
  until its encryption/key lifecycle and consent profile are qualified.
- [ ] Measure local versus shared execution with cold/warm model acquisition,
  replicas, verification, retries, relay bytes, coordination, and review costs.

Acceptance:

- An authorized provider returns a complete forecast accepted under the same
  semantic/lifecycle oracle as the local reference.
- Corrupt/wrong-shaped/unauthorized results are rejected; disappearing providers
  produce bounded retries or an explicit failure.
- Report accepted useful work and total measured cost under the same workload
  and budget. Retain local victories and unmeasured costs.
- Signed keys and matching outputs are not honest-hardware or independence proof.
  Capacity evidence does not establish demand or improved decisions from history.

## Gate 6. History earns influence

Prerequisite: Real admitted outcomes with resolved authority and cutoff rules.
Provider-routing experiments also require Gate 5; domain-selection experiments
can use the local runner and scored room history.

Current: signed runs can select a model using fixed order, rolling performance,
admitted outcomes or a separate analog ablation. Exact matched information sets,
first numeric outcomes, frozen decision history and revocation are enforced.
The frozen 16-warmup/52-held-out EIA experiment tests domain selection, not a
provider scheduler. A passing protocol or retrospective replay does not establish
an advantage. The admitted-history selector tied the competent rolling selector;
the analog ablation lost to it. Neither proposed incremental-win criterion passed.

Owned deltas:

- [x] Add d4da domain outcomes/reviews that reference existing execution records
  and specify target/model/provider scope, observation window, expiry,
  supersession, correction, and revocation.
- [x] Derive domain-selection features from admitted records under a pinned
  policy; never treat advertised reputation as admitted evidence.
- [x] Extend existing signed run/decision records with candidate sets, history
  snapshot, selector identity, reasons, costs, and later outcomes.
- [x] Recompute or invalidate domain features after correction/revocation.
- [x] Implement optional historical-analog experiments with cutoff-safe indexes,
  completed eligible episodes, diversity controls, and no-retrieval ablation.
- [x] Freeze a held-out evaluation and stopping rule before comparing selectors.
- [ ] Connect admitted history to existing complete-job provider routing and
  qualify its incremental benefit against a competent reliability scheduler.

Acceptance:

- Hold capacity, data/model availability, workload, tuning opportunity,
  eligibility, and total budget fixed.
- Compare no-history scheduling, a competent recent reliability/load/locality
  scheduler, and the proposed admitted-history selector.
- For forecast/model selection, also compare a competent rolling
  recent-performance selector. Isolate analog retrieval as a separate ablation.
- Count replicas, verification, retries, transfers, relays, review, and resource
  costs. Distinguish missing measurements from zero.
- Retain losses, null effects, invalidated/leaky comparisons, and rejected
  evidence. A growing history does not satisfy the gate.

## Shared evidence and operational rules

Use a per-episode manifest under a documented artifact location, with immutable
references and a status entry. Include code/package/model identities, command,
environment/host, inputs, comparator, acceptance rules, all attempted cases,
output hashes, costs, missing data, and adverse outcomes. Do not invent new npm
commands in a report before the owning harness exists.

Run the existing appropriate checks as the relevant implementation changes:
`npm test`, `npm run type-check`, `npm run build`, and the scoped
Playwright/swarm/performance scripts in [package.json](../package.json).
Mocked tests, physical-host runs, and external episodes remain separate.

Existing signaling/hosting and optional Base settlement work remains governed
by [hosting surfaces](hosting-surfaces.md) and repository constraints. A room
does not wait for a token, settlement deployment, or four-project integration.
Recheck operational status before claiming any service is live.

The exported room, later observation, typed subscriptions and immutable earlier
forecast now have local browser proof. Remaining acceptance includes history's
incremental benefit, provider-history routing, complete cost accounting, broader
host/network/lifecycle coverage and maintained model releases. Performance
targets remain failed wherever the retained benchmark misses them. An external
room owner returning for the next release remains external proof.
