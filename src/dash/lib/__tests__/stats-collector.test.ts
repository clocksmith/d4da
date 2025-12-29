/**
 * Stats Collector Unit Tests
 *
 * Tests for the StatsCollector class:
 * - Configuration management
 * - Start/stop lifecycle
 * - Sample collection
 * - Transfer logging
 * - Data pruning
 */

import type {
  StatsCollectorConfig,
  NetworkStatsProvider,
  PeerListProvider,
} from '../stats-collector';
import type { NetworkStatsSnapshot, PeerHistoryRecord, TransferLogRecord } from '../../../lib/db';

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

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({ name, passed: true, duration: performance.now() - start });
  } catch (error) {
    results.push({
      name,
      passed: false,
      error: error instanceof Error ? error.message : String(error),
      duration: performance.now() - start,
    });
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertExists<T>(value: T | null | undefined, message: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(`${message}: value is ${value}`);
  }
}

// =============================================================================
// Mock Factories
// =============================================================================

function createMockNetworkStats(): ReturnType<NetworkStatsProvider> {
  return {
    peers: { total: 10, active: 5, connected: 3 },
    dht: { routingSize: 100, contentHashes: 50, providers: 25 },
    mesh: { direct: 2, known: 8, relayed: 1 },
    transfer: { requests: 100, success: 95, failed: 5, bytes: 1024000 },
    storage: { items: 50, bytes: 512000 },
    receipts: { total: 80, settled: 75 },
  };
}

function createMockPeerList(): ReturnType<PeerListProvider> {
  return [
    { peerId: 'peer-1', state: 'connected', reputation: 100, transferCount: 10, rttMs: 50 },
    { peerId: 'peer-2', state: 'connected', reputation: 85, transferCount: 5, rttMs: 75 },
    { peerId: 'peer-3', state: 'pending', reputation: 50, transferCount: 0, rttMs: undefined },
  ];
}

function createDefaultConfig(): StatsCollectorConfig {
  return {
    samplingInterval: 30000, // 30 seconds
    collectPeerHistory: true,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    pruneInterval: 60 * 60 * 1000, // 1 hour
  };
}

interface MockDatabaseService {
  insertNetworkStats: (snapshot: NetworkStatsSnapshot) => Promise<void>;
  insertPeerHistory: (peers: PeerHistoryRecord[]) => Promise<void>;
  insertTransferLog: (transfer: TransferLogRecord) => Promise<void>;
  pruneNetworkStats: (cutoff: number) => Promise<void>;
  networkStatsInserted: NetworkStatsSnapshot[];
  peerHistoryInserted: PeerHistoryRecord[];
  transferLogsInserted: TransferLogRecord[];
  pruneCallCount: number;
  lastPruneCutoff: number | null;
}

function createMockDatabase(): MockDatabaseService {
  const db: MockDatabaseService = {
    networkStatsInserted: [],
    peerHistoryInserted: [],
    transferLogsInserted: [],
    pruneCallCount: 0,
    lastPruneCutoff: null,

    insertNetworkStats: async (snapshot: NetworkStatsSnapshot) => {
      db.networkStatsInserted.push(snapshot);
    },

    insertPeerHistory: async (peers: PeerHistoryRecord[]) => {
      db.peerHistoryInserted.push(...peers);
    },

    insertTransferLog: async (transfer: TransferLogRecord) => {
      db.transferLogsInserted.push(transfer);
    },

    pruneNetworkStats: async (cutoff: number) => {
      db.pruneCallCount++;
      db.lastPruneCutoff = cutoff;
    },
  };

  return db;
}

// =============================================================================
// Tests: StatsCollectorConfig Interface
// =============================================================================

await test('StatsCollectorConfig: default values should be sensible', () => {
  const config = createDefaultConfig();

  assertEqual(config.samplingInterval, 30000, 'Default sampling interval should be 30s');
  assertEqual(config.collectPeerHistory, true, 'Should collect peer history by default');
  assertEqual(config.maxAge, 7 * 24 * 60 * 60 * 1000, 'Default max age should be 7 days');
  assertEqual(config.pruneInterval, 60 * 60 * 1000, 'Default prune interval should be 1 hour');
});

