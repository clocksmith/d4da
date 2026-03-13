/**
 * DataTransfer Unit Tests
 *
 * Tests for the data transfer module including:
 * - Receipt message creation and signing
 * - DataTransfer class construction and configuration
 * - Transfer statistics tracking
 * - Cleanup operations
 */

import { describe, it, expect } from 'vitest';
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
// Test Data Factories
// =============================================================================

function createTestAddress(_suffix: string = ''): Address {
  const hex = Array.from({ length: 40 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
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

describe('Receipt Message Tests', () => {
  it('createReceiptMessage formats correctly', () => {
    const receipt = createTestReceipt();
    const message = createReceiptMessage(receipt);

    // Should start with version header
    expect(message.startsWith('D4DA Transfer Receipt v1')).toBe(true);

    // Should be multi-line
    const lines = message.split('\n');
    expect(lines.length).toBe(8);
  });

  it('createReceiptMessage includes all fields', () => {
    const receipt = createTestReceipt();
    const message = createReceiptMessage(receipt);

    // Check all required fields are present
    expect(message).toContain(`id:${receipt.id}`);
    expect(message).toContain(`feed:${receipt.feedId}`);
    expect(message).toContain(`hash:${receipt.dataHash}`);
    expect(message).toContain(`from:${receipt.from}`);
    expect(message).toContain(`to:${receipt.to}`);
    expect(message).toContain(`size:${receipt.sizeBytes}`);
    expect(message).toContain(`time:${receipt.timestamp}`);
  });

  it('createReceiptMessage is deterministic', () => {
    const receipt = createTestReceipt();

    const message1 = createReceiptMessage(receipt);
    const message2 = createReceiptMessage(receipt);

    expect(message1).toBe(message2);
  });

  it('createReceiptMessage handles edge case values', () => {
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
    expect(message).toContain('id:');
    expect(message).toContain('size:0');
    expect(message).toContain('time:0');
  });
});

// =============================================================================
// Receipt Signing Tests
// =============================================================================

describe('Receipt Signing Tests', () => {
  it('signTransferReceipt with connected wallet', async () => {
    const receipt = createTestReceipt();
    const wallet = createMockWallet({ connected: true });

    const result = await signTransferReceipt(receipt, wallet);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.signature).toBeDefined();
      expect(result.value.signature !== '').toBe(true);
      expect(result.value.id).toBe(receipt.id);
      expect(result.value.dataHash).toBe(receipt.dataHash);
    }
  });

  it('signTransferReceipt without wallet returns unsigned', async () => {
    const receipt = createTestReceipt();
    const wallet = createMockWallet({ connected: false });

    const result = await signTransferReceipt(receipt, wallet);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.signature).toBe('' as Signature);
      expect(result.value.id).toBe(receipt.id);
    }
  });

  it('signTransferReceipt handles sign failure gracefully', async () => {
    const receipt = createTestReceipt();
    const wallet = createMockWallet({
      connected: true,
      signResult: err(new Error('User rejected')),
    });

    const result = await signTransferReceipt(receipt, wallet);

    // Should return unsigned receipt on sign failure (non-fatal)
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.signature).toBe('' as Signature);
    }
  });

  it('signTransferReceipt preserves all receipt fields', async () => {
    const receipt = createTestReceipt();
    const wallet = createMockWallet({ connected: true });

    const result = await signTransferReceipt(receipt, wallet);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.id).toBe(receipt.id);
      expect(result.value.dataHash).toBe(receipt.dataHash);
      expect(result.value.feedId).toBe(receipt.feedId);
      expect(result.value.from).toBe(receipt.from);
      expect(result.value.to).toBe(receipt.to);
      expect(result.value.sizeBytes).toBe(receipt.sizeBytes);
      expect(result.value.timestamp).toBe(receipt.timestamp);
      expect(result.value.settled).toBe(receipt.settled);
    }
  });
});

// =============================================================================
// DataTransfer Construction Tests
// =============================================================================

describe('Construction Tests', () => {
  it('DataTransfer construction with defaults', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    expect(transfer).toBeDefined();

    // Check default stats
    const stats = transfer.getStats();
    expect(stats.totalRequests).toBe(0);
    expect(stats.successfulTransfers).toBe(0);
    expect(stats.failedTransfers).toBe(0);
    expect(stats.totalBytesReceived).toBe(0);
  });

  it('DataTransfer construction with custom config', () => {
    const discovery = createMockPeerDiscovery();
    const config: Partial<TransferConfig> = {
      maxRetriesPerPeer: 5,
      maxPeerAttempts: 10,
      requestTimeout: 60000,
      maxDataSize: 50 * 1024 * 1024,
    };

    const transfer = new DataTransfer(discovery, config);

    expect(transfer).toBeDefined();

    // Verify instance was created (config is internal, but instance should work)
    const stats = transfer.getStats();
    expect(stats.totalRequests).toBe(0);
  });

  it('createDataTransfer factory function works', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = createDataTransfer(discovery, {
      maxRetriesPerPeer: 2,
    });

    expect(transfer).toBeDefined();
    expect(transfer instanceof DataTransfer).toBe(true);
  });

  it('DataTransfer accepts partial config', () => {
    const discovery = createMockPeerDiscovery();

    // Only override one property
    const transfer = new DataTransfer(discovery, {
      requestTimeout: 10000,
    });

    expect(transfer).toBeDefined();
  });
});

