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
The broad controller/catalog/hosted-site refactors above remain recommendations.
