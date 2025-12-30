# D4DA Architecture Specification

This document describes the six-layer architecture of D4DA, including component responsibilities, API surfaces, and data flows.

**Strategic Positioning:** D4DA is a **Decentralized Historical Archive**—the "IPFS for Time-Series." We optimize for completeness and permanence, not real-time latency.

---

## Current Implementation State (December 2025)

All six layers are implemented and wired. The codebase passes `npm run type-check` and `npm run build`.

| Component | Status | Key Files |
|-----------|--------|-----------|
| Layer 6: Presentation | Complete | WebGPU renderer, Plugin SDK, Portable Truth UI |
| Layer 5: Transport | Complete | Arrow IPC bridge, zero-copy transfer |
| Layer 4: Execution | Complete | DuckDB queries, ASOF JOIN, Governor PID |
| Layer 3: Storage | Complete | Bi-temporal schema, ContentStore facade |
| Layer 2: Catalog | Complete | Metadata, attestation, search, license UX |
| Layer 1: Network | Complete | DHT, WebRTC, transfer receipts, staking hooks |
| Settlement | Code Complete | Batch scheduler, 50/20/20/10 rewards, staking/slashing |

**Deployment pending:** Signaling server and settlement contract require external hosting/wallets. See `docs/TODO.md` for deployment checklist.

---

## Overview

D4DA follows an **isomorphic architecture**—the same core logic runs in browser (Wasm) and desktop (native), with platform-specific adapters for I/O, storage, and networking.

```
┌─────────────────────────────────────────────────────────────────┐
│                    Layer 6: Presentation                        │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ WebGPU/     │  │ Plugin      │  │ UI Framework            │ │
│  │ Canvas 2D   │  │ Host        │  │ (Preact + MobX)         │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
├─────────────────────────────────────────────────────────────────┤
│                    Layer 5: Transport                           │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Arrow IPC Bridge (Zero-Copy Float64Array Transfer)         ││
│  └─────────────────────────────────────────────────────────────┘│
├─────────────────────────────────────────────────────────────────┤
│                    Layer 4: Execution                           │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ Query       │  │ ASOF JOIN   │  │ Resource Governor       │ │
│  │ Engine      │  │ Aligner     │  │ (PID Controller)        │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
├─────────────────────────────────────────────────────────────────┤
│                    Layer 3: Storage                             │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Bi-Temporal Fabric (DuckDB-Wasm / DuckDB-rs)               ││
│  │ Schema: (series_id, t_event, t_ingest, value, metadata)    ││
│  └─────────────────────────────────────────────────────────────┘│
├─────────────────────────────────────────────────────────────────┤
│                    Layer 2: Catalog & Attestation               │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ Data        │  │ Attestation │  │ Reputation              │ │
│  │ Catalog     │  │ Service     │  │ Engine                  │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
├─────────────────────────────────────────────────────────────────┤
│                    Layer 1: Network & Discovery                 │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌────────┐ │
│  │ P2P/DHT     │  │ Payment     │  │ Transfer    │  │Identity│ │
│  │ (WebRTC)    │  │ (Base L2)   │  │ Receipts    │  │(Wallet)│ │
│  └─────────────┘  └─────────────┘  └─────────────┘  └────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

---

## Layer 1: Network & Discovery

**Purpose:** True P2P data distribution, content-addressed storage, Base L2 payments, and identity.

**Key Principle:** P2P-first. Check local cache → query DHT peers → fallback to origin API (last resort).

### Components

#### 1.1 P2P Data Network (WebRTC/libp2p)

| Platform | Implementation |
|----------|---------------|
| Browser | WebRTC DataChannels + libp2p DHT |
| Desktop | WebRTC DataChannels + libp2p DHT |

**Responsibilities:**
- Content-addressed storage (hash = address)
- DHT (Kademlia) for peer/content discovery
- Data transfer between peers via WebRTC
- Auto-cache immutable historical data
- Announce available data to network

**API Surface:**

```typescript
interface P2PNetwork {
  // Store data locally and announce to DHT
  store(data: Uint8Array): Promise<Hash>;

  // Find peers with data and fetch
  fetch(hash: Hash): Promise<{
    data: Uint8Array;
    source: 'cache' | 'p2p' | 'api';
    receipt?: TransferReceipt;
  }>;

  // Announce that we have data
  announce(hash: Hash): Promise<void>;

