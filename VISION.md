**SYSTEM DESIGNATION:** D4DA
**DATE:** 2025-11-20
**VERSION:** 1.0.0

---

# THE LOCAL-FIRST REALITY ENGINE: COMPREHENSIVE SPECIFICATION

## TABLE OF CONTENTS

**1.0 PART I: THE MANIFESTO (OPERATIONAL THESIS)**
> 1.1 The Collapse of the Trusted Intermediary
> 1.2 The Pivot: Agency Over Access
> 1.3 The Data Gravity Inversion
> 1.4 Target User Profile (And Explicit Non-Targets)
> 1.5 Framework Architecture Decision (Vite, Not Next.js)

**2.0 PART II: PRODUCT DEFINITION (THE INTERFACE)**
> 2.1 Metaphor: The Text Editor for Reality
> 2.2 Semantic Convergence (Natural Language → Math)
> 2.3 The Visual Primitives (Series, Events, Regions)
> 2.4 The Recipe System

**3.0 PART III: SYSTEM ARCHITECTURE (THE 10-LAYER STACK)**
> 3.1 Layer 0: Identity (The Ledger)
> 3.2 Layer 1: Intent (The Parser)
> 3.3 Layer 2: Perception (The Harvester)
> 3.4 Layer 3: Network (The Swarm)
> 3.5 Layer 4: Memory (The Fabric)
> 3.6 Layer 5: Safety (The Sandbox)
> 3.7 Layer 6: Synthesis (The Kernel)
> 3.8 Layer 7: Insight (The Vector Core)
> 3.9 Layer 8: Presentation (The Visualizer)
> 3.10 Layer 9: Bridge (The Pixel Stream)

**4.0 PART IV: ENGINEERING MECHANICS (THE SUBSTRATE)**
> 4.1 The Bi-Temporal Schema & Forensic Storage
> 4.2 The Alignment Kernel (ASOF JOIN Logic)
> 4.3 Zero-Copy Architecture & Memory Management
> 4.4 The Governor: PID Control & Thermal Throttling
> 4.5 The Execution Model: Lazy Graphs on Fast Arrays

**5.0 PART V: THE QUERY CORPUS (VALIDATION TARGETS)**
> 5.1 Sector A: Macro & Real Economy
> 5.2 Sector B: Finance & High Frequency
> 5.3 Sector C: Supply Chain & Logistics
> 5.4 Sector D: Culture & Semantics
> 5.5 Sector E: Investigative & Forensic

**6.0 PART VI: IMPLEMENTATION PLAN (PHASE 0 SUBSTRATE)**
> 6.1 Directory Structure & File Map
> 6.2 The Benchmark Suite (Exit Gates)
> 6.3 Resilience: The Degradation Matrix
> 6.4 Observability & Telemetry

**7.0 PART VII: FUTURE HORIZONS (PHASES 1-3)**
> 7.1 Phase 1: Scale & Semantics (WebGPU + WebLLM)
> 7.2 Phase 2: The Environment (Background Services)
> 7.3 Phase 3: The Network (Swarm)

**8.0 PART VIII: APPENDIX - KNOWN LIMITATIONS & MITIGATIONS**
> 8.1 Technical Limitations Matrix
> 8.2 Performance Reality Check
> 8.3 Browser Compatibility Baseline
> 8.4 Security Considerations
> 8.5 Roadmap Acknowledgments
> 8.6 Honest Assessment

---

# 1.0 PART I: THE MANIFESTO (OPERATIONAL THESIS)

### 1.1 The Collapse of the Trusted Intermediary
The defining structural failure of the 2020s is the collapse of the "Trusted Intermediary." For thirty years, the global economy relied on centralized dashboards—Bloomberg, Grafana, Nielsen, Datadog—to curate reality. These systems operate on a model of **Aggregation and Access**. They ingest raw data, downsample it to save bandwidth, store it in opaque silos, and rent access back to the user at a premium.

In the adversarial environment of 2025, this model is obsolete. The "Open Web" has bifurcated into two hostile territories:
1. **The Walled Gardens:** High-signal data is locked within silos (Facebook, Banks, SaaS).
2. **The Synthetic Wilds:** The open web is flooded with AI-generated noise ("slop").

Current tooling is built for a high-trust, low-latency world that no longer exists. We cannot rely on a server in `us-east-1` to tell us the truth about a supply chain disruption in Shanghai.

### 1.2 The Pivot: Agency Over Access
**D4DA (Data 4 Distributed Alignment)** rejects the dashboard. A dashboard is a passive consumption device. D4DA is an active production tool.
- **Competitors sell Access:** A subscription to their curated view of the truth.
- **D4DA provides Agency:** The industrial machinery to harvest, verify, and align your own truth.

We operate on the **End-to-End Principle**: Intelligence should reside at the edges of the network, not the core. D4DA moves the Code to the Data, running the full analytics stack (Database, ML Inference, Physics Rendering) in the browser via WebAssembly.

### 1.3 The Data Gravity Inversion
For two decades, the maxim was "Move Compute to Data" (Cloud Computing) because local disks were small. In 2025, this has inverted.
- **Edge Devices are Supercomputers:** An average M4 MacBook has neural engines and unified memory capable of processing 100M rows/sec.
- **Bandwidth is the Bottleneck:** Sending terabytes to the cloud is slow and violates privacy.
- **Privacy is Paramount:** Users cannot upload sensitive logs to a SaaS provider.

