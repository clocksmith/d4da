# CATSCAN: D4DA Repository

Component: `d4da`

Parent: none

## Target

Deliver the Decentralized Historical Archive ("IPFS for Time-Series")—a permanent, censorship-resistant cache and cross-category alignment substrate for public and private time-series data with cryptographic provenance.

## Authority

- Owns the six-layer client architecture (Network, Catalog, Storage, Execution, Transport, Presentation), Base L2 batch settlement contracts, and DuckDB Wasm storage layer.
- Does not own live high-frequency trading feeds, raw inference kernels (Doppler), or formal verification gates (Doe).

## Scope

- Source core (`src/lib/`, `src/workers/`, `src/platform/`, `src/components/`).
- Network & Settlement (`src/network/`, `src/settlement/`, `src/identity/`).
- Apps & Benchmarks (`apps/main/`, `apps/dashboard/`, `apps/benchmarks/`).
- Base L2 Smart Contracts (`contracts/`).

## Contracts

- Input: Public time-series streams, CSV/Parquet uploads, and DHT peer requests.
- Output: Content-addressed bi-temporal queries, Arrow IPC zero-copy buffers, signed transfer receipts, and `PortableTruthVerifier` proofs.

## Invariants

- Base L2 only for settlement; no multi-chain sprawl.
- P2P-first: local cache $\rightarrow$ DHT peers $\rightarrow$ API fallback (last resort only).
- DuckDB operations isolated in Web Workers; 16ms frame budget enforced by Governor PID.
- All transfer receipts must be cryptographically signed.

## Acceptance

- `npm run type-check` passes cleanly.
- `npm run build` succeeds.
- Browser benchmarks pass at `http://localhost:5173/benchmarks/`.

## Non-goals

- Real-time trading execution, centralized SaaS database hosting, or unverified market data claims.

## Freedom

Any query optimization, storage compaction, or UI rendering approach is permitted if it preserves the six-layer boundary and respects the 16ms frame budget.
