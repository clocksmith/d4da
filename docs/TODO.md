# D4DA TODO / Roadmap (December 2025)

This file tracks concrete remaining work to reach a real Phase 2 release.

Status markers:
- [x] complete
- [ ] not complete / in progress

## Phase 1 (Substrate) — Complete

- [x] Layer 2 Catalog + attestation
- [x] Layer 3 Storage (bi-temporal DuckDB + content-addressed ContentStore)
- [x] Layer 4 Execution (ASOF JOIN, prepared statements)
- [x] Layer 5 Transport (Arrow IPC, zero-copy worker bridge)
- [x] Layer 6 Presentation (renderer + core UI + plugin host; plugins still mock data)
- [x] Bench app wired at `/bench/`

## Phase 2 (Network + Payments) — In Progress

### P0 Build / Type Safety (blocks shipping)

- [x] Remove `.ts` extensions from `src/network/*` imports
- [x] Remove broken static-data generator script
- [x] Fix remaining TypeScript errors (network/ArrayBuffer paths); verify `npm run type-check` passes clean
- [x] Add minimal lint/format guard to prevent regressions (`eslint.config.js`, `npm run lint`)

### P1 ContentStore announce wiring

- [x] `registerContentAnnouncer()` wired in network bootstrap
- [x] Hashes announced to DHT with license gating
- [x] Validate announce/propagation across real peers (not just local)
- [x] Remove any remaining duplicate hash tracking in `db_internal.ts` (uses PK constraint)

### P2 P2P fetch pipeline

- [x] Signaling server implemented (`npm run signaling`)
- [x] `fetchData()` implements P2P-first hierarchy with license gate
- [ ] Deploy signaling + TURN and configure real bootstrap nodes
- [x] Validate fetch order: local cache → DHT providers → P2P transfer → API fallback
- [x] Implement DHT prefix/topic queries (`queryByPrefix()` in dht.ts, wired to decentralized-signaling.ts)
- [x] Generate, persist, and surface transfer receipts for P2P fetches

### Settlement / staking (Base L2 only)

- [x] Reward split calculation (50/20/20/10) implemented in batcher
- [ ] Deploy settlement contract to Base Sepolia and update address in `src/settlement/contract.ts`
- [ ] Deploy to Base mainnet and configure treasury/data-fund multisig
- [x] Wire weekly batch scheduler and end-to-end settlement path (`src/settlement/init.ts`)
- [x] Implement staking and validator slashing hooks (`src/settlement/staking.ts`)

### Plugins + Portable Truth

- [x] Expose real DuckDB feeds to plugins (extended `querySeries()` with options)
- [x] Implement Portable Truth UI (`PortableTruthExporter.tsx`, `PortableTruthVerifier.tsx`)
- [x] Add contributor license UX and redistributable gating (`ContributorLicenseAgreement.tsx`)

### Dashboard (`/dash/`)

- [x] Backfill dashboard panels with real DuckDB tables (storage stats, receipt counts wired)
- [x] Add prune/export actions (`StorageManager.tsx` with export/prune/clear controls)

## Bench / Performance Exit Gates

- [x] OPFS throughput benchmark
- [x] ASOF JOIN latency benchmark
- [x] Canvas FPS benchmark
- [x] Add persistence check to OPFS gate (`src/bench/opfs-persistence.ts`, reload + verify rows)
- [x] Add CI automation for `/bench/` via Playwright (`scripts/run-benchmarks.mjs`, `npm run bench:ci`)

## Testing & CI

- [x] Add unit tests for core modules (`result.test.ts`, `dht.test.ts`, `receipts.test.ts`)
- [x] Enable Playwright E2E runs in CI (`.github/workflows/ci.yml`)
- [x] Add benchmark regression detection to CI (`src/bench/baseline.ts`, `npm run bench:ci`)

## Documentation

- [x] Keep this TODO aligned with README/ARCHITECTURE status
- [x] Create SECURITY.md (`docs/SECURITY.md` - vulnerability reporting, security model)
