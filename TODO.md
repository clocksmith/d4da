# D4DA Engineering Roadmap

This project executes in **phases** (0 → 3). Each phase has strict dependencies and exit criteria. Detailed checklists for each phase are in `docs/checklists/`.

---

## Phase 0 – Substrate ✅ COMPLETE (2025-11-19)

**Goal**: Prove the substrate physics on Tier A hardware (Chrome 119+)

**Status**: All exit gates passing with significant margins

**Results**:
- **OPFS Throughput**: 292ms (target: <500ms) - **41% margin**
- **ASOF JOIN Latency**: 44ms (target: <50ms) - **12% margin**
- **Canvas FPS**: 120fps @ P99 9.7ms (target: 60fps, P99 ≤32ms) - **2x FPS, 70% margin**

**What This Proves**:
- Browser-native analytics viable (50ms local queries vs 500ms cloud latency)
- Offline-first works (zero CDN dependencies)
- Out-of-core processing works (DuckDB streaming, no 4GB heap limit hit)

**Details**: [docs/checklists/phase-0.md](docs/checklists/phase-0.md)

---

## Phase 0.5 – Sidecar (In Progress)

**Goal**: Optional localhost companion that handles CORS-locked sources and filesystem access without reintroducing a central proxy.

**Status**: Design finalized in VISION §2.5 / §3.3.

**Sequential Core**:
- [ ] **Sidecar binary (Rust/Go)**
  - Cross-platform build (macOS, Windows, Linux) with auto-update hook
- [ ] **Browser handshake**
  - WebSocket/ping detection so recipes can declare “requires Sidecar”
- [ ] **Proxy interface spec**
  - Standard JSON schema + headers exposed on `http://localhost:PORT`
- [ ] **Secure filesystem bridge**
  - APIs for watched folders / batch ingestion, scoped by user consent
- [ ] **Packaging & signing**
  - Code-sign binaries; document install/upgrade flow

**Parallel Tracks**:
- [ ] **Dev ergonomics**
  - CLI flags, logs, health endpoint
- [ ] **Docs & recipes**
  - Update README/VISION with Sidecar usage instructions

---

## Phase 1 – Physics (WebGPU & Renderer) [NEXT]

**Goal**: Scale to 1M+ points @ 60fps with WebGPU renderer

**Status**: Prerequisites complete ✅ | WebGPU features pending

**Critical Blockers** (all resolved):
1. ✅ Arrow IPC insertion (`src/lib/db_internal.ts:92-120`) - replaces JSON serialization
2. ✅ Viewport culling with binary search (`src/lib/renderer.ts:9-18, 42-51`)
3. ✅ Worker-based queries (`src/workers/db.worker.ts`, `src/lib/db.ts`)

**Features** (pending):
- WebGPU renderer (1M points @ 60fps)
- LOD/decimation (dynamic quality adjustment)
- Pan/zoom interactions (<16ms input latency)

**Exit Criteria**:
- [x] All 3 prerequisites complete (verified 2025-11-19: 195ms OPFS, 44ms ASOF, 120fps Canvas)
- [ ] WebGPU benchmark passing (1M points @ 60fps, P99 ≤32ms)
- [ ] Pan/zoom smooth on Tier S hardware
- [ ] Graceful degradation to Canvas 2D on Tier B/C

**Details**: [docs/checklists/phase-1.md](docs/checklists/phase-1.md)

---

## Phase 2 – Intelligence (Commandstream + WebLLM)

**Goal**: Natural language query interface with local LLM inference

**Status**: Pending Phase 1 completion

**Sequential Core**:
- [ ] Intent parser (regex grammar → AST)
- [ ] Command palette UI (Cmd+K)
- [ ] WebLLM integration (Llama-3-8B quantized, Tier S only)
- [ ] **Query planner (graph reduction)**
  - Implement `src/lib/planner.ts` to transform AST into optimized execution plan
  - Add lazy evaluation to prune AST branches outside the viewport `[t_start, t_end]`
- [ ] **Recipe term graph**
  - Represent recipes as DAGs so dependencies can be cached/reused
- [ ] Recipe editor (import/export JSON)
- [ ] Parquet/CSV export pipeline

**Parallel Tracks**:
- [ ] Reference proxy template (standard headers/output for BYO proxy flow)
- [ ] `.d4` bundle export/import (zip recipe.json + Parquet snapshot)

**Exit Criteria**:
- [ ] Regex parser handles 80% of Query Corpus (VISION.md §5.0)
- [ ] WebLLM generates valid AST (<2s latency on Tier S)
- [ ] Recipe system functional (import/export)
- [ ] No SQL injection vulnerabilities

