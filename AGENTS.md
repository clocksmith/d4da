# Code Agent Profile

**Prime directive:** Build D4DA's shared forecasting rooms: financial research
first, with a general time-series core. Preserve authorized historical data,
source revisions, reproducible input cutoffs, and portable investigations.
The user approved streaming, forecasting, and workrooms on 2026-09-05.

## Current front-door direction (2026-11-07)

The owner requested restoring the older cross-domain chart/exploration experience
at data.d4da.com. Open the explorer at `/`; retain forecasting rooms under
`#rooms` and `#rooms/<id>`. This expands presentation intent without weakening
room, source-custody or permission contracts. Captured examples must remain
labeled and separate from origin/cache records.

## Build boldly

Understand → inspect → build → run → diagnose → improve → deliver.

- Start from the requested outcome and the existing implementation. Read the
  relevant code, and compare with working alternatives, before guessing.
- Make the most direct substantive change. Large refactors, replacement
  implementations, aggressive prototypes and speculative ideas are allowed when
  they serve the goal.
- Run the changed system early. Fix the failures you cause; don't stop at a
  plan, scaffold or failing test.
- If the result misses the goal, find the reason in the code and behavior,
  change it and repeat. Sweep parameters only to answer a real question. When a
  strategy is clearly failing, try a materially different one.
- Make routine design and implementation choices yourself. Ask only for a
  consequential product choice, access you lack, or a blocker you can't
  resolve safely.
- Commit coherent, tested progress often, and keep going while the requested
  outcome is unfinished.
- Done means the requested behavior works and was exercised against a
  real-world or competitive baseline. A passing unit test, receipt, report,
  scaffold or milestone is not completion.
- GOALS, INTENT, CATSCAN and charters are references to look up, not reading
  required before editing.
- Report results: what changed, the evidence, what remains, and blockers only
  when they need the owner or unavailable access. No completion percentages.

## Git workflow: direct to main

- Commit on the owning repo's `main` and push to `origin/main`. No feature
  branches, branch-backed worktrees, or PRs unless the user asks for them.
- On another branch, preserve its work and move the task to `main` safely;
  never discard changes to switch. Never force-push `main`.
- Stage only task-related changes; integrate remote updates without
  overwriting unrelated work.
- Report the pushed commit or the concrete blocker. A local commit is not a push.

## Development verification

- During development, choose checks for the changed behavior: syntax/type checks,
  existing focused tests, or a local visual check. A command list is not a requirement
  to run every suite before each commit, push, or ordinary application deployment.
- Do not automatically run full repository suites, broad browser/device matrices,
  GPU/model campaigns, benchmarks, or full release qualification. Run them when
  explicitly requested or when a named correctness question cannot be answered by
  focused checks; state that reason before starting.
- Config-contract, mirror, drift, and freshness checks run only when the change
  edits what they check. Don't add tests that just restate another file or pin
  config literals. Time-box long processes.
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

1. `README.md`: overview and setup.
2. `docs/VISION.md`: approved product intent.
3. `docs/SPEC.md`: proposed contracts and acceptance boundaries.
4. `docs/ARCHITECTURE.md`: implementation map and target ownership.
5. `EMOJI.md`: approved Unicode symbols; no emoji.
6. `docs/STATUS.md`: dated code/check/failure evidence.
7. `docs/TODO.md`: exactly six implementation gates.

Requirements are not evidence. Verify current source and checks before reporting
behavior, readiness, model support, or network operation.

## Product boundaries

- Keep the four-action flow: open room, add streams, compare forecasts, share/fork.
- The room must work locally before optional contribution improves it.
- Observations, forecasts, and scenarios are distinct typed data.
- Preserve historical versions under continuous updates; a correction creates
  new history and never rewrites an old run's information set.
- Start with the qualified EIA storage-change template and competent baselines;
  model selection and browser support require evidence.
- Pretrained forecasting runs through Doppler's signed Pack runtime; Python is
  a qualification reference only. No ONNX or hosted inference fallback.
- Free voluntary adoption counts. Payment, wallets, settlement, and peer
  participation are not prerequisites for opening a room.
- No order execution, HFT, automatic investment advice, or unsupported claims
  of source truth, forecasting skill, hardware honesty, or permanence.
- Data availability, complete-job capacity, and better decisions from reviewed
  history are independent hypotheses with separate evidence.

## Architecture

