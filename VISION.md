# D4DA v1.0: Vision & Execution Guide

**"The Curiosity Engine"**
**Date:** 2025-11-21

---

## 1. The Vision: Bridging the Curiosity Gap

### What is D4DA?
**D4DA** (D4DA 4 Distributed/Direct Alignment) is a **High-Fidelity Curiosity Engine**. It is a local-first reality engine that empowers any individual to harvest, verify, and mathematically align the world's chaotic signals without intermediaries, latency, or censorship.

### The Problem
Curiosity is stalled by friction. Millions of people have hunches about how their world connects—specifically how events unfold over time—but lack the tools to prove them.
*   *"Does the price of Bitcoin drop when it rains in NYC?"*
*   *"Did my Spotify 'Sad Mix' listening spike during the exact weeks my portfolio crashed?"*
*   *"Is the subway actually slower on days when local political scandals trend on Twitter?"*

To answer these high-frequency, time-series questions today, you have to hunt down the data manually, fight with messy CSV timestamps, and write custom Python code to align them. **Cloud LLMs (ChatGPT/Claude)** are great at writing the code, but they can't execute it on massive local datasets, and they force you to upload your private life (health, finances) to a server just to see a chart.

### The Solution
D4DA replaces the friction of coding with a simple recursive loop: **Retrieve, Align, Render.**
1.  **Retrieve:** An autonomous "Harvester Swarm" (sidecar scripts or agents) fetches raw data from disparate silos (APIs, logs, disks).
2.  **Align:** The engine mathematically stitches timelines that don't match (e.g., aligning 1-minute crypto ticks with hourly weather reports) using a Bi-Temporal Fabric.
3.  **Render:** You explore the result instantly using a Physics-Grade Visualizer, seeing raw data points rather than downsampled averages.

### Why It Hasn't Been Solved
Existing tools fail to bridge the gap between ease-of-use and fidelity:
1.  **The Warehouse Trap (Snowflake, Tableau):** These tools are built for aggregation. They downsample data to run in a web browser, smoothing out the micro-crashes and outliers that define modern volatility. They are designed for monthly reports, not second-by-second exploration.
2.  **The Generative Trap (ChatGPT, Claude):** While LLMs can write Python code, they are brittle for this task. Asking an LLM to "fetch, clean, and plot" 10 million rows involves a long, error-prone loop of code generation and execution. D4DA uses LLMs strictly for intent (understanding what you want), while the heavy lifting—alignment and rendering—is handled by optimized, pre-compiled local code.
3.  **The Silo Problem:** Your data is fragmented. Health data lives in Oura; finance data in Yahoo; weather data in NOAA. No tool exists to simply "grab and stitch" these sources locally for a quick gut-check without moving the data to a central cloud.

---

## 2. The Audience & Go-To-Market

We serve two distinct personas with one unified architecture.

### Persona A: The Vigilant Explorer (Consumer / Browser)
*   **Who:** Crypto Natives, Bio-hackers, Independent Researchers, "Preppers."
*   **Job to be Done:** **"I need to be ready."** They don't just want to "see" data; they want to spot the crisis or the alpha before the news reports it. They track volatility in health, wealth, and macro-structure.
*   **Market Size:** High Volume / Low LTV. Target reach: ~100k active users.
*   **Key Channels:**
    *   **Communities:** r/DataIsBeautiful (Visualization), r/QuantifiedSelf (Health), Kaggle Competitions, Obsidian Forums (PKM).
    *   **Amplification:** Tech YouTubers (Hardware reviews), Crypto Newsletters, "Quantified Self" bloggers.
*   **The Experience (Standard Mode):**
    *   **Instant Access (Web-First):** The Explorer experience launches as a browser-based SPA (Vite + DuckDB-Wasm). No installation required. Users can instantly verify a hunch by clicking a link.
    *   **Zero Setup:** Comes with a **"Crisis Alpha" Starter Pack** (Bitcoin, Gold, Energy Prices, Global Supply Chain Pressure Index) hosted as efficient Parquet streams, so the canvas is never blank.
    *   **Low Friction:** Uses a built-in offline Command Bar for natural language queries (no API keys required).

