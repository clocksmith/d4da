# D4DA TODO / Roadmap (December 2025)

**Status:** Code complete. P2P network functional using public infrastructure. No code blockers remain.

---

## What Works Today

The P2P network is operational using free public infrastructure:
- **Signaling:** WebTorrent trackers (`wss://tracker.openwebtorrent.com`, `wss://tracker.webtorrent.dev`)
- **NAT traversal:** Public STUN servers (Google, Cloudflare, Twilio)
- **DHT:** Self-organizing, no bootstrap nodes required

You can open two browser tabs and they will discover each other.

**Swarm Testing:** Multi-peer testing infrastructure available for validating P2P behavior before production:
```bash
npm run test:swarm          # Run all swarm tests (20+ peers, ~2 min)
npm run test:swarm:stress   # Stress tests with large datasets (5 min timeout)
npm run test:swarm:report   # Generate HTML test report
```

See `tests/e2e/swarm/` for peer profiles (power/casual/flaky/leech), data generators, and orchestration.

---

## 1. Actual Blockers

### 1a. Settlement Contract (Blocks Payments)

The reward system requires a deployed contract. Without it, contributors can't get paid.

- [ ] Deploy settlement contract to Base Sepolia (`contracts/README.md`)
- [ ] Update contract address in `src/settlement/contract.ts`
- [ ] Test end-to-end settlement cycle
- [ ] Deploy to Base mainnet
- [ ] Configure treasury/data-fund multisig

### 1b. Community (Blocks Network Effect)

A P2P network with 1 user is just a local app.

- [ ] Get 10+ contributors seeding real data feeds
- [ ] Populate catalog with diverse data (not just crypto)
- [ ] Get 3+ validators staking and verifying
- [ ] Run testnet settlement cycles to prove economics

---

## 2. Nice to Have (Deferred)

### 2a. Private Signaling Server

Public WebTorrent trackers work fine. Own server adds:
- Independence from third-party infrastructure
- Custom rate limiting / auth
- Branding (wss://signal.d4da.io)

Not a blocker. Defer until there's a reason.

- [ ] Deploy `server/signaling.ts` to Fly.io/Railway
- [ ] Add TURN server for symmetric NAT fallback
- [ ] Configure as primary, public trackers as fallback

---

## 3. Product Features (After Contract Deployed)

### 3a. Paid Data Feeds
- [ ] Enable pricing on contributor feeds (per-query or subscription)
- [ ] Wire payment flow through Base L2 contract
- [ ] Display earnings in ContributorPortal

### 3b. Plugin Marketplace
- [ ] Plugin listing/discovery UI
- [ ] Paid plugins with 70/30 revenue share (creator/platform)
- [ ] Plugin purchase flow via Base L2

### 3c. Enterprise API
- [ ] Rate-limited API endpoints for bulk access
- [ ] API key management
- [ ] Usage metering and billing

### 3d. Community Features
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
- Multi-peer swarm testing (`tests/e2e/swarm/`)
  - Peer behavior profiles (power, casual, flaky, validator, leech)
  - Synthetic data generators (various sizes/resolutions/patterns)
  - Swarm orchestrator with tracing and metrics
  - Churn resilience and stress tests
</details>

<details>
<summary>Documentation</summary>

- SECURITY.md
- RISKS.md
- contracts/README.md (deployment instructions)
</details>
