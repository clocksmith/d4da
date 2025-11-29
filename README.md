# D4DA: The Data Commons

**D4DA** is a **P2P Verified Time-Series Data Network**—a platform where contributors earn by collecting and verifying data, while consumers get free tools to query and visualize the world's largest community-curated data commons.

**One-liner:** *"Contribute, verify, visualize, earn."*

## The Vision

The alternative data market is $9-12B and growing 50%+ annually, yet data remains fragmented, unverified, and locked in expensive silos. D4DA creates a unified, verified data commons where:

- **Contributors** add time-series data with cryptographic provenance and earn 85% of access fees
- **Consumers** get free, high-performance tools (DuckDB + WebGPU) to query and visualize
- **Builders** create visualization plugins and earn through the marketplace
- **Trust** is established through hybrid verification (source attestation + community validation + staking)

See [VISION.md](VISION.md) for full specification.

## Documentation

| Document | Description |
|----------|-------------|
| [VISION.md](VISION.md) | Strategic vision, personas, monetization, phased rollout |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layered technical architecture and API surfaces |
| [TODO.md](TODO.md) | Implementation roadmap and priorities |
| [AGENTS.md](AGENTS.md) | Code agent profile and development guidelines |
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
- **Contributor Monetization:** 85% of access fees go to data contributors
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
  benchmarks/           # Performance modules
public/                 # Static assets, Crisis Alpha Parquet stubs
benchmarks/             # HTML runner for exit gates
docs/
  checklists/           # Phase validation lists
```

## Architecture Layers

D4DA is built on six discrete layers:

| Layer | Purpose | Key Technologies |
|-------|---------|------------------|
| **1. Network** | P2P data sharing, payments | IPFS, Lightning/L2, WalletConnect |
| **2. Catalog** | Data discovery, attestation | Metadata schema, hash anchoring |
| **3. Storage** | Bi-temporal time-series | DuckDB-Wasm/rs, Arrow, Parquet |
| **4. Execution** | Query processing | ASOF JOIN, prepared statements |
| **5. Transport** | Zero-copy data transfer | Arrow IPC, transferable buffers |
| **6. Presentation** | Visualization, plugins | WebGPU, Plugin SDK, Web Components |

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

## Monetization

| Revenue Stream | Split |
|---------------|-------|
| Data access fees | Contributor 85% / Platform 15% |
| Plugin sales | Creator 70% / Platform 30% |
| Enterprise API | Platform 100% |

## Style Guide

We use monochrome Unicode symbols (no emoji). See the full symbol table in [EMOJI.md](EMOJI.md).

| Concept | Symbol | | Concept | Symbol |
|---------|--------|-|---------|--------|
| Success | `★` | | Error | `☒` |
| Warning | `☡` | | Info | `☛` |
| Folder | `☗` | | File | `☐` |
| Search | `⚲` | | Execute | `☇` |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, testing, and PR guidelines.

## License

[MIT](LICENSE)
