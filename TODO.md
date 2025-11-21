# D4DA Execution Roadmap

This roadmap mirrors the updated vision: **launch the browser Playground to prove the physics, then graduate heavy users into the Secure Pro desktop vault.**

Each phase lists the primary user story, minimum features, and completion criteria. Timing assumes sequential execution but many tasks can overlap.

---

## Phase 1 – Playground (Browser Alpha)
**Goal:** "One‑click curiosity." Ship a zero-install SPA (Vite + DuckDB-Wasm + WebGPU) that anyone can try instantly.

**Scope**
- **Crisis Alpha Pipeline:** Automated cron jobs to fetch Bitcoin, Gold, Energy, and GSCPI daily, append them to master Parquet files, and push to CDN (R2/S3) for efficient streaming.
- **Zero-Copy Ingest:** Drag-and-drop GDPR dumps (CSV/JSON) processed entirely in browser memory/OPFS.
- **Physics Renderer:** WebGPU timeline + scatter shaders with debug overlay (TTIP histogram).
- **Portable Truth:** Visible watermark + EXIF hash injection when exporting images.
- **Soft Limits:** UI warnings when datasets >1 GB or >1 M rows; prompt users about the desktop upgrade path.

**Exit Criteria**
- Median "time-to-first-render" <30 s from page load.
- Crisis Alpha datasets used in ≥60% of sessions.
- Portable Truth verification loop demonstrated (share → re-import screenshot).

---

## Phase 2 – Integrator (Desktop Beta)
**Goal:** "Mastery & sovereignty." Wrap the same UI in Tauri, swap DuckDB-Wasm for native DuckDB, and unlock Sidecars/MCP.

**Scope**
- **Tauri Shell:** Auto-update support (Win/macOS/Linux).
- **Native Engine:** DuckDB-rs bindings with unlimited RAM access + spill-to-disk capability.
- **State Migration:** Feature to export Browser OPFS workspace to Desktop (via `.d4` bundle) to ensure smooth upsell.
- **Sidecar Runtime:** Python/Go scripts sandboxed via Job Objects / namespaces; UI "Health Dashboard" for scraper status.
- **Local Intelligence:** MCP server + local DistilBERT intent classifier (running natively outside browser sandbox).

**Exit Criteria**
- Run 10 M row queries at <300 ms TTIP on reference hardware.
- At least 5 signed Sidecar recipes (Spotify export helper, Ticketmaster CSV normalizer, etc.).
- Browser → Desktop conversion rate ≥5% when limits are hit.

---

## Phase 3 – Secure Pro (v1.0)
**Goal:** "Enterprise trust." Harden the desktop app with TPM-backed encryption, HITL governance, and signed recipes.

**Scope**
- TPM/Secure Enclave key manager; encrypted Parquet cache with panic wipe.
- Anti-screen-capture enforcement (SetWindowDisplayAffinity / NSWindowSharingNone).
- HITL gate for high-risk MCP calls (`export`, `connect`); immutable audit ledger.
- Signed recipe pipeline + CI to vet community contributions.

**Exit Criteria**
- Keys verified non-exportable (memory dump attempts fail).
- Anti-capture tests pass on Windows/macOS (screen recordings show black window).
- First 10 Secure Pro seats onboarded (family office / hedge fund pilot).

---

## Phase 4 – Ecosystem (v1.5+)
**Goal:** "Distributed truth." Build the long-tail network effects once Playground + Vault are stable.

**Scope**
- Recipe marketplace (curation, payments, telemetry).
- P2P sync (optional CRDT mesh) for users running multiple devices.
- `.d4` bundle export/import (zip recipe + Parquet + metadata hash).
- Optional Swarm experiments (WebRTC sharing with reputation scores).

**Exit Criteria**
- Marketplace GMV covers hosting costs.
- At least two devices syncing the same project with conflict-free merges.

---

## Cross-Cutting Work (Ongoing)
- **Acid Test Video Library:** Screen-record the 25 competitive prompts against Claude/Gemini/ChatGPT to create "Physics Wall" marketing assets.
- **Telemetry & QA:** Maintain TTIP regression suite on M2 Air + RTX 3060. Monitor crash reports, WebGPU compatibility.
- **Docs & Community:** Keep VISION/README aligned, publish recipe-building guides, respond to user issues.
- **Security Hygiene:** Dependency scanning, threat modeling (especially around Sidecars + MCP).

---

## Quick Links
- [VISION.md](VISION.md) – Full strategy & personas.
- `docs/checklists/` – Per-phase validation lists (update as phases evolve).
- [CONTRIBUTING.md](CONTRIBUTING.md) – Dev setup, test commands, PR checklist.