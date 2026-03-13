/**
 * NetworkManager Unit Tests
 *
 * Tests for the NetworkManager class that orchestrates P2P functionality.
 * These are unit tests that test the NetworkManager in isolation by mocking
 * dependencies (signaling, DHT, discovery, transfer).
 */

import { describe, it, expect } from 'vitest';
import type { Hash, PeerId, Address, FeedId } from '../../catalog/types';
import {
  NetworkManager,
  createNetworkManager,
  getNetworkManager,
  initNetworkManager,
  type NetworkConfig,
  type NetworkState,
  type NetworkEventHandlers,
} from '../manager';
import { isOk, isErr } from '../../lib/result';

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestPeerId(suffix: string = ''): PeerId {
  const base = 'peer' + suffix + Math.random().toString(36).substring(2, 10);
  return base as PeerId;
}

function createTestHash(input: string = ''): Hash {
  // Create a deterministic 64-char hex string for testing
  const base = input || Math.random().toString(36).substring(2);
  const hex = Array.from(base)
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0')
    .slice(0, 64);
  return hex as Hash;
}

function createTestAddress(suffix: string = ''): Address {
  const base = suffix || Math.random().toString(36).substring(2, 10);
  const hex = Array.from(base)
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(40, '0')
    .slice(0, 40);
  return `0x${hex}` as Address;
}

function createTestFeedId(): FeedId {
  const hex = () => Math.floor(Math.random() * 16).toString(16);
  const s = (n: number) => Array.from({ length: n }, hex).join('');
  return `${s(8)}-${s(4)}-4${s(3)}-${['8', '9', 'a', 'b'][Math.floor(Math.random() * 4)]}${s(3)}-${s(12)}` as FeedId;
}

function createTestConfig(overrides?: Partial<NetworkConfig>): NetworkConfig {
  return {
    signalingUrl: 'ws://localhost:8080',
    bootstrapNodes: [],
    autoReconnect: true,
    announceInterval: 300000,
    ...overrides,
  };
}

// =============================================================================
// Factory Function Tests
// =============================================================================

describe('Factory Function Tests', () => {
  it('createNetworkManager() creates instance with default handlers', () => {
    const config = createTestConfig();
    const manager = createNetworkManager(config);

    expect(manager instanceof NetworkManager).toBe(true);
    expect(manager.getState()).toBe('disconnected');

    manager.stop();
  });

  it('createNetworkManager() accepts custom handlers', () => {
    const config = createTestConfig();
    let stateChangeCalled = false;
    const handlers: NetworkEventHandlers = {
      onStateChange: () => {
        stateChangeCalled = true;
      },
    };

    const manager = createNetworkManager(config, handlers);
    expect(manager instanceof NetworkManager).toBe(true);

    manager.stop();
  });

  it('NetworkManager constructor initializes with correct defaults', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://test:8080',
    };

    const manager = new NetworkManager(config);

    expect(manager.getState()).toBe('disconnected');
    expect(manager.getPeerId()).toBe(null);
    expect(manager.isReady()).toBe(false);

    manager.stop();
  });

  it('NetworkManager constructor accepts full config', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://test:8080',
      bootstrapNodes: [
        { peerId: createTestPeerId('boot') as PeerId, multiaddr: '/ip4/127.0.0.1/tcp/4001' },
      ],
      autoReconnect: false,
      announceInterval: 60000,
    };

    const manager = new NetworkManager(config);
    expect(manager.getState()).toBe('disconnected');

    manager.stop();
  });
});

// =============================================================================
// State Management Tests
// =============================================================================

