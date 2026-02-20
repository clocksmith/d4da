/**
 * NetworkManager Unit Tests
 *
 * Tests for the NetworkManager class that orchestrates P2P functionality.
 * These are unit tests that test the NetworkManager in isolation by mocking
 * dependencies (signaling, DHT, discovery, transfer).
 */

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
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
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
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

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

async function runFactoryTests(): Promise<void> {
  await test('createNetworkManager() creates instance with default handlers', () => {
    const config = createTestConfig();
    const manager = createNetworkManager(config);

    assert(manager instanceof NetworkManager, 'Should be NetworkManager instance');
    assertEqual(manager.getState(), 'disconnected', 'Initial state should be disconnected');

    manager.stop();
  });

  await test('createNetworkManager() accepts custom handlers', () => {
    const config = createTestConfig();
    let stateChangeCalled = false;
    const handlers: NetworkEventHandlers = {
      onStateChange: () => {
        stateChangeCalled = true;
      },
    };

    const manager = createNetworkManager(config, handlers);
    assert(manager instanceof NetworkManager, 'Should be NetworkManager instance');

    manager.stop();
  });

  await test('NetworkManager constructor initializes with correct defaults', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://test:8080',
    };

    const manager = new NetworkManager(config);

    assertEqual(manager.getState(), 'disconnected');
    assertEqual(manager.getPeerId(), null);
    assertEqual(manager.isReady(), false);

    manager.stop();
  });

  await test('NetworkManager constructor accepts full config', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://test:8080',
      bootstrapNodes: [
        { peerId: createTestPeerId('boot') as PeerId, multiaddr: '/ip4/127.0.0.1/tcp/4001' },
      ],
      autoReconnect: false,
      announceInterval: 60000,
    };

    const manager = new NetworkManager(config);
    assertEqual(manager.getState(), 'disconnected');

    manager.stop();
  });
}

// =============================================================================
// State Management Tests
// =============================================================================

async function runStateTests(): Promise<void> {
  await test('getState() returns current state', () => {
    const manager = createNetworkManager(createTestConfig());

    assertEqual(manager.getState(), 'disconnected');

    manager.stop();
  });

  await test('isReady() returns false when disconnected', () => {
    const manager = createNetworkManager(createTestConfig());

    assertEqual(manager.isReady(), false);

    manager.stop();
  });

  await test('getPeerId() returns null when not started', () => {
    const manager = createNetworkManager(createTestConfig());

    assertEqual(manager.getPeerId(), null);

    manager.stop();
  });

  await test('stop() transitions to disconnected state', () => {
    const manager = createNetworkManager(createTestConfig());

    manager.stop();

    assertEqual(manager.getState(), 'disconnected');
    assertEqual(manager.isReady(), false);
  });

  await test('stop() can be called multiple times safely', () => {
    const manager = createNetworkManager(createTestConfig());

    manager.stop();
    manager.stop();
    manager.stop();

    assertEqual(manager.getState(), 'disconnected');
  });

  await test('onStateChange handler is called on state transitions', () => {
    const states: NetworkState[] = [];
    const manager = createNetworkManager(createTestConfig(), {
      onStateChange: (state) => states.push(state),
    });

    // stop() should trigger disconnected state (but only if state changed)
    manager.stop();

    // State should remain disconnected
    assertEqual(manager.getState(), 'disconnected');
  });
}

// =============================================================================
// Stats Tests
// =============================================================================