  // Find peers with specific data
  findProviders(hash: Hash): Promise<PeerId[]>;

  // Check if data is available locally
  hasLocal(hash: Hash): Promise<boolean>;

  // List all locally cached data
  listLocal(): Promise<Hash[]>;

  // Get peer count for data
  getPeerCount(hash: Hash): Promise<number>;
}
```

#### 1.2 Payment Rails (Base L2 Only)

| Platform | Implementation |
|----------|---------------|
| Browser | Base L2 via wagmi/viem |
| Desktop | Base L2 via viem |

**Responsibilities:**
- Micropayment processing (USDC/ETH on Base)
- Batch settlement of transfer receipts (weekly)
- Reward distribution (50/20/20/10 split)
- Transaction history

**Reward Split (Hardened Economics):**

| Role | Share | Notes |
|------|-------|-------|
| Contributor | 50% | Reduced to limit wash trading |
| Validator | 20% | Staking required, slashable |
| Protocol | 20% | Development treasury |
| Data Fund | 10% | Public goods subsidies |

**API Surface:**

```typescript
interface PaymentRails {
  // Settle batch of transfer receipts
  settleBatch(params: {
    receipts: TransferReceipt[];
    period: { start: Timestamp; end: Timestamp };
  }): Promise<TxHash>;

  // Calculate rewards from receipts (NEW: 50/20/20/10)
  calculateRewards(receipts: TransferReceipt[]): {
    contributors: Map<Address, bigint>;  // 50% each
    validators: Map<Address, bigint>;    // 20% pool
    protocol: bigint;                    // 20%
    dataFund: bigint;                    // 10%
  };

  // Check balance
  getBalance(): Promise<bigint>;

  // Get pending settlement amount
  getPendingSettlement(address: Address): Promise<bigint>;

  // Get settlement history
  getSettlementHistory(params: {
    address?: Address;
    limit?: number;
    offset?: number;
  }): Promise<Settlement[]>;
}
```

#### 1.3 Transfer Receipts

**Responsibilities:**
- Generate signed receipts for every data transfer
- Batch receipts for weekly settlement
- Verify receipt signatures

**API Surface:**

```typescript
interface TransferReceipt {
  id: string;
  dataHash: Hash;
  feedId: FeedId;
  from: Address;        // who served
  to: Address;          // who received
  sizeBytes: number;
  timestamp: Timestamp;
  signature: Signature; // signed by receiver
}

interface ReceiptService {
  // Generate receipt for received data
  createReceipt(params: {
    dataHash: Hash;
    feedId: FeedId;
    from: Address;
    sizeBytes: number;
  }): Promise<TransferReceipt>;

  // Verify receipt signature
  verifyReceipt(receipt: TransferReceipt): Promise<boolean>;

  // Get pending receipts (not yet settled)
  getPendingReceipts(): Promise<TransferReceipt[]>;

  // Mark receipts as settled
  markSettled(receiptIds: string[], txHash: TxHash): Promise<void>;
}
```

#### 1.4 Identity (WalletConnect)

**Responsibilities:**
- Wallet connection (Base L2 network)
- Message signing for attestations and receipts
- Address-based identity

**API Surface:**

```typescript
interface Identity {
  // Connect wallet
  connect(): Promise<Address>;

  // Disconnect wallet
  disconnect(): Promise<void>;

  // Get connected address
  getAddress(): Address | null;

  // Sign message (for attestations and receipts)
  signMessage(message: string): Promise<Signature>;

  // Verify signature
  verifySignature(params: {
    message: string;
    signature: Signature;
    address: Address;
  }): boolean;
}
```

---

## Layer 2: Catalog & Attestation

**Purpose:** Data discovery, provenance tracking, and quality scoring.

### Components

#### 2.1 Data Catalog

**Responsibilities:**
- Index all available data streams
- Search by topic, source, timeframe
- Store metadata (not raw data)
- Track pricing and access control

**Schema: Feed Metadata**

```typescript
interface FeedMetadata {
  // Unique identifier
  id: FeedId;                    // UUID

  // Content address
  cid: CID;                      // IPFS content identifier

  // Contributor info
  contributor: {
    address: Address;            // Wallet address
    reputation: number;          // 0-100 quality score
  };

