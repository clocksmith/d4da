# D4DA Integration Tests

Multi-peer integration tests for verifying P2P behavior.

## Test Types

### 1. In-Browser Tests (`/public/tests.html`)

Run in browser with WebRTC support:

```bash
npm run dev
# Open http://localhost:5173/tests.html
```

Tests include:
- Catalog (DuckDB, ASOF JOIN)
- Network (DHT, Discovery, WebRTC)
- Multi-Peer (requires signaling server)

### 2. Playwright E2E Tests (Recommended)

**Real WebRTC connections** between multiple browser tabs:

```bash
# Run all E2E tests (headless)
npm run test:e2e

# Run with browser visible
npm run test:e2e:headed

# Run with Playwright UI (best for debugging)
npm run test:e2e:ui

# Run with step-by-step debugging
npm run test:e2e:debug
```

Tests cover:
- Two peers connect to signaling server
- Content announcement and discovery
- WebRTC data channel transfer
- Three-peer network formation
- Peer disconnection handling
- Multiple providers for same content

### 3. Swarm Tests (Recommended for P2P validation)

Multi-peer simulation with realistic behavior profiles. **Requires signaling server.**

```bash
# Start signaling + dev server first
npm run dev:p2p

# Then run swarm tests (in another terminal)
npm run test:swarm          # Full suite (~2 min, 20+ peers)
npm run test:swarm:stress   # Large datasets (5 min timeout)
npm run test:swarm:report   # Generate HTML report
```

Swarm tests simulate:
- **Peer profiles**: power (99% uptime), casual (70%), flaky (40%), leech (consumer-only)
- **Network compositions**: healthy, stressed, adversarial, bootstrap
- **Data scenarios**: various sizes (1KB-2MB), resolutions, patterns
- **Churn**: disconnect/reconnect cycles
- **Tracing**: DHT lookups, WebRTC connections, query latencies

See `tests/e2e/swarm/` for implementation details.

### 4. Docker Multi-Peer Tests

True distributed testing with isolated network stacks:

```bash
# Run all tests
docker-compose -f tests/docker-compose.test.yml up --build

# Clean up
docker-compose -f tests/docker-compose.test.yml down
```

This spins up:
- 1 signaling server
- 2 provider peers (announce content)
- 1 consumer peer (discovers providers)
- 1 test runner (verifies behavior)

## Test Architecture Comparison

| Aspect | In-Memory | Playwright E2E | Swarm | Docker |
|--------|-----------|----------------|-------|--------|
| WebRTC Data Channels | No (mocked) | **Yes (real)** | **Yes (real)** | No (Node.js) |
| Network Isolation | No | Partial (tabs) | Partial (contexts) | Yes (containers) |
| Realistic Behavior | No | Basic | **Yes (profiles)** | Basic |
| Peer Count | 2-5 | 2-5 | **20-50+** | 3-5 |
| Speed | ~100ms | ~5s/test | ~2min suite | ~30s startup |
| CI/CD Ready | Yes | Yes | Manual trigger | Yes |
| NAT Traversal | No | No (localhost) | No (localhost) | No |
| Tracing | No | Console | **Full metrics** | Logs |

### Same-Machine Testing

The in-browser tests create multiple peer instances in the same JS runtime:

```
┌─────────────────────────────────────────────┐
│                 Browser Tab                 │
├──────────┬──────────┬──────────┬───────────┤
│  Peer 1  │  Peer 2  │  Peer 3  │    ...    │
│  (DHT)   │  (DHT)   │  (DHT)   │           │
└────┬─────┴────┬─────┴────┬─────┴───────────┘
     │          │          │
     └──────────┼──────────┘
                ▼
     ┌──────────────────────┐
     │   Signaling Server   │
     │   (ws://localhost)   │
     └──────────────────────┘
```

**Pros:**
- Fast, no container overhead
- Easy to debug
- Tests protocol logic

**Cons:**
- Doesn't test NAT traversal
- All peers share memory
- No network latency simulation

### Docker Multi-Peer Testing

Each peer runs in its own container with separate network:

```
┌──────────┐  ┌──────────┐  ┌──────────┐
│  Peer 1  │  │  Peer 2  │  │  Peer 3  │
│ Container│  │ Container│  │ Container│
└────┬─────┘  └────┬─────┘  └────┬─────┘
     │             │             │
     └─────────────┼─────────────┘
                   ▼
          ┌────────────────┐
          │   Signaling    │
          │   Container    │
          └────────────────┘
```

**Pros:**
- True network isolation
- Tests signaling protocol fully
- Can simulate network conditions

**Cons:**
- WebRTC data channels need browser
- More complex setup

## Running Individual Components

### Signaling Server Only

```bash
npm run signaling
# Or with Docker
docker build -t d4da-signaling -f server/Dockerfile .
docker run -p 8080:8080 -p 8081:8081 d4da-signaling
```

### Test Peer (Node.js)

```bash
# Provider
PEER_ID=provider-1 \
PEER_ROLE=provider \
SIGNALING_URL=ws://localhost:8080 \
CONTENT_HASHES=hash1,hash2 \
npx tsx tests/peer.ts

# Consumer
PEER_ID=consumer-1 \
PEER_ROLE=consumer \
SIGNALING_URL=ws://localhost:8080 \
FETCH_CONTENT=hash1 \
npx tsx tests/peer.ts
```

## Adding New Tests

### Browser Tests

Add to `src/network/__tests__/multi-peer.test.ts`:

```typescript
await test('My new test', async () => {
  const peer = await createTestPeer();
  try {
    // Test logic
    assert(condition, 'Error message');
  } finally {
    peer.cleanup();
  }
});
```

### Docker Tests

Add new service to `tests/docker-compose.test.yml`:

```yaml
peer-new:
  build:
    context: ..
    dockerfile: tests/Dockerfile.peer
  environment:
    - PEER_ID=peer-new
    - PEER_ROLE=provider
    - SIGNALING_URL=ws://signaling:8080
```

## Memory Requirements (Swarm Tests)

Each Playwright Chromium instance uses ~200-400MB:

| Composition | Peers | Memory |
|-------------|-------|--------|
| bootstrap | 6 | ~2GB |
| healthy | 20 | ~6-8GB |
| stressed | 31 | ~10-12GB |
| adversarial | 26 | ~8-10GB |

A 128GB machine can run 50+ peers. For CI, use `bootstrap` composition.

## Limitations

1. **WebRTC Data Channels** - Node.js doesn't have native WebRTC. The Docker tests verify signaling protocol only. Full WebRTC testing requires browsers.

2. **NAT Traversal** - Same-machine tests don't exercise STUN/TURN. For real NAT testing, run peers on different networks.

3. **Network Conditions** - Use Docker's `tc` (traffic control) or tools like `toxiproxy` to simulate latency/packet loss.

4. **Swarm Non-Determinism** - Flaky peers have random behavior. Use `--retries=2` for stability.