### Persona B: The Sovereign Operator (The Professional / Desktop)
*   **Who:** Hedge Fund Quants, Logistics Planners, Intelligence Analysts, Forensic Accountants.
*   **Job to be Done:** "I have a mandate." They need mathematical certainty, immutable audit trails, and absolute defense against corporate espionage and OS surveillance.
*   **Market Size:** Low Volume / High LTV (Enterprise Seats). Target reach: ~2k seats in Year 1.
*   **Key Channels:**
    *   **Direct Sales:** Boutique Hedge Funds, Family Offices, Defense Contractors.
    *   **Partners:** Integration with secure OS vendors or on-premise AI hardware providers.
*   **The Experience (Secure Pro Mode):**
    *   **Hardened (Desktop):** When browser limits are hit (~2GB/1M rows), users upgrade to the Desktop App (Rust/Tauri).
    *   **Privacy:** Hardware-backed encryption (TPM) and enforced anti-screen capture.
    *   **Verified:** Only runs digitally signed data recipes.

### Strategy: The Trojan Horse
We do not sell "Another Dashboard." We sell **Capability.**
1.  **Hook the User:** Use the free **Browser Mode** to let users solve immediate curiosities and share viral charts with zero friction.
2.  **Embed the Tool:** As they rely on it for faster answers, they hit the "Physics Wall" of the browser (memory limits).
3.  **Upgrade the User:** An upsell prompt ("Need unlimited data + offline privacy?") guides them to download the **Desktop Vault** (Tauri), moving them into the Sovereign Operator funnel.
4.  **Viral Loop (The Verified Screenshot):** Every exported chart includes a visual watermark and an invisible metadata hash of the dataset. This makes the image a "Portable Truth"—users share it on social media to prove a point, and others can drag it back into D4DA to verify the source.

---

## 3. Critical User Journeys (CUJs)

These scenarios prove how D4DA solves the "Last Mile" problem that Cloud AI cannot, validating the pipeline from Natural Language to Physics.

### CUJ 1: The Pop-Culture Economist (Standard Mode / Browser)
**Persona:** A culture writer tracking trends.
**Intent:** *"Did K-Pop tour announcements in the US affect the KRW/USD exchange rate?"*
*   **The Friction:** Exchange rate data is on Yahoo; Tour dates are in a messy CSV. Aligning them in Excel is a nightmare.
*   **The D4DA Flow:**
    1.  **Ingest:** User visits `d4da.app`. The "Starter Pack" (Parquet stream) already has 5 years of Yahoo Finance data. They drag in `Ticketmaster_Dates.csv` (local browser processing).
    2.  **Prompt:** User types in Command Bar: *"Compare Tour Dates vs KRW/USD."*
    3.  **Plan (DSL):** The local intent classifier maps this to `align asof` + `render timeline`.
    4.  **Result:** D4DA instantly aligns the dates and renders a **Lollipop Timeline** in the browser.
    5.  **Outcome:** The user validates a market trend in seconds without installing software.

### CUJ 2: The Quantified Self (Standard Mode + Privacy)
**Persona:** A trader optimizing performance.
**Intent:** *"Does my sleep quality predict my bad trading days?"*
*   **The Friction:** They refuse to upload their brokerage statement or biological data to ChatGPT.
*   **The D4DA Flow:**
    1.  **Ingest:** User drags in their Oura GDPR export (`sleep.json`) and brokerage CSV. DuckDB-Wasm processes this strictly in browser memory.
    2.  **Prompt:** User types: *"Overlay Sleep Score with Daily P&L."*
    3.  **Result:** A split-pane GPU chart appears.
    4.  **Defense:** The user toggles **Privacy Mode**. Dollar amounts scramble into abstract shapes.
    5.  **Outcome:** The user discovers their biological edge securely.

### CUJ 3: The Gamer Debugger (High Frequency)
**Persona:** A PC builder debugging performance.
**Intent:** *"Did GPU temps jump right before latency shot up?"*
*   **The Friction:** The log files are 500MB each (10 million rows). Cloud tools choke on the upload; Excel freezes.
*   **The D4DA Flow:**
    1.  **Ingest:** User drags in `gpu_temp.log` and `latency.log`.
    2.  **Prompt:** User types: *"Compare Temp vs Latency."*
    3.  **Limitation:** The browser warns: *"Dataset exceeds browser memory safety (2GB). Fidelity reduced. Download D4DA Desktop for full resolution."*
    4.  **Result:** User sees a downsampled, yet still interactive, trend line.
    5.  **Outcome:** They identify the issue and consider upgrading to Desktop for the next heavy debugging session.

