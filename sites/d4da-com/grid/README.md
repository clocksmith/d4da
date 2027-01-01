# GRID

GRID is a static WebGPU scene engine for turning natural-language scene intent
into a validated JSON SceneSpec and rendering it with a free-fly camera.

## Run

Serve the repository's `public/` directory over HTTP, then open:

```bash
python3 -m http.server 8000 --directory public
```

```text
http://localhost:8000/labs/grid/
```

Useful routes:

- `?scene=spec-demo` loads the hand-tuned SceneSpec demo.
- `?scene=primitives` loads primitive coverage.
- `?scene=gallery&gallery=snowy_dusk_cabin` loads a curated gallery scene.
- `?intentExample=snowy_forest_dusk_cabin` opens a known-good intent.
- `?runtime=heuristic` uses the simple keyword runtime instead of the Dream-shaped runtime.

## Checks

```bash
npm run grid:check
```

This runs:

- Known-good intent regression checks.
- Semantic graph reduction and local ranker checks.
- Intent-state classifier checks.
- Intent coverage, shape-cache, and fidelity checks.
- Plasma stage-slot, artifact-envelope, and capability-admission checks.
- SceneSpec validator checks.
- JavaScript syntax checks for every GRID module.

## Architecture

The loop is:

```text
intent packet -> scene intent contract -> world plan / concept graph / event graph
-> primitive priors -> scene composition graph -> style controls
-> SceneSpec -> validateSpec -> applySceneSpec -> Renderer
```

GRID reports that loop through Plasma without giving Plasma ownership of GRID
scene semantics. `public/labs/grid/plasma/runtime.js` maps GRID stages to the
shared stage slots, `public/labs/grid/plasma/artifacts.js` wraps stage outputs
as `artifact.v0` envelopes, and `public/labs/grid/plasma/capabilities.grid.v0.json`
declares the product-local implementations admitted for each slot. Static
deployments load the vendored Plasma browser modules from `public/vendor/plasma`;
`npm run grid:vendor-plasma` refreshes that copy from the sibling Plasma repo,
and `npm run grid:verify-vendored-plasma` fails if the checked-in vendor copy
drifts from the local package.

The renderer is intentionally modular:

- `engine/` owns device setup, materials, scene graph helpers, renderer passes, render targets, and shaders.
- `dream/` owns intent enrichment, versioned trace-based graph reduction, staged intent-state classifiers, relational and part-whole composition frames, residual coverage ledgers, intent-fidelity scoring, structural shape caching, local semantic ranking, composition, validation, and known-good intent checks.
- `primitives/` owns mesh builders.
- `scenes/` owns hand-authored demos and gallery specs.
- `textures/` owns procedural texture generation.

## Graphics Roadmap

The long-term renderer checklist is in [docs/graphics-checklist.doc.jsonl](docs/graphics-checklist.doc.jsonl). It covers the planned frame graph, HDR color pipeline, PBR materials, image-based lighting, shadows, Forward+, atmosphere, GI, reflections, water, foliage, GPU-driven rendering, TAA, post processing, particles, animation, asset pipeline, SceneSpec v3, tests, and build clusters.
