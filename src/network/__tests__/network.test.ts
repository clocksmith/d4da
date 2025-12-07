/**
 * Network Layer Integration Tests
 *
 * These tests verify the P2P network layer works correctly.
 * Run in browser context (WebRTC, IndexedDB required).
 *
 * Tests cover:
 * - DHT announcements and provider discovery
 * - Signaling client connection and messaging
 * - WebRTC connection establishment
 * - Data transfer with verification
 * - NetworkManager orchestration
 */

import type { Hash, PeerId, Address, FeedId } from '../../catalog/types';
import { hash, address, feedId as createFeedId } from '../../catalog/types';
import { KademliaDHT, createDHT } from '../dht';
import { PeerDiscovery, createPeerDiscovery } from '../discovery';
import { DataTransfer, createDataTransfer } from '../transfer';
import { WebRTCConnection, createConnection } from '../webrtc';
import { SignalingClient, createSignalingClient } from '../signaling';
import {
  NetworkManager,
  createNetworkManager,
  type NetworkConfig,
} from '../manager';
import { sha256 } from '../../catalog/attestation';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void>): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`✓ ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`✗ ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestPeerId(): PeerId {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return Array.from(array)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('') as PeerId;
}

function createTestAddress(): Address {
  const hex = Array.from({ length: 40 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return address(`0x${hex}`);
}

async function createTestHash(data: string): Promise<Hash> {
  return (await sha256(data)) as Hash;
}

function createTestData(size: number = 1024): Uint8Array {
  const data = new Uint8Array(size);
  crypto.getRandomValues(data);
  return data;
}

// =============================================================================
// DHT Tests
// =============================================================================

async function runDHTTests(): Promise<void> {
  await test('DHT: creates instance with peer ID', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    const stats = dht.getStats();
    assertEqual(stats.nodeId, peerId);
    assertEqual(stats.bootstrapped, false);

    dht.shutdown();
  });

  await test('DHT: bootstrap initializes routing table', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);

    const result = await dht.bootstrap();
    assert(result.ok, 'Bootstrap should succeed');

    const stats = dht.getStats();
    assertEqual(stats.bootstrapped, true);

    dht.shutdown();
  });

  await test('DHT: announce stores content provider', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = await createTestHash('test content');
    const result = await dht.announce(contentHash, peerId, 'local:test');

    assert(result.ok, 'Announce should succeed');

    const stats = dht.getStats();
    assertEqual(stats.contentHashes, 1);
    assertEqual(stats.totalProviders, 1);

    dht.shutdown();
  });

  await test('DHT: findProviders returns announced peers', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const contentHash = await createTestHash('test content 2');
    await dht.announce(contentHash, peerId, 'local:test');

    const result = await dht.findProviders(contentHash);
    assert(result.ok, 'findProviders should succeed');
    if (!result.ok) throw new Error('unreachable');
    assertEqual(result.value.length, 1);
    assertEqual(result.value[0], peerId);

    dht.shutdown();
  });

  await test('DHT: getContentByPeer returns peer content', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const hash1 = await createTestHash('content 1');
    const hash2 = await createTestHash('content 2');

    await dht.announce(hash1, peerId, 'local:test');
    await dht.announce(hash2, peerId, 'local:test');

    const content = dht.getContentByPeer(peerId);
    assertEqual(content.length, 2);
    assert(content.includes(hash1), 'Should include hash1');
    assert(content.includes(hash2), 'Should include hash2');

    dht.shutdown();
  });
}

// =============================================================================
// Discovery Tests
// =============================================================================

