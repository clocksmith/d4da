/**
 * DataTransfer Unit Tests
 *
 * Tests for the data transfer module including:
 * - Receipt message creation and signing
 * - DataTransfer class construction and configuration
 * - Transfer statistics tracking
 * - Cleanup operations
 */

import type { Hash, FeedId, Address, Signature, PeerId, Timestamp } from '../../catalog/types';
import { address, hash, feedId, timestamp } from '../../catalog/types';
import {
  createReceiptMessage,
  signTransferReceipt,
  DataTransfer,
  createDataTransfer,
  type TransferConfig,
} from '../transfer';
import type { PeerDiscovery } from '../discovery';
import type { WalletManager } from '../../identity/wallet';
import type { SignalingClient } from '../signaling';
import type { PeerInfo } from '../types';
import type { Result } from '../../lib/result';
import { ok, err } from '../../lib/result';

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

async function test(name: string, fn: () => Promise<void> | void): Promise<TestResult> {
  const start = performance.now();
  try {
    await fn();
    const result: TestResult = {
      name,
      passed: true,
      duration: performance.now() - start,
    };
    results.push(result);
    console.log(`[PASS] ${name}`);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const result: TestResult = {
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    };
    results.push(result);
    console.error(`[FAIL] ${name}: ${message}`);
    return result;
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

function assertContains(str: string, substring: string, message?: string): void {
  if (!str.includes(substring)) {
    throw new Error(message ?? `Expected "${str}" to contain "${substring}"`);
  }
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestAddress(suffix: string = ''): Address {
  const hex = (suffix + Math.random().toString(16).slice(2))
    .padEnd(40, '0')
    .slice(0, 40);
  return address(`0x${hex}`);
}

function createTestHash(): Hash {
  const hex = Array.from({ length: 64 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return hash(hex);
}

function createTestFeedId(): FeedId {
  return feedId(crypto.randomUUID());
}

function createTestPeerId(): PeerId {
  return `peer-${crypto.randomUUID().slice(0, 8)}` as PeerId;
}

function createTestReceipt() {
  return {
    id: crypto.randomUUID(),
    dataHash: createTestHash(),
    feedId: createTestFeedId(),
    from: createTestAddress('from'),
    to: createTestAddress('to'),
    sizeBytes: 1024,
    timestamp: timestamp(Date.now()),
    settled: false,
  };
}

// =============================================================================
// Mock Implementations
// =============================================================================

/**
 * Mock PeerDiscovery for testing DataTransfer without network.
 */
function createMockPeerDiscovery(options: {
  peers?: PeerInfo[];
  discoverError?: Error;
} = {}): PeerDiscovery {
  const peers = new Map<PeerId, PeerInfo>();

  // Pre-populate with provided peers
  if (options.peers) {
    for (const peer of options.peers) {
      peers.set(peer.id, peer);
    }
  }

  return {
    discoverPeers: async (_contentHash: Hash): Promise<Result<PeerInfo[], Error>> => {
      if (options.discoverError) {
        return err(options.discoverError);
      }
      return ok(Array.from(peers.values()));
    },
    getPeer: (peerId: PeerId): PeerInfo | undefined => {
      return peers.get(peerId);
    },
    recordSuccessfulTransfer: (_peerId: PeerId): Result<void, Error> => {
      return ok(undefined);
    },
    recordFailedTransfer: (_peerId: PeerId): Result<void, Error> => {
      return ok(undefined);
    },
    addPeer: (peerInfo: PeerInfo): void => {
      peers.set(peerInfo.id, peerInfo);
    },
    updatePeer: (_peerId: PeerId, _updates: Partial<PeerInfo>): Result<void, Error> => {
      return ok(undefined);
    },
    removePeer: (peerId: PeerId): void => {
      peers.delete(peerId);
    },
    getActivePeers: (): PeerInfo[] => {
      return Array.from(peers.values());
    },
    getPeersByState: (_state: string): PeerInfo[] => {
      return [];
    },
    start: async (): Promise<Result<void, Error>> => ok(undefined),
    stop: (): void => {},
    announceSelf: async (): Promise<Result<void, Error>> => ok(undefined),
    attachSignaling: (): void => {},
    getStats: () => ({
      totalPeers: peers.size,
      activePeers: peers.size,
      connectedPeers: 0,
      avgReputation: 50,
    }),
  } as unknown as PeerDiscovery;
}

/**
 * Mock WalletManager for testing signing.
 */
function createMockWallet(options: {
  connected?: boolean;
  address?: Address;
  signResult?: Result<Signature, Error>;
} = {}): WalletManager {
  const connected = options.connected ?? false;
  const walletAddress = options.address ?? createTestAddress('wallet');

  return {
    isConnected: (): boolean => connected,
    getAddress: (): Address | null => connected ? walletAddress : null,
    signMessage: async (_message: string): Promise<Result<Signature, Error>> => {
      if (options.signResult) {
        return options.signResult;
      }
      if (!connected) {
        return err(new Error('Wallet not connected'));
      }
      // Return a mock signature
      const mockSig = '0x' + 'ab'.repeat(65);
      return ok(mockSig as Signature);
    },
    connect: async (): Promise<Result<any, Error>> => ok({ address: walletAddress }),
    disconnect: (): void => {},
    getState: () => connected ? 'connected' : 'disconnected',
    getInfo: () => connected ? { address: walletAddress, chainId: 8453, chainName: 'Base', isBase: true, isTestnet: false } : null,
    switchToBase: async (): Promise<Result<void, Error>> => ok(undefined),
    isOnBase: (): boolean => true,
    getWalletClient: () => null,
    getPublicClient: () => null,
    signTypedData: async (): Promise<Result<Signature, Error>> => {
      const mockSig = '0x' + 'cd'.repeat(65);
      return ok(mockSig as Signature);
    },
  } as unknown as WalletManager;
}

/**
 * Mock SignalingClient for testing signaling attachment.
 */
function createMockSignaling(options: {
  ready?: boolean;
} = {}): SignalingClient {
  const ready = options.ready ?? false;

  return {
    isReady: (): boolean => ready,
    getState: () => ready ? 'registered' : 'disconnected',
    getPeerId: (): PeerId | null => ready ? createTestPeerId() : null,
    connect: async (): Promise<Result<void, Error>> => ok(undefined),
    register: async (): Promise<Result<void, Error>> => ok(undefined),
    announce: (): void => {},
    findProviders: async (): Promise<Result<PeerId[], Error>> => ok([]),
    sendOffer: (): void => {},
    sendAnswer: (): void => {},
    sendIceCandidate: (): void => {},
    close: (): void => {},
    stopReconnecting: (): void => {},
    handlers: {
      onOffer: undefined,
      onAnswer: undefined,
      onIceCandidate: undefined,
    },
  } as unknown as SignalingClient;
}

// =============================================================================
// Receipt Message Tests
// =============================================================================

async function runReceiptMessageTests(): Promise<void> {
  await test('createReceiptMessage formats correctly', () => {
    const receipt = createTestReceipt();
    const message = createReceiptMessage(receipt);

    // Should start with version header
    assert(message.startsWith('D4DA Transfer Receipt v1'), 'Should start with version header');

    // Should be multi-line
    const lines = message.split('\n');
    assert(lines.length === 8, `Should have 8 lines, got ${lines.length}`);
  });

  await test('createReceiptMessage includes all fields', () => {
    const receipt = createTestReceipt();
    const message = createReceiptMessage(receipt);

    // Check all required fields are present
    assertContains(message, `id:${receipt.id}`, 'Should contain id');
    assertContains(message, `feed:${receipt.feedId}`, 'Should contain feedId');
    assertContains(message, `hash:${receipt.dataHash}`, 'Should contain dataHash');
    assertContains(message, `from:${receipt.from}`, 'Should contain from');
    assertContains(message, `to:${receipt.to}`, 'Should contain to');
    assertContains(message, `size:${receipt.sizeBytes}`, 'Should contain sizeBytes');
    assertContains(message, `time:${receipt.timestamp}`, 'Should contain timestamp');
  });

  await test('createReceiptMessage is deterministic', () => {
    const receipt = createTestReceipt();

    const message1 = createReceiptMessage(receipt);
    const message2 = createReceiptMessage(receipt);

    assertEqual(message1, message2, 'Same receipt should produce same message');
  });

  await test('createReceiptMessage handles edge case values', () => {
    const receipt = {
      id: '',
      dataHash: createTestHash(),
      feedId: createTestFeedId(),
      from: createTestAddress(),
      to: createTestAddress(),
      sizeBytes: 0,
      timestamp: timestamp(0),
      settled: false,
    };

    const message = createReceiptMessage(receipt);
    assertContains(message, 'id:', 'Should contain id field even if empty');
    assertContains(message, 'size:0', 'Should handle zero size');
    assertContains(message, 'time:0', 'Should handle zero timestamp');
  });
}

// =============================================================================
// Receipt Signing Tests
// =============================================================================

async function runReceiptSigningTests(): Promise<void> {
  await test('signTransferReceipt with connected wallet', async () => {
    const receipt = createTestReceipt();
    const wallet = createMockWallet({ connected: true });

    const result = await signTransferReceipt(receipt, wallet);

    assert(result.ok, 'Signing should succeed');
    if (result.ok) {
      assertExists(result.value.signature, 'Should have signature');
      assert(result.value.signature !== '', 'Signature should not be empty');
      assertEqual(result.value.id, receipt.id, 'Should preserve receipt id');
      assertEqual(result.value.dataHash, receipt.dataHash, 'Should preserve dataHash');
    }
  });

  await test('signTransferReceipt without wallet returns unsigned', async () => {
    const receipt = createTestReceipt();
    const wallet = createMockWallet({ connected: false });

    const result = await signTransferReceipt(receipt, wallet);

    assert(result.ok, 'Should succeed (returns unsigned)');
    if (result.ok) {
      assertEqual(result.value.signature, '' as Signature, 'Should have empty signature');
      assertEqual(result.value.id, receipt.id, 'Should preserve receipt id');
    }
  });

  await test('signTransferReceipt handles sign failure gracefully', async () => {
    const receipt = createTestReceipt();
    const wallet = createMockWallet({
      connected: true,
      signResult: err(new Error('User rejected')),
    });

    const result = await signTransferReceipt(receipt, wallet);

    // Should return unsigned receipt on sign failure (non-fatal)
    assert(result.ok, 'Should succeed with unsigned receipt');
    if (result.ok) {
      assertEqual(result.value.signature, '' as Signature, 'Should have empty signature on failure');
    }
  });

  await test('signTransferReceipt preserves all receipt fields', async () => {
    const receipt = createTestReceipt();
    const wallet = createMockWallet({ connected: true });

    const result = await signTransferReceipt(receipt, wallet);

    assert(result.ok, 'Signing should succeed');
    if (result.ok) {
      assertEqual(result.value.id, receipt.id);
      assertEqual(result.value.dataHash, receipt.dataHash);
      assertEqual(result.value.feedId, receipt.feedId);
      assertEqual(result.value.from, receipt.from);
      assertEqual(result.value.to, receipt.to);
      assertEqual(result.value.sizeBytes, receipt.sizeBytes);
      assertEqual(result.value.timestamp, receipt.timestamp);
      assertEqual(result.value.settled, receipt.settled);
    }
  });
}

// =============================================================================
// DataTransfer Construction Tests
// =============================================================================

async function runConstructionTests(): Promise<void> {
  await test('DataTransfer construction with defaults', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    assertExists(transfer, 'Should create transfer instance');

    // Check default stats
    const stats = transfer.getStats();
    assertEqual(stats.totalRequests, 0, 'Should have 0 total requests');
    assertEqual(stats.successfulTransfers, 0, 'Should have 0 successful transfers');
    assertEqual(stats.failedTransfers, 0, 'Should have 0 failed transfers');
    assertEqual(stats.totalBytesReceived, 0, 'Should have 0 bytes received');
  });

  await test('DataTransfer construction with custom config', () => {
    const discovery = createMockPeerDiscovery();
    const config: Partial<TransferConfig> = {
      maxRetriesPerPeer: 5,
      maxPeerAttempts: 10,
      requestTimeout: 60000,
      maxDataSize: 50 * 1024 * 1024,
    };

    const transfer = new DataTransfer(discovery, config);

    assertExists(transfer, 'Should create transfer instance with config');

    // Verify instance was created (config is internal, but instance should work)
    const stats = transfer.getStats();
    assertEqual(stats.totalRequests, 0, 'Should initialize with zero stats');
  });

  await test('createDataTransfer factory function works', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = createDataTransfer(discovery, {
      maxRetriesPerPeer: 2,
    });

    assertExists(transfer, 'Factory should create instance');
    assert(transfer instanceof DataTransfer, 'Should be DataTransfer instance');
  });

  await test('DataTransfer accepts partial config', () => {
    const discovery = createMockPeerDiscovery();

    // Only override one property
    const transfer = new DataTransfer(discovery, {
      requestTimeout: 10000,
    });

    assertExists(transfer, 'Should accept partial config');
  });
}

// =============================================================================
// Statistics Tests
// =============================================================================

async function runStatisticsTests(): Promise<void> {
  await test('getStats returns initial zeroed stats', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const stats = transfer.getStats();

    assertEqual(stats.totalRequests, 0);
    assertEqual(stats.successfulTransfers, 0);
    assertEqual(stats.failedTransfers, 0);
    assertEqual(stats.totalBytesReceived, 0);
    assertEqual(stats.successRate, 0);
  });

  await test('getStats.successRate is 0 when no requests', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const stats = transfer.getStats();

    // successRate should be 0 when totalRequests is 0 (avoid division by zero)
    assertEqual(stats.successRate, 0, 'Success rate should be 0 with no requests');
  });

  await test('getStats returns copy not reference', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const stats1 = transfer.getStats();
    const stats2 = transfer.getStats();

    // Modifying one shouldn't affect the other
    (stats1 as any).totalRequests = 999;

    assertEqual(stats2.totalRequests, 0, 'Stats should be independent copies');
  });
}

