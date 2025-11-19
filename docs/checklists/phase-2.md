# Phase 2 – Intelligence (Commandstream + WebLLM)

**Goal**: Natural language query interface with local LLM inference

**Status**: Pending Phase 1 completion

**Dependencies**: Phase 1 complete (Worker-based queries, WebGPU renderer)

---

## Sequential Core

### Intent Parser
- [ ] **Regex grammar → AST builder** (`src/lib/parser.ts`)
  - Define query grammar (e.g., `btc vs rain`, `price(lumber) vs count(housing_starts) lag(6m)`)
  - Tokenize input string
  - Build Abstract Syntax Tree (AST) from tokens
  - Validate AST structure (syntax errors)
- [ ] **Add validation layer**
  - Check series IDs exist in database
  - Validate metric types (price, count, rate, etc.)
  - Validate operations (lag, correlation, normalize)
- [ ] **Create QueryAST type** (already defined in `src/lib/types.ts:56`)
  - Wire to DuckDB query generator
- **Reference**: VISION.md §2.2 (Semantic Convergence), §5.0 (The Query Corpus)

**Example**:
```typescript
// Input: "btc vs rain lag(7d)"
// AST: {
//   sources: [
//     { id: 'coingecko:btc_usd', alias: 'btc' },
//     { id: 'openmeteo:precip', alias: 'rain' }
//   ],
//   operations: [
//     { type: 'lag', target: 'rain', offsetMs: 604800000 }
//   ]
// }
```

---

### Command Palette UI
- [ ] **Create minimal overlay** (`src/components/CommandPalette.tsx`)
  - Keyboard shortcut to open (Cmd+K / Ctrl+K)
  - Text input field (autofocus)
  - Real-time AST validation feedback
  - Autocomplete for series IDs / operations
- [ ] **Decide: Preact or vanilla DOM?**
  - Vanilla: <5ms input latency, matches "Observer, Not Driver" pattern
  - Preact: Easier state management, acceptable for non-critical UI
- [ ] **Wire to Intent Parser**
  - Parse input on every keystroke
  - Display syntax errors inline
  - Show preview of generated SQL query (debug mode)
- **Reference**: VISION.md §2.1 (Metaphor: The Text Editor for Reality)

---

