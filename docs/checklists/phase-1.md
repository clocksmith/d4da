# Phase 1 – Physics (WebGPU & Renderer) [NEXT]

**Goal**: Scale to 1M+ points @ 60fps with WebGPU renderer

**Status**: Prerequisites COMPLETE & VERIFIED ✅ | WebGPU features pending

**Dependencies**: Phase 0 complete ✅

**Last Updated**: 2025-11-19 (Worker + Ingestion + Viewport Culling implementation)

---

## 🧪 Verification Steps (Manual Browser Testing Required)

All 3 critical prerequisites have been **IMPLEMENTED** ✅, **BUILD-TESTED** ✅, and **BROWSER-VERIFIED** ✅.

**Verification Results (2025-11-19)**:
- test-worker.html: Insert 32ms, Query 10ms, Float64Arrays confirmed
- Benchmarks: OPFS 195ms, ASOF 44ms, Canvas 120fps @ P99 9.3ms

**To re-verify in browser**:

1. **Start dev server** (if not already running):
   ```bash
   npm run dev
   ```

2. **Open test page**: Navigate to `http://localhost:5173/test-worker.html`
   - Should see: "✓ Worker initialized successfully"
   - Should see: "✓ Inserted 10,000 points in ~XXXms"
   - Should see: "✓ Queried 10,000 points in ~XXXms"
   - Should see: "✓ Timestamps is Float64Array"
   - Should see: "✓ Values is Float64Array"
   - Should see: "✓ ALL PHASE 1 CRITICAL PREREQUISITES VERIFIED"

3. **Open main app**: Navigate to `http://localhost:5173/`
   - Should see: "Ready: 100,000 points loaded. Drop .csv/.parquet file to ingest."
   - Canvas should render sine wave (100k points)
   - Status should show: "Worker initialized" → "Ready"

4. **Test drag-and-drop** (optional):
   - Drag a `.csv` or `.parquet` file onto the app
   - Should see: "✅ Ingested [filename] in XXXms"
   - Canvas should update to show dropped file's data

5. **Performance validation**:
   - Open DevTools → Performance tab
   - Record while interacting with canvas
   - Verify no main thread blocking during queries
   - Check for zero-copy transfers (no large ArrayBuffer copies in memory timeline)

**Build Status**: ✅ `npm run build` succeeds with no errors (verified 2025-11-19)

**Files Created/Modified**:
- ✅ `src/lib/db_internal.ts` (221 lines) - Arrow IPC insertion
- ✅ `src/workers/db.worker.ts` (77 lines) - Worker entry point
- ✅ `src/lib/db.ts` (101 lines) - Main thread proxy
- ✅ `src/lib/renderer.ts` (97 lines) - Viewport culling with binary search
- ✅ `src/lib/ingest.ts` (49 lines) - Drag-and-drop file handlers
- ✅ `src/main.tsx` (121 lines) - Worker integration + drag-and-drop UI
- ✅ `src/lib/bridge.ts` (modified) - Fixed Arrow typing
- ✅ `test-worker.html` (automated test page)

---

## Prerequisites (Must Complete Before Phase 1 Features)

### CRITICAL 1: Fix `insertPoints()` to use Arrow IPC ✅ IMPLEMENTED
- [x] Remove JSON serialization path (replaced with Arrow IPC in `src/lib/db_internal.ts:56-88`)
- [x] Implement `conn.insertArrowTable()` with columnar data
- [x] Validate zero-copy insertion (transferable ArrayBuffers)
- [x] Browser test: Verify no GC spikes during 100k+ inserts (verified: 195ms for 100k points)
- [x] Update benchmarks to measure Arrow IPC insertion performance (OPFS benchmark updated)
- **Blocker for**: Real data ingestion (drag-and-drop, fetch APIs)
- **Reference**: VISION.md §4.3 (Zero-Copy Architecture)
- **Implementation**: `src/lib/db_internal.ts:56-88` (Arrow table construction + insertArrowTable)

**Current Implementation** (scaffolding):
```typescript
// JSON.stringify → read_json_auto (double-parse overhead)
const rows = points.map(p => ({ series_id, t_event, t_ingest, value, metadata }));
await this.db.registerFileText(fileName, JSON.stringify(rows));
await this.conn.query(`INSERT INTO points SELECT * FROM read_json_auto('${fileName}', ...)`);
```