// =============================================================================
// Attachment Tests
// =============================================================================

async function runAttachmentTests(): Promise<void> {
  await test('attachSignaling attaches signaling client', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);
    const signaling = createMockSignaling({ ready: true });

    // Should not throw
    transfer.attachSignaling(signaling);

    // Instance should still be valid
    assertExists(transfer.getStats(), 'Should still work after attaching signaling');
  });

  await test('attachWallet attaches wallet manager', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);
    const wallet = createMockWallet({ connected: true });

    // Should not throw
    transfer.attachWallet(wallet);

    // Instance should still be valid
    assertExists(transfer.getStats(), 'Should still work after attaching wallet');
  });

  await test('attachSignaling can be called multiple times', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const signaling1 = createMockSignaling({ ready: false });
    const signaling2 = createMockSignaling({ ready: true });

    // Should not throw when called multiple times
    transfer.attachSignaling(signaling1);
    transfer.attachSignaling(signaling2);

    assertExists(transfer.getStats());
  });

  await test('attachWallet can be called multiple times', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const wallet1 = createMockWallet({ connected: false });
    const wallet2 = createMockWallet({ connected: true });

    // Should not throw when called multiple times
    transfer.attachWallet(wallet1);
    transfer.attachWallet(wallet2);

    assertExists(transfer.getStats());
  });
}

