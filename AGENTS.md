# Code Agent Profile

**Prime directive:** Build D4DA's shared forecasting rooms: financial research
first, with a general time-series core. Preserve authorized historical data,
source revisions, reproducible input cutoffs, and portable investigations.
The user approved streaming, forecasting, and workrooms on 2026-09-05.

## Git workflow: direct to main

- Work and commit directly on the owning repository's `main` branch, then push
  directly to its existing `origin/main` remote branch.
- Do not create feature/task branches, branch-backed worktrees, or GitHub pull
  requests. Do not use a branch/PR workflow unless the user explicitly requests it.
- If the checkout is on another branch, preserve its work and move the task to
  `main` safely; never discard changes to switch branches.
- Stage only task-related changes, run the applicable checks, and integrate remote
  updates without overwriting unrelated work. Never force-push `main`.
- Report the pushed commit or the concrete blocker. A local commit is not a push.

## Development verification

- During development, choose checks for the changed behavior: syntax/type checks,
  existing focused tests, or a local visual check. A command list is not a requirement
  to run every suite before each commit, push, or ordinary application deployment.
- Do not automatically run full repository suites, broad browser/device matrices,
  GPU/model campaigns, benchmarks, or full release qualification. Run them when
  explicitly requested or when a named correctness question cannot be answered by
  focused checks; state that reason before starting.
- Once relevant checks pass, continue. Repeat or broaden verification only after
  another relevant change, a failure, or a concrete unresolved concern.
- For documentation-only edits, inspect the diff and changed links. Do not run
  application, GPU, browser, or benchmark suites for prose changes.
- For ordinary deployments, build the changed artifact where needed and check the
  affected route after deployment. Deployment alone does not require a new release
  qualification campaign.
- Keep existing acceptance thresholds and release-qualification requirements.
  Report exactly what was checked; focused development checks do not establish
  numerical qualification, performance, multi-device support, or full acceptance.

## Before starting

Read the nearest `CATSCAN.md` and these documents in order:

1. `README.md`: current overview and setup.
2. `docs/VISION.md`: approved product intent.
3. `docs/SPEC.md`: proposed contracts and acceptance boundaries.
4. `docs/ARCHITECTURE.md`: current implementation map and target ownership.
5. `EMOJI.md`: approved Unicode symbols; no emoji.
6. `docs/STATUS.md`: dated code/check/failure evidence.
7. `docs/TODO.md`: exactly six implementation gates.

Requirements are not evidence. Verify current source and checks before reporting
behavior, readiness, model support, or network operation.

## Product boundaries

- Keep the four-action flow: open room, add streams, compare forecasts, share/fork.
- The room must work locally before optional contribution improves it.
- Treat observations, forecasts, and scenarios as distinct typed data.
- Preserve historical versions underneath continuous updates. A correction
  creates new history; it does not rewrite an old run's information set.
- Start with the qualified EIA storage-change template and competent baselines;
  model selection and browser support require evidence.
- Pretrained forecasting executes through Doppler's signed Pack runtime. Python
  is a qualification reference only. Do not add ONNX or a hosted inference fallback.
- Free voluntary adoption counts. Payment, wallets, settlement, and peer
  participation are not prerequisites for opening a room.
- Do not add order execution, HFT, automatic investment advice, or unsupported
  claims of source truth, forecasting skill, hardware honesty, or permanence.
- Data availability, complete-job capacity, and better decisions from reviewed
  history are independent hypotheses. Keep their evidence separate.

## Architecture

| Layer | Responsibility | Existing paths |
| --- | --- | --- |
| 1. Network | Discovery, WebRTC, receipts, optional Base settlement | `src/network/`, `src/settlement/` |
| 2. Catalog | Source metadata, rights, attestation | `src/catalog/` |
| 3. Storage | Versioned data, temporal selection, content addressing | `src/lib/db.ts`, `src/lib/db_internal.ts`, `src/workers/` |
| 4. Execution | Queries, forecast interfaces, review; rendering Governor | `src/lib/`, `src/platform/governor.ts` |
| 5. Transport | Arrow and transferable bulk buffers; bounded controls | `src/lib/bridge.ts` |
| 6. Presentation | Observed state, rooms, plugins, charts | `src/app/`, `src/components/`, `src/plugins/` |