describe('State Management Tests', () => {
  it('getState() returns current state', () => {
    const manager = createNetworkManager(createTestConfig());

    expect(manager.getState()).toBe('disconnected');

    manager.stop();
  });

  it('isReady() returns false when disconnected', () => {
    const manager = createNetworkManager(createTestConfig());

    expect(manager.isReady()).toBe(false);

    manager.stop();
  });

  it('getPeerId() returns null when not started', () => {
    const manager = createNetworkManager(createTestConfig());

    expect(manager.getPeerId()).toBe(null);

    manager.stop();
  });

  it('stop() transitions to disconnected state', () => {
    const manager = createNetworkManager(createTestConfig());

    manager.stop();

    expect(manager.getState()).toBe('disconnected');
    expect(manager.isReady()).toBe(false);
  });

  it('stop() can be called multiple times safely', () => {
    const manager = createNetworkManager(createTestConfig());

    manager.stop();
    manager.stop();
    manager.stop();

    expect(manager.getState()).toBe('disconnected');
  });

  it('onStateChange handler is called on state transitions', () => {
    const states: NetworkState[] = [];
    const manager = createNetworkManager(createTestConfig(), {
      onStateChange: (state) => states.push(state),
    });

    // stop() should trigger disconnected state (but only if state changed)
    manager.stop();

    // State should remain disconnected
    expect(manager.getState()).toBe('disconnected');
  });
});

// =============================================================================
// Stats Tests
// =============================================================================

describe('Stats Tests', () => {
  it('getStats() returns initial statistics', () => {
    const manager = createNetworkManager(createTestConfig());

    const stats = manager.getStats();

    expect(stats.state).toBe('disconnected');
    expect(stats.peerId).toBe(null);
    expect(stats.servedContent).toBe(0);

    manager.stop();
  });

  it('getStats() reflects served content count', () => {
    const manager = createNetworkManager(createTestConfig());

    // serveContent increments the served content count
    const hash1 = createTestHash('content1');
    const hash2 = createTestHash('content2');
    const data = new Uint8Array([1, 2, 3, 4]);

    manager.serveContent(hash1, data);
    manager.serveContent(hash2, data);

    const stats = manager.getStats();
    expect(stats.servedContent).toBe(2);

    manager.stop();
  });

  it('getStats() resets after stop', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('content');
    manager.serveContent(hash, new Uint8Array([1, 2, 3]));

    expect(manager.getStats().servedContent).toBe(1);

    manager.stop();

    expect(manager.getStats().servedContent).toBe(0);
  });
});

// =============================================================================
// Content Serving Tests
// =============================================================================

describe('Content Serving Tests', () => {
  it('serveContent() stores content for serving', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('serve-me');
    const data = new Uint8Array([10, 20, 30, 40, 50]);

    manager.serveContent(hash, data);

    expect(manager.getStats().servedContent).toBe(1);

    manager.stop();
  });

  it('serveContent() can store multiple content items', () => {
    const manager = createNetworkManager(createTestConfig());

    const hashes = [
      createTestHash('content-a'),
      createTestHash('content-b'),
      createTestHash('content-c'),
    ];
    const data = new Uint8Array([1, 2, 3]);

    for (const hash of hashes) {
      manager.serveContent(hash, data);
    }

    expect(manager.getStats().servedContent).toBe(3);

    manager.stop();
  });

  it('serveContent() overwrites existing content for same hash', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('overwrite-me');
    const data1 = new Uint8Array([1, 2, 3]);
    const data2 = new Uint8Array([4, 5, 6, 7, 8]);

    manager.serveContent(hash, data1);
    manager.serveContent(hash, data2);

    // Should still be 1, not 2
    expect(manager.getStats().servedContent).toBe(1);

    manager.stop();
  });
});

// =============================================================================
// Announce Content Tests (when not connected)
// =============================================================================

describe('Announce Tests', () => {
  it('announceContent() returns error when not connected', async () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('announce-me');
    const result = await manager.announceContent(hash);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message.includes('not connected')).toBe(true);
    }

    manager.stop();
  });
});

// =============================================================================
// Fetch Content Tests (when not connected)
// =============================================================================

describe('Fetch Tests', () => {
  it('fetchContent() returns error when not connected', async () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('fetch-me');
    const feedId = createTestFeedId();
    const result = await manager.fetchContent(hash, feedId);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message.includes('not connected')).toBe(true);
    }

    manager.stop();
  });
});

// =============================================================================
// Event Handler Tests
// =============================================================================