| Layer | Responsibility | Existing paths |
| --- | --- | --- |
| 1. Network | Discovery, WebRTC, receipts, optional Base settlement | `src/network/`, `src/settlement/` |
| 2. Catalog | Source metadata, rights, attestation | `src/catalog/` |
| 3. Storage | Versioned data, temporal selection, content addressing | `src/lib/db.ts`, `src/lib/db_internal.ts`, `src/workers/` |
| 4. Execution | Queries, forecast interfaces, review; rendering Governor | `src/lib/`, `src/platform/governor.ts` |
| 5. Transport | Arrow and transferable bulk buffers; bounded controls | `src/lib/bridge.ts` |
| 6. Presentation | Observed state, rooms, plugins, charts | `src/app/`, `src/components/`, `src/plugins/` |

New responsibilities in SPEC are planned until implemented; do not invent
existing API names from design prose. D4DA owns time-series/room semantics.
Reuse narrow external model or complete-job interfaces only after qualification;
do not import another application or create duplicate provider/reputation records.

## Engineering invariants

- TypeScript strict mode; repair errors rather than hiding them with casts.
- Parameterize SQL. DuckDB stays in a worker; UI observes state and dispatches
  actions through the owning service.
- Arrow IPC and transferable buffers for bulk data; small bounded control
  records may use JSON. Do not claim the entire pipeline is zero-copy.
- Preserve the 16 ms interactive rendering target and viewport culling.
  Performance claims need qualified workload/device budgets and named
  comparisons, adverse outcomes included.
- Design shared core behavior for supported browser and desktop hosts; report
  host support only after real qualification.
- Retrieval order: exact local cache -> authorized peers -> exact permitted API
  fallback. A fixed digest request must never silently receive the latest data.
- Separate exact byte hashes, canonical record hashes, and legacy rounded
  identities; do not promote unverified legacy data during migration.
- Shared acceptance fails closed: request, stream/version, digest, sender,
  permission, signature, and exact accepted bytes must agree.
- Bind sharing permission at announce, serve, accept, execute, and export.
  Local/private inputs never leave without an explicit applicable grant.
- Required signatures cannot degrade to empty successful receipts. Wallet-free
  signing identity is separate from optional settlement identity.
- Private room sharing requires its qualified encryption/key lifecycle;
  transport encryption alone does not settle storage, metadata, or revocation.
- Plugins stay sandboxed with declared permissions; imported room data never
  automatically executes code.
- When adapting Poolday, reuse existing routing/assignment records. Derived
  history requires admitted outcomes, scope, expiry, correction, and revocation.

## Blockchain constraints

Existing optional settlement remains **Base L2 only**; no Lightning, Solana, or
other chain. Use `wei` or `usd`, not `sats`; use existing viem, not ethers.js.
In settlement work, preserve weekly batching and the 50/20/20/10
Contributor/Validator/Protocol/DataFund split. Rewards require actual
utility/validation evidence; transfer volume alone is insufficient.

## Intent-first work and validation

When asked what exists, map the current six layers before proposing direction.
When a boundary fails, inspect upstream output and downstream input, demonstrate
the mismatch, and fix the owning contract when implementation is requested.
Documentation-only requests authorize documentation only; implementation
requests require the underlying repair.

Claims that a boundary works need the real composed application path, not only
helper tests. Keep helper tests, passing suites, physical-host evidence,
rejected results, external adoption, paid use, and proposed architecture
distinct. Preserve negative evidence after a repair.

Commands are in `package.json`: `npm test`, `npm run type-check`,
`npm run build`, `npm run test:e2e`, and scoped swarm/benchmark scripts. Run
`npm run type-check` when you change TypeScript types or interfaces; never
claim a build passed unless it ran successfully.

Commit messages may name the affected layer, e.g.
`[L3] Preserve source revisions in cutoff queries`. Hosting routes are governed
by `docs/hosting-surfaces.md`; do not change or deploy them incidentally.

## No speculative engineering timelines

- Never predict how long engineering work will take ("1-2 weeks", "a quick
  fix"). Describe concrete deltas, dependencies, risks, and validation instead.
- For an already-running process, report measured elapsed time, progress, or a
  grounded ETA only when the process exposes one; otherwise report its phase,
  latest output, and whether it is still progressing.

## Pick the real fix

- Fix correctness bugs; don't relabel them. Effort or scope framing
  ("non-trivial", "worth its own thread", "later") is no reason for a lesser fix.
- "Mark experimental", "add a TODO", or "reword the misleading comment" does not
  substitute for fixing wrong behavior.
- Take the stronger path and do it. Stop to ask only when the choice changes
  product direction; don't pre-decide a smaller version.