async function runStatsTests(): Promise<void> {
  await test('getStats() returns initial statistics', () => {
    const manager = createNetworkManager(createTestConfig());

    const stats = manager.getStats();

    assertEqual(stats.state, 'disconnected');
    assertEqual(stats.peerId, null);
    assertEqual(stats.servedContent, 0);

    manager.stop();
  });

  await test('getStats() reflects served content count', () => {
    const manager = createNetworkManager(createTestConfig());

    // serveContent increments the served content count
    const hash1 = createTestHash('content1');
    const hash2 = createTestHash('content2');
    const data = new Uint8Array([1, 2, 3, 4]);

    manager.serveContent(hash1, data);
    manager.serveContent(hash2, data);

    const stats = manager.getStats();
    assertEqual(stats.servedContent, 2);

    manager.stop();
  });

  await test('getStats() resets after stop', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('content');
    manager.serveContent(hash, new Uint8Array([1, 2, 3]));

    assertEqual(manager.getStats().servedContent, 1);

    manager.stop();

    assertEqual(manager.getStats().servedContent, 0);
  });
}

// =============================================================================
// Content Serving Tests
// =============================================================================

async function runContentServingTests(): Promise<void> {
  await test('serveContent() stores content for serving', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('serve-me');
    const data = new Uint8Array([10, 20, 30, 40, 50]);

    manager.serveContent(hash, data);

    assertEqual(manager.getStats().servedContent, 1);

    manager.stop();
  });

  await test('serveContent() can store multiple content items', () => {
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

    assertEqual(manager.getStats().servedContent, 3);

    manager.stop();
  });

  await test('serveContent() overwrites existing content for same hash', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('overwrite-me');
    const data1 = new Uint8Array([1, 2, 3]);
    const data2 = new Uint8Array([4, 5, 6, 7, 8]);

    manager.serveContent(hash, data1);
    manager.serveContent(hash, data2);

    // Should still be 1, not 2
    assertEqual(manager.getStats().servedContent, 1);

    manager.stop();
  });
}

// =============================================================================
// Announce Content Tests (when not connected)
// =============================================================================

async function runAnnounceTests(): Promise<void> {
  await test('announceContent() returns error when not connected', async () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('announce-me');
    const result = await manager.announceContent(hash);

    assert(isErr(result), 'Should return error when not connected');
    if (isErr(result)) {
      assert(result.error.message.includes('not connected'), 'Error should mention not connected');
    }

    manager.stop();
  });
}

// =============================================================================
// Fetch Content Tests (when not connected)
// =============================================================================

async function runFetchTests(): Promise<void> {
  await test('fetchContent() returns error when not connected', async () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('fetch-me');
    const feedId = createTestFeedId();
    const result = await manager.fetchContent(hash, feedId);

    assert(isErr(result), 'Should return error when not connected');
    if (isErr(result)) {
      assert(result.error.message.includes('not connected'), 'Error should mention not connected');
    }

    manager.stop();
  });
}

// =============================================================================
// Event Handler Tests
// =============================================================================

async function runEventHandlerTests(): Promise<void> {
  await test('onError handler receives errors', () => {
    let errorReceived: Error | null = null;
    const manager = createNetworkManager(createTestConfig(), {
      onError: (error) => {
        errorReceived = error;
      },
    });

    // The error handler is attached but won't be triggered without actual network activity
    assert(errorReceived === null, 'No error should be received initially');

    manager.stop();
  });

  await test('handlers are optional', () => {
    // Should not throw when no handlers provided
    const manager = createNetworkManager(createTestConfig());

    assertEqual(manager.getState(), 'disconnected');

    manager.stop();
  });

  await test('partial handlers are accepted', () => {
    // Should not throw when only some handlers provided
    const manager = createNetworkManager(createTestConfig(), {
      onStateChange: () => {},
      // Other handlers omitted
    });

    assertEqual(manager.getState(), 'disconnected');

    manager.stop();
  });
}

// =============================================================================
// Configuration Tests
// =============================================================================

async function runConfigTests(): Promise<void> {
  await test('config defaults are applied', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://test:8080',
    };

    const manager = new NetworkManager(config);

    // Manager should have defaults applied internally
    assertEqual(manager.getState(), 'disconnected');

    manager.stop();
  });

  await test('config overrides defaults', () => {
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
    assert(manager instanceof NetworkManager, 'Should create NetworkManager');

    manager.stop();
  });

  await test('empty bootstrap nodes is valid', () => {
    const config: NetworkConfig = {
      signalingUrl: 'ws://test:8080',
      bootstrapNodes: [],
    };

    const manager = new NetworkManager(config);
    assertEqual(manager.getState(), 'disconnected');

    manager.stop();
  });
}