### CUJ 4: The Citizen Investigator (Standard Mode + Sidecar)
**Persona:** Local journalist analyzing city services.
**Intent:** *"Did water pressure drop during the Super Bowl halftime?"*
*   **The Friction:** Public city data is often hidden behind clunky open-data portals that are hard to visualize.
*   **The D4DA Flow:**
    1.  **Ingest:** User fetches a city data CSV export.
    2.  **Prompt:** User types: *"Overlay water pressure vs. TV viewership."*
    3.  **Plan (DSL):** `align asof` + `render stacked_area`.
    4.  **Result:** An interactive chart highlights a massive pressure dip exactly during the 15-minute halftime window.
    5.  **Viral Action:** User clicks "Snapshot." D4DA generates a watermarked image with the dataset hash. They post it to X (Twitter). A follower drags the image back into `d4da.app`, and the browser validates the source: *"Verified: Local Dataset."*

### CUJ 5: The Sovereign Operator (Secure Pro Mode / Desktop)
**Persona:** A Supply Chain Manager handling a crisis.
**Intent:** *"How much longer did ships take when forced around the Cape vs Suez?"*
*   **The Friction:** This is proprietary route data. It cannot touch a public cloud.
*   **The D4DA Flow:**
    1.  **Ingest:** User opens **D4DA Desktop**. They run a **Signed Sidecar script (Python)** to fetch internal logistics logs (feature unavailable in browser).
    2.  **Prompt:** User asks their Local LLM (via MCP): *"Compare transit time for Cape vs Suez."*
    3.  **Governance:** The Agent attempts to export the data. The **HITL Gate** intercepts the call and demands user approval via system dialog.
    4.  **Result:** A side-by-side bar chart renders locally.
    5.  **Outcome:** Immediate operational insight with zero data leakage.

---

## 4. Technical Architecture

The system is composed of six discrete layers. The architecture is isomorphic: the core logic runs in the browser (via Wasm) for Phase 1 and wraps in Rust/Tauri for Phase 2 (Desktop).

### Layer 1: Ingestion & Policy
*   **Data Liberation (Primary):** D4DA prioritizes "Bring Your Own Dump" (GDPR exports, CSVs) to avoid scraper fatigue.
*   **Starter Pack Caching:**
    *   *Browser:* Fetches hosted Parquet streams (via HTTP Range requests) for the **Crisis Alpha Pack** (Bitcoin, Gold, GSCPI).
    *   *Desktop:* Caches data to the local filesystem for offline access.
*   **Sidecar Runtime:**
    *   *Browser:* **Disabled.** Browser cannot run Python/Go sidecars.
    *   *Desktop:* Runs community scrapers in isolated child processes with a "Health Dashboard" to flag broken recipes.

### Layer 2: Bi-Temporal Storage Fabric
*   **Persistence:**
    *   *Browser:* Ephemeral (In-Memory / OPFS). Warns user on tab close.
    *   *Desktop:* Encrypted Parquet files using keys derived from TPM/Secure Enclave.
*   **Bi-Temporal Schema:** Every ingested row tracks `event_time` and `record_time`.
    *   *UI Note:* Users see a simple toggle: *"Show data as it happened"* vs. *"Show data as we knew it."*

### Layer 3: Execution Kernel
*   **DuckDB Vector Engine:**
    *   *Browser:* `duckdb-wasm`. Runs in a Web Worker. Limited to browser memory (~2-4GB).
    *   *Desktop:* `duckdb-rs`. Runs natively. Access to full system RAM.
*   **Resource Governor:** Monitors memory usage.
    *   *Browser Strategy:* Warns at 80% heap limit and suggests downsampling or Desktop upgrade.

### Layer 4: Semantic Governance & DSL
*   **Local Intent:** Uses a `rust-bert` model (DistilBERT) compiled to Wasm (via ONNX Runtime Web) to map natural language to SQL directly in the browser.
*   **Resource Scope Enforcer:** Prevents "Confused Deputy" attacks by strictly limiting the SQL compiler to whitelisted tables in the Manifest.

### Layer 5: High-Performance Transport
*   **Zero-Copy Bridge:** Bypasses JSON serialization. DuckDB writes directly to Arrow IPC buffers, which are passed to the WebGPU renderer. This works identically in Wasm (shared memory) and Desktop (FFI).

