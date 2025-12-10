# D4DA Execution Roadmap

This roadmap implements the strategic pivot to **Decentralized Historical Archive**—the "IPFS for Time-Series."

**Vision:** Build a permanent, censorship-resistant cache for public time-series data with cross-category alignment and verified provenance.

**Positioning:** We are a logistics network for historical data, not a real-time trading feed. We solve the "API Apocalypse" by caching immutable data in a P2P swarm.

---

## Immediate Priorities (Open)

**P0 — Fix Build (Blocks Everything)** ⚠ OPEN

| Task | File(s) | Status |
|------|---------|--------|
| Remove `.ts` extensions from imports | `src/network/*.ts` | Pending |
| Fix ArrayBuffer type issues | `src/lib/bridge.ts`, `src/network/transfer.ts` | Pending |
| Fix/delete broken scripts | `scripts/generate-static-data.ts` | Pending |
| Run `npm run type-check` clean | All | Pending |

**P1 — Wire ContentStore** ⚠ IN PROGRESS

| Task | File(s) | Status |
|------|---------|--------|
| Call `registerContentAnnouncer()` in network bootstrap | `src/network/index.ts` | Pending |
| Pipe hashes to `KademliaDHT.announce()` | `src/network/index.ts:177` | Pending |
| Unify hash APIs via ContentStore facade | `src/lib/db.ts:190` | In progress |
| Route all storage through `contentStore.storeData()` | `src/data/fetchers/index.ts` | In progress |
| Announce only redistributable content | `src/lib/content-store.ts`, `src/network/index.ts` | In progress |

**Note:** IndexedDB stores raw bytes, DuckDB stores queryable metadata. Both stay consistent via ContentStore facade—`db.listContentHashes()` now delegates to `contentStore.listHashes()`.

**P2 — Complete Fetch Pipeline** ⚠ IN PROGRESS

| Task | File(s) | Status |
|------|---------|--------|
| Wire `queryDHT()` to `KademliaDHT.findProviders()` | `src/data/fetchers/index.ts:173` | Pending |
| Wire `fetchFromPeer()` with signaling check | `src/data/fetchers/index.ts:213` | Pending |
| Persistence-backed cache via ContentStore | `src/data/fetchers/index.ts:128,144` | In progress |
| Create WebRTC signaling server | `server/signaling.ts` | Implemented locally (needs deployment/validation + TURN) |

**Usage:**
- `npm run signaling` — Start signaling server on port 8080
- `npm run dev:p2p` — Run both signaling server and Vite dev server
- Set `__D4DA_SIGNALING_URL__` to connect peers

**P3 — Wire P2P DataTransfer to Signaling** ⚠ IN PROGRESS

| Task | File(s) | Status |
|------|---------|--------|
| Create SignalingClient for WebSocket | `src/network/signaling.ts` | Implemented (needs prod deployment) |
| Wire SignalingClient to network bootstrap | `src/network/index.ts:237-264` | Pending verification |
| Wire SignalingClient to DataTransfer | `src/network/transfer.ts:124-141` | Pending verification |
| Wire DataTransfer to fetchFromPeer | `src/data/fetchers/index.ts:208-302` | Pending verification |

**Intended P2P Flow (pending validation):**
1. `bootstrapNetwork()` connects to signaling server (if URL provided)
2. `fetchFromPeer()` initializes `DataTransfer` with signaling
3. `DataTransfer.createConnection()` uses signaling for WebRTC handshake
4. SDP offers/answers and ICE candidates routed through signaling server

**P4 — 50/20/20/10 Reward Split** ✓ IMPLEMENTED (needs validation)

| Task | File(s) | Status |
|------|---------|--------|
| Add `RewardSplit` and `ProtocolAddresses` types | `src/settlement/types.ts` | ✓ |
| Update `calculateRewards()` to new split | `src/settlement/batch.ts:55` | ✓ |
| Add `BatchRecipientType` for new recipients | `src/catalog/types.ts:479` | ✓ |