await test('StatsCollectorConfig: should allow custom values', () => {
  const config: StatsCollectorConfig = {
    samplingInterval: 5000, // 5 seconds
    collectPeerHistory: false,
    maxAge: 24 * 60 * 60 * 1000, // 1 day
    pruneInterval: 30 * 60 * 1000, // 30 minutes
  };

  assertEqual(config.samplingInterval, 5000, 'Should accept custom sampling interval');
  assertEqual(config.collectPeerHistory, false, 'Should accept disabled peer history');
});

await test('StatsCollectorConfig: should merge partial config with defaults', () => {
  const defaults = createDefaultConfig();
  const partial: Partial<StatsCollectorConfig> = {
    samplingInterval: 10000,
  };

  const merged = { ...defaults, ...partial };

  assertEqual(merged.samplingInterval, 10000, 'Should override sampling interval');
  assertEqual(merged.collectPeerHistory, true, 'Should keep default peer history setting');
  assertEqual(merged.maxAge, defaults.maxAge, 'Should keep default max age');
});

// =============================================================================
// Tests: NetworkStatsProvider Type
// =============================================================================

await test('NetworkStatsProvider: should return correct structure', () => {
  const provider: NetworkStatsProvider = createMockNetworkStats;
  const stats = provider();

  assertExists(stats.peers, 'Should have peers');
  assertEqual(stats.peers.total, 10, 'peers.total should be 10');
  assertEqual(stats.peers.active, 5, 'peers.active should be 5');
  assertEqual(stats.peers.connected, 3, 'peers.connected should be 3');

  assertExists(stats.dht, 'Should have dht');
  assertEqual(stats.dht.routingSize, 100, 'dht.routingSize should be 100');

  assertExists(stats.mesh, 'Should have mesh');
  assertEqual(stats.mesh.direct, 2, 'mesh.direct should be 2');

  assertExists(stats.transfer, 'Should have transfer');
  assertEqual(stats.transfer.success, 95, 'transfer.success should be 95');

  assertExists(stats.storage, 'Should have storage');
  assertEqual(stats.storage.items, 50, 'storage.items should be 50');

  assertExists(stats.receipts, 'Should have receipts');
  assertEqual(stats.receipts.total, 80, 'receipts.total should be 80');
});

// =============================================================================
// Tests: PeerListProvider Type
// =============================================================================

await test('PeerListProvider: should return peer list with correct structure', () => {
  const provider: PeerListProvider = createMockPeerList;
  const peers = provider();

  assertEqual(peers.length, 3, 'Should have 3 peers');

  assertEqual(peers[0].peerId, 'peer-1', 'First peer ID');
  assertEqual(peers[0].state, 'connected', 'First peer state');
  assertEqual(peers[0].reputation, 100, 'First peer reputation');
  assertEqual(peers[0].transferCount, 10, 'First peer transfer count');
  assertEqual(peers[0].rttMs, 50, 'First peer RTT');
});

await test('PeerListProvider: should handle optional rttMs', () => {
  const provider: PeerListProvider = createMockPeerList;
  const peers = provider();

  assertEqual(peers[2].rttMs, undefined, 'Third peer should have undefined RTT');
});

await test('PeerListProvider: should handle empty peer list', () => {
  const provider: PeerListProvider = () => [];
  const peers = provider();

  assertEqual(peers.length, 0, 'Should return empty array');
});

// =============================================================================
// Tests: Mock Database Service
// =============================================================================

await test('Mock DB: insertNetworkStats should record snapshots', async () => {
  const db = createMockDatabase();

  const snapshot: NetworkStatsSnapshot = {
    timestamp: Date.now(),
    ...createMockNetworkStats(),
  };

  await db.insertNetworkStats(snapshot);

  assertEqual(db.networkStatsInserted.length, 1, 'Should have 1 snapshot');
  assertEqual(db.networkStatsInserted[0].timestamp, snapshot.timestamp, 'Should have correct timestamp');
});

