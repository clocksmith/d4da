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
- [ ] Add minimal lint/format guard to prevent regressions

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
- [ ] Implement DHT prefix/topic queries (see `src/network/decentralized-signaling.ts`)
- [x] Generate, persist, and surface transfer receipts for P2P fetches

### Settlement / staking (Base L2 only)

- [x] Reward split calculation (50/20/20/10) implemented in batcher
- [ ] Deploy settlement contract to Base Sepolia and update address in `src/settlement/contract.ts`
- [ ] Deploy to Base mainnet and configure treasury/data-fund multisig
- [x] Wire weekly batch scheduler and end-to-end settlement path (`src/settlement/init.ts`)
- [ ] Implement staking and validator slashing hooks

### Plugins + Portable Truth

- [x] Expose real DuckDB feeds to plugins (extended `querySeries()` with options)
- [x] Implement Portable Truth UI (`PortableTruthExporter.tsx`, `PortableTruthVerifier.tsx`)
- [ ] Add contributor license UX and redistributable gating

### Dashboard (`/dash/`)

- [x] Backfill dashboard panels with real DuckDB tables (storage stats, receipt counts wired)
- [ ] Add prune/export actions once stats are live

## Bench / Performance Exit Gates

- [x] OPFS throughput benchmark
- [x] ASOF JOIN latency benchmark
- [x] Canvas FPS benchmark
- [ ] Add persistence check to OPFS gate (reload + verify rows)
- [ ] Add CI automation for `/bench/` via Playwright

## Testing & CI

- [ ] Add unit tests for core modules (renderer, db, network, settlement)
- [ ] Enable Playwright E2E runs in CI
- [ ] Add benchmark regression detection to CI

## Documentation

- [ ] Keep this TODO aligned with README/ARCHITECTURE status
- [ ] Create SECURITY.md (vulnerability reporting)
- [ ] Create CONTRIBUTING.md (dev setup, PR checklist)