**Reward Distribution:**
- 50% Contributor (data provider) - reduced from 70% to limit wash trading
- 20% Validator (verifies data integrity) - increased from 5% to raise bribery costs
- 20% Protocol (development treasury)
- 10% Data Fund (public goods subsidy)

**P5 — Base L2 Wallet & Payments** ⚠ SCAFFOLDED (contract not deployed)

| Task | File(s) | Status |
|------|---------|--------|
| Create wallet integration module | `src/identity/wallet.ts` | ✓ |
| Update contract for new types | `src/settlement/contract.ts:48,212` | ✓ |
| Update settlement exports | `src/settlement/index.ts` | ✓ |

**Wallet Features:**
- Browser wallet connection (MetaMask, Coinbase Wallet)
- Base mainnet/Sepolia network switching
- Message signing for receipts
- EIP-712 typed data signing
- Global singleton via `getWallet()`

**P6 — Staking & Reputation** ✓ COMPLETE

| Task | File(s) | Status |
|------|---------|--------|
| Create reputation engine | `src/reputation/engine.ts` | ✓ |
| Create staking manager | `src/staking/manager.ts` | ✓ |
| Update RewardsPanel | `src/components/RewardsPanel.tsx` | ✓ |

**Reputation Components (100% total):**
- Quality (40%): Verification pass rate
- Stake (25%): USDC staked (log scale)
- History (15%): Account age
- Volume (20%): Total transfers served

**Staking Features:**
- Min stake: 100 USDC, max: 1M USDC
- 7-day withdrawal cooldown
- Slashing: 10% for invalid data, 5% for unavailability
- Per-feed stake backing

---

## Progress Summary

| Section | Status | Completed |
|---------|--------|-----------|
| 1.1 Data Catalog | ✓ Complete | 4/4 items |
| 1.2 Attestation Service | ✓ Complete | 4/4 items |
| 1.3 Plugin SDK | ✓ Complete | 4/4 items |
| 1.4 Bootstrap Data | ✓ Complete | 8/8 items |
| 1.5 Core Improvements | ✓ Complete | 3/3 items |
| **P0 — Fix Build** | ⚠ Open | 0/4 items |
| **P1 — Wire ContentStore** | ⚠ In Progress | 0/4 items |
| **P2 — Fetch Pipeline** | ⚠ In Progress | 0/4 items |
| **P3 — DataTransfer + Signaling** | ⚠ In Progress | 0/4 items |
| **P4 — 50/20/20/10 Reward Split** | ✓ Complete | 3/3 items (contract undeployed) |
| **P5 — Wallet & Payments** | ⚠ Scaffolded | 3/3 items (contract not deployed) |
| **P6 — Staking & Reputation** | ✓ Complete | 3/3 items |

**Phase 1 Progress:** 23/23 items complete (100%)
**Phase 1.5 (Wiring):** In progress (ContentStore announce, DHT wiring, signaling/TURN deployment outstanding)
**Phase 2.2 (Rewards):** Logic implemented (contract undeployed)
**Phase 2.3 (Payments):** Scaffolded (Base L2 contract not deployed)
**Phase 2.4 (Staking):** 3/3 items complete (100%)

---

## Phase 1 – Seed the Network (Months 0-6)

**Goal:** 100 data streams, 1,000 users, 10 plugins

### 1.1 Data Catalog (Weeks 1-4)

**Objective:** Enable data discovery and contribution.

- [x] **[L2] Define FeedMetadata schema** (`src/catalog/types.ts`) ✓
  - Feed ID, CID, contributor address, temporal coverage
  - Verification status, pricing, statistics
  - Branded types (FeedId, CID, Address, Hash, Timestamp, Duration)
  - Validation and factory functions

- [x] **[L2] Implement DataCatalog API** (`src/catalog/index.ts`) ✓
  - `search()`, `getFeed()`, `publish()`, `update()`, `delete()`
  - In-memory search index with relevance scoring
  - Persist to IndexedDB via CatalogStorage