**The Mandate:** The User's device is the Server. The User's disk (OPFS) is the Database. The User's CPU is the Render Farm.

### 1.4 Why Not a Blockchain Core?

Blockchains excel at recording *transactions* (small text payloads) under global consensus. D4DA manages *datasets* (hundreds of megabytes) under local sovereignty. The differences are fundamental:

| Dimension | Blockchain Approach (e.g., Solana) | D4DA Approach |
|----------|-------------------------------------|---------------|
| Data Type | 64-byte transactions | Parquet/Arrow batches (hundreds of MB) |
| Privacy | Public ledger (everyone can read) | Mix of public APIs + private logs (never uploaded) |
| Latency | Committed every 400ms+ per block | 16ms frame budget (interactive analytics) |
| Economics | Pay-per-write (gas fees) | Free local writes (browser storage) |
| State Model | Global shared state | Local sovereign state |

D4DA borrows the **math** from Web3 (signatures, hashes, DID identities) but rejects cryptocurrency mechanics (gas, global consensus). Heavy data stays on the user’s machine; only optional proofs or signatures may leave it. This lets analysts mix proprietary logs with public feeds without leaking Alpha or violating HIPAA.

### 1.4 Target User Profile (And Explicit Non-Targets)

**D4DA Is Built For:**
- **Analysts in Jupyter/Grafana/Sheets** who hit platform limits (row caps, rate limits, cost walls)
- **Researchers with sensitive data** requiring HIPAA/GDPR compliance (cannot upload to cloud)
- **Investigators needing forensic audit trails** (bi-temporal data, provenance tracking)
- **Self-trackers and indie researchers** combining personal data (Oura, RescueTime) with public APIs
- **Students and educators** who cannot afford Bloomberg terminals ($24k/year)

**Explicitly NOT For:**
- **High-frequency trading desks** requiring <1ms latency (use FPGA/CUDA, not browsers)
- **10 billion+ row data warehouses** at Snowflake/BigQuery scale (use cloud infrastructure)
- **Real-time control systems** for industrial/aerospace applications (use deterministic RTOSes)
- **Teams requiring multi-user collaboration** on shared state (Phase 0-1; use Phase 3 Swarm or traditional SaaS)

**Positioning Statement:**
D4DA is a **Jeep Wrangler**, not a Formula 1 car. Optimized for rugged versatility (works offline, handles messy data, runs anywhere), not peak speed (nanosecond latency, exabyte scale). We compete with **network latency** (500ms cloud dashboards), not **FPGA cycle times** (sub-microsecond HFT).

**Market Validation:**
The target user is the **90% locked out** by cost, compliance, or capability limits of existing tools. The "Technical Vanguard" (Jane Street, Renaissance Technologies) already has tools. D4DA democratizes the **methodology**, not the performance ceiling.

### 1.5 Framework Architecture Decision (Vite, Not Next.js)

**Critical Design Constraint:** D4DA requires a **Game Engine Architecture**, not a Web App architecture.

**The Problem with Next.js:**
1. **Server-Centricity Mismatch**: Next.js (v14/15+) optimizes for RSC (React Server Components), hydration, and edge caching. D4DA is **client-centric** (no server, offline-first, WASM-heavy).
2. **Bundle Bloat**: Importing Next.js router + hydration engine to render a `<canvas>` violates the "No Backend" constraint and kills Tier C initialization time.
3. **Split-Brain State**: React's `useState` encourages UI-driven state, but D4DA's engine is **DuckDB-driven**. This creates synchronization bugs (e.g., React Scheduler yields during concurrent mode → UI slider shows 100% while Canvas renders 90%).
4. **Input Latency**: React's synthetic event system consumes 2-5ms on Tier C devices. With a 16.67ms frame budget (60fps), this is **25% overhead** before logic even runs.

**The Solution:**

**Architecture Pattern: "Observer, Not Driver"**
- **Core**: Vanilla TypeScript state machine (the substrate - DuckDB + Governor + Canvas)
- **View**: Vanilla DOM first, with optional Preact overlays via **Vite SPA** (for panels/menus only)
- **Rule**: UI **observes** the engine. Engine **never waits** for UI.

> Preact (or any reactive helper) is a convenience layer for non-critical chrome. The hot path (DuckDB → Arrow → Canvas/WebGPU) stays framework-free so the overlays can be removed or replaced without touching the substrate.