// =============================================================================
// Statistics Tests
// =============================================================================

describe('Statistics Tests', () => {
  it('getStats returns initial zeroed stats', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const stats = transfer.getStats();

    expect(stats.totalRequests).toBe(0);
    expect(stats.successfulTransfers).toBe(0);
    expect(stats.failedTransfers).toBe(0);
    expect(stats.totalBytesReceived).toBe(0);
    expect(stats.successRate).toBe(0);
  });

  it('getStats.successRate is 0 when no requests', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const stats = transfer.getStats();

    // successRate should be 0 when totalRequests is 0 (avoid division by zero)
    expect(stats.successRate).toBe(0);
  });

  it('getStats returns copy not reference', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const stats1 = transfer.getStats();
    const stats2 = transfer.getStats();

    // Modifying one shouldn't affect the other
    (stats1 as any).totalRequests = 999;

    expect(stats2.totalRequests).toBe(0);
  });
});

// =============================================================================
// Attachment Tests
// =============================================================================

describe('Attachment Tests', () => {
  it('attachSignaling attaches signaling client', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);
    const signaling = createMockSignaling({ ready: true });

    // Should not throw
    transfer.attachSignaling(signaling);

    // Instance should still be valid
    expect(transfer.getStats()).toBeDefined();
  });

  it('attachWallet attaches wallet manager', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);
    const wallet = createMockWallet({ connected: true });

    // Should not throw
    transfer.attachWallet(wallet);

    // Instance should still be valid
    expect(transfer.getStats()).toBeDefined();
  });

  it('attachSignaling can be called multiple times', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const signaling1 = createMockSignaling({ ready: false });
    const signaling2 = createMockSignaling({ ready: true });

    // Should not throw when called multiple times
    transfer.attachSignaling(signaling1);
    transfer.attachSignaling(signaling2);

    expect(transfer.getStats()).toBeDefined();
  });

  it('attachWallet can be called multiple times', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    const wallet1 = createMockWallet({ connected: false });
    const wallet2 = createMockWallet({ connected: true });

    // Should not throw when called multiple times
    transfer.attachWallet(wallet1);
    transfer.attachWallet(wallet2);

    expect(transfer.getStats()).toBeDefined();
  });
});

// =============================================================================
// Cleanup Tests
// =============================================================================

describe('Cleanup Tests', () => {
  it('cleanup clears connections', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    // Cleanup should not throw on fresh instance
    transfer.cleanup();

    // Stats should still work after cleanup
    const stats = transfer.getStats();
    expect(stats.totalRequests).toBe(0);
  });

  it('cleanup can be called multiple times', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);

    // Should not throw when called multiple times
    transfer.cleanup();
    transfer.cleanup();
    transfer.cleanup();

    expect(transfer.getStats()).toBeDefined();
  });

  it('cleanup after attachments', () => {
    const discovery = createMockPeerDiscovery();
    const transfer = new DataTransfer(discovery);
    const signaling = createMockSignaling({ ready: true });
    const wallet = createMockWallet({ connected: true });

    transfer.attachSignaling(signaling);
    transfer.attachWallet(wallet);

    // Cleanup should not throw
    transfer.cleanup();

    expect(transfer.getStats()).toBeDefined();
  });
});

// =============================================================================
// Request Data Tests (Mock Flow)
// =============================================================================

describe('Request Data Mock Tests', () => {
  it('requestData increments totalRequests on call', async () => {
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
    expect(stats.totalRequests).toBe(1);
  });

  it('requestData increments failedTransfers when no peers', async () => {
    const discovery = createMockPeerDiscovery({ peers: [] });
    const transfer = new DataTransfer(discovery);

    const contentHash = createTestHash();
    const options = {
      feedId: createTestFeedId(),
      fromAddress: createTestAddress(),
    };

    const result = await transfer.requestData(contentHash, options);

    expect(!result.ok).toBe(true);

    const stats = transfer.getStats();
    expect(stats.failedTransfers).toBe(1);
    expect(stats.successfulTransfers).toBe(0);
  });

  it('requestData handles discovery error', async () => {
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

    expect(!result.ok).toBe(true);
    if (!result.ok) {
      expect(result.error.message).toContain('Discovery failed');
    }
  });

  it('requestData updates stats correctly on failure path', async () => {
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
    expect(stats.totalRequests).toBe(3);
    expect(stats.failedTransfers).toBe(3);
    expect(stats.successRate).toBe(0);
  });
});