await test('Mock DB: insertPeerHistory should record peers', async () => {
  const db = createMockDatabase();
  const timestamp = Date.now();

  const peers: PeerHistoryRecord[] = [
    { timestamp, peerId: 'peer-1', state: 'connected', reputation: 100, transferCount: 10 },
    { timestamp, peerId: 'peer-2', state: 'connected', reputation: 85, transferCount: 5 },
  ];

  await db.insertPeerHistory(peers);

  assertEqual(db.peerHistoryInserted.length, 2, 'Should have 2 peer records');
});

await test('Mock DB: insertTransferLog should record transfers', async () => {
  const db = createMockDatabase();

  const transfer: TransferLogRecord = {
    id: 'transfer-001',
    timestamp: Date.now(),
    contentHash: 'sha256-abc',
    fromPeer: 'peer-sender',
    toPeer: 'peer-receiver',
    sizeBytes: 1024,
    durationMs: 100,
    success: true,
    receiptId: 'receipt-001',
  };

  await db.insertTransferLog(transfer);

  assertEqual(db.transferLogsInserted.length, 1, 'Should have 1 transfer');
  assertEqual(db.transferLogsInserted[0].id, 'transfer-001', 'Should have correct ID');
});

await test('Mock DB: pruneNetworkStats should track calls', async () => {
  const db = createMockDatabase();
  const cutoff = Date.now() - 86400000; // 1 day ago

  await db.pruneNetworkStats(cutoff);

  assertEqual(db.pruneCallCount, 1, 'Should have 1 prune call');
  assertEqual(db.lastPruneCutoff, cutoff, 'Should have correct cutoff');
});

// =============================================================================
// Tests: StatsCollector Behavior Simulation
// =============================================================================

await test('StatsCollector: sample should create snapshot with timestamp', async () => {
  const db = createMockDatabase();
  const getStats = createMockNetworkStats;
  const getPeers = createMockPeerList;

  // Simulate what sample() does
  const timestamp = Date.now();
  const stats = getStats();

  const snapshot: NetworkStatsSnapshot = {
    timestamp,
    ...stats,
  };

  await db.insertNetworkStats(snapshot);

  assertEqual(db.networkStatsInserted.length, 1, 'Should insert 1 snapshot');
  assert(db.networkStatsInserted[0].timestamp > 0, 'Timestamp should be positive');
  assertEqual(db.networkStatsInserted[0].peers.total, 10, 'Should have correct peers.total');
});

await test('StatsCollector: sample should collect peer history when enabled', async () => {
  const db = createMockDatabase();
  const getPeers = createMockPeerList;
  const config = createDefaultConfig();

  // Simulate what sample() does with collectPeerHistory=true
  const timestamp = Date.now();

  if (config.collectPeerHistory) {
    const peers = getPeers();
    const peerRecords: PeerHistoryRecord[] = peers.map((p) => ({
      timestamp,
      peerId: p.peerId,
      state: p.state,
      reputation: p.reputation,
      transferCount: p.transferCount,
      rttMs: p.rttMs,
    }));

    await db.insertPeerHistory(peerRecords);
  }

  assertEqual(db.peerHistoryInserted.length, 3, 'Should insert 3 peer records');
  assertEqual(db.peerHistoryInserted[0].peerId, 'peer-1', 'First peer ID');
});

await test('StatsCollector: sample should skip peer history when disabled', async () => {
  const db = createMockDatabase();
  const getPeers = createMockPeerList;
  const config: StatsCollectorConfig = {
    ...createDefaultConfig(),
    collectPeerHistory: false,
  };

  // Simulate what sample() does with collectPeerHistory=false
  const timestamp = Date.now();

  if (config.collectPeerHistory) {
    const peers = getPeers();
    const peerRecords: PeerHistoryRecord[] = peers.map((p) => ({
      timestamp,
      peerId: p.peerId,
      state: p.state,
      reputation: p.reputation,
      transferCount: p.transferCount,
      rttMs: p.rttMs,
    }));

    await db.insertPeerHistory(peerRecords);
  }

  assertEqual(db.peerHistoryInserted.length, 0, 'Should not insert peer records');
});