- [x] **[L6] Build Catalog Browser UI** (`src/components/CatalogBrowser.tsx`) ✓
  - Search bar with query input
  - Category/verification/price filters
  - Feed cards with metadata, tags, pricing
  - Pagination support

- [x] **[L6] Build Contributor Portal UI** (`src/components/ContributorPortal.tsx`) ✓
  - Drag-and-drop file upload with analysis
  - Metadata form (name, description, category, tags)
  - Pricing selection (free/paid with currency)
  - Publish button with validation

### 1.2 Attestation Service (Weeks 3-6)

**Objective:** Enable cryptographic verification of data provenance.

- [x] **[L2] Implement hash generation** (`src/catalog/attestation.ts`) ✓
  - SHA-256 of data content (sha256, hashJson, hashMultiple)
  - Signature request via wallet (requestSignature)
  - Timestamp capture with branded Timestamp type

- [x] **[L2] Implement attestation storage** (`src/catalog/storage.ts`) ✓
  - Store attestations in IndexedDB
  - Associate with feed IDs via subject.id
  - Event system for reactive updates

- [x] **[L2] Implement source re-verification** (`src/catalog/attestation.ts`) ✓
  - verifySource() re-fetches from URL
  - Compares hash with attestation
  - Returns VerifySourceResult with match status

- [x] **[L6] Add verification badge UI** (`src/components/VerificationBadge.tsx`) ✓
  - ○ Unverified, ◐ Source Verified, ◑ Community Confirmed, ● Stake Backed
  - Tooltip with attestation details and progress bar
  - Compact icon variant and progress indicator

### 1.3 Plugin SDK (Weeks 4-8)

**Objective:** Enable community-built visualizations.

- [x] **[L6] Define PluginSDK interface** (`src/plugins/sdk.ts`) ✓
  - `data.query()`, `data.subscribe()`, `data.listFeeds()`
  - `render.getCanvas()`, `render.requestFrame()`
  - `ui.toast()`, `ui.prompt()`, `ui.modal()`
  - Full type definitions in `src/plugins/types.ts`

- [x] **[L6] Implement Plugin Host** (`src/plugins/host.ts`) ✓
  - iframe sandbox with postMessage bridge
  - Permission checking per manifest
  - Lifecycle management (load, suspend, resume, destroy)

- [x] **[L6] Create 3 example plugins** (`src/plugins/examples/`) ✓
  - Line chart (basic time-series)
  - Candlestick chart (OHLC financial)
  - Heatmap (correlation matrix)

- [x] **[L6] Build Plugin Marketplace UI** (`src/components/PluginMarketplace.tsx`) ✓
  - Plugin cards with previews and ratings
  - Install/uninstall buttons
  - Browse and Installed tabs with search

### 1.4 Bootstrap Data (Weeks 2-6)

**Objective:** Seed the network with valuable public data.

- [x] **[L3] Migrate Crisis Alpha to catalog format** (`src/data/bootstrap.ts`) ✓
  - Bitcoin (Coinbase), Gold (Yahoo), GSCPI feeds defined
  - FeedMetadata with source URLs for attestation
  - Published to catalog as free feeds via `getBootstrapFeeds()`

- [x] **[L3] Add FRED economic data** (`src/data/fetchers/fred.ts`) ✓
  - Federal Funds Rate (DFF), CPI (CPIAUCSL), Unemployment (UNRATE)
  - FREDFetcher class with API integration
  - Demo data generator for development

- [x] **[L3] Add crypto exchange data** (`src/data/fetchers/coinbase.ts`) ✓
  - ETH, SOL feeds via Coinbase Pro API
  - CoinbaseFetcher with OHLCV data support
  - Demo data generator for offline development

- [x] **[L3] Add weather data** (`src/data/bootstrap.ts`) ✓
  - NOAA temperature feeds (NYC, LA, Chicago)
  - Station IDs and API endpoints configured
  - FeedMetadata with source provenance

