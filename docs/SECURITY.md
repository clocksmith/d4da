# Security Policy

This document describes the security model, practices, and known limitations of D4DA.

---

## Reporting Vulnerabilities

If you discover a security vulnerability in D4DA, please report it responsibly:

1. **Do NOT** open a public GitHub issue for security vulnerabilities
2. Email security concerns to the project maintainers directly
3. Include a detailed description of the vulnerability and steps to reproduce
4. Allow reasonable time (90 days) for the issue to be addressed before public disclosure

We will acknowledge receipt within 48 hours and provide an initial assessment within 7 days.

---

## Security Model

### Threat Model

D4DA is designed as a **decentralized historical archive** for time-series data. The security model focuses on:

**What D4DA protects against:**
- Data tampering after publication (content-addressed storage)
- False attribution of data sources (cryptographic attestations)
- Unauthorized reward claims (signed transfer receipts)
- Malicious plugin execution (iframe sandbox isolation)
- SQL injection attacks (parameterized queries only)
- Cross-site scripting (CSP headers, sandbox attributes)

**What D4DA does NOT protect against:**
- Compromised contributor wallets (user responsibility)
- Malicious data published by contributors with valid signatures
- Network-level surveillance (no traffic encryption beyond TLS)
- Data stored on disk (no encryption at rest)
- Side-channel attacks on client devices

### Trust Assumptions

1. **Browser security model is intact** - We rely on browser sandboxing, CORS, and CSP
2. **Cryptographic primitives are sound** - SHA-256, secp256k1, ECDSA
3. **User controls their private keys** - Wallet security is user responsibility
4. **Base L2 operates correctly** - Settlement depends on Optimism/Base chain security

---

## Data Integrity

### Content-Addressed Storage

All data in D4DA is stored by its SHA-256 hash. The hash serves as the address:

```
Data -> SHA-256 -> Hash (address)
```

**Guarantees:**
- Hash = address ensures data cannot be modified after storage
- Any tampering produces a different hash, breaking the address
- Historical data is immutable once published

**Implementation:**
- `src/lib/content-store.ts` - ContentStore facade
- `src/catalog/attestation.ts` - Hash calculation and verification

### Attestation Chain

Data provenance is tracked through cryptographic attestations:

1. **Source Attestation:** Hash of original data + source URL + timestamp
2. **Contributor Signature:** Wallet signature (secp256k1) binding identity to attestation
3. **L2 Anchoring:** Optional on-chain timestamp proof (Base L2)

```typescript
interface Attestation {
  subject: { type: 'feed' | 'claim'; id: FeedId; cid: CID };
  attester: Address;
  timestamp: Timestamp;
  proof: {
    dataHash: Hash;      // SHA-256 of content
    signature: Signature; // secp256k1 signature
    anchorTx?: TxHash;   // Base L2 transaction (optional)
  };
}
```

---

## Cryptographic Signatures

### Transfer Receipts

Every data transfer generates a signed receipt for reward tracking:

```typescript
interface TransferReceipt {
  id: string;
  dataHash: Hash;
  feedId: FeedId;
  from: Address;        // Server address
  to: Address;          // Receiver address
  sizeBytes: number;
  timestamp: Timestamp;
  signature: Signature; // Signed by receiver (secp256k1)
}
```

**Security properties:**
- Receipts are signed by the data receiver using secp256k1
- Signature verification uses viem/wagmi libraries
- Invalid signatures are rejected before storage
- Receipts batch for weekly settlement (reduces gas, prevents spam)

**Implementation:** `src/network/receipts.ts`

### Wallet Integration

Identity and signing uses WalletConnect with Base L2:

- Message signing for attestations and receipts
- Transaction signing for settlement
- Address-based identity (no username/password)

**Implementation:** `src/identity/wallet.ts`

---

## Browser Sandbox

### Client-Side Processing

All data processing occurs client-side:

- **No server uploads:** Data is not sent to D4DA servers
- **P2P only:** Published data goes directly to the P2P network
- **Worker isolation:** DuckDB runs in a Web Worker, isolated from main thread
- **OPFS storage:** Browser-managed Origin Private File System

### Content Security Policy

The application enforces CSP headers to prevent XSS:

- Scripts only from same origin and trusted CDNs
- No inline script execution
- No eval() or similar dynamic code execution
- Frame-ancestors restricted

### Cross-Origin Isolation

For optimal security and performance:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- Enables SharedArrayBuffer for zero-copy transfers

---

## Plugin Isolation

### Sandbox Architecture

Plugins run in sandboxed iframes with strict isolation:

