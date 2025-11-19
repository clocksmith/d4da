# Phase 3 – Swarm (Network Layer)

**Goal**: Peer-to-peer data cache with cryptographic provenance

**Status**: Pending Phase 2 completion

**Dependencies**: Phase 2 complete (Recipe system, export pipeline)

---

## Sequential Core

### Identity Substrate
- [ ] **DID/Ed25519 key generation** (`src/lib/identity.ts`)
  - Generate Ed25519 keypair on first launch
  - Store private key in IndexedDB (encrypted at rest)
  - Derive DID (Decentralized Identifier) from public key
  - Display DID in UI (user's "network identity")
- [ ] **Signing interface**:
  - Sign ingested data points with private key
  - Attach signature as metadata: `{ sig: "0x...", pubkey: "did:key:..." }`
  - Verify signatures from peers before trusting data
- [ ] **Key rotation**:
  - Allow user to generate new keypair
  - Sign rotation message with old key (provenance chain)
- **Reference**: VISION.md §3.1 (Layer 0: Identity)

---

### WebRTC Transport
- [ ] **Base P2P connection manager** (`src/lib/swarm.ts`)
  - Use WebRTC Data Channels for P2P communication
  - Implement signaling server (Cloudflare Workers or self-hosted)
  - NAT traversal via STUN/TURN servers
  - Maintain peer connection pool (max 32 peers)
- [ ] **Discovery protocol**:
  - Announce available series IDs to peers
  - Request series from peers before hitting origin APIs
  - DHT-style routing (closest peers first)
- [ ] **Connection management**:
  - Auto-reconnect on disconnect
  - Bandwidth throttling (don't saturate user's network)
  - Peer scoring (prefer low-latency, high-uptime peers)
- **Reference**: VISION.md §3.4 (Layer 3: Network - The Swarm)

---

### Content Addressing
- [ ] **Chunk hashing** (`src/lib/content-address.ts`)
  - Split Parquet files into 1MB chunks
  - Hash each chunk (SHA-256)
  - Create manifest: `{ chunks: [{ hash, offset, size }], signature }`
- [ ] **Manifest format**:
  ```typescript
  interface DataManifest {
    seriesId: string;
    version: number;  // Increments on update
    chunks: Array<{
      hash: string;      // SHA-256 of chunk
      offset: number;    // Byte offset in Parquet file
      size: number;      // Chunk size in bytes
    }>;
    signature: string;   // Ed25519 sig of manifest
    pubkey: string;      // DID of publisher
  }
  ```
- [ ] **Deduplication**:
  - Multiple peers with same chunk → download once
  - Merkle tree for efficient updates (only changed chunks)
- **Reference**: VISION.md §3.4 (Layer 3: Network)

---

### Reputation Ledger
- [ ] **Bandwidth proofs** (`src/lib/reputation.ts`)
  - Track bytes uploaded to peers
  - Track bytes downloaded from peers
  - Ratio: upload/download (reward seeders)
- [ ] **Slash logic**:
  - Detect bad data (signature verification fails)
  - Downrank peer in connection pool
  - Eventual ban (never connect again)
- [ ] **On-chain anchoring** (optional, Phase 4):
  - Publish reputation proofs to Ethereum L2
  - Prevent Sybil attacks (cost to spin up new identity)
- **Reference**: VISION.md §3.1 (Layer 0: Identity - The Ledger)

---

### Swarm Cache Integration
- [ ] **Extend DatabaseService** (`src/lib/db.ts`)
  - Add `querySwarm(seriesId)` method
  - Check Swarm cache before hitting origin API
  - Fallback: origin API if no peers have data
- [ ] **Cache priority**:
  1. Local OPFS (fastest)
  2. Swarm peers (fast, P2P)
  3. Origin API (slowest, rate-limited)
- [ ] **Write-through**:
  - When ingesting from origin API, broadcast to Swarm
  - Allow peers to cache recent data
- [ ] **Eviction policy**:
  - LRU eviction for Swarm cache (separate from local OPFS)
  - Pin user-requested series (never evict)
- **Reference**: VISION.md §3.4 (Layer 3: Network)

---

## Parallel Tracks

### Security/Compliance
- [ ] **Content filters for PII/binary data**
  - Reject manifests containing PII patterns (SSN, credit cards)
  - Reject binary data (executables, images)
  - Only allow time-series data (Parquet/CSV)
- [ ] **Opt-in legal terms**:
  - User must accept ToS before enabling Swarm mode
  - Disclaimer: "You are responsible for data you share"
  - GDPR compliance: user can delete all shared data
- [ ] **Rate limiting**:
  - Max bandwidth: 1GB/day upload (prevent abuse)
  - Max peers: 32 connections (prevent DDoS)
- **Reference**: VISION.md §8.4 (Security Considerations)

---

### Seed Nodes / Deployment
- [ ] **Minimal bootstrap nodes**
  - Deploy 3-5 seed nodes (Cloudflare Workers + WASM)
  - Provide initial peer discovery
  - Relay signaling messages
- [ ] **TURN server fallback**:
  - When direct P2P fails (corporate firewall)
  - Relay data through TURN server (Cloudflare)
  - Degrades to "pseudo-P2P" (still faster than origin API)
- [ ] **Monitoring**:
  - Track seed node uptime
  - Track peer count over time
  - Alert if <10 peers online (network unhealthy)
- **Reference**: VISION.md §7.3 (Phase 3: The Network - The Swarm)

---

### UI Updates
- [ ] **Swarm status indicator** (`src/components/SwarmStatus.tsx`)
  - Show: peer count, upload/download ratio, reputation score
  - Toggle: enable/disable Swarm mode
  - Display: cached series from peers
- [ ] **Sync queue**:
  - Show: pending downloads from peers
  - Show: upload queue (data being seeded)
  - Cancel: manual override (stop seeding series)
- [ ] **Network graph** (optional):
  - Visualize peer connections
  - Show: data flow (who's seeding what)
- **Reference**: VISION.md §6.4 (Observability & Telemetry)

---

## Prerequisites from Phase 2

**Must be complete before starting Phase 3**:
- ✅ Recipe system (defines what data to share)
- ✅ Export pipeline (Parquet files for sharing)
- ✅ Identity substrate (DID + signing)

---

## Legal/Compliance Risks

**Potential Issues**:
1. **Copyright**: Sharing scraped data may violate ToS of origin APIs
2. **PII**: Accidental sharing of personal data (GDPR/CCPA violation)
3. **Liability**: User shares malicious data (who's responsible?)

**Mitigation**:
- Swarm mode is **opt-in** (disabled by default)
- Legal disclaimer before enabling
- Content filters for PII/malicious data
- User retains full control (can delete all shared data)

**Reference**: VISION.md §3.4 (Layer 3: Network - Legal compliance unclear)

---

## Exit Criteria

Phase 3 is **COMPLETE** when:
- [ ] Identity substrate functional (DID generation, signing)
- [ ] WebRTC P2P connections working (≥10 peers online)
- [ ] Content addressing implemented (Parquet chunking, deduplication)
- [ ] Reputation system prevents bad actors
- [ ] Swarm cache integrated (check peers before origin API)
- [ ] Legal/compliance issues resolved (ToS, GDPR)

---

## Beyond Phase 3

**Phase 4 (Future)**:
- On-chain reputation (Ethereum L2)
- Incentive layer (pay for bandwidth with tokens)
- Global DHT (decentralized series discovery)
- Cross-device sync (mobile → desktop via Swarm)

**Reference**: VISION.md §7.3 (Phase 3: The Network)