New responsibilities in SPEC are planned until implemented. Do not invent
existing API names from design prose. D4DA owns time-series/room semantics.
Reuse narrow external model or complete-job interfaces only after qualification;
do not import another application or create duplicate provider/reputation records.

## Engineering invariants

- TypeScript strict mode; repair errors rather than hiding them with casts.
- Parameterize SQL. DuckDB stays in a worker; UI observes state and dispatches
  actions through the owning service.
- Use Arrow IPC and transferable buffers for bulk data. Small bounded control
  records may use JSON. Do not claim the entire pipeline is zero-copy.
- Preserve the 16 ms interactive rendering target and viewport culling.
  Qualify workload/device budgets and benchmark performance-critical changes.
- Design shared core behavior for supported browser and desktop hosts, but
  report host support only after real qualification.
- Retrieval order: exact local cache -> authorized peers -> exact permitted API
  fallback. A fixed digest request must never silently receive the latest data.
- Separate exact byte hashes, canonical record hashes, and legacy rounded
  identities. Do not promote unverified legacy data during migration.
- Make shared acceptance fail closed: request, stream/version, digest, sender,
  permission, signature, and exact accepted bytes must agree.
- Bind sharing permission at announce, serve, accept, execute, and export.
  Local/private inputs never leave without an explicit applicable grant.
- Required signatures cannot degrade to empty successful receipts. Wallet-free
  signing identity is separate from optional settlement identity.
- Private room sharing requires its qualified encryption/key lifecycle.
  Transport encryption alone does not settle storage, metadata, or revocation.
- Plugins remain sandboxed with declared permissions; imported room data never
  automatically executes code.
- Reuse existing routing/assignment records when adapting Poolday. Derived
  history requires admitted outcomes, scope, expiry, correction, and revocation.

## Blockchain constraints

Existing optional settlement remains **Base L2 only**. Do not add Lightning,
Solana, or another chain. Use `wei` or `usd`, not `sats`; use existing viem,
not ethers.js. Preserve weekly batching and the 50/20/20/10
Contributor/Validator/Protocol/DataFund split when working on settlement.
Rewards require their actual utility/validation evidence; transfer volume alone
is insufficient. These constraints do not force settlement into the room flow.

## Intent-first work and validation

When asked what exists, map the current six layers before proposing direction.
When a boundary fails, inspect upstream output and downstream input, demonstrate
the mismatch, and fix the owning contract when implementation is requested.

Do not edit public claims, mark experimental, or add a TODO as a substitute for
a requested correctness fix. Keep scope factual: documentation-only requests
authorize documentation; implementation requests require the underlying repair.

Use the meaningful checks for the changed boundary, including the real composed
application path. Keep helper tests, passing suites, physical-host evidence,
rejected results, external adoption, paid use, and proposed architecture distinct.
Preserve negative evidence after a repair.

Commands are in `package.json`: `npm test`, `npm run type-check`,
`npm run build`, `npm run test:e2e`, and scoped swarm/benchmark scripts.
Run type checking before committing. For performance changes retain named
workload/device comparisons and adverse outcomes. Do not claim a build passed
unless it was executed successfully.

Commit messages may name the affected layer, for example
`[L3] Preserve source revisions in cutoff queries`. Hosting routes are governed
by `docs/hosting-surfaces.md`; do not change or deploy them incidentally.

## No speculative engineering timelines

Describe concrete deltas, dependencies, risks, and acceptance rather than
predicting implementation durations. Report elapsed time or a measured running
process ETA only when actual process evidence supports it.

## Pick the real fix

When a correctness bug is in the authorized implementation scope, fix it.
Do not replace it with wording, casts, a TODO, or a claim that the work belongs
elsewhere. If an actual scope choice is required, explain the concrete paths and
obtain the missing direction; do not silently choose a lesser outcome.
