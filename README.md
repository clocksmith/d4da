# D4DA: The Curiosity Engine

**D4DA** (D4DA 4 Distributed/Direct Alignment) is a high-fidelity reality engine for time-series correlation. It follows a simple recursive loop: **Retrieve, Align, Render.**

See [AGENTS.md](AGENTS.md) for the active code-writing agent profile.

This repository contains the **Browser-First Substrate (Phase 1)**. It keeps ingest, storage, alignment, and rendering entirely inside the browser using DuckDB-Wasm, OPFS, and zero-copy WebGPU pipelines. There is no cloud backend, no data upload, and no external runtime.

**Key Capabilities:**
*   **The Physics Wall:** Renders millions of data points at 60fps (WebGPU), surpassing the static HTML limits of Cloud LLMs.
*   **The Privacy Wall:** Processes sensitive data (Health, Finance) locally in-memory or via OPFS.
*   **Crisis Alpha:** Ships with "zero-setup" hosted Parquet streams for Bitcoin, Gold, and Macro-volatility.

## Documentation
*   [VISION.md](VISION.md): Full specification (Architecture, CUJs, "Browser vs Desktop" strategy).
*   [TODO.md](TODO.md): Roadmap, phase tasks, and open work.
*   [docs/checklists/](docs/checklists/): Per-phase validation notes.

## Highlights

-   **Bi-temporal Fabric** – `src/lib/db.ts`, `src/workers/db.worker.ts`: DuckDB-Wasm + OPFS persistence. Handles the "Event Time" vs "Knowledge Time" schema to prevent look-ahead bias.
-   **Crisis Alpha Stubs** – hosted Parquet files (Bitcoin, GSCPI) in `public/` demonstrate how HTTP Range streaming will work once the automated pipeline lands.
-   **Renderer Hot Path** – `src/lib/renderer.ts`: Arrow IPC → Float64 arrays → Canvas Path2D with viewport culling. Serves as the staging point for the upcoming WebGPU shaders.
-   **Governor** – `src/platform/governor.ts`: A PID Controller that monitors frame budget (16ms) and browser memory pressure. Warns users to upgrade to **D4DA Desktop** (Rust/Tauri) when heaps exceed ~2GB.

## Repository Layout

```
benchmarks/                # HTML runner + TypeScript modules for exit gates
public/                    # Static assets (DuckDB bundles, Crisis Alpha Parquet stubs)
src/
  components/              # Preact wrappers (Observer UI only)
  lib/                     # Substrate core (DuckDB bindings, renderer, types)
  platform/                # Capability detection, Governor (PID)
  benchmarks/              # Benchmark modules
VISION.md                  # Architecture spec
TODO.md                    # Roadmap tasks
```

## Ingestion Channels

D4DA (Browser Mode) relies on **"Data Liberation"** and **Hosted Streams**. (Note: Python Sidecars are restricted to the Desktop/Tauri build).

| Channel | Use Case | Mechanism | Limit (Browser) |
| --- | --- | --- | --- |
| **Crisis Alpha** | Macro/Crypto Volatility | Hosted Parquet stream (HTTP Range) | Streaming (Low RAM) |
| **Data Liberation** | GDPR Exports (Oura, Spotify) | Drag-and-Drop (File API) | ~2GB Heap Limit |
| **Direct Feed** | CORS-enabled APIs | Browser `fetch()` | CORS Restricted |

## Prerequisites

-   Node.js 20+
-   Chrome/Edge 119+ (Required for full OPFS + WebGPU support)
-   **Tier A Hardware:** Discrete GPU recommended for >1M row rendering.
-   *Note:* Ideally run on a machine with 8GB+ RAM to give the browser heap breathing room.

## Setup & Run

Install dependencies:
```bash
npm install
```

**Phase 1 (Playground) Dev Server:**
Serve the repo root and open the app shell:
```bash
npm run dev
# Visit http://localhost:5173
```

**Benchmarks (Exit Gates):**
Validate the "Physics Wall" capabilities of your browser:
```bash
open http://localhost:5173/benchmarks/
```
Console output shows PASS/FAIL for OPFS throughput, ASOF join latency, and Canvas/WebGPU FPS.

## Development Scripts

-   `npm run dev` – Vite dev server (HMR enabled).
-   `npm run build` – Production build (Outputs to `dist/`).
-   `npm run type-check` – TypeScript validation.

**Architecture Note:** The "hot path" (DuckDB → Arrow → Renderer) is framework-agnostic. Preact components are strictly observers; they never drive the physics engine directly.

## Style Guide (Monochrome Symbolics)

Consistent iconography keeps the UI readable in text-first contexts (logs, terminals, documentation). We map emoji-like concepts to dedicated Unicode characters:

### Status & System Indicators

| Concept | Symbol | Unicode Name |
| --- | --- | --- |
| Success / Online | `★` | Black Star |
| Error / Offline | `☒` | Ballot Box with X |
| Warning | `☡` | Caution Sign |
| Info / Note | `☛` | Black Right Pointing Index |
| Busy / Processing | `☍` | Opposition |
| Local Env | `☖` | White Shogi Piece |
| Cloud Env | `☁` | Cloud |
| Safety Layer | `☨` | Cross of Lorraine |

### Files, Data & Assets

| Concept | Symbol | Unicode Name |
| --- | --- | --- |
| Folder / Directory | `☗` | Black Shogi Piece |
| File (Generic) | `☐` | Ballot Box |
| Config | `⎈` | Helm Symbol |
| Source Code | `☰` | Trigram for Heaven |
| Data Structure | `☷` | Trigram for Earth |
| Network / Web | `☊` | Ascending Node |
| Styles / UI | `☲` | Trigram for Fire |
| Image / Asset | `☻` | Black Smiling Face |
| Archive / Package | `⛝` | Squared Saltire |
| Document / PDF | `☙` | Fleuron |

### Actions & Controls

| Concept | Symbol | Unicode Name |
| --- | --- | --- |
| Search / Query | `⚲` | Neutergender |
| Edit / Write | `✎` | Lower Right Pencil |
| Delete / Cut | `✄` | Black Scissors |
| Create / Add | `☩` | Cross of Jerusalem |
| Execute / Run | `☇` | Lightning |
| Sync / Refresh | `♺` | Recycle Symbol |
| Save / Commit | `⚿` | Squared Key |
| Rollback / Undo | `☈` | Thunderstorm |
| Approve | `✓` | Check Mark |
| Reject | `☩` | Cross of Jerusalem |

Reserve the "Future" glyphs (e.g., `☫`, `☋`, `☏`, `⛯`) for upcoming Swarm/Voice/Sandbox features so we maintain consistent semantics.