  // Data description
  name: string;                  // Human-readable name
  description: string;           // Detailed description
  tags: string[];                // Searchable tags

  // Temporal coverage
  coverage: {
    start: Timestamp;            // Earliest data point
    end: Timestamp;              // Latest data point
    frequency: Duration;         // Update interval
  };

  // Source provenance
  source: {
    url?: string;                // Original source URL
    method?: string;             // Collection method
    attestedAt: Timestamp;       // When attestation was created
  };

  // Verification status
  verification: {
    sourceVerified: boolean;     // Hash matches re-fetch
    communityConfirmed: number;  // Number of attestations
    stakeAmount?: bigint;        // Collateral staked (USDC on Base)
  };

  // P2P distribution
  distribution: {
    contentHash: Hash;           // SHA-256 of data (address in P2P network)
    peerCount: number;           // How many peers have this data
    lastAnnounce?: Timestamp;    // Last DHT announcement
  };

  // Access control
  pricing: {
    type: 'free' | 'per_query' | 'subscription';
    amount?: bigint;             // Price in wei (Base L2)
    currency?: 'wei' | 'usd';    // Base L2 only
  };

  // Statistics
  stats: {
    rowCount: number;
    downloadCount: number;
    lastUpdated: Timestamp;
  };

  // Reward tracking
  rewards: {
    totalEarned: bigint;         // Total wei earned
    pendingSettlement: bigint;   // Awaiting next batch
    lastSettlement?: TxHash;
  };
}
```

**API Surface:**

```typescript
interface DataCatalog {
  // Search feeds
  search(params: {
    query?: string;
    tags?: string[];
    contributor?: Address;
    minReputation?: number;
    verified?: boolean;
    priceMax?: BigInt;
    limit?: number;
    offset?: number;
  }): Promise<FeedMetadata[]>;

  // Get feed by ID
  getFeed(id: FeedId): Promise<FeedMetadata | null>;

  // Publish new feed
  publish(params: {
    cid: CID;
    metadata: Omit<FeedMetadata, 'id' | 'contributor' | 'verification' | 'stats'>;
  }): Promise<FeedId>;

  // Update feed metadata
  update(id: FeedId, updates: Partial<FeedMetadata>): Promise<void>;

  // Delete feed
  delete(id: FeedId): Promise<void>;

  // Get trending feeds
  getTrending(limit?: number): Promise<FeedMetadata[]>;

  // Get contributor's feeds
  getByContributor(address: Address): Promise<FeedMetadata[]>;
}
```

#### 2.2 Attestation Service

**Responsibilities:**
- Generate cryptographic attestations
- Anchor attestations to L2/IPFS
- Verify existing attestations

**Schema: Attestation**

```typescript
interface Attestation {
  // What is being attested
  subject: {
    type: 'feed' | 'claim';
    id: FeedId | ClaimId;
    cid: CID;
  };

  // Who is attesting
  attester: Address;

  // When attested
  timestamp: Timestamp;

  // Cryptographic proof
  proof: {
    dataHash: Hash;              // SHA-256 of content
    signature: Signature;        // Attester's signature
    anchorTx?: TxHash;           // L2 anchor transaction
  };

  // Source verification (for re-fetch)
  sourceVerification?: {
    url: string;
    fetchedAt: Timestamp;
    responseHash: Hash;
  };
}
```

**API Surface:**

```typescript
interface AttestationService {
  // Create attestation for data
  attest(params: {
    data: Uint8Array;
    source?: { url: string };
  }): Promise<Attestation>;

  // Verify attestation
  verify(attestation: Attestation): Promise<{
    valid: boolean;
    errors?: string[];
  }>;

  // Anchor attestation to L2
  anchor(attestation: Attestation): Promise<TxHash>;

  // Re-verify source (fetch and compare)
  reverifySource(attestation: Attestation): Promise<{
    matches: boolean;
    currentHash?: Hash;
  }>;

  // Get attestations for feed
  getAttestations(feedId: FeedId): Promise<Attestation[]>;

  // Submit community attestation
  submitCommunityAttestation(params: {
    feedId: FeedId;
    dataHash: Hash;
  }): Promise<Attestation>;
}
```

#### 2.3 Reputation Engine

**Responsibilities:**
- Track contributor quality scores
- Calculate reputation from attestation history
- Detect anomalies/gaming

**API Surface:**

```typescript
interface ReputationEngine {
  // Get reputation for address
  getReputation(address: Address): Promise<{
    score: number;               // 0-100
    feedCount: number;
    totalDownloads: number;
    verificationRate: number;    // % of feeds verified
    age: Duration;               // Account age
  }>;