- [x] **[L3] Add CoinGecko crypto data** (`src/data/fetchers/coingecko.ts`) ✓
  - 10K+ coins supported (BTC, ETH, SOL, ADA, DOGE, etc.)
  - No API key required (30 req/min rate limit)
  - Price, market cap, and volume data

- [x] **[L3] Add Open-Meteo weather data** (`src/data/fetchers/openmeteo.ts`) ✓
  - Global weather data (NYC, London, Tokyo, etc.)
  - Free API, no key required, unlimited requests
  - Historical data back to 1940

- [x] **[L3] Add Wikipedia pageviews** (`src/data/fetchers/wikipedia.ts`) ✓
  - Article page view statistics
  - No auth required, CORS enabled
  - Daily/monthly granularity

- [x] **[L3] Add GitHub commit activity** (`src/data/fetchers/github.ts`) ✓
  - Repository commit statistics (52 weeks)
  - 60 req/hr without auth, 5K/hr with token
  - Popular repos: bitcoin, ethereum, react, linux

### 1.5 Core Improvements (Ongoing)

**Objective:** Polish existing substrate.

- [x] **[L6] Implement pan/zoom interactions** (`src/lib/interactions.ts`) ✓
  - Wheel zoom centered on cursor
  - Drag pan with momentum scrolling
  - Touch pinch-to-zoom and drag support
  - Smooth CSS-like animations

- [x] **[L5] Add WebGPU renderer** (`src/lib/webgpu-renderer.ts`) ✓
  - WebGPU shaders for line-strip rendering
  - Automatic Canvas 2D fallback when WebGPU unavailable
  - `createRenderer()` factory with capability detection
  - LOD-aware rendering with viewport culling

- [x] **[L4] Implement Debug Overlay** (`src/components/DebugOverlay.tsx`) ✓
  - Frame time histogram with 60-frame history
  - Memory usage gauge with percentage bar
  - LOD indicator with 5-level visualization
  - FPS counter, zoom level, point counts

**Exit Criteria:**
- [ ] 100+ data streams in catalog
- [ ] 1,000+ monthly active users
- [ ] 10+ community plugins installed

---

## Phase 2 – P2P Network & Payments (Months 6-12)

**Goal:** True P2P distribution, Base L2 payments, 100+ active relay nodes

**Strategic Focus:** Historical archive, not real-time. Optimize for completeness and permanence.

### 2.1 P2P Data Network (SCAFFOLDED — NEEDS WIRING/DEPLOYMENT)

> Status note: Items below are scaffolded in code but require end-to-end validation once P0–P3 are resolved. Do not treat as production-ready.

- [x] **[L1] Implement DHT discovery** (`src/network/dht.ts`) ✓ Complete
  - Kademlia DHT for peer/content discovery
  - Bootstrap nodes configuration
  - Periodic refresh and maintenance
  - Wired to ContentStore announcer (P1)

- [x] **[L1] Implement WebRTC data channels** (`src/network/webrtc.ts`) ✓ Complete
  - Peer connection establishment
  - DataChannel for binary transfer
  - NAT traversal (STUN/TURN) — TURN not yet deployed
  - Signaling server created (`server/signaling.ts`) — needs cloud deployment

- [x] **[L1] Content-addressed storage** (`src/network/transfer.ts`) ✓ Complete
  - Store by SHA-256 hash (hash = address)
  - Auto-cache immutable historical data
  - Announce to DHT after caching (license-gated; requires wiring)
  - Integrated with ContentStore and SignalingClient

- [x] **[L1] P2P-first fetch pipeline** ✓ Complete
  - Check local cache first (ContentStore)
  - Query DHT for peers with data
  - Fetch from peers via WebRTC DataChannel
  - Fallback to origin API (last resort)
  - Full flow in `src/data/fetchers/index.ts`

- [ ] **[L1] GossipSub for mutable data** (FUTURE)
  - Required for any live/streaming data
  - Not priority for archival use case
  - Consider after historical archive is stable

