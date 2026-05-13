# Pipeline Stage Contract v0

`pipeline-stage-contract.v0` defines the product-neutral stage-slot spine that
Dream and Grid can share without sharing product semantics.

## Stage Slots

The v0 slots are ordered capability boundaries:

1. `context.perceive`
2. `intent.project`
3. `semantic.decompose`
4. `candidate.select`
5. `graph.compose`
6. `style.condition`
7. `target.materialize`
8. `target.validate`
9. `target.execute`
10. `target.render`

These names are not schemas. A product stage declares its own input and output
schemas through `TinSchemaRef` and `ToutSchemaRef`.

## Boundary Rules

1. Every stage invocation names exactly one `stageSlot`.
2. Every runtime-visible output crossing a stage boundary is a
   `ContextualArtifact`.
3. Every stage trace records input artifact hashes and output artifact hashes.
4. A trace decision is `accept`, `reject`, or `error`.
5. A stochastic stage may propose different output payloads, but a fixed set of
   input and output hashes must produce deterministic boundary decisions.

## Capability Registrations

Product-owned implementations may be registered against a stage slot with:

1. `capabilityId`
2. `implementationRef`
3. `TinSchemaRef`
4. `ToutSchemaRef`
5. optional `boundaryPolicyRef`
6. optional `conformanceBundle`
7. optional `energySpec`

Plasma validates the registration shape. The product validates the referenced
semantics.

## Product Ownership

Dream owns Dream schemas and policy semantics. Grid owns scene, primitive,
spatial, material, camera, and renderer semantics. Plasma only owns the shared
boundary vocabulary and deterministic evidence requirements.