  // Record positive signal
  recordPositive(params: {
    address: Address;
    type: 'verification' | 'download' | 'stake';
    feedId: FeedId;
  }): Promise<void>;

  // Record negative signal
  recordNegative(params: {
    address: Address;
    type: 'failed_verification' | 'dispute' | 'slash';
    feedId: FeedId;
  }): Promise<void>;

  // Get leaderboard
  getLeaderboard(limit?: number): Promise<{
    address: Address;
    score: number;
    feedCount: number;
  }[]>;
}
```

---

## Layer 3: Bi-Temporal Storage Fabric

**Purpose:** Efficient storage and querying of time-series data with full audit trail.

### Components

#### 3.1 Database Engine

| Platform | Implementation |
|----------|---------------|
| Browser | DuckDB-Wasm (Web Worker) |
| Desktop | DuckDB-rs (native) |

**Schema: Points Table**

```sql
CREATE TABLE points (
  series_id   VARCHAR NOT NULL,     -- Feed identifier
  t_event     TIMESTAMP NOT NULL,   -- When event occurred
  t_ingest    TIMESTAMP NOT NULL,   -- When we learned about it
  value       DOUBLE NOT NULL,      -- Numeric value
  metadata    JSON,                 -- Optional structured metadata

  PRIMARY KEY (series_id, t_event, t_ingest)
);

CREATE INDEX idx_series_event ON points(series_id, t_event);
CREATE INDEX idx_series_ingest ON points(series_id, t_ingest);
```

**Why Bi-Temporal?**

- `t_event`: When the event actually happened (e.g., trade executed)
- `t_ingest`: When we recorded it (e.g., when data was fetched)

This prevents look-ahead bias in analysis and enables audit trails.

#### 3.2 Database API

**Location:** `src/lib/db.ts` (main thread proxy), `src/workers/db.worker.ts` (worker)

**API Surface:**

```typescript
interface Database {
  // Initialize database
  init(): Promise<void>;

  // Insert points (zero-copy via Arrow IPC)
  insertPoints(params: {
    seriesId: string;
    timestamps: Float64Array;    // t_event as Unix ms
    values: Float64Array;
    ingestTime?: number;         // Default: Date.now()
  }): Promise<{ rowsInserted: number }>;

  // Ingest file (Parquet, CSV, JSON)
  ingestFile(params: {
    seriesId: string;
    file: File | ArrayBuffer;
    format: 'parquet' | 'csv' | 'json';
    timestampColumn?: string;
    valueColumn?: string;
  }): Promise<{ rowsInserted: number }>;

  // Query series
  querySeries(params: {
    seriesId: string;
    start?: number;              // Unix ms
    end?: number;                // Unix ms
    limit?: number;
    useEventTime?: boolean;      // true = t_event, false = t_ingest
  }): Promise<{
    timestamps: Float64Array;
    values: Float64Array;
  }>;

  // ASOF JOIN for temporal alignment
  runAsofJoin(params: {
    leftSeriesId: string;
    rightSeriesId: string;
    tolerance?: number;          // Max time difference in ms
    direction?: 'backward' | 'forward' | 'nearest';
  }): Promise<{
    timestamps: Float64Array;
    leftValues: Float64Array;
    rightValues: Float64Array;
  }>;

  // Execute raw SQL (prepared statements only)
  executeQuery(params: {
    sql: string;
    params?: unknown[];
  }): Promise<ArrowTable>;

  // Get storage info
  getStorageInfo(): Promise<{
    totalBytes: number;
    rowCount: number;
    seriesCount: number;
  }>;

  // Flush to persistent storage
  flush(): Promise<void>;

  // Clear all data
  clear(): Promise<void>;
}
```

#### 3.3 Persistence

| Platform | Storage | Quota |
|----------|---------|-------|
| Browser | OPFS (Origin Private File System) | ~10-20% of disk |
| Desktop | Encrypted Parquet files | Unlimited |

#### 3.4 ContentStore (Unified Hash Storage)

**Location:** `src/lib/content-store.ts`

**Purpose:** Single facade for content-addressed storage, bridging IndexedDB (raw bytes) and DuckDB (queryable indexes). Eliminates duplicate hash tracking.

**Status:** ✓ Implemented, ⚠ Not fully wired

**API Surface:**

```typescript
class ContentStore {
  // Attach DuckDB for index updates
  attachDatabase(service: DatabaseService): void;

