# Hosting surfaces

This repo owns two public web surfaces plus one legacy redirect.

## Firebase projects and targets

### `binesc`

- host: `data.d4da.com`
- Firebase target: `app`
- Firebase project alias: `app`
- owner/billing: D4DA Google Workspace / D4DA billing account
- public root: `dist/`
- config source: [firebase.json](../firebase.json)

This is the product app surface. `dist/` is built from the application source
tree plus assets copied from `public/`.

Primary URL map:

- `/` -> `apps/main/index.html`
- `/dash/**` -> `apps/dash/index.html`
- `/bench/**` -> `apps/bench/index.html`
- `/d4da/**` -> `apps/d4da/index.html`
- `/assets/*` -> built JS/CSS chunks
- `/duckdb/*` -> DuckDB workers and wasm copied from `public/duckdb/`
- `/test.html`, `/tests.html`, `/e2e-*.html`, `/404.html`, `/favicon.svg`

Notes:

- The app may also serve `/data/*` files if the app build places them under
  `dist/`. This namespace belongs to the product app.
- World-site assets must not be copied into `public/`, because that would blur
  the app namespace with the brochure/world namespace.

### `d4da-21169`

- host: `d4da.com`
- Firebase target: `world`
- Firebase project alias: `default`, `world`
- public root: `sites/d4da-com/`
- config source: [firebase.json](../firebase.json)

This is the static world / systems surface.

Primary URL map:

- `/` -> `index.html`
- `/agents` -> `agents/index.html`
- `/systems` -> `systems/index.html`
- `/research` -> `research/index.html`
- `/infra` -> `infra/index.html`
- `/c` -> `c/index.html`
- `/doe` and `/doe/` -> 301 redirect to `doe/fawn-start.html`
- `/doppler` -> `doppler/index.html`
- `/dream` -> `dream/index.html`
- `/grid` -> `grid/index.html` (legacy Grid compatibility surface)
- `/reploid` -> `reploid/index.html`
- `/data` -> `data/index.html`
- static assets under `/assets/*`, `/js/*`, `/styles/*`, `/system/*`, `/src/*`, `/favicon.svg`

Notes:

- `/data/` on `d4da.com` is a world-site route, not the product app.
- The world surface explicitly links the live product to `https://data.d4da.com`.

### `simulatte-redirect`

- Firebase target: `simulatteRedirect`
- public root: `sites/simulatte-redirect/`
- status: legacy target retained in config, not deployed by `npm run deploy:world`
- behavior: redirects everything to `https://d4da.com` if deployed manually

The active D4DA world route links Simulatte externally at `https://simulatte.world`.
D4DA should not redeploy this redirect while Simulatte owns that domain.

## Asset ownership

### Product app assets

Owned by the app build and `public/`:

- DuckDB wasm and workers
- test fixtures and standalone test pages
- built application entrypoints under `dist/apps/*`
- built chunks under `dist/assets/*`

### World-site assets

Owned by `sites/d4da-com/`:

- world shell HTML and route pages
- world sprites and media assets under `assets/`
- shared JS and CSS for the world renderer
- the hosted Cerebras deck under `c/`
- the hosted `doe/` static surface, including:
  - `doe/fawn-start.html`
  - `doe/fawn-heavy-particles.html`
  - `doe/fawn-magnetic-fluids.html`
  - `doe/fawn-prismatic-fluids.html`
- the hosted `doppler/` static surface, including:
  - `doppler/index.html`
  - `doppler/demo/*`
  - `doppler/benchmarks/vendors/**/*`
  - `doppler/models/catalog.json`
  - `doppler/src/*`
  - `doppler/LICENSE`
  - `doppler/NOTICE`
- the hosted `dream/` static surface, including:
  - `dream/index.html`
  - `dream/app/*`
  - `dream/core/*`
  - `dream/adapters/*`
  - Plasma browser modules copied from `../plasma/` under `dream/vendor/plasma/`
  - runtime asset subsets under `dream/assets/*`
  - selected non-HF model artifacts under `dream/assets/models/*`
- the hosted `grid/` legacy compatibility surface, including:
  - `grid/index.html`
  - the Grid WebGPU scene engine synced from `../256one/public/labs/grid/`
  - Plasma browser modules under `grid/vendor/plasma/`

