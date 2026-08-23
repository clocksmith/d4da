# Code Agent Profile

**Prime Directive:** Build the **Decentralized Historical Archive**—the "IPFS for Time-Series." A permanent, censorship-resistant cache for public time-series data with cross-category alignment and verified provenance.

**Strategic Positioning:** We are a logistics network for historical data, NOT a real-time trading feed. We solve the "API Apocalypse" by caching immutable data in a P2P swarm.

## Before Starting

Read these documents in order:
1. `README.md` - Project overview and quick start
2. `docs/VISION.md` - Strategic direction, personas, monetization
3. `docs/ARCHITECTURE.md` - Six-layer architecture and API surfaces
4. `EMOJI.md` - Approved Unicode symbols (no emoji)
5. `docs/TODO.md` - Current roadmap and priorities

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

## Intent-First Operations

- Treat D4DA intent as historical data permanence and provenance, not a real-time trading terminal.
- If the user asks what exists or what works, map the six layers first: network, catalog, storage, execution, transport, and presentation.
- When the user questions trust in data, answer with hashes, catalog attestations, storage state, peer transfer evidence, and API fallback status before changing UI or docs.
- Do not turn latency, live feeds, or trading workflows into the product direction unless the user explicitly changes the product intent.
- If a benchmark or network status claim is questioned, inspect the current artifact/log/source path before summarizing.
- Keep public copy inside the archive/provenance boundary; do not imply market-data freshness or settlement properties the implementation does not prove.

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

## Implementation Status

Phase 1 (Substrate) and Phase 2 code are **complete**. The build passes `npm run type-check` and `npm run build`.

**What's implemented:**
- All six layers wired and functional
- P2P network (DHT, WebRTC, transfer receipts)
- Settlement (batch scheduler, 50/20/20/10 rewards, staking/slashing hooks)
- Plugins with real DuckDB data
- CI with Playwright E2E and benchmark regression detection

**What requires deployment:**
- Signaling server (`server/signaling.ts` ready, needs hosting)
- Settlement contract (`contracts/` ready, needs Base Sepolia deployment)

See `docs/TODO.md` for deployment checklist.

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

## No speculative engineering timelines

- Do not predict how long a coding, software-engineering, product-implementation, refactor, migration, launch, or similar work item will take. Avoid speculative delivery statements such as "1-2 weeks", "four months", or "a quick fix".
- Describe planned work through concrete deltas, dependencies, risks, and validation instead of calendar duration.
- This restriction does not apply to factual status for an already-running command, script, benchmark, training run, skill, deployment, or algorithm. You may report elapsed time, measured runtime, progress, and a grounded ETA when the active process exposes enough evidence.
- Do not invent an ETA for an active process. If it does not expose one, report its current phase, latest output, and whether it is still making progress.

## Pick the real fix

- when you find a correctness bug, the default is to fix it, not to relabel it
- do not use effort or scope framing ("non-trivial", "real engineering effort", "worth its own thread", "we'll address later") as cover for choosing a lesser fix
- do not propose "mark experimental", "add a TODO", or "rewrite the misleading comment" as a substitute for the actual engineering work when the underlying behavior is wrong
- if scope genuinely must be split, describe the concrete deltas and ask the user which path to take, do not pre-decide a smaller version