  // Register DHT announcer (CURRENTLY NOT CALLED)
  onAnnounce(fn: (hash, feedId?, sizeBytes?) => Promise<void>): void;

  // Check if hash exists locally
  has(hash: Hash): Promise<boolean>;

  // Get data by hash (updates LRU tracking)
  get(hash: Hash): Promise<Uint8Array | null>;

  // Store data, compute hash, announce to DHT
  storeData(data: Uint8Array, feedId?: FeedId): Promise<Hash>;

  // Store with known hash (verifies match)
  storeByHash(hash: Hash, data: Uint8Array, feedId?: FeedId): Promise<void>;

  // List all cached hashes (for DHT announcements)
  listHashes(): Promise<Hash[]>;
}

// Singleton instance
export const contentStore: ContentStore;

// Dependency injection helpers
export function attachContentDatabase(service: DatabaseService): void;
export function registerContentAnnouncer(fn: AnnounceFn): void;
```

**Wiring:** `registerContentAnnouncer()` is called in network bootstrap, piping hashes to `KademliaDHT.announce()`. Deduplication uses DB primary key constraint.

#### 3.4 Multi-Resolution Storage

**Location:** `src/lib/timeseries.ts`, `src/lib/rollup.ts`

**Purpose:** Store and serve time-series data at multiple resolutions (raw, hourly, daily, weekly, monthly, yearly) with time-based sharding for efficient P2P distribution.

**Resolution Levels:**

| Level | Name | Shard Period | Use Case |
|-------|------|--------------|----------|
| 0 | Raw | 1 day | Full fidelity, recent data |
| 1 | Hourly | 1 week | Intraday analysis |
| 2 | Daily | 1 month | Multi-month charts |
| 3 | Weekly | 1 quarter | Multi-year trends |
| 4 | Monthly | 1 year | Decade-scale analysis |
| 5 | Yearly | 1 decade | Century-scale data |

**Key APIs:**

```typescript
// Aggregate raw data to OHLC periods
function aggregateToPeriods(
  timestamps: Float64Array,
  values: Float64Array,
  resolution: ResolutionLevel
): AggregatedPoint[];

// Compute full resolution pyramid
function computePyramid(
  timestamps: Float64Array,
  values: Float64Array,
  options?: { levels?: ResolutionLevel[] }
): Map<ResolutionLevel, AggregatedPoint[]>;

// Shard by time period (not byte count)
async function shardByTime(
  timestamps: Float64Array,
  values: Float64Array,
  options: { feedId: string; resolution: ResolutionLevel }
): Promise<TimeShard[]>;

// DHT key format: d4da:shard:{feedId}:{resolution}:{date}
function getShardDHTKey(feedId: string, resolution: ResolutionLevel, periodStart: number): string;
```

**Rollup Service (`src/lib/rollup.ts`):**

```typescript
// Automatic aggregation on ingest
class RollupService {
  // Compute raw + configured resolution levels
  onIngest(feedId, timestamps, values): Promise<TimeShard[]>;

  // Lazy compute missing resolutions on request
  getAtResolution(feedId, resolution, rawData?): Promise<AggregatedPoint[]>;
}

// Default: compute daily/monthly immediately, hourly/weekly/yearly lazily
const DEFAULT_ROLLUP_CONFIG = {
  immediateRollupLevels: [Resolution.DAILY, Resolution.MONTHLY],
  lazyRollupLevels: [Resolution.HOURLY, Resolution.WEEKLY, Resolution.YEARLY],
};
```

**DHT Integration (`src/network/resolution-discovery.ts`):**

- `ResolutionDiscovery` class wraps DHT with resolution-aware queries
- Structured keys enable queries like "daily BTC for January 2024"
- Resolution negotiation falls back to coarser available resolutions

---

## Layer 4: Execution Kernel

**Purpose:** Query processing, temporal alignment, and resource management.

### Components

#### 4.1 Query Engine

Built on DuckDB's vectorized execution engine.

**Key Features:**
- Prepared statements (SQL injection safe)
- Parameterized queries
- Arrow IPC output (zero-copy to renderer)

#### 4.2 ASOF JOIN Aligner

Temporal alignment for mismatched frequencies.

**Example:** Align 1-minute crypto prices with daily weather data.

```sql
SELECT
  a.t_event,
  a.value AS price,
  b.value AS temperature