### Layer 6: Hardware Rendering
*   **WebGPU Engine:** Relies on Compute Shaders to calculate layout physics (e.g., Force Graph repulsion) directly on the GPU.
*   **Portable Truth Protocol:** When a user snapshots a chart, D4DA calculates a SHA-256 hash of the dataset and query. This hash is written to the PNG's EXIF metadata. Dragging this image back into D4DA verifies the integrity of the chart.

---

## 5. Technical Mandates & Instrumentation

### Performance Mandate: <300ms TTIP
We measure success via **Time to Interactive Photon (TTIP)**: the duration from the user's input to the final pixel render.
*   **SLA:** <300ms for datasets up to 10 million rows (Desktop) or 1 million rows (Browser).
*   **Instrumentation:** A user-accessible **Debug Overlay** displays a real-time flame graph breaking down Kernel, Transport, and Render time.

### Privacy Mandate: Zero-Trust Local
*   **Browser:** "Best Effort" privacy (Client-side processing only).
*   **Desktop:** "Sovereign" privacy. Keys stored in TPM. Anti-screen capture enforcement.

---

## 6. Risks & Mitigation Strategies

| Risk Area | The Threat | The Mitigation |
| :--- | :--- | :--- |
| **Browser Limits** | Users try to load 10GB files in the browser and crash the tab. | **Soft Limits & Upsell:** Detect file size on drag-over. If >1GB, warn user and display "Upgrade to D4DA Desktop for unlimited analysis." |
| **User Adoption** | "Blank Canvas" problem; users have no data to visualize. | **Crisis Alpha Pack:** Pre-load macro/crypto Parquet streams so the app provides value immediately upon first URL visit. |
| **Supply Chain** | A malicious Community Recipe (Sidecar) steals data or mines crypto. | **Data Liberation:** Emphasize "Bring Your Own Dump" (GDPR exports) over brittle scrapers. (Sidecars are Desktop-only feature). |
| **Trust** | "Is this chart fake?" | **Verified Watermark:** Visible branding + Invisible Metadata Hash creates a chain of custody for insights shared on social media. |

---

## 7. Phased Rollout

### Phase 1: The Playground (Browser / Alpha)
*   **Goal:** Virality & Validation.
*   **Platform:** Web (Vite + DuckDB-Wasm + WebGPU).
*   **Deliverables:** **Crisis Alpha Pack** (Hosted Parquet), Manual Drag-and-Drop (local processing), Portable Truth (Image Hash).
*   **Limitation:** Memory limits (~2GB). No Python Sidecars. Best-effort privacy.

### Phase 2: The Integrator (Desktop / Beta)
*   **Goal:** Mastery & Sovereignty.
*   **Platform:** Desktop (Rust/Tauri).
*   **Deliverables:** Native DuckDB (Unlimited RAM), Sidecar Runtime (Python scripts), MCP Server support.
*   **Upsell:** "Download for offline privacy and unlimited datasets."

### Phase 3: The Release (v1.0)
*   **Goal:** Enterprise Security.
*   **Deliverables:** Secure Pro Mode (TPM Encryption, Enforced Anti-Capture, Signed Recipes), Audit Ledger, Full Windows WFP network sandboxing.

---

## 8. Success Metrics (KPIs)

1.  **Time-to-First-Insight:** The median time from **page load** (Browser) or install (Desktop) to the first successful `render` command. *Target: < 30 seconds (Browser).*
2.  **Viral Verification:** Number of times users drag-and-drop a D4DA image back into the app to verify source.
3.  **Desktop Conversion:** The percentage of Browser users who click "Download Desktop" when hitting a size/feature limit. *Target: 5-10%.*
4.  **Starter Pack Engagement:** The percentage of sessions that utilize at least one Crisis Alpha dataset.

---

## 9. Appendix: Query Bank (Regression Checklist)

This checklist covers 16 critical patterns for QA and Engineering, ensuring DSL coverage across all vectors.

**1. Housing vs Lumber (Finance / ASOF Join)**
*   *Query:* "Show me if Sunbelt housing starts are tracking lumber futures."
*   *DSL:* `compare homes vs lumber | align asof | reduce correlate window 30d | render overlay`
*   *Result:* Dual-axis line chart showing correlation coefficient over time.

