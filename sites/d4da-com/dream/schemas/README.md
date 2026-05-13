# Ouroboros Schemas

These schemas define the "narrow waist" formats used by Dream to turn intent
into experiences that can be verified and executed safely.

Status: active contracts, schema-locked from `dream/protocol/schema-lock.json`.
Note: Dream currently locks schema file hashes in tests, but does not run
full runtime JSON-schema validation on every object.

## Files

- `composition-graph.json`
  - A component composition: nodes (component instances), links (typed connections),
    param values, and portability metadata.
- `catalog-index.json`
  - Shipped retrieval asset: deterministic CandidateText records plus (optionally) packed embeddings for embed-first selection.
- `env-caps.json`
  - Environment capability snapshot used for static admissibility partitioning
    and retrieval filtering (effect types + platform capability booleans).
- `selection-priors.json`
  - Model output for operator selection: scored candidates + structured priors and optional
    operator graph proposal hints (not a committed CG).
- `intent-posterior.json`
  - Required output of the EE+IPH intent decoding layer: intent atoms, controls,
    uncertainty, capability requirements, semantic features, and provenance.
- `theme-space.json`
  - Configurable theme vector space asset: axes, theme token sets, and selector model coefficients.
- `theme-selection.json`
  - Runtime theme selector output: selected theme, ranked alternatives, and provenance hashes.
- `effect-graph.json`
  - The only representation that can trigger side effects. Everything that
    touches the world must compile into this graph.
- `policy.json`
  - Declarative constraints over effects and components (allowlists, limits,
    modes like "no network" or "draft only").
- `trace.json`
  - Structured rejection trace: what rule failed on what effect, with a
    machine-readable code and a user-readable explanation.
- `receipt.json`
  - Verification summary: what was checked, what passed/failed/unverified,
    and which checker/policy versions produced the result.
- `component-manifest.json`
  - Component contract: ports, params, declared effect envelope, and verifiable
    claims. This is the unit the catalog indexes.
- `rendered-experience-artifact.json`
  - Saved inspect/replay artifact emitted by Playwright E2E capture (status,
    boundary/outcomes/audit snapshots, rendered graph state, and rendered HTML).
- `teacher-distillation-plan.json`
  - Offline teacher-labeling plan for producing training labels without adding
    teacher calls to runtime.
- `teacher-label-batch.json`
  - JSONL request-row contract for teacher-label batches.
- `teacher-primary-queue.json`
  - JSONL queue row sent to one primary offline teacher labeling run.
- `teacher-adjudication-queue.json`
  - JSONL queue row sent to an adjudicator teacher after primary votes are collected.
- `teacher-adjudication-result.json`
  - JSONL adjudicator response row that decides promotion or human review.
- `teacher-human-review-queue.json`
  - JSONL human-review queue row for adjudicator-requested, invalid, or ungrounded outputs.
- `teacher-label-result.json`
  - JSONL result-row contract for raw and adjudicated teacher labels before validation/export.

## Relevance Review (2026-02-15)

- Keep (active, used now):
  - `intent-posterior.json`
  - `selection-priors.json`
  - `composition-graph.json`
  - `effect-graph.json`
  - `policy.json`
  - `receipt.json`
  - `trace.json`
  - `component-manifest.json`
  - `catalog-index.json`
  - `env-caps.json`
  - `rendered-experience-artifact.json`
  - `teacher-distillation-plan.json`
  - `teacher-label-batch.json`
  - `teacher-primary-queue.json`
  - `teacher-adjudication-queue.json`
  - `teacher-adjudication-result.json`
  - `teacher-human-review-queue.json`
  - `teacher-label-result.json`
- No schema in this folder is currently a removal candidate.

## Principles

- Transport is untrusted; integrity and trust are explicit.
- Prefer content-addressed hashes and stable IDs over implicit coupling.
- Keep the effect surface small so checkers can be proven and fast.