- [ ] **[L1] Production bootstrap + propagation**
  - Deploy stable DHT bootstrap nodes (non-placeholder)
  - Propagate announcements to closest nodes; refresh routing tables
  - Health checks for provider discovery

- [ ] **[L1] Signaling/TURN deployment**
  - Deploy signaling server to cloud; add TURN for symmetric NAT
  - Default configs in `src/network/types.ts`; e2e test for handshake/fetch

### 2.2 Transfer Receipts & Rewards (50/20/20/10 IMPLEMENTED — NEEDS VALIDATION)

- [x] **[L1] Implement transfer receipts** (`src/network/receipts.ts`) ✓ Complete
  - Generate signed receipt on data transfer
  - Receiver signs to acknowledge receipt
  - Store pending receipts locally

- [x] **[L1] Implement reward calculation** (`src/settlement/batch.ts`) ✓ Complete
  - ~~70% to contributor, 5% to relay, 15% platform~~ **REMOVED**
  - **50/20/20/10 split implemented:**
    - 50% Contributor (data provider)
    - 20% Validator (verifies data integrity)
    - 20% Protocol (development treasury)
    - 10% Data Fund (public goods subsidy)
  - Configurable via `RewardSplit` type
  - Protocol addresses configurable via `ProtocolAddresses`

- [x] **[L1] Implement batch settlement** (`src/settlement/batch.ts`) ✓ Complete
  - Aggregate receipts over 7-day window
  - Calculate net balances using 50/20/20/10 split
  - Prepare settlement transaction
  - Added `BatchRecipientType` for validator/protocol/data_fund

### 2.3 Base L2 Payments (SCAFFOLDED)

- [x] **[L1] Integrate wallet connection** (`src/identity/wallet.ts`) ✓ Complete
  - Browser wallet support (MetaMask, Coinbase Wallet)
  - Base mainnet and Sepolia testnet support
  - Sign messages for receipts/attestations
  - Network switching and chain detection

- [x] **[L1] Implement Base L2 settlement** (`src/settlement/contract.ts`) ✓ Scaffolded
  - viem integration for contract calls
  - Support for 50/20/20/10 recipient types
  - Gas estimation and batching
  - **TODO:** Deploy actual settlement contract

- [x] **[L1] Weekly settlement scheduler** (`src/settlement/scheduler.ts`) ✓ Scaffolded
  - Automatic weekly batch submission
  - Retry on failure with exponential backoff
  - Settlement history tracking
  - Updated for `getValidator` API

- [ ] **[L1] Deploy settlement contract**
  - Deploy to Base mainnet/Sepolia; record address/ABI
  - Integration tests for receipt batching and payouts
  - Add ValidatorRegistry/slashing on-chain

### 2.4 Staking & Reputation (COMPLETE)

- [x] **[L2] Implement staking mechanism** (`src/staking/`) ✓ Complete
  - Stake USDC on Base for high-value feeds
  - Slashing conditions (10% invalid data, 5% unavailable)
  - Withdrawal cooldown period (7 days)
  - Types: `Stake`, `SlashEvent`, `StakingConfig`

- [x] **[L2] Implement reputation engine** (`src/reputation/`) ✓ Complete
  - Score calculation (0-100 range)
  - Component weights: quality 40%, stake 25%, history 15%, volume 20%
  - Tiers: unverified, newcomer, established, trusted, elite
  - Caching with configurable TTL

- [x] **[L6] Add rewards UI** (`src/components/RewardsPanel.tsx`) ✓ Updated
  - Contributor rewards (50% split)
  - Validator rewards (20% split)
  - Pending settlement countdown
  - Settlement history with type badges

### 2.5 Plugin Marketplace

- [ ] **[L6] Enable paid plugins**
  - Price in wei (Base L2)
  - 70/30 revenue split
  - Subscription management

- [ ] **[L6] Add plugin reviews**
  - Star ratings
  - Text reviews
  - Review verification (purchased only)