FROM crypto a
ASOF JOIN weather b
  ON a.t_event >= b.t_event
  AND a.t_event - b.t_event < INTERVAL '1 day';
```

#### 4.3 Resource Governor

**Location:** `src/platform/governor.ts`

**Purpose:** PID controller to maintain 16ms frame budget.

**Algorithm:**

```
error = targetFrameMs - actualFrameMs
integral += error
derivative = error - previousError
correction = Kp * error + Ki * integral + Kd * derivative

if correction < -1:
  increaseLOD()    // Skip more points
elif correction > 1:
  decreaseLOD()    // Show more detail
```

**API Surface:**

```typescript
interface Governor {
  // Start monitoring
  start(): void;

  // Stop monitoring
  stop(): void;

  // Get current LOD (level of detail)
  getLOD(): number;

  // Report frame timing
  reportFrame(durationMs: number): void;

  // Get heap usage
  getHeapUsage(): {
    usedBytes: number;
    limitBytes: number;
    percentUsed: number;
  };

  // Check if approaching limits
  isUnderPressure(): boolean;

  // Set emergency callback
  onPressure(callback: () => void): Unsubscribe;
}
```

---

## Layer 5: High-Performance Transport

**Purpose:** Zero-copy data transfer between database and renderer.

### Components

#### 5.1 Arrow IPC Bridge

**Location:** `src/lib/bridge.ts`

**Purpose:** Extract typed arrays from DuckDB Arrow output without copying.

**Key Functions:**

```typescript
// Extract Float64 column from Arrow table
function extractFloat64Column(
  table: ArrowTable,
  columnName: string
): Float64Array;

// Extract render-ready frame
function extractRenderFrame(
  table: ArrowTable,
  timeColumn: string,
  valueColumn: string
): { timestamps: Float64Array; values: Float64Array };

// Send query result with transferable buffers
function sendQueryResult(
  port: MessagePort,
  requestId: string,
  timestamps: Float64Array,
  values: Float64Array
): void;
```

#### 5.2 Worker Communication

**Pattern:** Request/response with UUID tracking.

```typescript
// Main thread → Worker
interface WorkerRequest {
  id: string;              // UUID for response matching
  type: 'query_series' | 'insert_points' | 'asof_join' | ...;
  payload: unknown;
}

// Worker → Main thread
interface WorkerResponse {
  id: string;              // Matches request ID
  success: boolean;
  data?: unknown;
  error?: string;
  transfer?: Transferable[];  // For zero-copy arrays
}
```

---

## Layer 6: Presentation & Plugins

**Purpose:** High-fidelity visualization and community extensions.

### Components

#### 6.1 Core Renderer

**Location:** `src/lib/renderer.ts`

| Technology | Use Case |
|------------|----------|
| WebGPU | Primary renderer (60fps, millions of points) |
| Canvas 2D | Fallback for unsupported browsers |

**API Surface:**

```typescript
interface Renderer {
  // Initialize renderer
  init(canvas: HTMLCanvasElement): Promise<void>;

  // Draw time series
  drawSeries(params: {
    timestamps: Float64Array;
    values: Float64Array;
    color: string;
    lineWidth?: number;
    viewport?: Viewport;
    lod?: number;                // Level of detail (stride)
  }): void;

  // Set viewport
  setViewport(viewport: Viewport): void;

  // Get viewport
  getViewport(): Viewport;

  // Handle pan/zoom
  pan(dx: number, dy: number): void;
  zoom(factor: number, centerX: number, centerY: number): void;

  // Clear canvas
  clear(): void;

  // Dispose resources
  dispose(): void;
}