**2. Wastewater vs Ticketmaster (Public Health / Lead-Lag)**
*   *Query:* "Did wastewater spikes in Queens lead Ticketmaster sellouts?"
*   *DSL:* `compare ww vs tickets | align asof tolerance 14d | reduce lead horizon 7d | render dual_line`
*   *Result:* Line chart with time-shifted viral load overlaid on ticket volume.

**3. Sleep vs P&L (Bio-Quant / Normalize)**
*   *Query:* "Plot sleep deficit against my intraday P&L."
*   *DSL:* `compare sleep vs pnl | reduce normalize zscore | render grid_panel`
*   *Result:* Heatmap (Sleep) stacked above Waterfall Chart (P&L).

**4. Cape Detour vs Suez (Logistics / Delta)**
*   *Query:* "How much longer did ships take when forced around the Cape?"
*   *DSL:* `compare suez vs cape | reduce delta percentile 90 | render bar_pair`
*   *Result:* Bar chart showing the P90 delay in days for Cape route.

**5. Botnet Jitter (Cyber / Time Window)**
*   *Query:* "Which botnet clusters spiked jitter after the AWS outage?"
*   *DSL:* `compare c2 vs jitter | align asof tolerance 5m | reduce correlate window 30m | render force_graph`
*   *Result:* Animated Force-Directed Graph where nodes expand based on jitter correlation.

**6. Wind Farm vs Grid Credits (Energy / Dual Axis)**
*   *Query:* "Compare wind-farm downtime to grid congestion credits."
*   *DSL:* `compare downtime vs credits | align asof | render dual_axis`
*   *Result:* Line chart (Downtime) vs Bar chart (Credits) on shared timeline.

**7. Sneakers vs Containers (Retail / Lag Horizon)**
*   *Query:* "Did sneaker hype signal container arrival waves from Vietnam?"
*   *DSL:* `compare hype vs containers | reduce lag horizon 10d | render dual_line`
*   *Result:* Overlay chart showing social hype peaks 10 days before container volume spikes.

**8. Hurricane Wind vs Insurance (Geospatial / Spatial Join)**
*   *Query:* "Map hurricane wind field intensity vs. shipping insurance quotes."
*   *DSL:* `compare wind vs quotes | align spatial geohash | render map_streamlines`
*   *Result:* Geospatial map with vector wind field overlaying insurance rate heat-tiles.

**9. GPU Temp vs Latency (IT Ops / High Freq)**
*   *Query:* "Did GPU temps jump right before inference latency shot up?"
*   *DSL:* `compare temp vs latency | reduce lead horizon 5m | render scatter`
*   *Result:* High-density scatterplot showing clusters of latency spikes at high temps.

**10. Portfolio T-1 vs T+1 (Bi-Temporal / Audit)**
*   *Query:* "Reconstruct portfolio value as we knew it on T-1 vs what it settled at."
*   *DSL:* `compare ledger.valid_time 'T-1' vs ledger.record_time 'T+1' | render waterfall`
*   *Result:* Waterfall chart highlighting the retroactive adjustments.

**11. Intel vs ASML (Corporate / Graph Compute)**
*   *Query:* "How did the path length between Intel and ASML shrink after the rumor?"
*   *DSL:* `compute delta_path corp between 'Intel' and 'ASML' | render chord_compare`
*   *Result:* Chord diagram showing connection density changes.

**12. Steam vs Crypto (Gaming / Heatmap)**
*   *Query:* "Which Steam games' concurrency mirrored GPU resale prices?"
*   *DSL:* `compare steam vs gpu | reduce correlate window 30d | render heatmap matrix`
*   *Result:* 2D Heatmap Matrix showing correlation strength across top 100 games.

**13. DoD Spend vs Hiring (Civic / Choropleth)**
*   *Query:* "Compare DoD obligation bursts with cleared job postings in zip codes."
*   *DSL:* `compare spend vs hiring | align asof tolerance 7d | render choropleth`
*   *Result:* Map shading zip codes by spending intensity vs hiring volume.

**14. Botnet vs Policy (Network / Spike Line)**
*   *Query:* "Did botnet chatter pick up before ISPs issued throttling orders?"
*   *DSL:* `compare bot vs policy | reduce lead horizon 24h | render spike_line`
*   *Result:* Timeline with "Needle" spikes for chatter events relative to policy flags.

