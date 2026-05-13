# Intent Posterior Goldens

Location:
- `assets/model-families/intent-posterior/v0/goldens/intent-posterior/v0`

Convention:
- One directory per case: `ip_<nnn>_<slug>/`
- Each case contains:
  - `input.json`: fixed intent/runtime inputs and deterministic mock IPH output.
  - `expected.json`: expected normalized intent posterior fields.
- Suite manifest:
  - `MANIFEST.json`: ordered case list used by tests.

Rules:
- Fixed `nowIso` and fixed embeddings per case.
- No placeholders in expected payloads.
- Expected payloads lock normalized semantics:
  - controls
  - atoms order/probabilities
  - capabilityRequirements order/weights
  - uncertainty
  - semantic embedding dim
  - IPH provenance mode/model/prompt hash