interface Viewport {
  xMin: number;   // Start timestamp
  xMax: number;   // End timestamp
  yMin: number;   // Min value
  yMax: number;   // Max value
}
```

#### 6.2 Plugin Host

**Purpose:** Sandboxed execution of community visualizations.

**Plugin Types:**

| Type | Technology | Isolation |
|------|------------|-----------|
| Web Component | Custom Elements | Shadow DOM |
| iFrame | HTML | Cross-origin sandbox |

**Plugin SDK API:**

```typescript
interface PluginSDK {
  // Data access
  data: {
    // Query a feed
    query(feedId: FeedId, options?: QueryOptions): Promise<DataFrame>;

    // Subscribe to live updates
    subscribe(feedId: FeedId, callback: (row: DataRow) => void): Unsubscribe;

    // Get available feeds
    listFeeds(): Promise<FeedMetadata[]>;
  };

  // Rendering
  render: {
    // Get canvas context
    getCanvas(): HTMLCanvasElement;

    // Request animation frame
    requestFrame(callback: FrameCallback): void;

    // Get current viewport
    getViewport(): Viewport;

    // Set viewport
    setViewport(viewport: Viewport): void;
  };

  // User interaction
  ui: {
    // Show toast notification
    toast(message: string, type?: 'info' | 'success' | 'error'): void;

    // Prompt for input
    prompt(options: PromptOptions): Promise<string | null>;

    // Open modal
    modal(content: HTMLElement): ModalHandle;
  };

  // Plugin metadata
  meta: {
    version: string;
    name: string;
    author: string;
  };
}
```

**Plugin Manifest:**

```json
{
  "id": "candlestick-chart",
  "name": "Candlestick Chart",
  "version": "1.0.0",
  "author": "0x1234...5678",
  "description": "OHLC candlestick visualization for financial data",
  "entry": "index.js",
  "permissions": ["data:read", "render:canvas"],
  "pricing": {
    "type": "subscription",
    "amount": 1000000000000000,
    "currency": "wei"
  }
}
```

#### 6.3 UI Framework

**Technology:** Preact + MobX

**Pattern:** Observer Only

```
UI Component
     │
     │ observes
     ▼
MobX Store ──────────────┐
     │                   │
     │ triggers          │ updates
     ▼                   │
Database API ────────────┘
     │
     │ (Worker message)
     ▼
