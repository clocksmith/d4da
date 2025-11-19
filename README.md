# D4DA Reality Engine

D4DA (Data for Distributed Alignment) is a local-first substrate for time-series correlation. It keeps ingest, storage, alignment, and rendering inside the browser using DuckDB-Wasm, OPFS, and zero-copy Canvas/WebGPU pipelines—no cloud backend, no data upload, no external runtime.

This repository contains the currently validated substrate (Phase 0) plus surrounding tooling. For detailed architecture and roadmap, see:

- [VISION.md](VISION.md): full specification (stack, recipes, roadmap, CUJs).
- [TODO.md](TODO.md): phase tasks, dependencies, open work.
- [docs/checklists/](docs/checklists/): per-phase validation notes.

## Highlights

- **Bi-temporal storage** – `src/lib/db.ts`, `src/lib/db_internal.ts`, `src/workers/db.worker.ts`: DuckDB-Wasm + OPFS persistence with worker-based queries and Arrow IPC ingestion.
- **Renderer hot path** – `src/lib/bridge.ts`, `src/lib/renderer.ts`: zero-copy Arrow → Float64 arrays → Canvas Path2D (viewport culling) with optional WebGPU upgrade (Phase 1).
- **Capability/runtime** – `src/platform/capabilities.ts`, `src/platform/governor.ts`: Tier detection (S/A/B/C), PID governor to keep frames within 16 ms.
- **Benchmarks** – `benchmarks/index.html`, `src/benchmarks/*`: browser exit gates (OPFS throughput, ASOF join latency, Canvas FPS). Harness exposes `window.__BENCHMARK_SUCCESS__` for automation.
- **Project entry points** – `src/main.tsx`, `src/lib/ingest.ts`: minimal app shell + drag-and-drop ingest (Phase 0 base); future Sidecar/proxy integration tracked in TODO.

## Repository Layout

```
benchmarks/                # HTML runner + TypeScript modules for exit gates
public/                    # Static assets (DuckDB bundles, etc.)
src/
  components/              # Preact wrappers (observer UI)
  lib/                     # Substrate core (DuckDB bindings, renderer, types)
  platform/                # Capability detection, governor
  benchmarks/              # Benchmark modules
VISION.md                  # Architecture spec
TODO.md                    # Roadmap tasks
docs/checklists/           # Phase validation notes
```

## Ingestion Channels

D4DA uses deterministic ingestion paths (see VISION §2.4 for full details):

| Channel | Use Case | Mechanism |
| --- | --- | --- |
| Direct feed | CORS-enabled APIs (FRED, CoinGecko) | Browser `fetch()` |
| Air gap | Private CSV/Parquet logs | Drag-and-drop (File API) |
| Proxy stream | WAF/CORS-locked sources | User-hosted Sidecar/relay (Phase 0.5) |
| Snapshot | Offline sharing | `.d4` bundle (recipe + Parquet snapshot) |

Recipes describe *how* to ingest, normalize, and align data. For sources that require a proxy, users run the Sidecar or their own relay; D4DA never operates a centralized intermediary.

## Prerequisites

- Node.js 20+
- Chrome/Edge 119+ (OPFS + WASM + SharedArrayBuffer)
- 4 GB+ RAM (Tier A hardware recommended)

Install dependencies:

```bash
npm install
```

## Running the Benchmarks

Phase 0 exit gates run entirely in the browser. Serve the repo root and open the harness:

```bash
# Start dev server
npm run dev

# Visit benchmark page
open http://localhost:5173/benchmarks/
```

Console output shows PASS/FAIL for OPFS, ASOF, and Canvas tests. Automation frameworks can poll `window.__BENCHMARK_SUCCESS__`.

## Development Scripts

- `npm run dev` – Vite dev server with HMR.
- `npm run build` – Production build.
- `npm run preview` – Preview server.
- `npm run type-check` – TypeScript type checking.

The "hot path" (DuckDB → Arrow → Renderer) remains framework-free; Preact components observe engine state but never drive it.
