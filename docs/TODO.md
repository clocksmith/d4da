# D4DA implementation gates

Status: planned requirements, 2026-09-05. No gate is marked complete by writing
this plan. [SPEC](SPEC.md) owns the contracts; [STATUS](STATUS.md) records current
evidence, including passing selected tests and the failing type check.

The user-approved outcome is a shared forecasting room that preserves every
input and update. Keep the four-action product flow small. The plan has exactly
six gates; there are no speculative delivery dates or valuation thresholds.

## Gate 1. Trustworthy single-user replay

Prerequisite: preserve the inspected baseline and its adverse evidence.

Owned deltas:

- [ ] Repair Arrow construction at the actual DuckDB string-column boundary in
  `src/lib/db_internal.ts`; verify UTF-8/nulls/metadata through the real worker,
  not just a type cast or shape fixture.
- [ ] Make application response acceptance fail closed in
  `src/app/main/controller.ts`: bind message/request ID, room/series/version,
  expected digest, authorized sender, and the exact accepted bytes.
- [ ] Enforce rights at announcement, serving, acceptance, execution, and export.
  Do not let fallback data sources bypass the checks.
- [ ] Implement required wallet-free peer signatures without promoting unsigned
  legacy records or accepting signing failure as a valid receipt.
- [ ] Separate exact artifact digests from semantic and legacy rounded hashes;
  implement canonicalization/signature conformance vectors and explicit migration.
- [ ] Add observation revisions, acquisition/release evidence, and both
  room-observed and source-vintage cutoff selection modes.
- [ ] Materialize immutable input snapshots with transformations, units,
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

Owned deltas:

- [ ] Qualify one direct EIA dataset and connector for the Lower 48 weekly storage
  change template: request, license/permission snapshot, units, calendar,
  release/revision evidence, first-published outcome rule, and exact fixtures.
- [ ] Implement Room, policy, target, experiment, run/result, and outcome records
  from SPEC with one validator authority.
- [ ] Implement the four actions: open room, add streams, compare forecasts,
  share/fork. Keep the solo path free of wallet and network setup.
- [ ] Implement simple and competent domain baselines plus one pinned model
  runner. Select the checkpoint/host through reference parity, license,
  lifecycle, memory/startup, and output acceptance checks.
- [ ] Distinguish observed, forecast, and scenario inputs; pin preprocessing and
  model/runtime identities. Add cancellation and explicit unsupported states.
- [ ] Implement permitted full/metadata-only export and independent import.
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

Owned deltas:

- [ ] Add signed, scoped, expiring inventories and serving grants.
- [ ] Implement trusted manifests, bounded binary frames, multi-source chunk
  retrieval, persisted resume, exact reconstruction, and atomic acceptance.
- [ ] Add backpressure, cancellation, quota handling, corruption quarantine, and
  retained unavailability/authorization failures.
- [ ] Provide explicit seed retention and measurable signaling/TURN dependence.
  Public-data sharing is qualified first; private sharing requires its own
  reviewed encryption/key lifecycle before enablement.
- [ ] Extend the artifact contract to permitted model bytes only when the model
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

Owned deltas:

- [ ] Implement append/correct/retract announcements, sequence/ancestry checking,
  deduplication, gap recovery, checkpoints, and publisher-conflict handling.
- [ ] Commit room views with a recoverable outbox; ACK only durable acceptance.
- [ ] Implement dependency-driven forecast updates and burst coalescing that
  preserves every accepted version.
- [ ] Keep running requests pinned; later data creates a new run or a declared
  cancellation, never an in-place input mutation.
- [ ] Add typed forecast subscriptions with issue/horizon lineage, cycle
  rejection, and bounded cascade/resource limits.
- [ ] Show current data, outdated forecasts, pending gaps, and rejected updates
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

Owned deltas:

- [ ] Build a narrow, pinned Reploid/Poolday protocol adapter with signature and
  canonicalization compatibility checks; preserve original signed records.
- [ ] Bind complete jobs to exact snapshots/model/config/runtime requirements,
  permitted recipients, resource ceilings, and requester acceptance policy.
- [ ] Extend existing assignment/result/acceptance records with d4da domain
  references instead of inventing a parallel provider ledger.
- [ ] Implement bounded result checks, optional redundancy, cancellation, retry
  and provider-loss behavior, and explicit private-input execution consent.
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

Owned deltas:

- [ ] Add d4da domain outcomes/reviews that reference existing execution records
  and specify target/model/provider scope, observation window, expiry,
  supersession, correction, and revocation.
- [ ] Derive routing/selection features from admitted records under a pinned
  policy; never treat advertised reputation as admitted evidence.
- [ ] Extend existing decision/routing records with candidate sets, history
  snapshot, selector identity, reasons, costs, and later outcomes.
- [ ] Recompute or invalidate derived features after correction/revocation.
- [ ] Implement optional historical-analog experiments with cutoff-safe indexes,
  completed eligible episodes, diversity controls, and no-retrieval ablation.
- [ ] Freeze a held-out evaluation and stopping rule before comparing selectors.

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

The next concrete implementation proof is Gate 1 followed by Gate 2's exported,
replayable EIA room: an independently opened investigation whose next release
produces a new forecast without rewriting the old one.