DuckDB Worker
```

**Key Principle:** UI components never drive the physics engine directly. They observe state and dispatch actions.

---

## Data Flow Examples

### Example 1: Query and Render

```
1. User types query in Command Bar
2. UI dispatches action to store
3. Store calls db.querySeries()
4. Main thread sends message to Worker
5. Worker executes DuckDB query
6. Worker returns Float64Arrays (transferable)
7. Store updates observable state
8. Renderer observes change, calls drawSeries()
9. Canvas renders at 60fps with LOD from Governor
```

### Example 2: Publish Data

```
1. Contributor drops CSV file
2. UI calls db.ingestFile()
3. Worker parses and inserts to DuckDB
4. Contributor clicks "Publish"
5. UI calls dataStorage.store() → returns CID
6. UI calls attestationService.attest() → returns attestation
7. UI calls dataCatalog.publish() with CID + metadata
8. Feed appears in global catalog
```

### Example 3: Verify Portable Truth

```
1. User drags PNG into D4DA
2. UI extracts EXIF metadata (dataHash, queryCID)
3. UI calls dataStorage.retrieve(queryCID)
4. UI reconstructs query and re-executes
5. UI computes SHA-256 of result
6. Compare hashes → "Verified" or "Mismatch"
```

---

## File Structure

```
src/
├── lib/
│   ├── types.ts           # Core domain types
│   ├── db.ts              # Main thread database proxy
│   ├── db_internal.ts     # Worker-side database implementation
│   ├── renderer.ts        # Canvas 2D / WebGPU rendering
│   ├── bridge.ts          # Arrow IPC zero-copy helpers
│   └── ingest.ts          # File ingestion utilities
│
├── workers/
│   └── db.worker.ts       # DuckDB Web Worker
│
├── platform/
│   ├── capabilities.ts    # Browser capability detection
│   └── governor.ts        # PID controller for frame budget
│
├── components/
│   └── Canvas.tsx         # Preact canvas wrapper
│
├── network/               # P2P layer
│   ├── index.ts           # Public API
│   ├── types.ts           # P2P types (PeerId, PeerInfo, etc.)
│   ├── dht.ts             # Kademlia DHT for discovery
│   ├── webrtc.ts          # WebRTC DataChannel wrapper
│   ├── discovery.ts       # Bootstrap nodes, peer discovery
│   ├── transfer.ts        # Data transfer with receipts
│   └── receipts.ts        # Transfer receipt generation/verification
│
├── settlement/            # Base L2 settlement layer
│   ├── index.ts           # Public API
│   ├── types.ts           # Settlement types
│   ├── batch.ts           # Receipt batching logic
│   ├── contract.ts        # Base L2 contract interface
│   ├── scheduler.ts       # Weekly settlement scheduler
│   └── rewards.ts         # Reward calculation (50/20/20/10 split)
│
├── identity/              # Wallet integration
│   └── wallet.ts          # WalletConnect (Base L2)
│
├── catalog/               # [NEW] Data catalog
│   ├── index.ts           # Catalog API
│   ├── attestation.ts     # Attestation service
│   └── reputation.ts      # Reputation engine
│
├── data/                  # [NEW] Data fetchers & bootstrap
│   ├── bootstrap.ts       # Bootstrap feed definitions
│   └── fetchers/          # API clients for public data
│       ├── index.ts       # Re-exports all fetchers
│       ├── fred.ts        # FRED economic data
│       ├── coinbase.ts    # Coinbase crypto prices
│       ├── coingecko.ts   # CoinGecko crypto (10K+ coins)
│       ├── openmeteo.ts   # Open-Meteo weather data
│       ├── wikipedia.ts   # Wikipedia pageviews
│       └── github.ts      # GitHub commit activity
│
├── plugins/               # [NEW] Plugin system
│   ├── host.ts            # Plugin host/sandbox
│   ├── sdk.ts             # Plugin SDK
│   └── marketplace.ts     # Plugin marketplace API
│
└── main.tsx               # Application entry point
```

---

## Performance Budgets

| Metric | Target | Measurement |
|--------|--------|-------------|
| TTIP (Time to Interactive Photon) | <300ms | From query to render complete |
| Frame Budget | 16ms | requestAnimationFrame callback |
| Query Latency | <100ms | Indexed lookup |
| Memory Limit (Browser) | 2GB | Soft limit with warning |
| Startup Time | <2s | Cold start to interactive |

---

## Security Model

### Browser Sandbox

- All data processing is client-side
- No data uploaded to servers (except IPFS for published feeds)
- Worker isolation for DuckDB execution
- CSP headers prevent XSS

### Plugin Sandbox

- Plugins run in iframes with `sandbox` attribute
- No access to parent window APIs
- Communication via postMessage only
- Permissions declared in manifest

### Attestation Security

- SHA-256 hashes for data integrity
- Wallet signatures for identity
- L2 anchoring for timestamp proof
- Stake slashing for fraud deterrence

---

## Migration Notes

### From v1 (Curiosity Engine) to v2 (Data Commons)

**What stays:**
- `src/lib/db.ts`, `src/lib/db_internal.ts` - Database layer unchanged
- `src/lib/renderer.ts` - Rendering layer unchanged
- `src/lib/bridge.ts` - Transport layer unchanged
- `src/platform/governor.ts` - Resource management unchanged
- `src/workers/db.worker.ts` - Worker unchanged

**What's added:**
- `src/network/` - True P2P data distribution (WebRTC/DHT)
- `src/settlement/` - Base L2 batch settlement and rewards
- `src/catalog/` - Data discovery and attestation
- `src/plugins/` - Community extensions

**What's removed:**
- Crisis Alpha as sole data source (now one feed among many)
- Hardcoded "Trojan Horse" upsell (replaced by data marketplace)
- Lightning Network support (Base L2 only)
- Multi-chain payment options (Base L2 only)
- Centralized API indexing (P2P-first)

### v2.1 Architecture Shift (Current)

**Critical Changes:**
1. **Base L2 Only:** All payments/settlements on Base (Coinbase's Optimism L2). No Lightning, no multi-chain.
2. **P2P-First:** Data distribution via WebRTC/libp2p DHT. API fallback is last resort, not primary.
3. **Content-Addressed:** Data stored by SHA-256 hash. Hash = address. Immutable historical data cached forever.
4. **Proof-of-Transfer:** Every data transfer generates signed receipt for reward tracking.
5. **Reward Chain:** 50/20/20/10 split (Contributor/Validator/Protocol/DataFund). Weekly batch settlement.

The existing code provides the **query and visualization foundation**. The new layers add **true P2P distribution, cryptographic receipts, and economic incentives** on top.
