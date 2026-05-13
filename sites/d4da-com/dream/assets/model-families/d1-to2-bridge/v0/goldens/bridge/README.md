# Bridge Goldens

Location:
- `assets/model-families/d1-to2-bridge/v0/goldens/bridge/v0`

Convention:
- One directory per case: `bg_<nnn>_<slug>/`
- Each case contains:
  - `input.json`: deterministic bridge inference inputs.
  - `expected.json`: expected pool ranking, seed constraints, and provenance checks.
- Suite manifest:
  - `MANIFEST.json`: ordered case list used by tests.

Rules:
- Fixed `nowIso` and deterministic model configs.
- No placeholders in expected payloads.
- Expected payloads lock:
  - top candidate and ranked order
  - `goldSeedSet` derivation
  - bridge provenance sampling mode
  - diffusion sampler/schema provenance for diffusion cases
