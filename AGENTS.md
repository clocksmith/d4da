# Code Agent Profile

**Prime Directive:** Build the P2P Verified Time-Series Data Network—a platform where contributors earn by collecting data, consumers get free query/visualization tools, and the community builds plugins.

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
| 1. Network | P2P, payments, identity | `src/network/` |
| 2. Catalog | Data discovery, attestation | `src/catalog/` |
| 3. Storage | Bi-temporal DuckDB | `src/lib/db.ts`, `src/workers/` |
| 4. Execution | Query processing, Governor | `src/platform/governor.ts` |
| 5. Transport | Arrow IPC, zero-copy | `src/lib/bridge.ts` |
| 6. Presentation | Renderer, plugins, UI | `src/lib/renderer.ts`, `src/plugins/` |

## Key Paths

```
src/
├── lib/           # Core substrate (database, renderer, types)
├── workers/       # DuckDB Web Worker
├── platform/      # Capability detection, Governor PID
├── components/    # Preact UI (Observer pattern only)
├── network/       # [NEW] P2P data sharing
├── catalog/       # [NEW] Data catalog, attestation
├── plugins/       # [NEW] Plugin SDK and host
└── benchmarks/    # Performance modules

public/            # Static assets, DuckDB bundles
benchmarks/        # HTML runner for exit gates
docs/checklists/   # Phase validation lists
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
- **Browser sandbox:** No data uploads except explicit IPFS publishing
- **Plugin isolation:** Plugins run in sandboxed iframes with declared permissions

### Architecture
- **Worker isolation:** DuckDB runs in Web Worker; main thread handles UI only
- **Isomorphic design:** Core logic must work in both browser (Wasm) and desktop (native)
- **Layer boundaries:** Don't skip layers; Layer 6 shouldn't directly call Layer 3

## Implementation Priorities

Current focus (Phase 1: Seed the Network):

1. **Data Catalog Schema** - Define `FeedMetadata` structure
2. **Contributor Portal** - UI for uploading/managing data streams
3. **Attestation Service** - Hash generation and timestamp anchoring
4. **Plugin SDK v0.1** - Basic API for community visualizations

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
