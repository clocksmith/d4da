/**
 * Multi-Peer Integration Tests
 *
 * These tests verify P2P communication between multiple peers.
 * They require the signaling server to be running.
 *
 * Run the signaling server first:
 *   npm run signaling
 *
 * Then run these tests in a browser environment that supports WebRTC.
 */

import type { Hash, PeerId, Address, FeedId } from '../../catalog/types';
import { address, feedId as createFeedId } from '../../catalog/types';
import { createDHT, type KademliaDHT } from '../dht';
import { createPeerDiscovery, type PeerDiscovery } from '../discovery';
import {
  createSignalingClient,
  type SignalingClient,
} from '../signaling';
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
const SIGNALING_URL = 'ws://localhost:8080';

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
    console.error(`☒ ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

// =============================================================================
// Test Helpers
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

/**
 * Create a peer with DHT, Discovery, and Signaling connected.
 */
interface TestPeer {
  id: PeerId;
  address: Address;
  dht: KademliaDHT;
  discovery: PeerDiscovery;
  signaling: SignalingClient;
  cleanup: () => void;
}

async function createTestPeer(
  id?: PeerId,
  waitForRegistration = true
): Promise<TestPeer> {
  const peerId = id || createTestPeerId();
  const peerAddress = createTestAddress();

  const dht = createDHT(peerId);
  await dht.bootstrap();

  const discovery = createPeerDiscovery(dht);
  await discovery.start();

  const signaling = createSignalingClient(SIGNALING_URL, {
    onError: (err) => console.error(`[Peer ${peerId.slice(0, 8)}] Error:`, err),
  });

  const connectResult = await signaling.connect();
  if (!connectResult.ok) {
    throw new Error(`Failed to connect peer ${peerId.slice(0, 8)}: ${connectResult.error.message}`);
  }

  if (waitForRegistration) {
    const registerResult = await signaling.register(peerId, []);
    if (!registerResult.ok) {
      throw new Error(`Failed to register peer ${peerId.slice(0, 8)}: ${registerResult.error.message}`);
    }
  }

  discovery.attachSignaling(signaling);

  return {
    id: peerId,
    address: peerAddress,
    dht,
    discovery,
    signaling,
    cleanup: () => {
      signaling.close();
      discovery.stop();
      dht.shutdown();
    },
  };
}

async function waitForCondition(
  condition: () => boolean,
  timeoutMs = 5000,
  intervalMs = 100
): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timeout waiting for condition');
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

// =============================================================================
// Connection Tests
// =============================================================================

async function runConnectionTests(): Promise<void> {
  await test('Multi-Peer: Two peers can connect to signaling server', async () => {
    const peer1 = await createTestPeer();
    const peer2 = await createTestPeer();

    try {
      assert(peer1.signaling.isReady(), 'Peer 1 should be ready');
      assert(peer2.signaling.isReady(), 'Peer 2 should be ready');
      assert(peer1.id !== peer2.id, 'Peers should have different IDs');
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });

  await test('Multi-Peer: Three peers register simultaneously', async () => {
    const peers: TestPeer[] = [];

    try {
      // Create 3 peers in parallel
      const peerPromises = [
        createTestPeer(),
        createTestPeer(),
        createTestPeer(),
      ];
      peers.push(...(await Promise.all(peerPromises)));

      assert(peers.every((p) => p.signaling.isReady()), 'All peers should be ready');

      const uniqueIds = new Set(peers.map((p) => p.id));
      assertEqual(uniqueIds.size, 3, 'All peers should have unique IDs');
    } finally {
      peers.forEach((p) => p.cleanup());
    }
  });
}

// =============================================================================
// Content Discovery Tests
// =============================================================================

async function runDiscoveryTests(): Promise<void> {
  await test('Multi-Peer: Peer can announce and find content', async () => {
    const peer1 = await createTestPeer();
    const peer2 = await createTestPeer();

    try {
      const contentHash = await createTestHash('shared content');

      // Peer 1 announces content
      peer1.signaling.announce(contentHash);
      await peer1.dht.announce(contentHash, peer1.id, 'local:test');

      // Wait a bit for announcement to propagate
      await new Promise((r) => setTimeout(r, 500));

      // Peer 2 finds providers via signaling
      const providersResult = await peer2.signaling.findProviders(contentHash);
      assert(providersResult.ok, 'findProviders should succeed');
      if (!providersResult.ok) throw new Error('unreachable');

      assert(providersResult.value.includes(peer1.id), 'Should find peer 1 as provider');
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });

  await test('Multi-Peer: Multiple providers for same content', async () => {
    const peers = await Promise.all([
      createTestPeer(),
      createTestPeer(),
      createTestPeer(),
    ]);

    try {
      const contentHash = await createTestHash('popular content');

      // All peers announce the same content
      for (const peer of peers) {
        peer.signaling.announce(contentHash);
        await peer.dht.announce(contentHash, peer.id, 'local:test');
      }

      await new Promise((r) => setTimeout(r, 500));

      // Create a new peer to search
      const searcher = await createTestPeer();

      try {
        const result = await searcher.signaling.findProviders(contentHash);
        assert(result.ok, 'findProviders should succeed');
        if (!result.ok) throw new Error('unreachable');

        assertEqual(result.value.length, 3, 'Should find all 3 providers');
      } finally {
        searcher.cleanup();
      }
    } finally {
      peers.forEach((p) => p.cleanup());
    }
  });

  await test('Multi-Peer: Content not found returns empty array', async () => {
    const peer = await createTestPeer();

    try {
      const nonexistentHash = await createTestHash('nonexistent-' + Date.now());

      const result = await peer.signaling.findProviders(nonexistentHash);
      assert(result.ok, 'findProviders should succeed');
      if (!result.ok) throw new Error('unreachable');

      assertEqual(result.value.length, 0, 'Should return empty array for unknown content');
    } finally {
      peer.cleanup();
    }
  });
}

// =============================================================================
// Signaling Exchange Tests
// =============================================================================

async function runSignalingExchangeTests(): Promise<void> {
  await test('Multi-Peer: SDP offer is relayed between peers', async () => {
    let offerReceived = false;
    let receivedFrom: PeerId | null = null;

    const peer1 = await createTestPeer();

    // Create peer2 with offer handler
    const peer2Id = createTestPeerId();
    const peer2Address = createTestAddress();
    const dht2 = createDHT(peer2Id);
    await dht2.bootstrap();
    const discovery2 = createPeerDiscovery(dht2);
    await discovery2.start();

    const signaling2 = createSignalingClient(SIGNALING_URL, {
      onOffer: (from, sdp) => {
        offerReceived = true;
        receivedFrom = from;
        console.log(`  [Test] Peer 2 received offer from ${from.slice(0, 8)}`);
      },
    });

    await signaling2.connect();
    await signaling2.register(peer2Id, []);

    const peer2: TestPeer = {
      id: peer2Id,
      address: peer2Address,
      dht: dht2,
      discovery: discovery2,
      signaling: signaling2,
      cleanup: () => {
        signaling2.close();
        discovery2.stop();
        dht2.shutdown();
      },
    };

    try {
      // Peer 1 sends offer to peer 2
      peer1.signaling.sendOffer(peer2.id, 'test-sdp-offer-content');

      // Wait for relay
      await waitForCondition(() => offerReceived, 3000);

      assert(offerReceived, 'Offer should be received');
      assertEqual(receivedFrom, peer1.id, 'Offer should be from peer 1');
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });

  await test('Multi-Peer: SDP answer is relayed back', async () => {
    let answerReceived = false;
    let receivedSdp: string | null = null;

    // Create peer1 with answer handler
    const peer1Id = createTestPeerId();
    const dht1 = createDHT(peer1Id);
    await dht1.bootstrap();
    const discovery1 = createPeerDiscovery(dht1);
    await discovery1.start();

    const signaling1 = createSignalingClient(SIGNALING_URL, {
      onAnswer: (from, sdp) => {
        answerReceived = true;
        receivedSdp = sdp;
      },
    });

    await signaling1.connect();
    await signaling1.register(peer1Id, []);

    const peer1: TestPeer = {
      id: peer1Id,
      address: createTestAddress(),
      dht: dht1,
      discovery: discovery1,
      signaling: signaling1,
      cleanup: () => {
        signaling1.close();
        discovery1.stop();
        dht1.shutdown();
      },
    };

    const peer2 = await createTestPeer();

    try {
      // Peer 2 sends answer to peer 1
      const testAnswerSdp = 'test-sdp-answer-' + Date.now();
      peer2.signaling.sendAnswer(peer1.id, testAnswerSdp);

      await waitForCondition(() => answerReceived, 3000);

      assert(answerReceived, 'Answer should be received');
      assertEqual(receivedSdp, testAnswerSdp, 'Answer SDP should match');
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });

  await test('Multi-Peer: ICE candidates are relayed', async () => {
    const state = {
      candidateReceived: false,
      receivedCandidate: null as RTCIceCandidateInit | null,
    };

    // Create peer1 with ICE handler
    const peer1Id = createTestPeerId();
    const dht1 = createDHT(peer1Id);
    await dht1.bootstrap();
    const discovery1 = createPeerDiscovery(dht1);
    await discovery1.start();

    const signaling1 = createSignalingClient(SIGNALING_URL, {
      onIceCandidate: (from, candidate) => {
        state.candidateReceived = true;
        state.receivedCandidate = candidate;
      },
    });

    await signaling1.connect();
    await signaling1.register(peer1Id, []);

    const peer1: TestPeer = {
      id: peer1Id,
      address: createTestAddress(),
      dht: dht1,
      discovery: discovery1,
      signaling: signaling1,
      cleanup: () => {
        signaling1.close();
        discovery1.stop();
        dht1.shutdown();
      },
    };

    const peer2 = await createTestPeer();

    try {
      const testCandidate: RTCIceCandidateInit = {
        candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 54321 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      };

      peer2.signaling.sendIceCandidate(peer1.id, testCandidate);

      await waitForCondition(() => state.candidateReceived, 3000);

      assert(state.candidateReceived, 'ICE candidate should be received');
      assert(state.receivedCandidate !== null, 'Received candidate should not be null');
      assertEqual(state.receivedCandidate!.candidate, testCandidate.candidate);
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });
}

// =============================================================================
// Peer Disconnect Tests
// =============================================================================

async function runDisconnectTests(): Promise<void> {
  await test('Multi-Peer: Peer disconnect is notified', async () => {
    let disconnectedPeerId: PeerId | null = null;

    // Create peer1 with disconnect handler
    const peer1Id = createTestPeerId();
    const dht1 = createDHT(peer1Id);
    await dht1.bootstrap();
    const discovery1 = createPeerDiscovery(dht1);
    await discovery1.start();

    const signaling1 = createSignalingClient(SIGNALING_URL, {
      onPeerDisconnected: (peerId) => {
        disconnectedPeerId = peerId;
      },
    });

    await signaling1.connect();
    await signaling1.register(peer1Id, []);

    const peer1: TestPeer = {
      id: peer1Id,
      address: createTestAddress(),
      dht: dht1,
      discovery: discovery1,
      signaling: signaling1,
      cleanup: () => {
        signaling1.close();
        discovery1.stop();
        dht1.shutdown();
      },
    };

    const peer2 = await createTestPeer();
    const peer2Id = peer2.id;

    try {
      // Verify both are connected
      assert(peer1.signaling.isReady(), 'Peer 1 should be ready');
      assert(peer2.signaling.isReady(), 'Peer 2 should be ready');

      // Disconnect peer 2
      peer2.signaling.close();

      // Wait for notification
      await waitForCondition(() => disconnectedPeerId !== null, 3000);

      assertEqual(disconnectedPeerId, peer2Id, 'Should notify about peer 2 disconnect');
    } finally {
      peer1.cleanup();
      // peer2 already cleaned up via close()
      peer2.dht.shutdown();
      peer2.discovery.stop();
    }
  });

  await test('Multi-Peer: Content becomes unavailable after provider disconnect', async () => {
    const peer1 = await createTestPeer();
    const peer2 = await createTestPeer();

    try {
      const contentHash = await createTestHash('temporary-content');

      // Peer 1 announces content
      peer1.signaling.announce(contentHash);
      await new Promise((r) => setTimeout(r, 300));

      // Verify content is findable
      let result = await peer2.signaling.findProviders(contentHash);
      assert(result.ok, 'Initial findProviders should succeed');
      if (!result.ok) throw new Error('unreachable');
      assertEqual(result.value.length, 1, 'Should find 1 provider initially');

      // Disconnect peer 1
      peer1.signaling.close();
      await new Promise((r) => setTimeout(r, 500));

      // Content should no longer have providers
      result = await peer2.signaling.findProviders(contentHash);
      assert(result.ok, 'Second findProviders should succeed');
      if (!result.ok) throw new Error('unreachable');
      assertEqual(result.value.length, 0, 'Should find 0 providers after disconnect');
    } finally {
      // Clean up remaining resources
      peer1.dht.shutdown();
      peer1.discovery.stop();
      peer2.cleanup();
    }
  });
}

// =============================================================================
// Test Runner
// =============================================================================

async function checkSignalingServer(): Promise<boolean> {
  try {
    const client = createSignalingClient(SIGNALING_URL);
    const result = await Promise.race([
      client.connect(),
      new Promise<{ ok: false; error: Error }>((resolve) =>
        setTimeout(() => resolve({ ok: false, error: new Error('Timeout') }), 2000)
      ),
    ]);
    client.close();
    return result.ok;
  } catch {
    return false;
  }
}

export async function runMultiPeerTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  console.log('=== D4DA Multi-Peer Integration Tests ===\n');

  // Check if signaling server is available
  console.log('Checking signaling server...');
  const serverAvailable = await checkSignalingServer();

  if (!serverAvailable) {
    console.error('☒ Signaling server not available at', SIGNALING_URL);
    console.log('\nStart the server with: npm run signaling\n');
    return { passed: 0, failed: 1, results: [{ name: 'Server check', passed: false, error: 'Signaling server not available', duration: 0 }] };
  }

  console.log('✓ Signaling server available\n');

  console.log('--- Connection Tests ---');
  await runConnectionTests();

  console.log('\n--- Content Discovery Tests ---');
  await runDiscoveryTests();

  console.log('\n--- Signaling Exchange Tests ---');
  await runSignalingExchangeTests();

  console.log('\n--- Disconnect Tests ---');
  await runDisconnectTests();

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
  (window as any).runMultiPeerTests = runMultiPeerTests;
}
