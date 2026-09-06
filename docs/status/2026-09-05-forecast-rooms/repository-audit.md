# Read-only repository audit: 2026-09-05

The parallel audit agent inspected files without changing them or running checks.
These are its initial ratings, before subsequent implementation repairs. The
working tree changed during the main task; the scores were not recomputed.
Overall: **5.7/10**, equal weight across seven criteria; 10 is best.

| Criterion | Score | Concrete evidence at inspection |
| --- | --- | --- |
| Simplicity | 5 | [controller.ts](../../../src/app/main/controller.ts) spans 2,462 lines and owns UI, provider dispatch, network wiring and wallet behavior. The entry wrapper is small, but ownership remains concentrated. |
| Duplication control | 5 | The 33-case provider switch in [controller.ts](../../../src/app/main/controller.ts#L1526) overlaps selection and an 18-case dispatch surface in [fetchers/index.ts](../../../src/data/fetchers/index.ts#L479). The shared [receipt contract](../../../src/network/receipt-contract.ts) is a positive counterexample. |
| Navigation | 6 | Of 4,765 tracked files at inspection, 4,438 were hosted-site files. Generic [network/index.ts](../../../src/network/index.ts) also hides orchestration. Those deployment copies are not all accidental duplication. |
| Ease of extension | 6 | [RoomStore](../../../src/rooms/store.ts) and [ForecastExecutor](../../../src/rooms/forecast.ts) provide useful boundaries. [bootstrap.ts](../../../src/data/bootstrap.ts) still has 91 feed factories across 3,566 lines. |
| Reproducibility | 6 | The lockfile and retained Doppler package provide concrete pins. [Dream](../../../scripts/sync-world-dream.mjs) and [Grid](../../../scripts/sync-world-grid.mjs) synchronization copy mutable neighboring trees without equivalent retained source identities. |
| Operational accuracy | 6 | STATUS distinguishes evidence classes. The legacy [last-run marker](../../../test-results/.last-run.json) has no code identity or timestamp, and [benchmark output](../../../src/bench/harness.ts#L166) lacks code/device identification. |
| Experiment/development efficiency | 6 | Scoped tests and the four intentional application entries help iteration. Asset copying had two owners, and the [benchmark runner](../../../scripts/run-benchmarks.mjs#L346) drops captured logs/errors from JSON output. At inspection there were 75 unit files, five E2E files and 35 npm scripts. |

## Recommendation

Keep the four shipped application entry points and existing routes, but give
orchestration one composition root. Centralize provider identity, rights and
dispatch metadata; keep source-specific parsing in separate adapters. Replace
repetitive feed constructors with a declarative catalog behind existing factory
interfaces. Keep room acceptance and receipt validation in shared owners. Make
asset preparation one command and require exact package and public-file
inventories for builds. For hosted copies, retain upstream revisions and file
hashes. Preserve original benchmark failures, qualification artifacts and source
fixtures; they are evidence, not disposable duplication. Replace anonymous
“last passed” markers with records naming command, code, inputs, environment and
outcome. Reorganize through compatible exports so active callers keep working.
Use existing modules and commands rather than introducing another planning layer.

## Follow-up findings and repairs

The same agent subsequently identified missing imported-result authority,
historical revocation bypasses, cancellation races, non-atomic acceptance/evidence
storage, weak aggregate-cost binding, and incomplete hardware/error capture in
the qualification harness. Those were source-traced findings, not executed
reproductions by the agent.

The implementing agent repaired those boundaries and added regressions in
[room tests](../../../src/rooms/__tests__/rooms.test.ts) and
[job tests](../../../src/rooms/__tests__/jobs.test.ts). Actual browser evidence
and retained adverse reports are indexed in [STATUS](../../STATUS.md). Asset
preparation now has one owner; builds verify packages and inventory public files.
## Implemented audit repair: 2026-09-06 UTC

The original scores above remain historical ratings, not a new post-repair score.
The implementing agent completed the broad compatible refactors:

- The explorer controller is 1,217 lines, down from 2,462. Source identity,
  rights and dispatch now have dedicated owners in
  [source-registry](../../../src/data/source-registry.ts) and
  [fetcher registry](../../../src/data/fetchers/registry.ts). Incorrect
  ETH/SOL/CPI/DFF/default-BTC routing and conflicting license assertions have
  regressions; unknown providers fail explicitly.
- The 91 existing feed factories remain exported through a 121-line
  [bootstrap](../../../src/data/bootstrap.ts) and a 919-line
  [declarative catalog](../../../src/data/feed-catalog.ts), replacing the
  3,566-line factory owner. Network orchestration is discoverable in
  [bootstrap](../../../src/network/bootstrap.ts); the index preserves imports.
- [Series exchange](../../../src/network/series-exchange.ts) owns the actual
  mesh-handler/verification/accepted-registry composition. Invalid responses
  cannot consume a request before a valid reply. The removed 548-line controller
  test file tested local mock definitions rather than importing the controller;
  retained old test logs remain evidence of what was previously executed.
- Dream/Grid copy commands retain exact inputs, recipes and hashes and can
  replay them with `--from`. Existing routes and intentional distribution copies
  remain. Playwright and benchmarks retain distinct attempts, errors and source
  identities. Asset preparation has one owner; the unused static-copy plugin
  dependency is removed.
- Actual browser checks exposed and repaired nonpersistent explorer DuckDB,
  competing file handles, stale peer discovery, and delayed replica failure.
  Room subscriptions now preserve attempt budgets, recover saved publication
  without looping, and intersect covariate permissions. Outcome eligibility
  distinguishes missing placeholders, first numeric estimates, later corrections
  and unknown publication times; recovered older forecasts cannot roll back
  current dependency heads.

[STATUS](../../STATUS.md) links the executed checks and preserves failed
performance, storage, provider-loss and evaluation attempts. No new numerical
audit score or adoption claim is inferred from implementation depth.

## Network follow-up: 2026-09-06 UTC

The same read-only agent compared Reploid's standalone TURN/signaling ownership
with the narrower imported forecasting SDK. It then found four D4DA liveness
defects: initial-handshake timeout did not release the room's pending exchange;
one failed outgoing destination suppressed all incoming polling; aggregated
signed SDP responses could exceed the client's byte bound; and incoming new-peer
offers unnecessarily force-minted a second TURN credential. Source-level fixes
now release failed exchanges, isolate and rotate bounded publications, page
responses by encoded bytes, and reuse newly acquired configuration. HTTP and
actual room-owner regressions pass; the final physical UDP relay/restart episode
also passes. The agent's review itself remains source evidence.

The service now retains the unchanged Reploid issuer, license and provenance,
while preserving Poolday's independent complete-job records. Production commands
package the existing room endpoint and start coturn with explicit configuration;
they do not create another application or provider ledger. The dated benchmark,
installation and rejected network reports are intentional historical evidence.
Current counts and limits are indexed in [STATUS](../../STATUS.md); no new score
or broad production-readiness assertion has been assigned.