// =============================================================================
// Cleanup Tests
// =============================================================================

async function runCleanupTests(): Promise<void> {
  await test('cleanup clears connections', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    // Cleanup should not throw on fresh instance
    transfer.cleanup();

    // Stats should still work after cleanup
    const stats = transfer.getStats();
    assertEqual(stats.totalRequests, 0, 'Should have zero stats after cleanup');
  });

  await test('cleanup can be called multiple times', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    // Should not throw when called multiple times
    transfer.cleanup();
    transfer.cleanup();
    transfer.cleanup();

    assertExists(transfer.getStats(), 'Should still work after multiple cleanups');
  });

  await test('cleanup after attachments', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);
    const signaling = createMockSignaling({ ready: true });
    const wallet = createMockWallet({ connected: true });

    transfer.attachSignaling(signaling);
    transfer.attachWallet(wallet);

    // Cleanup should not throw
    transfer.cleanup();

    assertExists(transfer.getStats());
  });
}

// =============================================================================
// Request Data Tests (Mock Flow)
// =============================================================================

async function runRequestDataMockTests(): Promise<void> {
  await test('requestData increments totalRequests on call', async () => {
    const discovery = createMockPeerDiscovery({ peers: [] });
    const transfer = new DataTransfer(discovery);

    const contentHash = createTestHash();
    const options = {
      feedId: createTestFeedId(),
      fromAddress: createTestAddress(),
    };

    // This will fail because no peers, but should still increment counter
    await transfer.requestData(contentHash, options);

    const stats = transfer.getStats();
    assertEqual(stats.totalRequests, 1, 'Should increment totalRequests');
  });

  await test('requestData increments failedTransfers when no peers', async () => {
    const discovery = createMockPeerDiscovery({ peers: [] });
    const transfer = new DataTransfer(discovery);

    const contentHash = createTestHash();
    const options = {
      feedId: createTestFeedId(),
      fromAddress: createTestAddress(),
    };

    const result = await transfer.requestData(contentHash, options);

    assert(!result.ok, 'Should fail when no peers available');

    const stats = transfer.getStats();
    assertEqual(stats.failedTransfers, 1, 'Should increment failedTransfers');
    assertEqual(stats.successfulTransfers, 0, 'Should not increment successfulTransfers');
  });

  await test('requestData handles discovery error', async () => {
    const discovery = createMockPeerDiscovery({
      discoverError: new Error('Discovery failed'),
    });
    const transfer = new DataTransfer(discovery);

    const contentHash = createTestHash();
    const options = {
      feedId: createTestFeedId(),
      fromAddress: createTestAddress(),
    };

    const result = await transfer.requestData(contentHash, options);

    assert(!result.ok, 'Should fail on discovery error');
    if (!result.ok) {
      assertContains(result.error.message, 'Discovery failed');
    }
  });

  await test('requestData updates stats correctly on failure path', async () => {
    const discovery = createMockPeerDiscovery({ peers: [] });
    const transfer = new DataTransfer(discovery);

    const options = {
      feedId: createTestFeedId(),
      fromAddress: createTestAddress(),
    };

    // Make multiple requests
    await transfer.requestData(createTestHash(), options);
    await transfer.requestData(createTestHash(), options);
    await transfer.requestData(createTestHash(), options);

    const stats = transfer.getStats();
    assertEqual(stats.totalRequests, 3, 'Should have 3 total requests');
    assertEqual(stats.failedTransfers, 3, 'Should have 3 failed transfers');
    assertEqual(stats.successRate, 0, 'Success rate should be 0');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllTransferTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA DataTransfer Unit Tests ===\n');

  console.log('--- Receipt Message Tests ---');
  await runReceiptMessageTests();

  console.log('\n--- Receipt Signing Tests ---');
  await runReceiptSigningTests();

  console.log('\n--- Construction Tests ---');
  await runConstructionTests();

  console.log('\n--- Statistics Tests ---');
  await runStatisticsTests();

  console.log('\n--- Attachment Tests ---');
  await runAttachmentTests();

  console.log('\n--- Cleanup Tests ---');
  await runCleanupTests();

  console.log('\n--- Request Data Mock Tests ---');
  await runRequestDataMockTests();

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
  (window as any).runTransferTests = runAllTransferTests;
}