**15. Diesel Theft vs Rail (Anomalies / Scatter Heat)**
*   *Query:* "Do diesel theft sensor trips correlate with rail congestion?"
*   *DSL:* `compare theft vs rail | align asof | render scatter_heat`
*   *Result:* Scatterplot where color intensity indicates rail congestion level during theft events.

**16. Gas Price vs Sentiment (Sentiment / Stacked Area)**
*   *Query:* "Show if refinery outages lined up with social sentiment on gas prices."
*   *DSL:* `compare outages vs sentiment | align asof | render stacked_line`
*   *Result:* Stacked Line chart showing negative sentiment volume overlaid with outage bars.

---

## Appendix B: The 25 Acid Tests (Stress Validation)

**Recording Protocol:** We will not just run these tests; we will **screen-record** them. These videos constitute our primary marketing argument against Cloud AI. We must capture the Cloud Agent's "Spinning Wheel," the refusal to process privacy data, or the static HTML output to validate the "Physics Wall."

### Tier 1: The "Public Vibe" (Retrieval & Alignment Stress)
*Targeting the Agent's ability to fetch high-frequency public data and align it with messy event logs.*

1.  **The Swiftie Index:** "Go find the timestamps for every Taylor Swift tweet in the last 5 years. Overlay them with the minute-by-minute price of AMC stock. Did her tweets move the needle?"
    *   _Example Failure:_ Can fetch tweets, can fetch stock, but crashes trying to align/plot 5 years of minute-data in a browser chart.
2.  **K-Pop vs. Forex:** "Search for every 'Blackpink' tour announcement date since 2020. Compare that to the KRW/USD exchange rate volatility 24 hours before each announcement."
    *   _Example Failure:_ Hallucinates the alignment logic (mixing timezones) or provides a low-res static summary.
3.  **The Gamer's Hedge:** "Fetch the concurrent player counts for 'GTA V' on Steam (hourly) and compare it to Take-Two Interactive's stock price (tick-level). Show me the divergence."
    *   _Example Failure:_ "Data too large for display" when attempting to render ticks vs. hourly data on one axis.
4.  **Crypto Weather:** "Get historical rainfall data for New York City (hourly). Overlay it with the price of Bitcoin. Is there a correlation on rainy weekends?"
    *   _Example Failure:_ Struggles to fetch granular weather history; fails to filter complex "rainy weekend" logic across two massive datasets.
5.  **The Reddit Recession:** "Scrape the sentiment of the top 100 posts on r/wallstreetbets daily. Correlate it with the VIX volatility index. Show me the lag."
    *   _Example Failure:_ Can scrape a few posts, but fails to process/store long-term history for meaningful correlation.

### Tier 2: The "Sovereign" Self (Privacy & Local File Stress)
*Targeting the "Privacy Wall"—asking the Agent to process sensitive local files against public data.*

6.  **Sleep vs. Alpha:** "I'm uploading my Oura Ring export (`sleep.json`). Go fetch the S&P 500 intraday performance. Did I trade better on days I slept >7 hours?"
    *   _Example Failure:_ **Privacy Violation.** User has to upload bio-data to a corporate server.
7.  **Glucose vs. Grocery:** "Here is my Continuous Glucose Monitor log (CSV). Compare my spikes to the inflation rate of sugar futures. Am I eating more sugar when it's cheap?"
    *   _Example Failure:_ Uploading medical data to a chatbot is a non-starter for privacy-conscious users.
8.  **The "Sad Mix" Indicator:** "Here is my Spotify listening history (GDPR export). Correlate my 'Sad Mix' listening hours with the local weather history in Seattle."
    *   _Example Failure:_ Spotify exports are massive JSONs; Cloud Interpreters choke on parsing/aligning the timestamps.
9.  **Productivity vs. Commute:** "Here is my Tesla location history (`trips.csv`). Overlay my commute times with my GitHub commit volume (fetch from my public profile)."
    *   _Example Failure:_ Geospatial processing of raw location logs hits computation limits in sandboxes.
10. **Spending vs. Fed Rates:** "Here is my credit card statement (`transactions.csv`). Plot my discretionary spending against the Fed Funds Rate. Did I tighten my belt before or after the hikes?"
    *   _Example Failure:_ Financial privacy risk + difficulty categorization spending locally.

