# Tensor Contract v0

## 1. Normative Scope

`tensor-contract.v0` is defined by two artifacts:

1. `plasma/contracts/tensor-contract.v0.d.ts`
   Canonical field names and type shapes.
2. This file
   Canonical operational semantics (admission, determinism, stop/commit, decisions).

Lean coverage is required for the invariants listed in Section 8.

## 2. Required Runtime Signature

Every capability implements:

```ts
run(Tin: ContextualTensor, Ctx: RuntimeContext): AtomResult
```

All fields in `AtomResult` are required.

## 3. Definitions

1. `hard violation`
   A violation entry with `severity = "error"`.
2. `deterministic boundary fields`
   `status`, `violations`, and `trace`.
3. `admissible capability`
   A capability that passes the admission procedure in Section 5.
4. `receipt`
   Structured `accept` decision payload.
5. `reject trace`
   Structured `reject` payload including failed conditions.
6. `best valid state`
   State selected by tie-break rules in Section 7 when stop is forced at `maxSteps`.

## 4. Determinism Rules

For identical `Tin` and identical `RuntimeContext`, admissible capabilities must satisfy:

1. `status` exact match.
2. `violations` exact list match (same length, order, `code`, `severity`, `message`).
3. `trace` exact match (`atomId`, `atomType`, `step`, `inputHash`, `outputHash`).
4. `epsilon` must satisfy `epsilon = local + consistency + policy + global` within absolute tolerance `1e-9`.
5. `uncertainty` must remain in `[0, 1]`.

`EdgeStats.lastUsedAt` is observational telemetry and is excluded from deterministic comparison.

## 5. Capability Admission Procedure (Operational)

A capability is admissible only if all checks pass:

1. Type conformance
   `run(Tin, Ctx): AtomResult` matches `tensor-contract.v0.d.ts`.
2. Required fixtures present
   `schemaFixture`, `determinismFixture`, `energyFixture`, `rejectFixture`, `traceFixture`.
3. Determinism execution
   Run `determinismFixture` exactly `5` times with identical `Tin` and `Ctx`.
   Deterministic boundary fields must match for all runs.
4. Energy decomposition
   `energyFixture` must satisfy tolerance rule from Section 4.
5. Rejection semantics
   `rejectFixture` must contain at least one hard violation and resulting `status = "reject"`.
6. Trace completeness
   `traceFixture` must emit all required trace fields and stable hash values.

Admission output is `ConformanceResult`:

- `passed = true`: capability can cross execution boundaries.
- `passed = false`: capability cannot cross execution boundaries.

## 6. Boundary Decision Schema

The checker emits exactly one `BoundaryDecision`:

1. `Receipt` (`kind = "accept"`)
   Required: `receiptId`, `issuedAt`, `checkerId`, `checkerVersion`, `policyHash`, `inputs`, `admittedStateHash`.
2. `RejectTrace` (`kind = "reject"`)
   Required: `traceId`, `issuedAt`, `checkerId`, `checkerVersion`, `policyHash`, `inputs`, `failedConditions`, `violations`.

No side effects are permitted unless a `Receipt` is present.

## 7. Mesh Stop and Commit Rules

Default stop configuration:

1. `epsilonStop = 1e-4`
2. `kStable = 4`
3. `maxSteps = RuntimeContext.maxSteps`
4. `tieBreakOrder = ["fewest_hard_violations", "lowest_total_energy", "earliest_step", "lexicographic_state_hash"]`

Stop when all are true:

1. no hard violations
2. `abs(delta(E_total)) < epsilonStop` for `kStable` consecutive steps
3. `step <= maxSteps`

If `maxSteps` is reached before convergence:

1. Filter to valid states (`status != "error"` and no hard violations).
2. Apply tie-break order exactly as listed above.
3. Commit the selected state and emit its state hash in decision input/output fields.

## 8. Required Lean Invariants

Lean theorem coverage for v0 must include:

1. `energy_consistent`: decomposition rule from Section 4.
2. `uncertainty_in_range`: `uncertainty` bounded in `[0, 1]`.
3. `hard_violation_implies_reject`: hard violation cannot produce `status = "ok"`.
4. `accept_implies_admissible`: accepted boundary result implies all admission invariants.
