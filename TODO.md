# D4DA Execution Roadmap

This roadmap implements the strategic pivot from "Curiosity Engine" to **P2P Verified Time-Series Data Network**.

**Vision:** Build the world's largest, community-verified time-series data commons where contributors earn, consumers get free tools, and the community builds plugins.

---

## Progress Summary

| Section | Status | Completed |
|---------|--------|-----------|
| 1.1 Data Catalog | ✓ Complete | 4/4 items |
| 1.2 Attestation Service | ✓ Complete | 4/4 items |
| 1.3 Plugin SDK | ✓ Complete | 4/4 items |
| 1.4 Bootstrap Data | ✓ Complete | 8/8 items |
| 1.5 Core Improvements | ✓ Complete | 3/3 items |

**Phase 1 Progress:** 23/23 items complete (100%)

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

## Phase 2 – Open & Monetize (Months 6-12)

**Goal:** 1,000 data streams, 10K users, 50 plugins, $10K/month revenue

### 2.1 Payment Rails

- [ ] **[L1] Integrate WalletConnect** (`src/network/identity.ts`)
  - Connect/disconnect flow
  - Address display in header
  - Sign message for attestations

- [ ] **[L1] Implement Lightning payments** (`src/network/payments.ts`)
  - WebLN integration for browser
  - Invoice generation
  - Payment confirmation

- [ ] **[L1] Alternative: Base L2 payments**
  - wagmi/viem integration
  - USDC transfers
  - Gas estimation

- [ ] **[L2] Implement revenue split**
  - 85% to contributor address
  - 15% to platform address
  - Transaction history

### 2.2 Staking & Reputation

- [ ] **[L2] Implement staking mechanism**
  - Stake tokens on feed publication
  - Slash conditions (failed verification, disputes)
  - Unstake after cool-down

- [ ] **[L2] Implement reputation engine** (`src/catalog/reputation.ts`)
  - Score calculation (0-100)
  - Factor weights (verification rate, downloads, age)
  - Leaderboard

- [ ] **[L6] Add reputation UI**
  - Contributor profile page
  - Score breakdown
  - Badge display

### 2.3 Plugin Marketplace

- [ ] **[L6] Enable paid plugins**
  - Price setting by creator
  - 70/30 revenue split
  - Subscription management

- [ ] **[L6] Add plugin reviews**
  - Star ratings
  - Text reviews
  - Review verification (purchased only)

### 2.4 Enterprise API

- [ ] **[L1] Build REST API**
  - Catalog search endpoint
  - Data download endpoint
  - Rate limiting

- [ ] **[L1] API key management**
  - Key generation
  - Usage tracking
  - Billing tiers

**Exit Criteria:**
- [ ] $10K+ monthly platform revenue
- [ ] 5% contributor-to-consumer ratio
- [ ] 80%+ verification rate on paid feeds

---

## Phase 3 – Scale (Months 12-18)

**Goal:** 10K data streams, 100K users, $100K/month revenue

### 3.1 Decentralization

- [ ] **[L1] Integrate IPFS** (`src/network/storage.ts`)
  - Local pinning for desktop
  - Remote pinning for browser
  - CID generation and retrieval

- [ ] **[L1] Implement libp2p discovery**
  - DHT for feed metadata
  - Gossip for updates
  - NAT traversal

- [ ] **[L2] Migrate catalog to P2P**
  - Replicate metadata across nodes
  - Consensus for updates
  - Conflict resolution

### 3.2 Desktop App

- [ ] **[L3] Tauri wrapper**
  - DuckDB-rs for native performance
  - Unlimited RAM access
  - Local IPFS node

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
  - Offline mode

### 3.4 Enterprise Features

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
- [ ] Enterprise contracts signed (5+)
- [ ] P2P network stable without centralized index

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

## Quick Reference

### Layers
- **L1** = Network (IPFS, payments, identity)
- **L2** = Catalog (discovery, attestation, reputation)
- **L3** = Storage (DuckDB, persistence)
- **L4** = Execution (query, Governor)
- **L5** = Transport (Arrow IPC)
- **L6** = Presentation (renderer, UI, plugins)

### Key Documents
- [VISION.md](VISION.md) – Strategic direction
- [ARCHITECTURE.md](ARCHITECTURE.md) – Technical specification
- [AGENTS.md](AGENTS.md) – Development guidelines
- [docs/checklists/](docs/checklists/) – Phase validation
