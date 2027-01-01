# Code Agent Profile

When working inside Deco, follow [the workspace operating rules](../AGENTS.md).
This file adds repository-specific guidance; standalone checkouts use it directly.

Build shared forecasting rooms around reproducible, versioned time series.
Keep the explorer at `/` and rooms under `#rooms` and `#rooms/<id>`.
Separate labeled examples from source and cache records.

Read [operating procedures](operations.doc.jsonl) for architecture, references,
qualification, settlement or hosting. Use Base L2 only, keep settlement optional,
and preserve current permissions and revenue splits. No incidental deploys.
Test real composed paths before making claims. Run npm run type-check for type changes.
Use npm test for unit and integration checks.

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

Edit [project goals](README.md#project-goals) in `ouroboros/deco/mesh/registry/goals/d4da.json`.