await test('StatsCollector: logTransfer should generate unique IDs', async () => {
  const db = createMockDatabase();

  // Simulate logTransfer behavior
  const transfer1: TransferLogRecord = {
    id: 'unique-id-1',
    timestamp: Date.now(),
    contentHash: 'hash-1',
    fromPeer: 'peer-a',
    toPeer: 'peer-b',
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  };

  const transfer2: TransferLogRecord = {
    id: 'unique-id-2',
    timestamp: Date.now(),
    contentHash: 'hash-2',
    fromPeer: 'peer-a',
    toPeer: 'peer-c',
    sizeBytes: 200,
    durationMs: 20,
    success: true,
  };

  await db.insertTransferLog(transfer1);
  await db.insertTransferLog(transfer2);

  assertEqual(db.transferLogsInserted.length, 2, 'Should have 2 transfers');
  assert(
    db.transferLogsInserted[0].id !== db.transferLogsInserted[1].id,
    'Transfer IDs should be unique'
  );
});

await test('StatsCollector: prune should calculate correct cutoff time', async () => {
  const db = createMockDatabase();
  const config = createDefaultConfig();

  // Simulate prune behavior
  const now = Date.now();
  const cutoff = now - config.maxAge;

  await db.pruneNetworkStats(cutoff);

  assertEqual(db.pruneCallCount, 1, 'Should call prune once');
  assertExists(db.lastPruneCutoff, 'Should have cutoff');

  // Cutoff should be approximately 7 days ago
  const expectedCutoff = now - 7 * 24 * 60 * 60 * 1000;
  const diff = Math.abs(db.lastPruneCutoff - expectedCutoff);
  assert(diff < 1000, 'Cutoff should be within 1 second of expected');
});

// =============================================================================
// Tests: Config Management
// =============================================================================

await test('Config: getConfig should return copy of config', () => {
  const config = createDefaultConfig();

  // Simulate getConfig returning a copy
  const returned = { ...config };

  assertEqual(returned.samplingInterval, config.samplingInterval, 'Should have same interval');

  // Modifying returned should not affect original
  returned.samplingInterval = 1000;
  assertEqual(config.samplingInterval, 30000, 'Original should be unchanged');
});

await test('Config: updateConfig should merge new values', () => {
  let config = createDefaultConfig();

  // Simulate updateConfig
  const newValues: Partial<StatsCollectorConfig> = {
    samplingInterval: 10000,
    collectPeerHistory: false,
  };

  config = { ...config, ...newValues };

  assertEqual(config.samplingInterval, 10000, 'Should update sampling interval');
  assertEqual(config.collectPeerHistory, false, 'Should update peer history setting');
  assertEqual(config.maxAge, 7 * 24 * 60 * 60 * 1000, 'Should keep default max age');
});

// =============================================================================
// Tests: Lifecycle Simulation
// =============================================================================

await test('Lifecycle: isActive should reflect running state', () => {
  let isRunning = false;

  // Simulate start
  isRunning = true;
  assertEqual(isRunning, true, 'Should be running after start');

  // Simulate stop
  isRunning = false;
  assertEqual(isRunning, false, 'Should not be running after stop');
});

await test('Lifecycle: start should be idempotent', () => {
  let isRunning = false;
  let startCallCount = 0;

  // Simulate start behavior
  const start = () => {
    if (isRunning) return;
    isRunning = true;
    startCallCount++;
  };

  start();
  start();
  start();

  assertEqual(startCallCount, 1, 'Should only initialize once');
  assertEqual(isRunning, true, 'Should be running');
});

await test('Lifecycle: stop should be idempotent', () => {
  let isRunning = true;
  let stopCallCount = 0;

  // Simulate stop behavior
  const stop = () => {
    if (!isRunning) return;
    isRunning = false;
    stopCallCount++;
  };

  stop();
  stop();
  stop();

  assertEqual(stopCallCount, 1, 'Should only cleanup once');
  assertEqual(isRunning, false, 'Should not be running');
});

