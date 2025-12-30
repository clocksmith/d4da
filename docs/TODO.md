# D4DA TODO / Roadmap (December 2025)

Tracks remaining work from VISION.md. Code is complete; remaining items are deployment and product features.

**Numbering:** Sequential (1 → 2 → 3) means dependency. Letters (2a, 2b) mean parallel.

---

## 1. Deployment (Blocks Everything)

### 1a. Signaling Server
- [ ] Deploy signaling + TURN server to hosting provider (Fly.io, Railway, etc.)
- [ ] Configure real bootstrap nodes with deployed URLs

### 1b. Settlement Contract (Base L2)
- [ ] Deploy settlement contract to Base Sepolia (`contracts/README.md`)
- [ ] Update contract address in `src/settlement/contract.ts`
- [ ] Deploy to Base mainnet
- [ ] Configure treasury/data-fund multisig

---

## 1.5 Community Bootstrap (Blocks Product-Market Fit)

The code works, but a P2P network requires participants. Without these, it's just a local app.

### 1.5a. Seed Contributors
- [ ] Get 10+ contributors seeding real data feeds
- [ ] Populate catalog with diverse data (not just crypto)
- [ ] Establish contribution quality bar

### 1.5b. Validator Network
- [ ] Get 3+ validators staking and verifying data
- [ ] Test slashing conditions work in practice
- [ ] Prove validators actually catch bad data

### 1.5c. Economic Validation
- [ ] Run testnet settlement cycles end-to-end
- [ ] Prove 50/20/20/10 split works economically
- [ ] Show contributors actually get paid

---

## 1.6 Multi-Resolution Storage (IMPLEMENTED)

**Architecture:** See [ARCHITECTURE.md](ARCHITECTURE.md) § 3.4 Multi-Resolution Storage

Implementation complete. Data is now sharded by time period with pre-aggregated resolutions.

### 1.6a. Schema & Types
- [x] Add `ResolutionLevel` type (0=raw, 1=hourly, 2=daily, etc.) → `src/catalog/types.ts`
- [x] Add `ResolutionInfo` to `FeedMetadata` → `src/catalog/types.ts`
- [x] Add `shardManifest` CID field to catalog → `src/catalog/types.ts`

### 1.6b. Aggregation Engine
- [x] Implement `computePyramid()` for resolution rollups → `src/lib/timeseries.ts`
- [x] Deterministic aggregation with canonical hashing → `computeAggregateHash()`
- [x] OHLC + mean/sum/count aggregates per period → `AggregatedPoint` type

### 1.6c. Time-Based Sharding
- [x] Implement `shardByTime()` (replace byte-count chunking) → `src/lib/timeseries.ts`
- [x] Shard boundaries: raw=daily, hourly=weekly, daily=monthly, etc.
- [x] Generate shard manifests on publish → `createShardManifest()`

### 1.6d. DHT Integration
- [x] Structured DHT keys: `d4da:shard:{feed}:{resolution}:{period}` → `getShardDHTKey()`
- [x] Resolution discovery in catalog search → `src/network/resolution-discovery.ts`
- [x] Resolution negotiation protocol → `ResolutionMessage` types

### 1.6e. Automatic Rollup
- [x] Rollup config per feed (which levels to pre-compute) → `src/lib/rollup.ts`
- [x] Immediate rollup on ingest (configurable) → `RollupService.onIngest()`
- [x] Lazy computation on first request → `RollupService.getAtResolution()`

---

## 2. Product Features (After Deployment)

### 2a. Paid Data Feeds
- [ ] Enable pricing on contributor feeds (per-query or subscription)
- [ ] Wire payment flow through Base L2 contract
- [ ] Display earnings in ContributorPortal

### 2b. Plugin Marketplace
- [ ] Plugin listing/discovery UI
- [ ] Paid plugins with 70/30 revenue share (creator/platform)
- [ ] Plugin purchase flow via Base L2

### 2c. Enterprise API
- [ ] Rate-limited API endpoints for bulk access
- [ ] API key management
- [ ] Usage metering and billing

### 2d. Community Features
- [ ] Contributor leaderboards (data volume, quality scores)
- [ ] Data bounties (community requests specific feeds)
- [ ] Plugin showcase with reviews/ratings
- [ ] Automated validation pipelines (re-fetch and verify sources)

---

## 3. Scale (After 2a, 2b Operational)

### 3a. Decentralization
- [ ] Remove signaling server dependency (DHT-based signaling fully operational)
- [ ] Supernode incentives for high-uptime peers

### 3b. Platform Expansion
- [ ] Mobile web optimization
- [ ] Desktop app for heavy queries (DuckDB-rs native)
- [ ] Institutional partnerships / enterprise contracts

---

## Completed (Archive)

<details>
<summary>Phase 1 (Substrate)</summary>

- Layer 2 Catalog + attestation
- Layer 3 Storage (bi-temporal DuckDB + content-addressed ContentStore)
- Layer 4 Execution (ASOF JOIN, prepared statements)
- Layer 5 Transport (Arrow IPC, zero-copy worker bridge)
- Layer 6 Presentation (renderer + core UI + plugin host)
- Bench app at `/bench/`
</details>

<details>
<summary>Phase 2 Code (Network + Payments)</summary>

- P0: Build fixes, lint guard (`eslint.config.js`)
- P1: ContentStore announce wiring, DHT integration
- P2: Signaling server (`npm run signaling`), P2P fetch pipeline, DHT prefix queries
- Settlement: Reward split (50/20/20/10), batch scheduler, staking hooks (`src/settlement/staking.ts`)
- Plugins: Real DuckDB feeds, Portable Truth UI, contributor license UX
- Dashboard: Real stats, prune/export actions
</details>

<details>
<summary>Testing & CI</summary>

- Unit tests (`result.test.ts`, `dht.test.ts`, `receipts.test.ts`)
- GitHub Actions CI (`.github/workflows/ci.yml`)
- Benchmark regression detection (`npm run bench:ci`)
- OPFS persistence check
</details>

<details>
<summary>Documentation</summary>

- SECURITY.md
- RISKS.md
- contracts/README.md (deployment instructions)
</details>