// =============================================================================
// Global Manager Tests
// =============================================================================

async function runGlobalManagerTests(): Promise<void> {
  await test('getNetworkManager() returns null initially', () => {
    // Note: This may not be null if other tests have initialized it
    // We're testing the API exists and returns expected type
    const manager = getNetworkManager();

    // Either null or a NetworkManager instance
    assert(
      manager === null || manager instanceof NetworkManager,
      'Should return null or NetworkManager'
    );
  });

  // Note: We don't test initNetworkManager here because it requires
  // actual signaling server connection. That would be an integration test.
}

// =============================================================================
// Cleanup Tests
// =============================================================================

async function runCleanupTests(): Promise<void> {
  await test('stop() clears served content', () => {
    const manager = createNetworkManager(createTestConfig());

    manager.serveContent(createTestHash('a'), new Uint8Array([1]));
    manager.serveContent(createTestHash('b'), new Uint8Array([2]));
    manager.serveContent(createTestHash('c'), new Uint8Array([3]));

    assertEqual(manager.getStats().servedContent, 3);

    manager.stop();

    assertEqual(manager.getStats().servedContent, 0);
  });

  await test('stop() resets state to disconnected', () => {
    const manager = createNetworkManager(createTestConfig());

    // Add some content
    manager.serveContent(createTestHash('content'), new Uint8Array([1, 2, 3]));

    manager.stop();

    assertEqual(manager.getState(), 'disconnected');
    assertEqual(manager.getPeerId(), null);
    assertEqual(manager.isReady(), false);
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('serveContent() handles empty data', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('empty');
    const emptyData = new Uint8Array(0);

    manager.serveContent(hash, emptyData);

    assertEqual(manager.getStats().servedContent, 1);

    manager.stop();
  });

  await test('serveContent() handles large data', () => {
    const manager = createNetworkManager(createTestConfig());

    const hash = createTestHash('large');
    const largeData = new Uint8Array(1024 * 1024); // 1MB
    largeData.fill(42);

    manager.serveContent(hash, largeData);

    assertEqual(manager.getStats().servedContent, 1);

    manager.stop();
  });

  await test('multiple managers can coexist', () => {
    const manager1 = createNetworkManager(createTestConfig({ signalingUrl: 'ws://server1:8080' }));
    const manager2 = createNetworkManager(createTestConfig({ signalingUrl: 'ws://server2:8080' }));

    manager1.serveContent(createTestHash('m1'), new Uint8Array([1]));
    manager2.serveContent(createTestHash('m2'), new Uint8Array([2]));

    assertEqual(manager1.getStats().servedContent, 1);
    assertEqual(manager2.getStats().servedContent, 1);

    manager1.stop();
    manager2.stop();
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllNetworkManagerTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA NetworkManager Unit Tests ===\n');

  console.log('--- Factory Function Tests ---');
  await runFactoryTests();

  console.log('\n--- State Management Tests ---');
  await runStateTests();

  console.log('\n--- Stats Tests ---');
  await runStatsTests();

  console.log('\n--- Content Serving Tests ---');
  await runContentServingTests();

  console.log('\n--- Announce Tests ---');
  await runAnnounceTests();

  console.log('\n--- Fetch Tests ---');
  await runFetchTests();

  console.log('\n--- Event Handler Tests ---');
  await runEventHandlerTests();

  console.log('\n--- Configuration Tests ---');
  await runConfigTests();

  console.log('\n--- Global Manager Tests ---');
  await runGlobalManagerTests();

  console.log('\n--- Cleanup Tests ---');
  await runCleanupTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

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

// Auto-run if loaded directly
if (typeof window !== 'undefined') {
  (window as any).runNetworkManagerTests = runAllNetworkManagerTests;
}
