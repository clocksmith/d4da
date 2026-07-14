---
name: d4da-development
description: Implement and validate D4DA archive, catalog, storage, query, visualization, P2P, hosted-world, and provenance behavior. Use for TypeScript changes under src, worker or DuckDB work, data-source plugins, world synchronization, privacy checks, benchmarks, or Firebase deployment preparation.
---

# D4DA Development

## Load The Contract

Read `AGENTS.md`, `README.md`, `VISION.md`, `ARCHITECTURE.md`, `EMOJI.md`, and
`TODO.md`. Identify the owning layer before editing: network, catalog, storage,
query, visualization, or application.

## Implement

1. Define the source identity, provenance record, stored representation, query
   behavior, and rendered result affected by the change.
2. Preserve content addressing, bi-temporal semantics, attestation, offline
   behavior, and API fallback visibility.
3. Keep plugins behind their declared interface and workers off the UI thread.
4. Regenerate world content through its sync script; do not hand-edit vendored
   Doppler, Dream, or GRID surfaces.
5. Run publication-hygiene checks for anything shipped through `sites/d4da-com`.

## Validate

- Type contracts and lint: `npm run check`
- Unit behavior: `npm test`
- Production build: `npm run build`
- Browser flows: `npm run test:e2e`
- Benchmarks: `npm run bench:ci`
- World dependency: `npm run check:world:doppler`
- Public surface: `npm run privacy:check:world`
- Final hygiene: `git diff --check`

Run deployment only when requested. Report app hosting and world hosting as
separate surfaces.