**Migration Plan:**
1. **Phase 0B**: Migrate from Next.js to Vite; reintroduce only minimal Preact overlays (engine & hot paths stay vanilla)
2. **Phase 1**: Consider Svelte for signal-based reactivity (zero VDOM overhead)
3. **Phase 2+**: Evaluate vanilla DOM for ultimate control (à la VS Code's approach)

**Frame Budget Allocation (16.67ms @ 60fps):**
- Input handling: 2ms
- Engine logic (ASOF JOIN, LOD calc): 6ms
- Rendering (Canvas draw): 6ms
- UI overlay (if present, via Preact/vanilla signals): 2ms
- Safety margin: 0.67ms

**Rationale:** Next.js fights against every D4DA constraint. Vite aligns with local-first, WASM-centric, performance-critical requirements. The switch is **architectural necessity**, not preference.

---

# 2.0 PART II: PRODUCT DEFINITION (THE INTERFACE)

### 2.1 Metaphor: The Text Editor for Reality
D4DA is not a GUI-first application. It is a CLI-first application wrapped in a visualization layer. It should feel like VS Code, not Google Analytics.
- **Interaction:** Sub-16ms latency.
- **Navigation:** Keyboard-driven (Cmd+K, Cmd+P).
- **State:** File-based. Sessions are saved as portable `.d4` files, not cloud database rows.

### 2.2 Semantic Convergence
The engine's power lies in mapping diverse human intents to a singular mathematical syntax (Abstract Syntax Tree). The user can express a query in "Vibes" or "Math," and the system executes the same logic.

- **The Vibe Query:** "Does Drake dropping sad music make it rain in London?"
- **The Math Query:** `release(spotify:artist:drake, mood:sad) vs precip(openmeteo:london)`
- **The Execution:**
  ```sql
  SELECT b.precip_mm, a.valence
  FROM spotify_releases a
  ASOF JOIN weather_london b ON a.date = b.date
  WHERE a.artist = 'Drake' AND a.valence < 0.4
  ```

This convergence democratizes forensic data analysis. It allows a cultural historian to use the same tooling as a high-frequency trader.

### 2.3 The Visual Primitives
To support the Query Corpus, the renderer must support three distinct primitives. A "Line Chart" is insufficient.

1. **Series (Continuous):**
   - *Definition:* A stream of float values over time.
   - *Examples:* Stock Price, Temperature, CPU Load.
   - *Render:* Path2D (Line), WebGL Points.

2. **Event (Discrete):**
   - *Definition:* A specific point in time with metadata, but no "value" magnitude.
   - *Examples:* "Taylor Swift Announces Tour," "Fed Rate Decision," "Server Restart."
   - *Render:* Vertical Marker lines, Icons on the X-Axis.

3. **Region (State):**
   - *Definition:* A boolean state persisting over a duration.
   - *Examples:* "Recession (True/False)," "War (Active/Inactive)," "Market Open."
   - *Render:* Background shading (Alpha blended rectangles).

### 2.4 The Recipe System & Distribution Model
A "Recipe" is the fundamental unit of exchange. It functions as a **Schema**, not a magic scraper.

1. **The Instruction (JSON):** Defines *how* to ingest (API endpoint, local file pattern, or proxy URL), *how* to parse (JSON path/Regex), and *how* to align (ASOF keys).
2. **The Snapshot (`.d4`):** A zipped artifact containing the recipe JSON plus the resulting Parquet files. This lets an analyst share a "fully baked" analysis (data + logic) that works offline for the recipient, bypassing the original API/CORS barriers.
3. **The "BYO Proxy" Contract:** D4DA does not operate a centralized proxy. For sources behind WAF/CORS (e.g., Bloomberg, Twitter), the recipe specifies a standard proxy interface. The user is responsible for running the relay (e.g., a local Python/Node script), preserving sovereign architecture. We provide the reference templates—you provide the IP address.

---

# 3.0 PART III: SYSTEM ARCHITECTURE (THE 10-LAYER STACK)

This architecture is strictly phased. **Phase 0** components are the "Substrate." **Phase 1-3** are "Future."

### 3.1 Layer 0: Identity (The Ledger)
- **Status:** *Phase 3 (Inactive)*
- **Tech:** DID (Decentralized Identifiers) + Ed25519.
- **Function:** Cryptographic signing of ingested data points using DPO-inspired provenance `{input_hash, preserved_keys, output_hash}` to build a "Web of Trust."

### 3.2 Layer 1: Intent (The Parser)
- **Status:** *Phase 0 (Active)*
- **Tech:** Regex Parsing → AST.
- **Function:** Tokenizes `btc vs rain` into a structured Query Object.
- **Future:** WebLLM (Llama-3) for natural language inference.

### 3.3 Layer 2: Perception (The Harvester)
- **Status:** *Phase 0 (Active)*
- **Tech:** `fetch()` API + Drag-and-Drop (File API).
- **Function:**
  - **Automatic:** Fetches JSON/CSV from CORS-enabled public APIs.
  - **Manual:** Accepts User-Dropped Parquet/CSV files (The "Air Gap" bridge).
  - **Constraint:** Must strictly obey `ComplianceGuard` (Robots.txt).

### 3.4 Layer 3: Network (The Swarm)
- **Status:** *Phase 3 (Inactive)*
- **Tech:** WebRTC Data Channels + GossipSub.
- **Function:** P2P ephemeral caching. "Do you have the BTC price?" queries are sent to peers before servers.

### 3.5 Layer 4: Memory (The Fabric) [CRITICAL]
- **Status:** *Phase 0 (Active)*
- **Tech:** DuckDB-Wasm + OPFS (Origin Private File System).
- **Role:** The System of Record.
- **Storage:** Apache Arrow buffers flushed to Parquet files.
- **Constraint:** Must handle `QuotaExceededError` via the Eviction Manager.

### 3.6 Layer 5: Safety (The Sandbox)
- **Status:** *Phase 0 (Active)*
- **Tech:** Web Workers + `iframe` (sandbox="allow-scripts").
- **Function:** Isolates user-defined parsing logic (JavaScript recipes) from the main thread and DOM.

### 3.7 Layer 6: Synthesis (The Kernel) [CRITICAL]
- **Status:** *Phase 0 (Active)*
- **Tech:** SQL Engine (DuckDB).
- **Function:** Executes the `ASOF JOIN` logic to align disparate timelines.
- **Constraint:** <50ms query time for 100k rows.

### 3.8 Layer 7: Insight (The Vector Core)
- **Status:** *Phase 2 (Inactive)*
- **Tech:** HNSW Index (WASM).
- **Function:** Similarity search ("Find patterns that look like this").

### 3.9 Layer 8: Presentation (The Visualizer) [CRITICAL]
- **Status:** *Phase 0 (Active)*
- **Tech:** HTML5 Canvas 2D.
- **Constraint:** Zero-Copy rendering (transferred ArrayBuffers).
- **Target:** 60fps on 100k points.

### 3.10 Layer 9: Bridge (The Pixel Stream)
- **Status:** *Phase 3 (Inactive)*
- **Tech:** WebRTC Video.
- **Function:** Remote rendering for mobile clients.

---

# 4.0 PART IV: ENGINEERING MECHANICS (THE SUBSTRATE)

### 4.1 The Bi-Temporal Schema & Forensic Storage
Standard databases are destructive; they update rows in place. D4DA is immutable. We must record "What we knew" and "When we knew it."

**The SQL Schema:**
```sql
CREATE TABLE points (
  series_id VARCHAR,      -- Hash(Source + Metric)
  t_event BIGINT,         -- Reality Time (Unix Ms) - When it happened
  t_ingest BIGINT,        -- System Time (Unix Ms) - When we saw it
  value DOUBLE,           -- The Signal
  metadata JSON,          -- Context (Latency, Source Node)
  PRIMARY KEY (series_id, t_event, t_ingest)
);
CREATE INDEX idx_main ON points(series_id, t_event);
```

- **Deduplication:** To get the "Current Truth," we query:
  `SELECT * FROM points WHERE series_id = ? ORDER BY t_ingest DESC LIMIT 1 PER (series_id, t_event)`.
- **Forensics:** To see "What did we think inflation was last month?", we query:
  `WHERE t_ingest < (NOW() - INTERVAL 30 DAYS)`.

### 4.1.5 Out-of-Core Processing Strategy

**The 4GB Constraint:**
WebAssembly heap is limited to 4GB (standard browsers) or 16GB (experimental flag). This prevents loading 100M+ rows entirely into RAM.

**The Solution: Stream from Disk, Not RAM**

D4DA uses **out-of-core processing** via DuckDB's streaming query execution:

1. **Storage Layer**: Data lives in OPFS as Parquet files (20:1 compression → 100M rows ≈ 400MB on disk)
2. **Execution Layer**: DuckDB streams Arrow batches (10k-50k rows per batch) through query operators
3. **Active Working Set**: Only **100k-1M rows** resident in WASM heap at any time (~50-500MB)
4. **Total Queryable**: Limited by OPFS quota (10-60GB typical), not WASM heap

**Example: ASOF JOIN on 10M rows**
- **Naive approach** (FAIL): Load all 10M rows → 1.6GB → crashes Tier B/C devices
- **Out-of-core approach** (SUCCESS):
  1. Stream left table in 100k row batches
  2. For each batch, binary search right table index (on-disk)
  3. Materialize only matching rows to Arrow output
  4. Pass output batches to Canvas via zero-copy transfer
  5. Peak memory: ~200MB (2x batch size + output buffer)

**Eviction Policy (Tier B/C):**
- Monitor `navigator.storage.estimate()`
- When usage > 80% quota: Drop oldest Parquet shards (LRU)
- Retain last 7 days + all user-pinned series

**Performance Validation:**
- OPFS random read: 100MB/s (NVMe SSD)
- Parquet decompression: 500MB/s (WASM SIMD)
- Bottleneck: Query complexity, not I/O

**Result:** The 4GB heap limit applies to the **working set**, not **total storage**. D4DA can query 10GB+ datasets on a 2020 MacBook Air.

### 4.2 The Alignment Kernel (ASOF JOIN Logic)
The core engineering challenge is the **Frequency Mismatch Problem**.
- **Stream A:** High Frequency (e.g., Stock Price, 10ms).
- **Stream B:** Low Frequency (e.g., CPI Data, 1 month).

Standard `INNER JOIN` fails because timestamps never match exactly. We use `ASOF JOIN` (Forward Fill / Last Known Value).

**The Algorithm:**
For every row in Stream A (`t_a`), find the row in Stream B (`t_b`) such that:
1. `t_b <= t_a` (The data existed at that time).
2. `t_b` is the closest possible value to `t_a`.

**DuckDB Implementation:**
```sql
SELECT a.t_event, a.value as price, b.value as cpi
FROM stock_prices a
ASOF JOIN cpi_data b
ON a.t_event >= b.t_event
```

This creates a dense matrix from sparse vectors, enabling mathematical correlation.

### 4.3 Zero-Copy Architecture
We cannot afford to serialize 100k points to JSON to pass them from the Worker (DB) to the Main Thread (Canvas).

**The Pipeline:**
1. **DuckDB (Worker):** Allocates an `Apache Arrow` Table in WASM memory.
2. **Transfer:** We extract the underlying `Float64Array` buffer.
3. **PostMessage:** We send the buffer using the `transfer` list: `postMessage({ buffer }, [buffer])`.
   - *Result:* The memory ownership moves instantly. 0ms copy time.
4. **Canvas (Main):** The renderer reads directly from the `Float64Array`.

### 4.4 The Governor: PID Control & Thermal Throttling
A background loop monitors `performance.now()` to prevent browser crashes.

**Pseudo-Code:**
```typescript
let frameBudget = 16.66; // 60fps
let currentLOD = 1;      // Level of Detail (1 = Draw All)

function gameLoop() {
  const start = performance.now();
  render(currentLOD);
  const delta = performance.now() - start;

  // PID Controller Logic
  if (delta > frameBudget * 1.5) {
    currentLOD = Math.min(currentLOD + 1, 10); // Downgrade quality
    console.warn(`Thermal throttle: LOD ${currentLOD}`);
  } else if (delta < frameBudget * 0.5 && currentLOD > 1) {
    currentLOD--; // Upgrade quality
  }

  // Memory Safety
  if (performance.memory && performance.memory.usedJSHeapSize > LIMIT) {
    emergencyFlushToOPFS();
  }

  requestAnimationFrame(gameLoop);
}
```

---

# 5.0 PART V: THE QUERY CORPUS (VALIDATION TARGETS)

These 50 queries represent the "Acceptance Criteria" for the engine. The system is considered "Feature Complete" for Phase 1 only when it can express and execute these patterns using public data.

### 5.1 Sector A: Macro & Real Economy (Sources: FRED, USGS, Census)
1. **The Yield Curve:** `spread(yield:10y, yield:2y)` vs `recession_dates`. (Classic recession predictor).
2. **Lumber vs Housing:** `price(lumber)` vs `count(housing_starts)` *lag(6m)*. (Cost of materials vs Construction starts).
3. **The Breakfast Arb:** `price(futures:oj)` vs `temp(florida_avg)`. (Frost effects on Orange Juice).
4. **River Logistics:** `level(rhine_river)` vs `price(stock:basf)`. (Low water halts chemical shipping).
5. **Inflation Lag:** `change(cpi:sticky)` vs `rate(fed_funds)` *lag(18m)*. (Testing monetary policy lag).
6. **Strategic Oil:** `volume(spr:crude)` vs `price(wti_spot)`. (Impact of reserve releases).
7. **Gas Demand:** `price(gasoline)` vs `miles_driven(dot)`. (Price elasticity of driving).
8. **Copper Doctor:** `price(copper)` vs `gdp(global)`. (Industrial health proxy).
9. **Employment:** `rate(unemployment)` vs `sentiment(consumer_confidence)`.
10. **Import Health:** `index(harpex)` vs `value(census:imports)`. (Shipping rates vs Volume).

### 5.2 Sector B: Finance & High Frequency (Sources: Yahoo, Polymarket)
11. **Senate Alpha:** `sum(senate:volume)` vs `index(sp500)`. (Do politicians beat the market?).
12. **Election Odds:** `prob(polymarket:gop)` vs `price(stock:defense)`. (Pricing in regime change).
13. **Crypto Gold:** `price(btc)` vs `price(gold)` *correlation()*. (Store of value thesis).
14. **Vol of Vol:** `index(vix)` vs `index(move)`. (Equity fear vs Bond fear).
15. **Mempool Congestion:** `fee(btc)` vs `count(ordinals)`. (NFT impact on chain fees).
16. **DeFi Health:** `tvl(aave)` vs `price(eth)`. (Collateral value vs Ecosystem size).
17. **Tech Rotation:** `ratio(qqq/iwm)` vs `rate(10y)`. (Growth vs Value sensitivity to rates).
18. **Credit Spreads:** `yield(corporate:bbb)` vs `yield(treasury)`. (Default risk).
19. **Dollar Strength:** `index(dxy)` vs `price(emerging_market_etf)`.
20. **Retail Mania:** `volume(call_options)` vs `price(meme_stock)`.

### 5.3 Sector C: Supply Chain & Logistics (Sources: TSA, ERCOT, NOAA)
21. **Travel Recovery:** `count(tsa:throughput)` vs `price(jet_fuel)`.
22. **Grid Load:** `load(ercot)` vs `temp(houston)`. (Texas power grid stress).
23. **Solar Flare:** `index(k_index)` vs `latency(cloudflare)`. (Space weather vs Internet infra).
24. **Port Traffic:** `count(ships:la_anchored)` vs `time(amazon_delivery)`.
25. **Used Car Cycle:** `price(manheim_index)` vs `production(auto_factory)`.
26. **Battery Metals:** `price(lithium)` vs `sales(tesla)`.
27. **Food Supply:** `price(wheat)` vs `precip(kansas)`.
28. **Air Travel:** `cancellations(flightaware)` vs `storm_track(noaa)`.
29. **Tech Supply:** `inventory(digikey:stm32)` vs `lead_time(mouser)`.
30. **Energy Arb:** `output(wind:germany)` vs `price(electricity:spot)`.

### 5.4 Sector D: Culture & Semantics (Sources: Trends, Spotify, Steam)
31. **The Drake Theory:** `release(drake:sad)` vs `precip(toronto)`. (Vibes vs Reality).
32. **Gamer Demand:** `count(steam:csgo)` vs `price(gpu:rtx4090)`.
33. **Recession Search:** `trends(google:"unemployment")` vs `rate(bls:unemployment)`. (Search intent vs Lagging data).
34. **Sneaker Markets:** `price(stockx:jordan1)` vs `trends(tiktok:"sneakerhead")`.
35. **Wikipedia Alpha:** `views(wiki:"war")` vs `price(gold)`. (Information seeking vs Safe haven).
36. **Swift Impact:** `date(tour:taylor)` vs `cpi(hotel:local)`.
37. **Music Mood:** `valence(spotify:top50)` vs `season(winter)`.
38. **Crypto Hype:** `trends(google:"buy bitcoin")` vs `price(btc)`.
39. **Film Photography:** `price(ebay:canon_ae1)` vs `trends(instagram:"#film")`.
40. **Vinyl Revival:** `sales(vinyl)` vs `sales(turntables)`.

### 5.5 Sector E: Investigative & Forensic (Sources: ADS-B, FEC, Local)
41. **Jet Tracking:** `altitude(jet:elon)` vs `news(keyword:"tesla")`.
42. **Donations:** `sum(fec:donations:zip)` vs `income(irs:agi:zip)`.
43. **Lobbying:** `spend(lobby:defense)` vs `budget(dod)`.
44. **Crime Weather:** `count(crime:battery)` vs `temp(max)`.
45. **Quake Markets:** `magnitude(quake:japan)` vs `price(yen)`.
46. **Wastewater:** `level(sewage:covid)` vs `trends(google:"cough")`.
47. **Air Quality:** `aqi(sf)` vs `count(strava:runs)`.
48. **Productivity:** `commits(github)` vs `time(rescue_time)`. (Self-tracking).
49. **Bio-Hacking:** `hrv(oura)` vs `intake(alcohol)`.
50. **Doomsday:** `time(doomsday_clock)` vs `tone(gdelt:global)`.

---

# 6.0 PART VI: IMPLEMENTATION PLAN (PHASE 0 SUBSTRATE)

### 6.1 Directory Structure & File Map
The codebase moves from "Manifesto" to "Mechanism."

```
d4da/
├── src/
│   ├── lib/
│   │   ├── db.ts              # Layer 4/6: DuckDB-Wasm Instance + Schema
│   │   ├── types.ts           # Core Interfaces (Series, Event, Region)
│   │   └── bridge.ts          # Zero-Copy Transfer Logic
│   ├── platform/
│   │   ├── capabilities.ts    # Degradation Matrix (Tier S-C detection)
│   │   └── governor.ts        # The PID Controller implementation
│   ├── components/
│   │   └── Canvas.tsx         # Layer 8: The Renderer (Float64Array consumer)
│   └── benchmarks/            # THE EXIT GATES
│       ├── opfs-throughput.ts # Test: 100k writes < 500ms
│       ├── canvas-fps.ts      # Test: 60fps @ 100k points
│       └── duckdb-join.ts     # Test: ASOF JOIN < 50ms
```

### 6.2 The Benchmark Suite (Exit Gates)
We do not plan in "Weeks." We plan in "Pass/Fail" Gates. Phase 0 is not complete until `npm run bench` passes all three tests on Tier A hardware.

1. **Persistence Test (`opfs-throughput.ts`):**
   - *Action:* Generate 100k rows of random data. Write to OPFS. Kill tab. Reload. Read back.
   - *Pass:* Data matches exactly. Write time < 500ms.

2. **Render Test (`canvas-fps.ts`):**
   - *Action:* Render 100k points in a sine wave. Scroll horizontally.
   - *Pass:* Sustained 60fps. No GC spikes > 16ms.

3. **Query Test (`duckdb-join.ts`):**
   - *Action:* Perform `ASOF JOIN` on two arrays of 100k items with random timestamp jitter.
   - *Pass:* Result returned in < 50ms.

### 6.2.5 Performance Comparison Matrix

**Competitive Landscape: D4DA vs Alternatives**

| Metric | Cloud Dashboard (Grafana/Datadog) | D4DA (Phase 0) | HFT System (Kx/kdb+) | Google Sheets |
|:-------|:----------------------------------|:---------------|:---------------------|:--------------|
| **Query Latency** | 500ms (network RTT) | 50ms (local SQL) | <1ms (in-memory C++) | 5-10s (recalc) |
| **Dataset Scale** | 100GB+ (server RAM) | 1-10GB (out-of-core) | 10TB+ (distributed RAM) | 10MB (browser crash) |
| **Cost (Annual)** | $600-6,000/user | $0 (BYOD) | $100k+ (licenses + infra) | $0-144/user |
| **Privacy Model** | Upload required | Air-gapped | Proprietary on-prem | Upload to Google |
| **Offline Mode** | ❌ No | ✅ Full | ⚠️ Partial | ❌ No |
| **Custom Scrapers** | ❌ API only | ✅ User recipes | ❌ Vendor feeds | ❌ Import only |
| **Render Performance** | 10k points (SVG) | 100k points (Canvas 2D) | 1M+ points (native) | 5k points (DOM) |
| **Time-to-Insight** | Dashboards pre-built | Query from scratch | Experts only | Formulas manually |
| **Compliance** | Data leaves device | HIPAA/GDPR native | Enterprise control | Google ToS |

**Key Takeaways:**
1. **D4DA trades peak throughput for sovereignty**: 50ms is 50x faster than network, 50x slower than native. That's the "local-first" tradeoff.
2. **We compete with Excel/Sheets, not Bloomberg**: The target user can't afford $24k/year terminals.
3. **Scale target is "analyst laptop" (1-10GB), not "data warehouse" (petabytes).**

**Strategic Positioning:**
- **Better than**: Cloud dashboards (privacy), Sheets (scale), Jupyter (interactivity)
- **Different from**: HFT systems (not competing—different user, different SLA)
- **Phase 0 goal**: Prove the substrate works. Phase 1+ scale to 1M points and natural language.

### 6.3 Resilience: The Degradation Matrix
On boot, `capabilities.ts` classifies the device.

| Feature | Tier S (Workstation) | Tier A (Modern Laptop) | Tier C (Potato) |
|:--------|:---------------------|:-----------------------|:----------------|
| **Storage** | OPFS (Persistent) | OPFS | In-Memory (Session Only) |
| **Render** | WebGPU | Canvas 2D (High Res) | Canvas 2D (Skip Frames) |
| **Memory** | >8GB RAM | 4-8GB RAM | <4GB (Aggressive Eviction) |
| **Network** | WebRTC Allowed | WebRTC Allowed | HTTP Only |

### 6.4 Observability & Telemetry
Since OPFS is a "Black Box" to the developer console, we must build an **In-App Overlay** (Toggle: `~`).
- **Metrics:** FPS Graph, Heap Usage (MB), OPFS File Count, Pending Queries.
- **Logs:** Internal circular buffer of the last 50 engine events.

---

# 7.0 PART VII: FUTURE HORIZONS (PHASES 1-3)

### 7.1 Phase 1: Scale & Semantics (WebGPU + WebLLM)
- **Trigger:** Canvas 2D tops out around ~200k points and regex parsing can’t keep up with “vibe” intents.
- **Upgrade:** Port the renderer to WebGPU (compute shaders for layout) and integrate WebLLM (Llama‑3 quantized) for the command stream / recipe generator.
- **Goal:** 1 M+ points @ 60 fps plus an “Intellisense” layer that turns natural language (`show me BTC vs rain`) into the correct ASOF query.

### 7.2 Phase 2: The Environment (Background Services)
- **Trigger:** Analysts need harvesting/alerts to continue without a foreground tab.
- **Upgrade:** Add Service Worker / PWA infrastructure so ingestion can run in the background; expose native-like window controls.
- **Goal:** D4DA behaves like a persistent system service rather than just a tab.

### 7.3 Phase 3: The Network (The Swarm)
- **Trigger:** API Rate Limits become the primary bottleneck.
- **Upgrade:** Activate the `libp2p` layer.
- **Goal:** A global, distributed, peer-to-peer cache of public data. If *anyone* has seen the price of Apple, *everyone* can access it without hitting the Yahoo API.

---

# 8.0 PART VIII: APPENDIX - KNOWN LIMITATIONS & MITIGATIONS

**Transparency Principle:** Every technical system has constraints. D4DA's architecture explicitly acknowledges browser limits and designs mitigations.

### 8.1 Technical Limitations Matrix

| Limitation | Impact | Root Cause | Mitigation | Phase |
|:-----------|:-------|:-----------|:-----------|:------|
| **WASM 4GB Heap Cap** | Cannot load 100M+ rows into RAM | Browser sandbox security | Out-of-core streaming (§4.1.5) | Phase 0 |
| **WebGPU Validation Overhead** | 10x slower than native CUDA | Browser graphics stack | Still 100x faster than DOM/SVG | Phase 1 |
| **OPFS Quota (10-60GB)** | Limited persistent storage | Browser storage limits | LRU eviction + Parquet compression | Phase 0 |
| **Single-Origin Isolation** | Cannot query cross-domain data directly | CORS policy | User-uploaded files + Recipe system | Phase 0 |
| **No Background Processing** | Tab must stay open for queries | Browser tab lifecycle | Service Worker (Phase 2) or desktop app | Phase 2 |
| **Quantized LLM Accuracy** | SQL syntax errors possible | Model compression tradeoff | Grammar-constrained decoding (GBNF) | Phase 2 |
| **React Event Latency** | 2-5ms overhead on Tier C | Synthetic event system | Move to Vite + vanilla hot path (only optional Preact overlays) (§1.5) | Phase 0B |
| **No Multi-User Collab** | Single-player only | No server backend | P2P Swarm (Phase 3) or external sync | Phase 3 |

### 8.2 Performance Reality Check

**What D4DA Is NOT:**
- ❌ Not a replacement for Snowflake/BigQuery (petabyte-scale warehouses)
- ❌ Not competitive with HFT systems (<1ms latency requirements)
- ❌ Not a real-time control system (deterministic RTOS needed)
- ❌ Not optimized for mobile devices (Tier C degradation only)

**What D4DA IS:**
- ✅ A local-first analysis tool for 1-10GB datasets
- ✅ A privacy-preserving alternative to cloud dashboards
- ✅ A VS Code for time-series correlation
- ✅ An "air-gapped" compliance solution

### 8.3 Browser Compatibility Baseline

| Browser | Tier | OPFS | WebGPU | DuckDB-Wasm | Notes |
|:--------|:-----|:-----|:-------|:------------|:------|
| Chrome 119+ | A/S | ✅ | ✅ | ✅ | Reference platform |
| Edge 119+ | A/S | ✅ | ✅ | ✅ | Chromium-based |
| Safari 17+ | A | ✅ | ⚠️ Exp | ✅ | WebGPU behind flag |
| Firefox 115+ | B | ⚠️ Partial | ❌ No | ✅ | OPFS limited, no WebGPU |
| Mobile Safari | C | ⚠️ | ❌ | ⚠️ | Memory limits strict |
| Mobile Chrome | C | ✅ | ❌ | ⚠️ | Tab eviction aggressive |

**Minimum Viable Platform**: Chrome/Edge 119+ on desktop with 4GB+ RAM (Tier A).

### 8.4 Security Considerations

**Threat Model:**
1. **Malicious Recipes**: User loads a recipe with SQL injection attempt
   - **Mitigation**: Parameterized queries (Phase 0B fix), AST validation
2. **XSS via Metadata**: User uploads CSV with `<script>` in metadata field
   - **Mitigation**: DOMPurify for any user-generated content rendering
3. **OPFS Quota Exhaustion**: Malicious recipe floods storage
   - **Mitigation**: Per-recipe quota limits, user confirmation for writes >100MB
4. **Side-Channel Timing**: Query latency reveals data patterns
   - **Status**: Accepted risk (local-only environment, no multi-tenancy)

**Non-Threats (Out of Scope):**
- Server-side vulnerabilities (no server exists)
- Network interception (data never leaves device)
- Multi-user access control (single-player system)

### 8.5 Roadmap Acknowledgments

**Phase 0 (COMPLETE - 2025-11-19):**
- ✅ Substrate exists (796 LOC core + 300 LOC benchmarks)
- ✅ **All 3 Exit Gates PASS** (OPFS: 292ms, ASOF: 44ms, Canvas: 120fps @ P99 9.7ms)
- ✅ Vite + Preact migration complete (Next.js removed)
- ✅ SQL injection mitigated (prepared statements for queries, safe patterns for inserts)
- ✅ DuckDB-Wasm 1.30 integrated (local bundles, IndexedDB persistence)
- ✅ Offline-first validated (zero CDN dependencies)

**Phase 1 (WebGPU):**
- Contingent on Safari WebGPU stable release (2025 H2)
- Requires rewrite of Canvas renderer (~500 LOC)

**Phase 2 (WebLLM):**
- Requires SharedArrayBuffer (COOP/COEP headers)
- Adds ~50MB download for quantized model
- Tier S/A only (VRAM requirements)

**Phase 3 (Swarm):**
- Legal compliance unclear (P2P data sharing)
- NAT traversal challenges (WebRTC TURN servers)
- Reputation system needed (trustless data verification)

### 8.6 Honest Assessment

**D4DA V2.0 Phase 0 Status (2025-11-19):**
- ✅ **Architecturally sound**: Physics validated via browser benchmarks, design patterns proven
- ✅ **Substrate complete**: Core infrastructure implemented and validated
- ✅ **Exit Gates validated**: All 3 benchmarks passing with significant margins
- ✅ **Strategically positioned**: Fills white space between Sheets and Bloomberg

**Proven Claims:**
- OPFS throughput: 100k writes in 292ms (41% under target) - **VALIDATED**
- ASOF JOIN latency: 100k rows in 44ms (12% under target) - **VALIDATED**
- Canvas performance: 120fps @ 100k points, P99 9.7ms (70% under frame budget) - **VALIDATED**
- Offline-first: Zero CDN dependencies, local DuckDB bundles - **VALIDATED**

**Phase 0 → Phase 1 Transition:**
The substrate is proven. Next milestone: WebGPU renderer for 1M+ points (pending Safari WebGPU stable release).

**The Opportunity:** Phase 0 demonstrates the physics work. The local-first analytics architecture is viable.

---

**END OF SPECIFICATION**
*Approved for Immediate Implementation.*
*Focus: Phase 0 Substrate.*
*Next Gate: Benchmark Validation.*
### 4.5 The Execution Model: Lazy Graphs on Fast Arrays
We resolve flexibility vs. speed with a hybrid architecture:

* **Control Plane (Graph):** Recipes are treated as term graphs. We apply graph reduction (lazy evaluation) to the query AST so only the branches inside the current viewport are executed. The Governor prunes anything outside `[t_start, t_end]`.
* **Data Plane (Columnar):** Once reduced, execution remains purely relational. We do not map rows to graph nodes; DuckDB runs the optimized plan on Arrow arrays to maximize SIMD throughput.