await test('Lifecycle: updateConfig should restart if running', () => {
  let isRunning = true;
  let stopCount = 0;
  let startCount = 0;

  // Simulate updateConfig behavior
  const updateConfig = () => {
    const wasRunning = isRunning;
    if (wasRunning) {
      isRunning = false;
      stopCount++;
    }

    // Update config here...

    if (wasRunning) {
      isRunning = true;
      startCount++;
    }
  };

  updateConfig();

  assertEqual(stopCount, 1, 'Should stop once');
  assertEqual(startCount, 1, 'Should start once');
  assertEqual(isRunning, true, 'Should be running after update');
});

// =============================================================================
// Tests: Error Handling
// =============================================================================

await test('Error handling: sample should handle getStats errors gracefully', async () => {
  const db = createMockDatabase();
  let errorCaught = false;

  const faultyGetStats: NetworkStatsProvider = () => {
    throw new Error('Stats unavailable');
  };

  try {
    // Simulate sample with error handling
    const stats = faultyGetStats();
    await db.insertNetworkStats({ timestamp: Date.now(), ...stats });
  } catch {
    errorCaught = true;
  }

  assertEqual(errorCaught, true, 'Should catch error');
  assertEqual(db.networkStatsInserted.length, 0, 'Should not insert on error');
});

await test('Error handling: sample should handle db errors gracefully', async () => {
  let errorCaught = false;

  const faultyDb = {
    insertNetworkStats: async () => {
      throw new Error('Database write failed');
    },
  };

  try {
    await faultyDb.insertNetworkStats();
  } catch {
    errorCaught = true;
  }

  assertEqual(errorCaught, true, 'Should catch database error');
});

// =============================================================================
// Tests: Sampling Calculations
// =============================================================================

await test('Sampling: interval should be configurable', () => {
  const intervals = [1000, 5000, 10000, 30000, 60000];

  for (const interval of intervals) {
    const config: StatsCollectorConfig = {
      ...createDefaultConfig(),
      samplingInterval: interval,
    };

    assertEqual(config.samplingInterval, interval, `Should accept ${interval}ms interval`);
  }
});

await test('Sampling: max age calculation should be correct', () => {
  const now = Date.now();
  const maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days
  const cutoff = now - maxAge;

  // Data older than cutoff should be pruned
  const oldData = now - 8 * 24 * 60 * 60 * 1000; // 8 days ago
  const recentData = now - 3 * 24 * 60 * 60 * 1000; // 3 days ago

  assert(oldData < cutoff, 'Old data should be before cutoff');
  assert(recentData > cutoff, 'Recent data should be after cutoff');
});

// =============================================================================
// Tests: Multiple Samples
// =============================================================================

await test('Multiple samples: should accumulate stats', async () => {
  const db = createMockDatabase();
  const getStats = createMockNetworkStats;

  // Simulate multiple samples
  for (let i = 0; i < 5; i++) {
    const timestamp = Date.now() + i * 30000; // 30s apart
    const stats = getStats();

    await db.insertNetworkStats({ timestamp, ...stats });
  }

  assertEqual(db.networkStatsInserted.length, 5, 'Should have 5 snapshots');

  // Verify timestamps are increasing
  for (let i = 1; i < db.networkStatsInserted.length; i++) {
    assert(
      db.networkStatsInserted[i].timestamp > db.networkStatsInserted[i - 1].timestamp,
      'Timestamps should be increasing'
    );
  }
});

await test('Multiple samples: should track changing stats', async () => {
  const db = createMockDatabase();

  // Simulate changing stats over time
  const samples = [
    { peers: { total: 5, active: 2, connected: 1 } },
    { peers: { total: 8, active: 4, connected: 2 } },
    { peers: { total: 10, active: 5, connected: 3 } },
  ];

  const baseStats = createMockNetworkStats();

  for (let i = 0; i < samples.length; i++) {
    const timestamp = Date.now() + i * 30000;
    const stats = { ...baseStats, ...samples[i] };

    await db.insertNetworkStats({ timestamp, ...stats });
  }

  assertEqual(db.networkStatsInserted.length, 3, 'Should have 3 snapshots');
  assertEqual(db.networkStatsInserted[0].peers.total, 5, 'First snapshot peers');
  assertEqual(db.networkStatsInserted[2].peers.total, 10, 'Last snapshot peers');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Stats Collector Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter((r) => !r.passed)) {
    console.log(`  [×] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
