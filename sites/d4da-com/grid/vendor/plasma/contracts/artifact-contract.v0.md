# Artifact Contract v0

`artifact-contract.v0` defines the product-neutral envelope for structured
runtime artifacts. It is for graph, JSON, tensor, render, receipt, and trace
payloads that cross stage boundaries.

## Required Artifacts

1. `plasma/contracts/artifact-contract.v0.d.ts`
   Machine-readable type contract.
2. This file
   Operational semantics for hashes, schema references, provenance, receipts,
   and reject traces.

## ContextualArtifact

Every artifact crossing a Plasma stage boundary must declare:

1. `schemaVersion = "artifact.v0"`.
2. `artifactKind`, a coarse product-neutral kind such as `graph`, `json`,
   `render-spec`, or `effect-plan`.
3. `schemaRef`, a product-owned schema reference.
4. `dataRef`, a content-addressed or otherwise resolvable payload reference.
5. `hash`, computed over canonical bytes for the payload.
6. `provenance`, including the producing source or stage when available.

Product semantics stay behind `schemaRef`. Plasma does not define Dream
`TaskContract`, Dream `ConceptGraph`, Grid world concepts, or Grid `SceneSpec`.

## Canonical Hash Rules

1. JSON payloads use canonical JSON:
   - object keys sorted lexicographically
   - `undefined` fields omitted
   - arrays preserved in order
   - non-finite numbers rejected
2. Text payloads use UTF-8 bytes.
3. Binary payloads use the referenced bytes as-is.
4. `sha256` is required for v0. `blake3` may appear only when both producer and
   consumer explicitly support it.

## Stage Boundary Rules

1. A stage consumes zero or more `ContextualArtifact` inputs.
2. A stage emits one or more `ContextualArtifact` outputs.
3. The stage output records `stageSlot`, status, input hashes, and output
   hashes.
4. Stochastic proposal stages may vary their payload, but fixed payload hashes
   must produce deterministic accept or reject decisions.

## Receipt And Trace

1. `ArtifactReceipt` authorizes promotion of output artifacts across a boundary.
2. `ArtifactRejectTrace` explains machine-readable rejection causes.
3. Receipts and traces bind:
   - `stageSlot`
   - `checkerId`
   - `checkerVersion`
   - `policyHash`
   - input hashes
   - output hashes for receipts
4. No side effect authority is granted by this contract. Product contracts such
   as Dream's EffectGraph policy still own effect execution.

## Non-Goals

- No shared semantic graph schema.
- No shared UI, scene, or policy schema.
- No runtime-specific model routing.
- No replacement for `tensor-contract.v0`; tensors remain first-class tensor
  artifacts.

