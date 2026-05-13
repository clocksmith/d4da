# Synthesis Goldens

Location:
- `assets/model-families/synthesis-mixer/v0/goldens/synthesis/v0`

Convention:
- One directory per case: `sg_<nnn>_<slug>/`
- Each case contains:
  - `input.json`: deterministic synthesis provider inputs.
  - `expected.json`: expected candidate lineage and provenance checks.
- Suite manifest:
  - `MANIFEST.json`: ordered case list used by tests.

Rules:
- Fixed seeds and fixed `selectionPriors.priorsId` salt for stable candidate IDs.
- No placeholders in expected payloads.
- Expected payloads lock:
  - candidate operator lineage shape
  - policy/environment filtering behavior
  - diffusion sampler/schema provenance for diffusion cases
