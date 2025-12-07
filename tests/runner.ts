/**
 * Multi-Peer Test Runner
 *
 * Verifies that multiple peers can discover and interact through
 * the signaling server.
 */

const HTTP_HEALTH_URL = process.env.HTTP_HEALTH_URL || 'http://localhost:8081/health';
const EXPECTED_PEERS = parseInt(process.env.EXPECTED_PEERS || '3', 10);
const TIMEOUT_MS = 60000; // 60 second timeout

interface HealthResponse {
  status: string;
  peers: number;
  content: number;
  uptime: number;
}

async function checkHealth(): Promise<HealthResponse | null> {
  try {
    const res = await fetch(HTTP_HEALTH_URL);
    if (!res.ok) return null;
    return res.json() as Promise<HealthResponse>;
  } catch {
    return null;
  }
}

async function waitForPeers(expectedPeers: number, timeoutMs: number): Promise<boolean> {
  const start = Date.now();

  console.log(`Waiting for ${expectedPeers} peers to connect...`);

  while (Date.now() - start < timeoutMs) {
    const health = await checkHealth();

    if (health) {
      console.log(`  Peers: ${health.peers}/${expectedPeers}, Content: ${health.content}`);

      if (health.peers >= expectedPeers) {
        return true;
      }
    } else {
      console.log('  Signaling server not ready...');
    }

    await new Promise((r) => setTimeout(r, 2000));
  }

  return false;
}

async function main() {
  console.log('='.repeat(50));
  console.log('D4DA Multi-Peer Test Runner');
  console.log(`  Health URL: ${HTTP_HEALTH_URL}`);
  console.log(`  Expected Peers: ${EXPECTED_PEERS}`);
  console.log(`  Timeout: ${TIMEOUT_MS / 1000}s`);
  console.log('='.repeat(50));

  // Wait for signaling server
  console.log('\n[1] Waiting for signaling server...');
  let retries = 0;
  while (retries < 10) {
    const health = await checkHealth();
    if (health) {
      console.log('  Signaling server is healthy');
      break;
    }
    retries++;
    await new Promise((r) => setTimeout(r, 1000));
  }

  if (retries >= 10) {
    console.error('FAILED: Signaling server did not become healthy');
    process.exit(1);
  }

  // Wait for peers to connect
  console.log('\n[2] Waiting for peers to register...');
  const peersConnected = await waitForPeers(EXPECTED_PEERS, TIMEOUT_MS);

  if (!peersConnected) {
    console.error(`FAILED: Expected ${EXPECTED_PEERS} peers but timed out`);
    process.exit(1);
  }

  console.log('\n[3] Verifying content discovery...');
  const health = await checkHealth();

  if (!health || health.content === 0) {
    console.error('FAILED: No content announced');
    process.exit(1);
  }

  console.log(`  Content hashes announced: ${health.content}`);

  // Final verification
  console.log('\n' + '='.repeat(50));
  console.log('TEST PASSED');
  console.log(`  - ${health.peers} peers connected`);
  console.log(`  - ${health.content} content hashes available`);
  console.log('='.repeat(50));

  process.exit(0);
}

main().catch((err) => {
  console.error('Test runner error:', err);
  process.exit(1);
});