async function runDiscoveryTests(): Promise<void> {
  await test('Discovery: creates instance and starts', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const discovery = createPeerDiscovery(dht);
    const result = await discovery.start();

    assert(result.ok, 'Discovery should start');

    discovery.stop();
    dht.shutdown();
  });

  await test('Discovery: announceSelf tracks local peer', async () => {
    const peerId = createTestPeerId();
    const testAddress = createTestAddress();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const discovery = createPeerDiscovery(dht);
    await discovery.start();

    const result = await discovery.announceSelf(peerId, testAddress, 'ws://test');
    assert(result.ok, 'announceSelf should succeed');

    const peerInfo = discovery.getPeer(peerId);
    assertExists(peerInfo);
    assertEqual(peerInfo.address, testAddress);
    assertEqual(peerInfo.reputation, 100);

    discovery.stop();
    dht.shutdown();
  });

  await test('Discovery: recordSuccessfulTransfer increases reputation', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const discovery = createPeerDiscovery(dht);
    await discovery.start();
    await discovery.announceSelf(peerId, createTestAddress(), 'ws://test');

    // Set initial reputation below max
    discovery.updatePeer(peerId, { reputation: 50 });

    discovery.recordSuccessfulTransfer(peerId);
    const peer = discovery.getPeer(peerId);
    assertExists(peer);
    assertEqual(peer.reputation, 51);
    assertEqual(peer.transferCount, 1);

    discovery.stop();
    dht.shutdown();
  });

  await test('Discovery: recordFailedTransfer decreases reputation', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const discovery = createPeerDiscovery(dht);
    await discovery.start();
    await discovery.announceSelf(peerId, createTestAddress(), 'ws://test');

    discovery.updatePeer(peerId, { reputation: 50 });
    discovery.recordFailedTransfer(peerId);

    const peer = discovery.getPeer(peerId);
    assertExists(peer);
    assertEqual(peer.reputation, 45); // -5 for failure

    discovery.stop();
    dht.shutdown();
  });

  await test('Discovery: getActivePeers filters by timeout', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const discovery = createPeerDiscovery(dht, { peerTimeout: 1000 });
    await discovery.start();
    await discovery.announceSelf(peerId, createTestAddress(), 'ws://test');

    let activePeers = discovery.getActivePeers();
    assertEqual(activePeers.length, 1);

    // Manually set old lastSeen
    discovery.updatePeer(peerId, {
      lastSeen: (Date.now() - 2000) as any, // 2 seconds ago, past timeout
    });

    activePeers = discovery.getActivePeers();
    assertEqual(activePeers.length, 0);

    discovery.stop();
    dht.shutdown();
  });
}

// =============================================================================
// WebRTC Tests (Limited - requires signaling server)
// =============================================================================

async function runWebRTCTests(): Promise<void> {
  await test('WebRTC: creates connection instance', async () => {
    const peerId = createTestPeerId();
    let stateChanges: string[] = [];

    const connection = createConnection(peerId, {
      onStateChange: (state) => stateChanges.push(state),
    });

    assertEqual(connection.getState(), 'disconnected');
    assertEqual(connection.getPeerId(), peerId);

    connection.close();
    assert(stateChanges.includes('closed'), 'Should have closed state');
  });

  await test('WebRTC: createOffer sets connecting state', async () => {
    const peerId = createTestPeerId();
    let lastState = '';
    let signalSent = false;

    const connection = createConnection(peerId, {
      onStateChange: (state) => { lastState = state; },
      onSignal: (msg) => { signalSent = msg.type === 'offer'; },
    });

    const result = await connection.createOffer();
    assert(result.ok, 'createOffer should succeed');
    assertEqual(lastState, 'connecting');
    assert(signalSent, 'Should have sent offer signal');

    connection.close();
  });

  await test('WebRTC: send fails when not connected', async () => {
    const peerId = createTestPeerId();
    const connection = createConnection(peerId);

    const data = createTestData(100);
    const result = await connection.send(data);

    assert(!result.ok, 'Send should fail when disconnected');
    if (result.ok) throw new Error('unreachable');
    assert(result.error.message.includes('not open'), 'Should indicate channel not open');

    connection.close();
  });
}

// =============================================================================
// Signaling Tests (Requires running server)
// =============================================================================

async function runSignalingTests(): Promise<void> {
  // These tests are skipped if no signaling server is available
  const testUrl = 'ws://localhost:8080';

  await test('Signaling: creates client instance', async () => {
    const client = createSignalingClient(testUrl);
    assertEqual(client.getState(), 'disconnected');
    assert(!client.isReady(), 'Should not be ready initially');
  });

  await test('Signaling: connect to server (skipped if no server)', async () => {
    const client = createSignalingClient(testUrl);

    // Try to connect with short timeout
    const connectPromise = client.connect();
    const timeoutPromise = new Promise<{ ok: false; error: Error }>((resolve) =>
      setTimeout(() => resolve({ ok: false, error: new Error('Connection timeout') }), 2000)
    );

    const result = await Promise.race([connectPromise, timeoutPromise]);

    if (result.ok) {
      assertEqual(client.getState(), 'connected');

      // Try to register
      const peerId = createTestPeerId();
      const registerResult = await client.register(peerId, []);

      if (registerResult.ok) {
        assert(client.isReady(), 'Should be ready after registration');
        assertEqual(client.getPeerId(), peerId);
      }

      client.close();
    } else {
      console.log('  (Signaling server not available - skipping live tests)');
    }
  });
}

// =============================================================================
// NetworkManager Tests
// =============================================================================