```html
<iframe
  sandbox="allow-scripts"
  src="plugin-origin/index.html"
  csp="default-src 'self'; script-src 'self'"
></iframe>
```

**Restrictions:**
- No access to parent window APIs
- No access to cookies or localStorage of host
- No navigation of parent frame
- No form submission
- No popups or new windows

### Permission Model

Plugins declare required permissions in their manifest:

```json
{
  "permissions": ["data:read", "render:canvas"]
}
```

Available permissions:
- `data:read` - Query feed data (read-only)
- `render:canvas` - Access canvas for visualization
- `ui:toast` - Show notifications
- `ui:prompt` - Request user input

**Enforcement:**
- Host validates permissions before plugin load
- SDK methods check permissions before execution
- Undeclared permissions result in rejection

### Communication

Plugin-host communication uses postMessage only:

```typescript
// Plugin -> Host
window.parent.postMessage({ type: 'query', feedId: '...' }, '*');

// Host -> Plugin
iframe.contentWindow.postMessage({ type: 'result', data: [...] }, pluginOrigin);
```

**Implementation:** `src/plugins/host.ts`, `src/plugins/sdk.ts`

---

## SQL Injection Prevention

### Parameterized Queries Only

All SQL queries MUST use prepared statements with parameter binding:

```typescript
// CORRECT: Parameterized query
await db.executeQuery({
  sql: 'SELECT * FROM points WHERE series_id = ? AND t_event > ?',
  params: [seriesId, startTime]
});

// WRONG: String concatenation (NEVER DO THIS)
await db.executeQuery({
  sql: `SELECT * FROM points WHERE series_id = '${seriesId}'`  // SQL INJECTION RISK
});
```

**Enforcement:**
- Code review requirement for all database changes
- Prepared statement pattern documented in CLAUDE.md
- DuckDB parameterization handles escaping automatically

**Implementation:** `src/lib/db.ts`, `src/workers/db.worker.ts`

---

## Known Limitations

### No Encryption at Rest

Data stored in OPFS (browser) or local files (desktop) is **not encrypted**:

- Users with device access can read stored data
- Suitable for public/historical data (the primary use case)
- NOT suitable for sensitive or private data
- Users should enable device-level encryption if needed

### No Traffic Encryption Beyond TLS

P2P transfers rely on WebRTC's built-in DTLS encryption:

- Data in transit is encrypted between peers
- Signaling server traffic uses TLS
- No additional application-layer encryption
- Metadata (who is transferring what) may be observable

### Reputation System Limitations

The reputation system provides soft protection:

- New contributors start with low reputation
- Reputation is advisory, not enforced at protocol level
- Determined attackers can build reputation over time
- Staking and slashing provide economic deterrence (when deployed)

### Settlement Contract Not Deployed

As of December 2025:

- Settlement contract code is complete
- Contract is NOT yet deployed to Base Sepolia or mainnet
- Batch settlement is wired but non-functional until deployment
- See TODO.md for deployment status

### WebRTC Signaling Centralization

Current signaling infrastructure:

- Signaling server is implemented but not deployed to production
- Decentralized signaling via DHT is available as fallback
- Initial connection establishment requires signaling
- Post-connection, all data transfer is direct P2P

---

## Security Best Practices for Users

1. **Protect your wallet:** Use hardware wallets for significant holdings
2. **Verify attestations:** Check data provenance before trusting results
3. **Review plugin permissions:** Only install plugins with minimal required permissions
4. **Keep browser updated:** Security patches for WebRTC, Wasm, etc.
5. **Use device encryption:** Enable full-disk encryption for local data protection
6. **Verify Portable Truth:** When receiving shared charts, drag back into D4DA to verify

---

## Security Best Practices for Contributors

1. **Use prepared statements:** Never concatenate user input into SQL
2. **Validate all inputs:** Check types, ranges, and formats
3. **Follow CSP guidelines:** No inline scripts or eval()
4. **Test plugin isolation:** Verify plugins cannot escape sandbox
5. **Sign commits:** Use GPG signing for code contributions
6. **Run type-check:** `npm run type-check` catches many issues

---

## Audit Status

| Component | Audit Status | Notes |
|-----------|--------------|-------|
| Core database layer | Internal review | No external audit |
| P2P network layer | Internal review | No external audit |
| Settlement contracts | Not audited | Contract not deployed |
| Plugin sandbox | Internal review | Browser security model |
| Cryptographic code | Uses vetted libraries | viem, noble-secp256k1 |

External security audits are planned before mainnet settlement deployment.