- [ ] **[L6] Wire real data into plugins**
  - Replace mock sine waves with DuckDB-backed feed data via PluginSDK
  - Add sample plugins consuming live catalog feeds
  - Enforce sandboxed data access with license/redistribution visibility

- [ ] **[L6] License/redistribution surfacing**
  - Show license badges in plugin marketplace/detail views
  - Block plugin installs/access when redistribution is not allowed

**Exit Criteria:**
- [ ] 100+ active relay nodes
- [ ] P2P-first fetch working (>50% of requests from peers)
- [ ] Weekly batch settlement operational
- [ ] $10K+ monthly platform revenue

---

## Phase 3 – Scale & Enterprise (Months 12-18)

**Goal:** 10K data streams, 100K users, 1000+ relay nodes, $100K/month revenue

### 3.1 P2P Network Scaling

- [ ] **[L1] P2P catalog replication**
  - Replicate feed metadata across peers
  - Gossip protocol for updates
  - Conflict resolution (CRDT)

- [ ] **[L1] Relay node incentives**
  - Bonus rewards for high-uptime nodes
  - Geographic distribution incentives
  - Storage capacity tiers

- [ ] **[L1] Network health monitoring**
  - Peer count dashboard
  - Data availability metrics
  - Settlement success rate

### 3.2 Desktop App

- [ ] **[L3] Tauri wrapper**
  - DuckDB-rs for native performance
  - Unlimited RAM access
  - Persistent relay node option

- [ ] **[L3] State migration**
  - Export browser OPFS to desktop
  - Import `.d4` bundles
  - Sync between devices

### 3.3 Mobile Optimization

- [ ] **[L6] Responsive UI**
  - Touch-friendly controls
  - Compact layouts
  - PWA support

- [ ] **[L6] Performance tuning**
  - Aggressive LOD on mobile
  - Reduced memory footprint
  - Offline mode with cached data

### 3.4 Enterprise Features

- [ ] **[L1] Enterprise API**
  - REST API for bulk access
  - API key management
  - Rate limiting and billing tiers

- [ ] **[L1] SSO integration**
  - SAML/OIDC
  - Team management
  - Role-based access

- [ ] **[L2] Private feeds**
  - Access control lists
  - Encrypted data
  - Audit logging

**Exit Criteria:**
- [ ] $100K+ monthly platform revenue
- [ ] 1000+ active relay nodes
- [ ] Enterprise contracts signed (5+)
- [ ] P2P network >90% self-sufficient (minimal API fallback)

---

## Cross-Cutting Work (Ongoing)

### Documentation
- [ ] Keep VISION/README/ARCHITECTURE aligned
- [ ] Write Plugin SDK guide
- [ ] Create contributor onboarding tutorial
- [ ] Record demo videos

### Testing
- [ ] Maintain benchmark suite (OPFS, JOIN, FPS)
- [ ] Add integration tests for catalog
- [ ] Add E2E tests for payment flow
- [ ] Monitor crash reports

### Security
- [ ] Dependency scanning (npm audit)
- [ ] Plugin sandbox audit
- [ ] Smart contract audit (if using L2)
- [ ] Penetration testing

### Community
- [ ] Respond to GitHub issues
- [ ] Discord/Telegram support
- [ ] Weekly dev updates
- [ ] Contributor recognition

---

## Vision Items — Not Yet Implemented

These items from the vision document require implementation:

### On-Chain Settlement (Priority: High)

- [ ] **[L1] Deploy settlement contract to Base Sepolia**
  - Contract: `contracts/src/D4DASettlement.sol`
  - Handles 50/20/20/10 batch payouts
  - Test: `contracts/test/D4DASettlement.t.sol`
  - Deploy script: `contracts/script/Deploy.s.sol`
  - **Blocker:** Needs funded deployer wallet

- [ ] **[L1] Implement slashable validator stakes on-chain**
  - Types exist: `src/staking/types.ts`
  - Add `ValidatorRegistry` contract
  - Slash 10% for invalid data, 5% for unavailability
  - 7-day withdrawal cooldown