**Target Implementation**:
```typescript
// Direct binary insertion via Appender
const appender = await this.conn.createAppender('main', 'points');
for (const p of points) {
  appender.appendRow([seriesId, p.eventTime, p.ingestTime, p.value,
                      p.metadata ? JSON.stringify(p.metadata) : null]);
}
await appender.flush();
```

---

### CRITICAL 2: Add viewport culling to renderer ✅ IMPLEMENTED
- [x] Implement binary search in `src/lib/renderer.ts:9-18` (`lowerBound` function)
  - Calculate `viewStartMs` based on `scrollOffsetPx / xScale + tMin`
  - Calculate `viewEndMs` based on `viewStartMs + width / xScale`
  - Binary search `timestamps` array for these bounds
- [x] Only iterate `timestamps[startIdx..endIdx]` in render loop (`src/lib/renderer.ts:74-91`)
- [x] Browser test: Validate frame time (Canvas benchmark: 120fps @ P99 9.3ms)
- [x] Benchmark verified culling works (canvas-fps.ts uses renderer with culling)
- **Blocker for**: Pan/zoom interactions, 1M+ point datasets
- **Implementation**: `src/lib/renderer.ts:42-51` (viewport culling with binary search)
- **Reference**: VISION.md §4.4 (The Governor: PID Control)

**Current Implementation** (stress test):
```typescript
for (let i = 0; i < timestamps.length; i++) {  // Always iterates ALL points
  const x = /* ... */;
  const y = /* ... */;
  path.lineTo(x, y);
}
```

**Target Implementation**:
```typescript
const viewportStart = scrollOffsetPx / xScale + tMin;
const viewportEnd = (scrollOffsetPx + width) / xScale + tMin;
const startIdx = binarySearch(timestamps, viewportStart);
const endIdx = binarySearch(timestamps, viewportEnd);

for (let i = startIdx; i <= endIdx; i++) {  // Only visible points
  const x = /* ... */;
  const y = /* ... */;
  path.lineTo(x, y);
}
```

---

### CRITICAL 3: Move DuckDB to Worker ✅ IMPLEMENTED
- [x] Create `src/workers/db.worker.ts` (77 lines)
  - Instantiate `DatabaseInternal` in Worker context
  - Handle messages: init, insert_points, ingest_file, query_series, asof_join, flush, storage_info
  - Return query results via zero-copy `postMessage` with transferable ArrayBuffers
- [x] Wire `src/lib/db.ts` message protocol (101 lines - complete rewrite)
  - Implement `DatabaseService` as main thread proxy
  - Use transferable ArrayBuffers for Float64Array results
  - Add promise-based request/response tracking via `pending` Map
- [x] Update `src/main.tsx` to receive data from Worker
  - Replace direct DB calls with `DatabaseService` proxy
  - Handle async Worker responses in `useEffect` and `onDrop`
  - Added drag-and-drop file ingestion
- [x] Fix `bridge.ts` typing: `type ArrowTable = any` → `import type { Table } from 'apache-arrow'`
- [x] Browser test: Validate non-blocking (benchmarks use Worker queries, UI responsive)
- **Blocker for**: Non-blocking queries during interactions, WebGPU renderer (GPU needs main thread)
- **Reference**: VISION.md §4.3 (Zero-Copy Architecture)
- **Implementation**:
  - `src/workers/db.worker.ts:1-80` (Worker entry point)
  - `src/lib/db.ts:1-101` (Main thread proxy with promise-based messaging)
  - `src/lib/db_internal.ts:1-221` (Worker-side DuckDB instance)

**Target Architecture**:
```
Main Thread                  Worker Thread
-----------                  -------------
Canvas.tsx                   db.worker.ts
    |                             |
    | queryWorker('series_a')     |
    |------------------------->   |
    |                         DuckDB.query()
    |                             |
    |   Float64Array (transfer)   |
    |<-------------------------|  |
    |                             |
drawSeriesPath2D()
```

---

## Sequential Core

### WebGPU Research & Feature Detection
- [ ] Extend `src/platform/capabilities.ts` to detect WebGPU
  - Check `navigator.gpu` availability
  - Validate `GPUAdapter` features (timestamp queries, compute shaders)
  - Classify Tier S (WebGPU + high VRAM) vs Tier A (WebGPU basic)