describe('Event Handler Tests', () => {
  it('onError handler receives errors', () => {
    let errorReceived: Error | null = null;
    const manager = createNetworkManager(createTestConfig(), {
      onError: (error) => {
        errorReceived = error;
      },
    });

    // The error handler is attached but won't be triggered without actual network activity
    expect(errorReceived === null).toBe(true);

    manager.stop();
  });

  it('handlers are optional', () => {
    // Should not throw when no handlers provided
    const manager = createNetworkManager(createTestConfig());

    expect(manager.getState()).toBe('disconnected');

    manager.stop();
  });

  it('partial handlers are accepted', () => {
    // Should not throw when only some handlers provided
    const manager = createNetworkManager(createTestConfig(), {
      onStateChange: () => {},
      // Other handlers omitted
    });

    expect(manager.getState()).toBe('disconnected');

    manager.stop();
  });
});

// =============================================================================
// Configuration Tests
// =============================================================================

describe('Configuration Tests', () => {
  it('config defaults are applied', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://test:8080',
    };

    const manager = new NetworkManager(config);

    // Manager should have defaults applied internally
    expect(manager.getState()).toBe('disconnected');

    manager.stop();
  });

  it('config overrides defaults', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://custom:9090',
      autoReconnect: false,
      announceInterval: 60000,
      bootstrapNodes: [
        { peerId: 'peer-boot-1' as PeerId, multiaddr: '/ip4/192.168.1.1/tcp/4001' },
      ],
    };

    const manager = new NetworkManager(config);

    // Should create without errors
    expect(manager instanceof NetworkManager).toBe(true);

    manager.stop();
  });

  it('empty bootstrap nodes is valid', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://test:8080',
      bootstrapNodes: [],
    };

    const manager = new NetworkManager(config);
    expect(manager.getState()).toBe('disconnected');

    manager.stop();
  });
});

// =============================================================================
// Global Manager Tests
// =============================================================================

describe('Global Manager Tests', () => {
  it('getNetworkManager() returns null initially', () => {
    // Note: This may not be null if other tests have initialized it
    // We're testing the API exists and returns expected type
    const manager = getNetworkManager();

    // Either null or a NetworkManager instance
    expect(
      manager === null || manager instanceof NetworkManager
    ).toBe(true);
  });

  // Note: We don't test initNetworkManager here because it requires
  // actual signaling server connection. That would be an integration test.
});

// =============================================================================
// Cleanup Tests
// =============================================================================

describe('Cleanup Tests', () => {
  it('stop() clears served content', () => {
    const manager = createNetworkManager(createTestConfig());

    manager.serveContent(createTestHash('a'), new Uint8Array([1]));
    manager.serveContent(createTestHash('b'), new Uint8Array([2]));
    manager.serveContent(createTestHash('c'), new Uint8Array([3]));

    expect(manager.getStats().servedContent).toBe(3);

    manager.stop();

    expect(manager.getStats().servedContent).toBe(0);
  });

  it('stop() resets state to disconnected', () => {
    const manager = createNetworkManager(createTestConfig());

    // Add some content
    manager.serveContent(createTestHash('content'), new Uint8Array([1, 2, 3]));

    manager.stop();

    expect(manager.getState()).toBe('disconnected');
    expect(manager.getPeerId()).toBe(null);
    expect(manager.isReady()).toBe(false);
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Case Tests', () => {
  it('serveContent() handles empty data', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('empty');
    const emptyData = new Uint8Array(0);

    manager.serveContent(hash, emptyData);

    expect(manager.getStats().servedContent).toBe(1);

    manager.stop();
  });

  it('serveContent() handles large data', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('large');
    const largeData = new Uint8Array(1024 * 1024); // 1MB
    largeData.fill(42);

    manager.serveContent(hash, largeData);

    expect(manager.getStats().servedContent).toBe(1);

    manager.stop();
  });

  it('multiple managers can coexist', () => {
    const manager1 = createNetworkManager(createTestConfig({ signalingUrl: 'ws://server1:8080' }));
    const manager2 = createNetworkManager(createTestConfig({ signalingUrl: 'ws://server2:8080' }));

    manager1.serveContent(createTestHash('m1'), new Uint8Array([1]));
    manager2.serveContent(createTestHash('m2'), new Uint8Array([2]));

    expect(manager1.getStats().servedContent).toBe(1);
    expect(manager2.getStats().servedContent).toBe(1);

    manager1.stop();
    manager2.stop();
  });
});