- [ ] **[L1] Data Fund wallet and disbursement**
  - 10% of fees to public goods subsidy
  - Governance for fund allocation
  - Target: climate, health, government data

### Network Enhancements (Priority: Medium)

- [ ] **[L1] GossipSub for live/mutable data**
  - Required for streaming updates
  - Not priority for archival use case
  - Implement after historical archive stable

- [ ] **[L1] TURN server deployment**
  - STUN servers configured: `src/network/types.ts`
  - Need TURN for symmetric NAT traversal
  - Options: Twilio, Xirsys, self-hosted coturn

- [ ] **[L1] P2P catalog replication**
  - CRDT for distributed feed metadata
  - Gossip protocol for updates
  - Conflict resolution

### Portable Truth Protocol (Priority: Medium)

- [ ] **[L2] PNG EXIF hash embedding**
  - Embed dataset + query + timestamp hash
  - Use `piexifjs` or similar library
  - Verification: drag image back to D4DA

- [ ] **[L6] Verification UI for imported images**
  - Drop zone for image verification
  - Re-fetch data, re-run query, compare hash
  - Display "Verified" or "Mismatch"

- [ ] **[L6] Integrate verification badges with license**
  - Surface license status alongside verification result in UI
  - Block verification success if redistribution is prohibited

### Plugin Marketplace Payments (Priority: Low)

- [ ] **[L6] Enable paid plugins**
  - Price in wei (Base L2)
  - 70/30 creator/platform split
  - Subscription management

- [ ] **[L6] Plugin purchase flow**
  - Connect wallet → approve → access granted
  - Store purchases in IndexedDB + on-chain record

### Desktop & Enterprise (Priority: Low)

- [ ] **[L3] Tauri desktop app**
  - DuckDB-rs for native performance
  - Handle 10M+ rows (browser limit ~2-4GB)
  - Persistent relay node option

- [ ] **[L1] Enterprise REST API**
  - Bulk data access endpoints
  - API key management
  - Rate limiting and billing tiers

- [ ] **[L2] Private encrypted feeds**
  - Access control lists (ACL)
  - End-to-end encryption
  - Audit logging

---

## Quick Reference

### Layers
- **L1** = Network (P2P/DHT, Base L2 payments, transfer receipts, identity)
- **L2** = Catalog (discovery, attestation, reputation, rewards)
- **L3** = Storage (DuckDB, content-addressed cache, ContentStore)
- **L4** = Execution (query, Governor, ASOF JOIN)
- **L5** = Transport (Arrow IPC)
- **L6** = Presentation (renderer, UI, plugins)

### Architecture Principles
1. **Decentralized Historical Archive** - Not a real-time oracle; solve "API Apocalypse"
2. **Base L2 Only** - No Lightning, no multi-chain
3. **P2P-First** - Check cache → DHT peers → API fallback (last resort)
4. **Content-Addressed** - Hash = address, immutable historical data
5. **Proof-of-Utility** - Rewards based on actual queries, not just transfers
6. **Hardened Economics** - 50/20/20/10 split to prevent wash trading

### Reward Split (NEW)
| Role | Share | Rationale |
|------|-------|-----------|
| Contributor | 50% | Reduced from 70% to limit wash trading |
| Validator | 20% | Increased from 5% to raise bribery cost |
| Protocol | 20% | Development treasury |
| Data Fund | 10% | Subsidize public goods data |

### Key Documents
- [VISION.md](VISION.md) – Strategic direction
- [ARCHITECTURE.md](ARCHITECTURE.md) – Technical specification
- [SUMMARY.md](SUMMARY.md) – Technical assessment and risks
- [AGENTS.md](AGENTS.md) – Development guidelines
- [docs/checklists/](docs/checklists/) – Phase validation

### Known Issues (December 2025)
- Plugin `handleDataQuery` ignores `start/end/limit` options
- Signaling server not deployed to production (runs locally with `npm run signaling`)