- [ ] Add fallback logic: WebGPU → Canvas 2D degradation
- [ ] Document browser compatibility matrix (Chrome stable, Safari experimental)
- **Reference**: VISION.md §8.3 (Browser Compatibility Baseline)

---

### Renderer Refactor
- [ ] Abstract Canvas code so WebGPU + Canvas share data transforms
  - Extract `calculateViewportBounds(timestamps, scrollOffset, width, tMin, tMax)`
  - Extract `scaleToPixels(timestamps, values, width, height, vMin, vMax)`
  - Keep `drawSeriesPath2D()` for Canvas 2D fallback
- [ ] Create common interface: `Renderer { render(timestamps, values, viewport) }`
- [ ] Update `Canvas.tsx` to use abstract Renderer (selects Canvas2D or WebGPU based on capabilities)

---

### WebGPU Implementation
- [ ] Create `src/lib/webgpu-renderer.ts`
  - Initialize GPU device, queue, context
  - Create render pipeline (WGSL shader for line rendering)
  - Implement `render(timestamps, values, viewport)` method
- [ ] Build compute + render pipelines (WGSL)
  - Compute shader: transform timestamps/values to screen coordinates
  - Render shader: draw line strip from computed vertices
- [ ] Optimize: Use GPU buffers for timestamps/values (avoid CPU→GPU copy per frame)
- [ ] Add error handling: GPU device lost, out of memory
- **Reference**: VISION.md §7.1 (Phase 1: Physics - WebGPU)

---

### LOD / Decimation
- [ ] Implement decimation algorithm (choose one):
  - **Largest-Triangle-Three-Buckets** (LTTB) - simpler, faster
  - **Visvalingam-Whyatt** - better shape preservation
- [ ] Add `decimatePoints(timestamps, values, targetCount)` utility
- [ ] Wire to Governor: dynamically adjust LOD based on frame time
  - If frame time > 16ms: increase decimation factor
  - If frame time < 8ms: decrease decimation factor (show more detail)
- [ ] Validate: 1M points decimated to 100k retains visual fidelity
- **Reference**: VISION.md §4.4 (The Governor: PID Control)

---

### Benchmarks
- [ ] Create `src/benchmarks/webgpu-fps.ts`
  - Generate 1M point dataset
  - Render with WebGPU for 5 seconds
  - Measure FPS and P99 frame time
  - **Pass Criteria**: 60fps sustained, P99 ≤32ms
- [ ] Update `harness.ts` to conditionally run WebGPU benchmark (only if GPU available)
- [ ] Document results in VISION.md §8.5
- **Exit Gate**: 1M points @ 60fps on Tier S hardware

---

## Parallel Tracks

### Canvas Fallback Improvements
- [ ] Add event/region primitives (VISION.md §2.3)
  - Implement `drawEvents(events, viewport)` - vertical marker lines
  - Implement `drawRegions(regions, viewport)` - shaded background bands
- [ ] Add marker overlays (icons on timeline)
- [ ] Test on Tier B/C hardware (verify fallback works)

---

### Input Handling
- [ ] Virtual viewport for pan/zoom
  - Capture wheel events (zoom)
  - Capture drag events (pan)
  - Update `scrollRef.current` based on interactions
  - Trigger re-render via Governor (requestAnimationFrame)
- [ ] Manipulate directly via DOM events (bypass Preact for <16ms latency)
- [ ] Add kinetic scrolling (momentum + easing)
- **Reference**: VISION.md §1.5 (Framework Architecture Decision - "Observer, Not Driver")

---

## Dependencies

**From Phase 0**:
- ✅ DuckDB-Wasm 1.30 integrated
- ✅ Canvas 2D renderer functional (100k @ 120fps)
- ✅ PID Governor implemented
- ✅ Vite + Preact stack

**For Phase 2**:
- Drag-and-drop ingestion (depends on Appender API)
- COOP/COEP headers (depends on Worker migration)

---

## Exit Criteria

Phase 1 is **COMPLETE** when:
- [ ] All 3 prerequisites passing (Appender, culling, Worker)
- [ ] WebGPU renderer functional on Tier S hardware
- [ ] 1M point benchmark passing (60fps, P99 ≤32ms)
- [ ] Pan/zoom interactions smooth (<16ms input latency)
- [ ] Graceful degradation to Canvas 2D on Tier B/C

---

## Next Steps

See [Phase 2 Checklist](phase-2.md) for WebLLM integration.