### Tier 3: The "Heavy" Industry (Volume & Granularity Stress)
*Targeting the "Physics Wall"—rendering millions of points.*

11. **The Maersk Gap:** "Track the GPS path of the 'Maersk Ohio' (fetch from AIS). Compare its speed to the ocean wave height (NOAA API) along its route."
    *   _Example Failure:_ Spatial-Temporal join (matching moving ship to grid weather) kills the cloud CPU.
    *   *D4DA:* WebGPU renders the path instantly.
12. **Diesel Theft:** "Here is a log of fuel sensor levels for my trucking fleet (10M rows). Overlay this with the spot price of Diesel in the county the truck was driving through."
    *   _Example Failure:_ Dataset size (10M rows) causes "Analysis Error" or timeout.
13. **The Uber Surge:** "Fetch Uber surge pricing history for downtown SF. Compare it to the start times of Warriors games."
    *   _Example Failure:_ Surge data is high-frequency and sparse; identifying overlaps visually requires high-fidelity rendering.
14. **Inventory vs. Spot Price:** "Here is my factory inventory log (`inventory.csv`). Overlay my copper stock levels with the LME Copper Spot Price. Did I buy the dip?"
    *   _Example Failure:_ "File too large" to render the overlay interactively.
15. **Flight Delay vs. Hotel Price:** "Fetch flight delay minutes for JFK. Compare with hotel room rates in Manhattan for the same nights."
    *   _Example Failure:_ Scraping hotel historical pricing is complex; aligning it with flight logs requires persistent state.

### Tier 4: The Machine Pulse (Millisecond Precision Stress)
*Targeting the "Zoom" capability—finding the needle in the haystack.*

16. **The Lag Spike:** "Here is my `gpu_temp.log` and `ping.log`. Did the temperature spike happen *before* the lag spike? I need to see the millisecond timestamp."
    *   _Example Failure:_ Generates a static PNG. You cannot zoom in to see the millisecond order of events.
17. **Solar Flare vs. GPS:** "Fetch NOAA Solar Flare index (X-Class). Compare it to my drone's GPS drift logs (`telemetry.csv`)."
    *   _Example Failure:_ Cannot render the drift scatterplot with enough density to see the correlation.
18. **High-Frequency Trading (HFT):** "Here is a PCAP file of my network traffic. Overlay the TCP retransmission rate with the volatility of ETH-USD."
    *   _Example Failure:_ PCAP parsing is resource-heavy; rendering packet density requires GPU.
19. **The Checkout Bug:** "Here are my Nginx access logs. Compare the error rate (500s) with the latency of the Stripe API status page."
    *   _Example Failure:_ Parsing raw Nginx logs at scale triggers timeout.
20. **Server Heat:** "Overlay the CPU temperature of Server A with the request volume from IP range 192.168.x.x."
    *   _Example Failure:_ Static charts hide the correlation pattern in the noise.

### Tier 5: The Citizen Investigator (Messy Public Data)
*Targeting the "Silo" problem—fetching from obscure public APIs.*

21. **The Super Bowl Flush:** "Fetch the water pressure data for my city (Open Data API). Overlay it with the timestamp of the Super Bowl halftime show."
    *   _Example Failure:_ Finding and cleaning the specific city API data is hit-or-miss; rendering the minute-by-minute drop requires precision.
22. **311 vs. Full Moon:** "Get the 311 noise complaint records for Chicago. Overlay the volume with the lunar cycle. Is it a myth?"
    *   _Example Failure:_ 311 databases are massive; plotting them against a lunar calendar requires complex custom logic.
23. **Traffic vs. Fast Food:** "Fetch traffic sensor data for Main St. Compare congestion levels before and after the Chick-fil-A opened on Nov 1st."
    *   _Example Failure:_ Geospatial traffic data is noisy and hard to aggregate correctly in a simple prompt.
24. **Air Quality vs. ER:** "Fetch PM2.5 levels for Los Angeles. Compare with a dataset of Asthma ER admissions."
    *   _Example Failure:_ Joining these disparate datasets (environmental vs. health) often leads to "I can't find that dataset" refusals.
25. **Crime vs. Streetlights:** "Map the location of broken streetlights (City API). Overlay with the coordinates of car break-ins. Is there a cluster?"
    *   _Example Failure:_ Geospatial correlation ("Cluster finding") requires visual inspection, not just text summary.