async function runNetworkManagerTests(): Promise<void> {
  await test('NetworkManager: creates instance', async () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://localhost:8080',
    };

    const manager = createNetworkManager(config);
    assertEqual(manager.getState(), 'disconnected');
    assert(!manager.isReady(), 'Should not be ready initially');
    assert(manager.getPeerId() === null, 'Should not have peer ID');
  });

  await test('NetworkManager: start requires address', async () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://localhost:8080',
    };

    const manager = createNetworkManager(config);
    const testAddress = createTestAddress();

    // This will fail if signaling server is not running, which is expected
    const result = await manager.start(testAddress);

    // Either succeeds or fails with connection error
    if (result.ok) {
      assertEqual(manager.getState(), 'connected');
      assertExists(manager.getPeerId());
      manager.stop();
    } else {
      // Expected if no signaling server
      console.log('  (NetworkManager test - signaling not available)');
    }
  });

  await test('NetworkManager: stop cleans up resources', async () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://localhost:8080',
    };

    const manager = createNetworkManager(config);
    manager.stop();

    assertEqual(manager.getState(), 'disconnected');
    assert(manager.getPeerId() === null, 'Peer ID should be null after stop');
  });

  await test('NetworkManager: getStats returns metrics', async () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://localhost:8080',
    };

    const manager = createNetworkManager(config);
    const stats = manager.getStats();

    assertEqual(stats.state, 'disconnected');
    assertEqual(stats.peerId, null);
    assertEqual(stats.servedContent, 0);
  });
}

// =============================================================================
// Transfer Tests (Unit level, no network)
// =============================================================================

async function runTransferTests(): Promise<void> {
  await test('Transfer: creates instance with discovery', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const discovery = createPeerDiscovery(dht);
    await discovery.start();

    const transfer = createDataTransfer(discovery);
    const stats = transfer.getStats();

    assertEqual(stats.totalRequests, 0);
    assertEqual(stats.successfulTransfers, 0);
    assertEqual(stats.failedTransfers, 0);
    assertEqual(stats.successRate, 0);

    transfer.cleanup();
    discovery.stop();
    dht.shutdown();
  });

  await test('Transfer: requestData fails with no peers', async () => {
    const peerId = createTestPeerId();
    const dht = createDHT(peerId);
    await dht.bootstrap();

    const discovery = createPeerDiscovery(dht);
    await discovery.start();

    const transfer = createDataTransfer(discovery);
    const contentHash = await createTestHash('nonexistent');

    const result = await transfer.requestData(contentHash, {
      feedId: createFeedId(crypto.randomUUID()),
      fromAddress: createTestAddress(),
      timeout: 1000,
    });

    assert(!result.ok, 'Should fail with no peers');
    if (result.ok) throw new Error('unreachable');
    assert(
      result.error.message.includes('No peers'),
      'Should indicate no peers found'
    );

    const stats = transfer.getStats();
    assertEqual(stats.totalRequests, 1);
    assertEqual(stats.failedTransfers, 1);

    transfer.cleanup();
    discovery.stop();
    dht.shutdown();
  });
}

// =============================================================================
// Hash Verification Tests
// =============================================================================

async function runHashVerificationTests(): Promise<void> {
  await test('Hash: SHA-256 is consistent', async () => {
    const data = 'hello world';
    const hash1 = await sha256(data);
    const hash2 = await sha256(data);

    assertEqual(hash1, hash2, 'Same input should produce same hash');
    assertEqual(
      hash1,
      'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9',
      'Should match known SHA-256'
    );
  });

  await test('Hash: different inputs produce different hashes', async () => {
    const hash1 = await sha256('input1');
    const hash2 = await sha256('input2');

    assert(hash1 !== hash2, 'Different inputs should produce different hashes');
  });

  await test('Hash: binary data hashes correctly', async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    const hashResult = await sha256(data);

    assert(hashResult.length === 64, 'SHA-256 hash should be 64 hex chars');
    assert(/^[0-9a-f]+$/.test(hashResult), 'Should be hex string');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllNetworkTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  console.log('=== D4DA Network Layer Tests ===\n');

  console.log('--- Hash Verification Tests ---');
  await runHashVerificationTests();

  console.log('\n--- DHT Tests ---');
  await runDHTTests();

  console.log('\n--- Discovery Tests ---');
  await runDiscoveryTests();

  console.log('\n--- WebRTC Tests ---');
  await runWebRTCTests();

  console.log('\n--- Transfer Tests ---');
  await runTransferTests();

  console.log('\n--- NetworkManager Tests ---');
  await runNetworkManagerTests();

  console.log('\n--- Signaling Tests ---');
  await runSignalingTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runNetworkTests = runAllNetworkTests;
}
