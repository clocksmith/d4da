# Selection Priors Goldens

Location:
- `assets/model-families/query-embedding/v0/goldens/selection-priors/v0`

Convention:
- One directory per case: `sp_<nnn>_<slug>/`
- Each case contains:
  - `input.json`: fixed runtime inputs and deterministic model/provider settings.
  - `expected.json`: expected ranked priors and provenance-level assertions.
- Suite manifest:
  - `MANIFEST.json`: ordered case list used by tests.

Rules:
- Fixed `nowIso` for stable IDs and hashes.
- No placeholders in expected payloads.
- Expected payloads lock:
  - ranked candidate order
  - retrieval mode and rerank mode
  - partition provenance fields
  - optional ANN/hybrid retrieval provenance
  - structured priors presence
