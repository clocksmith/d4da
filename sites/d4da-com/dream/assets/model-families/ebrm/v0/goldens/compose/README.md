# Compose Goldens

Location:
- `assets/model-families/ebrm/v0/goldens/compose/v0`

Convention:
- One directory per case: `cg_<nnn>_<slug>/`
- Each case contains:
  - `input.json`: deterministic compose invocation inputs.
  - `expected.json`: expected composition mode, search behavior, and provenance locks.
- Suite manifest:
  - `MANIFEST.json`: ordered case list used by tests.

Rules:
- Fixed `intentText` and `nowIso`.
- No placeholders in expected payloads.
- Expected payloads lock:
  - compose mode (`linear` vs `diffusion`)
  - search/profile invariants
  - diffusion sampler/schema provenance for diffusion compose
