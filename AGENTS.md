# Code Agent Profile

**Prime Directive:** Build the **Decentralized Historical Archive**—the "IPFS for Time-Series." A permanent, censorship-resistant cache for public time-series data with cross-category alignment and verified provenance.

**Strategic Positioning:** We are a logistics network for historical data, NOT a real-time trading feed. We solve the "API Apocalypse" by caching immutable data in a P2P swarm.

## Before Starting

Read these documents in order:
1. `README.md` - Project overview and quick start
2. `VISION.md` - Strategic direction, personas, monetization
3. `ARCHITECTURE.md` - Six-layer architecture and API surfaces
4. `EMOJI.md` - Approved Unicode symbols (no emoji)
5. `TODO.md` - Current roadmap and priorities

## Architecture Overview

D4DA has six layers. Know which layer you're working in:

| Layer | Purpose | Key Files |
|-------|---------|-----------|
| 1. Network | P2P/DHT, Base L2, receipts | `src/network/`, `src/settlement/` |
| 2. Catalog | Data discovery, attestation | `src/catalog/` |
| 3. Storage | Bi-temporal + content-addressed | `src/lib/db.ts`, `src/workers/` |
| 4. Execution | Query processing, Governor | `src/platform/governor.ts` |
| 5. Transport | Arrow IPC, zero-copy | `src/lib/bridge.ts` |
| 6. Presentation | Renderer, plugins, UI | `src/lib/renderer.ts`, `src/plugins/` |

### Architecture Principles (MUST FOLLOW)

1. **Decentralized Historical Archive:** Optimize for completeness and permanence, NOT real-time latency
2. **Base L2 Only:** All payments/settlements on Base. NO Lightning, NO multi-chain.
3. **P2P-First:** Check local cache → query DHT peers → API fallback (last resort only)
4. **Content-Addressed:** Data stored by SHA-256 hash. Hash = address. Immutable.
5. **Proof-of-Utility:** Rewards based on actual queries, not just transfers.
6. **Hardened Economics:** 50/20/20/10 split (Contributor/Validator/Protocol/DataFund)

## Key Paths

```
src/
├── lib/           # Core substrate (database, renderer, types)
├── workers/       # DuckDB Web Worker
├── platform/      # Capability detection, Governor PID
├── components/    # Preact UI (Observer pattern only)
├── network/       # P2P layer (DHT, WebRTC, transfer receipts)
├── settlement/    # Base L2 batch settlement and rewards
├── identity/      # WalletConnect (Base L2)
├── catalog/       # Data catalog, attestation
├── plugins/       # Plugin SDK and host
├── dashboard/     # Network monitoring dashboard
└── benchmarks/    # Performance modules

apps/              # HTML entry points
├── main/          # Main application
├── dashboard/     # Network monitor (/dashboard/)
└── benchmarks/    # Performance benchmarks (/benchmarks/)

public/            # Static assets, DuckDB bundles
docs/              # Documentation
```

## Development Guardrails

### Code Style
- **Enforce `EMOJI.md`:** Use only approved Unicode symbols, never emoji
- **TypeScript strict mode:** All code must pass `npm run type-check`
- **Observer pattern:** UI components observe state; never drive physics engine directly

### Performance
- **16ms frame budget:** Use Governor PID for LOD adjustment
- **Zero-copy:** Use Arrow IPC and transferable buffers; avoid JSON serialization
- **Viewport culling:** Binary search for visible range; don't render off-screen points
- **Run benchmarks:** After performance-critical changes, verify with `/benchmarks/`

### Security
- **Prepared statements:** All SQL must use parameterized queries (no string concatenation)
- **Browser sandbox:** No data uploads except explicit P2P publishing
- **Plugin isolation:** Plugins run in sandboxed iframes with declared permissions
- **Receipt signing:** All transfer receipts must be cryptographically signed

### Architecture
- **Worker isolation:** DuckDB runs in Web Worker; main thread handles UI only
- **Isomorphic design:** Core logic must work in both browser (Wasm) and desktop (native)
- **Layer boundaries:** Don't skip layers; Layer 6 shouldn't directly call Layer 3

### Blockchain (CRITICAL)
- **Base L2 ONLY:** Never add Lightning, Solana, or other chain support
- **Currency:** Use `'wei'` or `'usd'` only. Remove any `'sats'` references
- **viem/wagmi:** Use existing viem library. Do not add ethers.js
- **Batching:** Never settle individual transactions. Always batch receipts (weekly)

## Implementation Priorities

Phase 1 (Seed the Network) is COMPLETE. Current focus is **fixing build and wiring scaffolding**.

**Documentation hygiene:** Keep `README.md`, `TODO.md`, and `ARCHITECTURE.md` status sections aligned with actual build/network state. Do not claim payments, real-time/HFT, or deployed contracts until verified by `npm run type-check` and integration tests.

### Immediate Priorities (P0-P2)

**P0 — Fix Build (Blocks Everything):**
- Remove `.ts` extensions from `src/network/*.ts` imports
- Fix ArrayBuffer type issues in `bridge.ts`, `transfer.ts`
- Fix/delete broken `scripts/generate-static-data.ts`
- Run `npm run type-check` clean

**P1 — Wire ContentStore:**
- Call `registerContentAnnouncer()` in network bootstrap
- Pipe hashes to `KademliaDHT.announce()`
- Remove duplicate tracking in `db_internal.ts`

**P2 — Complete Fetch Pipeline:**
- Connect `fetchData()` stubs to ContentStore + DHT
- Deploy signaling server for WebRTC

### Phase 2: P2P Network & Payments (SCAFFOLDED — NEEDS WIRING)

1. **P2P Data Network** - DHT, WebRTC, transfer (scaffolded, not wired)
2. **Transfer Receipts** - Signed receipts (scaffolded)
3. **Base L2 Settlement** - Weekly batch settlement (scaffolded, contract not deployed)
4. **Reward Calculation** - 50/20/20/10 split implemented (contract undeployed)

## Common Tasks

### Adding a New Data Source

1. Define ingestion format in `src/lib/ingest.ts`
2. Create attestation with `AttestationService.attest()`
3. Publish to catalog with `DataCatalog.publish()`
4. Test with benchmarks

### Creating a Plugin

1. Read Plugin SDK API in `ARCHITECTURE.md` §6.2
2. Create manifest with permissions
3. Use `PluginSDK.data.query()` for data access
4. Use `PluginSDK.render.getCanvas()` for visualization
5. Test in sandbox before publishing

### Optimizing Render Performance

1. Check Governor LOD with `governor.getLOD()`
2. Use viewport culling in `renderer.drawSeries()`
3. Profile with Debug Overlay (TTIP histogram)
4. Run canvas FPS benchmark

## Development Commands

```bash
npm install          # Install dependencies
npm run dev          # Vite dev server (HMR)
npm run type-check   # TypeScript validation
npm run build        # Production build
```

## Testing

```bash
# Open benchmarks in browser
open http://localhost:5173/benchmarks/

# Benchmarks verify:
# - OPFS throughput
# - ASOF JOIN latency
# - Canvas/WebGPU FPS
```

## Commit Guidelines

- Reference layer being modified: `[L3] Add bi-temporal schema migration`
- Include benchmark results for perf changes
- Run `npm run type-check` before committing

## Questions to Ask

Before implementing, clarify:
1. Which layer does this belong to?
2. Does it affect performance budgets?
3. Is it browser-only or isomorphic?
4. Does it require new permissions?
5. How will it be tested?