### LLM Integration
- [ ] **Research WebLLM compatibility**
  - Evaluate [WebLLM](https://github.com/mlc-ai/web-llm) (Llama-3-8B quantized)
  - Check VRAM requirements (Tier S: 8GB+, Tier A: 4-8GB)
  - Validate SharedArrayBuffer requirement (COOP/COEP headers)
- [ ] **Add COOP/COEP headers to Vite config**
  - Required for SharedArrayBuffer (multi-threaded WASM)
  - Update `vite.config.mts` with security headers
- [ ] **Implement grammar-constrained decoding**
  - Use GBNF (Grammar-Based Notation Format) to constrain LLM output
  - Ensure LLM generates valid AST JSON (not raw SQL)
  - Example: `SELECT ... FROM ... ASOF JOIN ... WHERE ...` → AST
- [ ] **Create fallback tiers**:
  - **Tier S**: Local WebLLM (8GB+ VRAM)
  - **Tier A**: Regex-only (no LLM)
  - **Tier B**: Cloud API fallback (optional, user-configured)
- [ ] **Validate AST output**:
  - LLM generates AST → Parser validates → DuckDB executes
  - Never execute raw SQL from LLM (injection risk)
- **Reference**: VISION.md §7.2 (Phase 2: The Intelligence), §8.1 (Technical Limitations Matrix)

---

### Recipe Editor
- [ ] **Create JSON schema form** (`src/components/RecipeEditor.tsx`)
  - Monaco editor or CodeMirror for JSON editing
  - Live preview of recipe execution
  - Validation against recipe schema
- [ ] **Define Recipe schema** (already outlined in VISION.md §2.4):
  ```typescript
  interface Recipe {
    id: string;
    name: string;
    harvester: {
      sources: Array<{ url: string; parser: string }>;
    };
    alignment: {
      joinType: 'asof' | 'inner';
      keys: string[];
      toleranceMs?: number;
    };
    view: {
      colors: Record<string, string>;
      scales: Record<string, 'linear' | 'log'>;
      chartType: 'line' | 'scatter' | 'region';
    };
  }
  ```
- [ ] **Implement recipe import/export**:
  - Share via URL (`d4da.com/r/inflation_lag`)
  - Export as `.json` file
  - Import from user upload
- **Reference**: VISION.md §2.4 (The Recipe System)

---

### Export Pipeline
- [ ] **Allow Parquet/CSV export from DuckDB**
  - Add `exportSeries(seriesId, format: 'parquet' | 'csv')`
  - Use DuckDB `COPY TO` command
  - Download file to user's device
- [ ] **Add export UI**:
  - Context menu on series (right-click)
  - Export button in command palette
  - Batch export (multiple series at once)
- [ ] **Preserve metadata**:
  - Include bi-temporal columns (`t_event`, `t_ingest`)
  - Include provenance info (source URL, ingest timestamp)
- **Reference**: VISION.md §4.1 (The Bi-Temporal Schema)

---

### SQL Sanitization
- [ ] **Audit all SQL generation paths**:
  - Ensure generated queries use parameterization
  - No string concatenation of user input
  - All queries pass through `prepareStatement()`
- [ ] **Add AST validation layer**:
  - Whitelist allowed operations
  - Blacklist dangerous SQL keywords (DROP, DELETE, etc.)
  - Validate all identifiers (series IDs, column names)
- [ ] **Security testing**:
  - Attempt injection via recipe JSON
  - Attempt injection via LLM output
  - Fuzz test parser with malformed input
- **Reference**: VISION.md §8.4 (Security Considerations)

---

## Parallel Tracks

### Capability Guardrails
- [ ] **Distinguish Tier S/A/B/C**:
  - Tier S: WebLLM + WebGPU (8GB+ VRAM)
  - Tier A: Regex-only + WebGPU (4-8GB VRAM)
  - Tier B: Regex-only + Canvas 2D (2-4GB RAM)
  - Tier C: Regex-only + Canvas 2D (degraded mode, <2GB RAM)
- [ ] **Update `src/platform/capabilities.ts`**:
  - Detect VRAM (via `navigator.gpu.requestAdapter()`)
  - Gate WebLLM based on VRAM + SharedArrayBuffer support
  - Graceful degradation messaging ("LLM disabled: insufficient VRAM")
- **Reference**: VISION.md §6.3 (Resilience: The Degradation Matrix)

---

### Telemetry + Metrics
- [ ] **Log parser success rate**:
  - Track: successful parses vs syntax errors
  - Track: which query patterns are most common
- [ ] **Log LLM latency**:
  - Measure: time to generate AST from natural language
  - Target: <2s for Tier S hardware
- [ ] **Log AST errors**:
  - Track: which operations fail most often
  - Track: validation errors (invalid series IDs, etc.)
- [ ] **Privacy**:
  - All telemetry stays local (no upload)
  - Export as JSON for user analysis
- **Reference**: VISION.md §6.4 (Observability & Telemetry)

---

## Prerequisites from Phase 1

**Must be complete before starting Phase 2**:
- ✅ Worker-based queries (required for non-blocking LLM inference)
- ✅ COOP/COEP headers (required for SharedArrayBuffer / WebLLM)
- ✅ Drag-and-drop ingestion (provides test data for recipes)

---

## Exit Criteria

Phase 2 is **COMPLETE** when:
- [ ] Command palette functional (Cmd+K opens, validates input)
- [ ] Regex parser handles 80% of Query Corpus patterns (see VISION.md §5.0)
- [ ] WebLLM generates valid AST on Tier S hardware (<2s latency)
- [ ] Recipe editor can import/export JSON recipes
- [ ] Export pipeline works (Parquet + CSV)
- [ ] No SQL injection vulnerabilities (security audit passing)

---

## Next Steps

See [Phase 3 Checklist](phase-3.md) for P2P Swarm implementation.