These assets do not belong in the app's `public/` folder. The world site's
hosted extension surfaces are refreshed by explicit sync steps wired into
`npm run deploy:world`.

## Doppler world sync

The `d4da.com/doppler` surface uses a world-site wrapper page plus a synced copy
of the latest static Doppler assets from the sibling `../doppler` repo.

- wrapper page owned here: `sites/d4da-com/doppler/index.html`
- synced from `../doppler` on every `npm run deploy:world`:
  - `demo/` -> `sites/d4da-com/doppler/demo/`
  - `src/` -> `sites/d4da-com/doppler/src/`
  - `benchmarks/vendors/` -> `sites/d4da-com/doppler/benchmarks/vendors/`
  - `models/catalog.json` -> `sites/d4da-com/doppler/models/catalog.json`
  - `LICENSE` and `NOTICE`

The sync script excludes hidden files and the `demo/archive/` folder so
repo-local Firebase state and old demo snapshots do not leak into the world
deploy surface.

## Doe world sync

The `d4da.com/doe` surface is a direct copy of the current Fawn HTML demos from
`../doe/browser/chromium/resources/`. Both `/doe` and `/doe/` redirect to the
demo index at `/doe/fawn-start.html`.

- `fawn-start.html` -> `sites/d4da-com/doe/fawn-start.html`
- `fawn-heavy-particles.html`
- `fawn-magnetic-fluids.html`
- `fawn-prismatic-fluids.html`

These files are refreshed by the same pre-deploy world sync that updates the
hosted Doppler surface.

## Dream world sync

The `d4da.com/dream` surface is a static copy of Dream's browser runtime from
the sibling `../dream` repo.

- redirect wrapper owned here: `sites/d4da-com/dream/index.html`
- synced from `../dream` on every `npm run deploy:world`:
  - `app/` -> `sites/d4da-com/dream/app/`
  - `core/` -> `sites/d4da-com/dream/core/`
  - `adapters/` -> `sites/d4da-com/dream/adapters/`
  - `vendor/`, `protocol/`, `schemas/`, and `tools/index-builder/`
  - `assets/provider-config.v0.json` and provider configs under
    `assets/auth-providers/`
  - runtime asset subsets under `assets/`
  - selected Dream-native model artifacts under `assets/models/`

The sync script intentionally does not copy Dream's training corpus, benchmark
history, local worktrees, `node_modules`, or Doppler/HF embedding weights. The
embedding model remains download-on-demand through the HF artifact declared in
the Doppler catalog.

Plasma is vendored from the sibling `../plasma` repo under
`sites/d4da-com/dream/vendor/plasma/`, and the Dream browser import is rewritten
from `@deco/plasma` to `/dream/vendor/plasma/src/index.js`.
The hosted Dream copy also rewrites the embedding runtime URL to the HF
`Clocksmith/rdrr` artifact instead of `/doppler/models/local/`.

## Grid compatibility sync

The `d4da.com/grid` surface is a static compatibility copy of the Grid WebGPU
scene engine. The active D4DA systems route points users to
`https://simulatte.world` for the world-model product. The currently available
Grid browser artifact is owned by the sibling `../256one` repo at
`public/labs/grid/`.

- synced from `../256one/public/labs/grid/` on every `npm run deploy:world`
- vendored from `../plasma/` to `sites/d4da-com/grid/vendor/plasma/`
- `sites/d4da-com/grid/plasma/runtime.js` is rewritten so the browser Plasma
  module resolves under `/grid/vendor/plasma/`

Set `GRID_WORLD_SOURCE` or `GRID_PLASMA_SOURCE` to publish an alternate local
artifact without changing D4DA's route contract.

## Cerebras deck surface

The `d4da.com/c` surface is owned directly by this repo at
`sites/d4da-com/c/`. The HTML deck and companion diagram specs live there as
the canonical editable source.

## Canonical rule

- `d4da` repo is the only canonical owner of `d4da.com` and `data.d4da.com`.
- The legacy Simulatte redirect target is retained as historical config and is
  not part of the normal D4DA deploy path.
- The workspace root `deco/` must not contain a second Firebase Hosting config
  or duplicate world-site content for these surfaces.