**Details**: [docs/checklists/phase-2.md](docs/checklists/phase-2.md)

---

## Phase 3 – Swarm (P2P Network)

**Goal**: Peer-to-peer data cache with cryptographic provenance

**Status**: Pending Phase 2 completion

**Features**:
- Identity substrate (DID/Ed25519 signing)
- WebRTC P2P transport (32 peer connections)
- Content addressing (Parquet chunking, deduplication)
- Reputation ledger (bandwidth proofs, slash logic)
- Swarm cache integration (check peers before origin API)
- DPO provenance hashing (record `{input_hash, preserved_keys, output_hash}` for each transformation)

**Exit Criteria**:
- [ ] Identity + signing functional
- [ ] WebRTC P2P working (≥10 peers online)
- [ ] Reputation system prevents bad actors
- [ ] Legal/compliance issues resolved (ToS, GDPR)
- [ ] DPO provenance hashes attached to shared Parquet bundles
 
**Details**: [docs/checklists/phase-3.md](docs/checklists/phase-3.md)

---

## Cross-Cutting Tasks (Ongoing)

**Evergreen responsibilities**:
- Automated testing (Playwright benchmarks in CI)
- Docs sync (README, VISION, checklists)
- Security audits (dependency scans, threat model updates)
- Code quality (linting, formatting, profiling)
- Community management (issues, PRs, releases)

**Details**: [docs/checklists/evergreen.md](docs/checklists/evergreen.md)

---

## Quick Reference

| Phase | Status | Exit Gate | Target | Actual | Margin |
|-------|--------|-----------|--------|--------|--------|
| **Phase 0** | ✅ Complete | OPFS Throughput | <500ms | 292ms | 41% |
| | | ASOF JOIN | <50ms | 44ms | 12% |
| | | Canvas FPS | 60fps, P99 ≤32ms | 120fps, P99 9.7ms | 2x FPS |
| **Phase 1** | [ ] Pending | WebGPU FPS | 60fps, P99 ≤32ms | - | - |
| | | Culling | <2ms frame time | - | - |
| | | Worker | Non-blocking | - | - |
| **Phase 2** | [ ] Pending | Parser | 80% coverage | - | - |
| | | WebLLM | <2s latency | - | - |
| **Phase 3** | [ ] Pending | Swarm | ≥10 peers | - | - |

---

## Architecture Validation

**Phase 0 proves**:
- ✅ DuckDB-Wasm can handle 100k-row ASOF JOINs in <50ms
- ✅ Canvas 2D can render 100k points @ 120fps (Path2D optimization works)
- ✅ OPFS persistence works (292ms for 100k writes)
- ✅ Offline-first viable (zero CDN dependencies, local bundles)
- ✅ "Hot path stays vanilla" pattern works (no framework in critical path)

**Next validation** (Phase 1):
- Can WebGPU scale to 1M+ points @ 60fps?
- Can viewport culling reduce frame time from 8ms → <2ms?
- Can Worker-based queries stay non-blocking during interactions?

---

## Dependencies

**Phase 0 → Phase 1**:
- ✅ Vite + Preact stack
- ✅ DuckDB-Wasm 1.30
- ✅ Canvas 2D renderer
- ✅ PID Governor
- 🚧 Sidecar (Phase 0.5) – optional helper, but core substrate already validated

**Phase 1 → Phase 2**:
- Worker-based queries (required for non-blocking LLM)
- COOP/COEP headers (required for SharedArrayBuffer / WebLLM)
- Drag-and-drop ingestion (provides test data for recipes)
- Sidecar adoption (ensures hard-target ingestion path)

**Phase 2 → Phase 3**:
- Recipe system (defines what data to share)
- Export pipeline (Parquet files for P2P distribution)
- Identity substrate (DID + signing for provenance)
- DPO provenance hashing (ensures chain of custody)

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for:
- Dev environment setup
- How to run tests
- PR checklist

**Reporting benchmark results**:
- Hardware: CPU, RAM, GPU, Browser version
- Tier: S (8GB+ VRAM) / A (4-8GB) / B (2-4GB) / C (<2GB)
- Results: PASS/FAIL + metrics (OPFS time, ASOF time, FPS, P99)

**File issues or PRs** referencing:
- Relevant VISION.md section (e.g., §4.3 for zero-copy issues)
- Relevant checklist item (e.g., `phase-1.md` line 42)

---

For full architecture, target users, and limitations matrix, read [VISION.md](VISION.md).
