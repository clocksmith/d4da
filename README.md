# D4DA: The Decentralized Historical Archive

**D4DA** is a **P2P Verified Time-Series Data Network**—the "IPFS for Time-Series." A decentralized platform for accurate, reliable historical data that can be aggregated, aligned, compared, and visualized across any category.

**Tagline:** *"Accurate. Fast. Decentralized. Verified."*

**One-liner:** *"Compare anything. Trust everything."*

## Strategic Positioning

D4DA is a **Decentralized Historical Archive**, not a real-time oracle. We solve the "API Apocalypse"—the trend of platforms restricting data access via rate limits and paywalls—by caching immutable historical data in a censorship-resistant P2P network.

**What D4DA Is:**
- A permanent cache for public time-series data (government stats, weather, crypto history)
- A cross-category alignment engine (ASOF JOIN weather vs. retail, rates vs. crypto)
- A bandwidth arbitrage network (scrape once, serve forever from the swarm)
- An AI training data layer (verified provenance for ML datasets)

**What D4DA Is NOT:**
- A real-time trading feed (cannot compete with Pyth/Chainlink on latency)
- A Bloomberg replacement (different market, different use case)
- A multi-chain platform (Base L2 only for simplicity)

## The Vision

Data is fragmented, unverified, and locked in silos. D4DA creates a unified, verified data commons where:

- **Contributors** add time-series data with cryptographic provenance and earn 50% of access fees
- **Validators** verify data quality and earn 20% (staking required, slashable)
- **Relay Nodes** cache and serve data to peers, earning from the relay pool
- **Consumers** get free, high-performance tools (DuckDB + WebGPU) to query and visualize
- **Data Fund** subsidizes public goods data (climate, health) at 10%

See [VISION.md](VISION.md) for full specification.

## Documentation

| Document | Description |
|----------|-------------|
| [VISION.md](VISION.md) | Strategic vision, personas, monetization, phased rollout |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layered technical architecture and API surfaces |
| [TODO.md](TODO.md) | Implementation roadmap and priorities |
| [AGENTS.md](AGENTS.md) | Code agent profile and development guidelines |
| [docs/pitch/PITCH.md](docs/pitch/PITCH.md) | Elevator pitches for different audiences |
| [docs/checklists/](docs/checklists/) | Per-phase validation checklists |

## Core Capabilities

### Free Query & Visualization Tools

- **DuckDB-Wasm:** SQL queries on time-series data, entirely in-browser
- **WebGPU Renderer:** 60fps visualization of millions of data points
- **ASOF JOIN:** Temporal alignment for mismatched frequencies
- **Portable Truth:** Export charts with embedded verification hashes

### P2P Data Network

- **Data Catalog:** Browse community-contributed data streams
- **Hybrid Verification:** Source attestation + community validation + staking
- **Contributor Monetization:** 50% of access fees to contributors (50/20/20/10 split)
- **Plugin Marketplace:** Community-built visualizations

## Repository Layout

```
src/
  catalog/              # [L2] Data discovery & attestation
    types.ts            # FeedMetadata schema, branded types
    index.ts            # DataCatalog API (search, publish)
    storage.ts          # IndexedDB persistence
    attestation.ts      # SHA-256 hashing, verification
  plugins/              # [L6] Plugin system
    types.ts            # Plugin manifest, SDK types
    sdk.ts              # Plugin SDK implementation
    host.ts             # Plugin host (iframe sandbox)
    examples/           # Example plugins (line, candlestick, heatmap)
  data/                 # [L3] Bootstrap data & fetchers
    bootstrap.ts        # Seed feed definitions (Crisis Alpha, FRED, Weather)
    fetchers/           # API clients (FRED, Coinbase)
  components/           # [L6] Preact UI components
    Canvas.tsx          # Time-series visualization canvas
    CatalogBrowser.tsx  # Feed search and discovery UI
    ContributorPortal.tsx # Data upload and publish UI
    VerificationBadge.tsx # Verification status indicator
    PluginMarketplace.tsx # Plugin browse/install UI
    DebugOverlay.tsx    # Performance metrics overlay
  lib/                  # Core substrate (DuckDB bindings, renderer, types)
    interactions.ts     # Pan/zoom interaction controller
    webgpu-renderer.ts  # WebGPU renderer with Canvas 2D fallback
  workers/              # Background processing (DuckDB worker)
  platform/             # Capability detection, Governor PID
  dashboard/            # Network monitoring dashboard
  benchmarks/           # Performance modules
apps/                   # HTML entry points
  main/                 # Main application
  dashboard/            # Network monitor (/dashboard/)
  benchmarks/           # Performance benchmarks (/benchmarks/)
public/                 # Static assets, DuckDB WASM bundles
docs/                   # Documentation
sites/                  # Static hosting surfaces owned by this repo
  d4da-com/             # d4da.com world / systems site
  simulatte-redirect/   # Legacy redirect surface
```

## Hosting Surfaces

D4DA now owns two separate Firebase Hosting surfaces from this repo:

- `data.d4da.com` via the `binesc` project and the `app` target
- `d4da.com` via the `d4da-21169` project and the `world` target

That split is intentional. The world site and the product app live in the same
repo, but they do not share the same deploy surface or public folder. This
keeps the world route namespace isolated from the product app's own `/data/*`
paths such as `seed.json`.

Deploy commands:

```bash
npm run deploy              # deploy d4da.com + legacy redirect
npm run deploy:app          # build + deploy data.d4da.com
npm run deploy:world        # syncs world extensions, then deploys d4da.com + legacy redirect
npm run deploy:all          # deploy both surfaces
npm run sync:world:doppler  # copy ../doppler -> sites/d4da-com/doppler
npm run sync:world:harbor   # copy ../columbo/generated/dist-harbor-demo -> sites/d4da-com/harbor/demo
npm run sync:world:dream    # copy ../dream runtime assets -> sites/d4da-com/dream
npm run sync:world:grid     # copy ../256one/public/labs/grid -> sites/d4da-com/grid
```

The Harbor demo lives at `d4da.com/harbor/demo`. Build output is owned by the Columbo repo (`(cd ../columbo && npm run build:harbor-demo)`); D4DA only copies and serves it. See `columbo/docs/product-deployment.md`.

See [docs/hosting-surfaces.md](docs/hosting-surfaces.md) for the canonical
host, route, and asset map.

## Architecture Layers

D4DA is built on six discrete layers:

| Layer | Purpose | Key Technologies |
|-------|---------|------------------|
| **1. Network** | P2P data, payments, receipts | WebRTC/DHT, Base L2, Transfer Receipts |
| **2. Catalog** | Data discovery, attestation | Metadata schema, hash anchoring |
| **3. Storage** | Bi-temporal + content-addressed | DuckDB-Wasm/rs, SHA-256 cache |
| **4. Execution** | Query processing | ASOF JOIN, prepared statements |
| **5. Transport** | Zero-copy data transfer | Arrow IPC, transferable buffers |
| **6. Presentation** | Visualization, plugins | WebGPU, Plugin SDK, Web Components |

**Key Principles:**
- **P2P-First:** Check local cache → query DHT peers → API fallback (last resort)
- **Base L2 Only:** All payments/settlements on Base (Coinbase's Optimism L2)
- **Content-Addressed:** Data stored by SHA-256 hash (immutable historical data)
- **Proof-of-Transfer:** Signed receipts for every data transfer, batched weekly

See [ARCHITECTURE.md](ARCHITECTURE.md) for detailed API surfaces.

## Data Types

| Type | Example | Verification |
|------|---------|--------------|
| Public APIs | FRED, NOAA, exchanges | Source attestation (URL + hash) |
| Personal exports | Oura, brokerage GDPR | Export hash + user signature |
| Proprietary feeds | Scraped alt-data | Contributor reputation + stake |
| Community-derived | Aggregated indexes | Reproducible methodology |

## Prerequisites

- Node.js 20+
- Chrome 119+ / Firefox 141+ / Safari 26+ (for full WebGPU support)
- 8GB+ RAM recommended for large datasets

## Setup & Run

```bash
# Install dependencies
npm install

# Development server
npm run dev
# Visit http://localhost:5173

# Type checking
npm run type-check

# Production build
npm run build

# Run benchmarks
open http://localhost:5173/benchmarks/
```

## Verification Protocol

D4DA implements **Portable Truth**—cryptographic verification for shared insights:

1. **Hash Calculation:** SHA-256 of dataset + query + timestamp
2. **Embedding:** Hash written to PNG EXIF metadata
3. **Verification:** Drag image back into D4DA to verify integrity

This creates a chain of custody for community-generated analysis.

## Monetization (Reward Chain)

| Revenue Stream | Split |
|---------------|-------|
| Data access fees | Contributor 50% / Validator 20% / Protocol 20% / Data Fund 10% |
| Plugin sales | Creator 70% / Platform 30% |
| Enterprise API | Platform 100% |

**Why 50/20/20/10?**
- **50% Contributor:** Reduced from 70% to limit wash-trading incentive
- **20% Validator:** Increased from 5% to raise bribery cost (staking required)
- **20% Protocol:** Development treasury
- **10% Data Fund:** Subsidize public goods data (climate, health) without commercial buyers

Settlement: Transfer receipts with Proof-of-Utility (actual query counts), batched weekly, settled on Base L2.

## Current State (December 2025)

**Reality check:** D4DA is a well-architected prototype, not a live decentralized network. The code is complete but no infrastructure is deployed and no community exists yet.

| Component | Status |
|-----------|--------|
| All 6 Layers | Code complete, build passes |
| Network (DHT, WebRTC, Receipts) | Wired but **no live nodes** |
| Settlement (Batch, Rewards, Staking) | Code complete but **contract not deployed** |
| Signaling Server | Code ready but **not hosted** |
| Plugins | Real DuckDB data (local only) |
| CI | GitHub Actions + benchmark regression |

**What works today:** A local time-series viewer with DuckDB, 16 data fetchers, and WebGPU visualization.

**What doesn't exist yet:** The decentralized network, payment settlement, or community of contributors/validators.

See [TODO.md](docs/TODO.md) for what's needed to make this real.

## Style Guide

We use monochrome Unicode symbols (no emoji). See the full symbol table in [EMOJI.md](EMOJI.md).

| Concept | Symbol | | Concept | Symbol |
|---------|--------|-|---------|--------|
| Success | `★` | | Error | `☒` |
| Warning | `☡` | | Info | `☛` |
| Folder | `☗` | | File | `☐` |
| Search | `⚲` | | Execute | `☇` |

## Contributing

For development setup, run `npm install` and `npm run dev`. Run `npm run type-check` before submitting changes.

## License

[MIT](LICENSE)
