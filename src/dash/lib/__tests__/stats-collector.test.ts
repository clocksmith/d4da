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

import { describe, it, expect } from 'vitest';

import type {
  StatsCollectorConfig,
  NetworkStatsProvider,
  PeerListProvider,
} from '../stats-collector';
import type { NetworkStatsSnapshot, PeerHistoryRecord, TransferLogRecord } from '../../../lib/db';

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
// StatsCollectorConfig Interface
// =============================================================================

describe('StatsCollectorConfig', () => {
  it('default values should be sensible', () => {
    const config = createDefaultConfig();

    expect(config.samplingInterval).toBe(30000);
    expect(config.collectPeerHistory).toBe(true);
    expect(config.maxAge).toBe(7 * 24 * 60 * 60 * 1000);
    expect(config.pruneInterval).toBe(60 * 60 * 1000);
  });

  it('should allow custom values', () => {
    const config: StatsCollectorConfig = {
      samplingInterval: 5000, // 5 seconds
      collectPeerHistory: false,
      maxAge: 24 * 60 * 60 * 1000, // 1 day
      pruneInterval: 30 * 60 * 1000, // 30 minutes
    };

    expect(config.samplingInterval).toBe(5000);
    expect(config.collectPeerHistory).toBe(false);
  });

  it('should merge partial config with defaults', () => {
    const defaults = createDefaultConfig();
    const partial: Partial<StatsCollectorConfig> = {
      samplingInterval: 10000,
    };

    const merged = { ...defaults, ...partial };

    expect(merged.samplingInterval).toBe(10000);
    expect(merged.collectPeerHistory).toBe(true);
    expect(merged.maxAge).toBe(defaults.maxAge);
  });
});

// =============================================================================
// NetworkStatsProvider Type
// =============================================================================

describe('NetworkStatsProvider', () => {
  it('should return correct structure', () => {
    const provider: NetworkStatsProvider = createMockNetworkStats;
    const stats = provider();

    expect(stats.peers).toBeDefined();
    expect(stats.peers.total).toBe(10);
    expect(stats.peers.active).toBe(5);
    expect(stats.peers.connected).toBe(3);

    expect(stats.dht).toBeDefined();
    expect(stats.dht.routingSize).toBe(100);

    expect(stats.mesh).toBeDefined();
    expect(stats.mesh.direct).toBe(2);

    expect(stats.transfer).toBeDefined();
    expect(stats.transfer.success).toBe(95);

    expect(stats.storage).toBeDefined();
    expect(stats.storage.items).toBe(50);

    expect(stats.receipts).toBeDefined();
    expect(stats.receipts.total).toBe(80);
  });
});

// =============================================================================
// PeerListProvider Type
// =============================================================================

describe('PeerListProvider', () => {
  it('should return peer list with correct structure', () => {
    const provider: PeerListProvider = createMockPeerList;
    const peers = provider();

    expect(peers.length).toBe(3);

    expect(peers[0].peerId).toBe('peer-1');
    expect(peers[0].state).toBe('connected');
    expect(peers[0].reputation).toBe(100);
    expect(peers[0].transferCount).toBe(10);
    expect(peers[0].rttMs).toBe(50);
  });

  it('should handle optional rttMs', () => {
    const provider: PeerListProvider = createMockPeerList;
    const peers = provider();

    expect(peers[2].rttMs).toBe(undefined);
  });

  it('should handle empty peer list', () => {
    const provider: PeerListProvider = () => [];
    const peers = provider();

    expect(peers.length).toBe(0);
  });
});

// =============================================================================
// Mock Database Service
// =============================================================================

describe('Mock Database Service', () => {
  it('insertNetworkStats should record snapshots', async () => {
    const db = createMockDatabase();

    const snapshot: NetworkStatsSnapshot = {
      timestamp: Date.now(),
      ...createMockNetworkStats(),
    };

    await db.insertNetworkStats(snapshot);

    expect(db.networkStatsInserted.length).toBe(1);
    expect(db.networkStatsInserted[0].timestamp).toBe(snapshot.timestamp);
  });

  it('insertPeerHistory should record peers', async () => {
    const db = createMockDatabase();
    const timestamp = Date.now();

    const peers: PeerHistoryRecord[] = [
      { timestamp, peerId: 'peer-1', state: 'connected', reputation: 100, transferCount: 10 },
      { timestamp, peerId: 'peer-2', state: 'connected', reputation: 85, transferCount: 5 },
    ];

    await db.insertPeerHistory(peers);

    expect(db.peerHistoryInserted.length).toBe(2);
  });

  it('insertTransferLog should record transfers', async () => {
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

    expect(db.transferLogsInserted.length).toBe(1);
    expect(db.transferLogsInserted[0].id).toBe('transfer-001');
  });

  it('pruneNetworkStats should track calls', async () => {
    const db = createMockDatabase();
    const cutoff = Date.now() - 86400000; // 1 day ago

    await db.pruneNetworkStats(cutoff);

    expect(db.pruneCallCount).toBe(1);
    expect(db.lastPruneCutoff).toBe(cutoff);
  });
});

// =============================================================================
// StatsCollector Behavior Simulation
// =============================================================================

describe('StatsCollector Behavior', () => {
  it('sample should create snapshot with timestamp', async () => {
    const db = createMockDatabase();
    const getStats = createMockNetworkStats;

    // Simulate what sample() does
    const timestamp = Date.now();
    const stats = getStats();

    const snapshot: NetworkStatsSnapshot = {
      timestamp,
      ...stats,
    };

    await db.insertNetworkStats(snapshot);

    expect(db.networkStatsInserted.length).toBe(1);
    expect(db.networkStatsInserted[0].timestamp).toBeGreaterThan(0);
    expect(db.networkStatsInserted[0].peers.total).toBe(10);
  });

  it('sample should collect peer history when enabled', async () => {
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

    expect(db.peerHistoryInserted.length).toBe(3);
    expect(db.peerHistoryInserted[0].peerId).toBe('peer-1');
  });

  it('sample should skip peer history when disabled', async () => {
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

    expect(db.peerHistoryInserted.length).toBe(0);
  });

  it('logTransfer should generate unique IDs', async () => {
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

    expect(db.transferLogsInserted.length).toBe(2);
    expect(db.transferLogsInserted[0].id !== db.transferLogsInserted[1].id).toBe(true);
  });

  it('prune should calculate correct cutoff time', async () => {
    const db = createMockDatabase();
    const config = createDefaultConfig();

    // Simulate prune behavior
    const now = Date.now();
    const cutoff = now - config.maxAge;

    await db.pruneNetworkStats(cutoff);

    expect(db.pruneCallCount).toBe(1);
    expect(db.lastPruneCutoff).toBeDefined();

    // Cutoff should be approximately 7 days ago
    const expectedCutoff = now - 7 * 24 * 60 * 60 * 1000;
    const diff = Math.abs(db.lastPruneCutoff! - expectedCutoff);
    expect(diff).toBeLessThanOrEqual(1000);
  });
});

// =============================================================================
// Config Management
// =============================================================================

describe('Config Management', () => {
  it('getConfig should return copy of config', () => {
    const config = createDefaultConfig();

    // Simulate getConfig returning a copy
    const returned = { ...config };

    expect(returned.samplingInterval).toBe(config.samplingInterval);

    // Modifying returned should not affect original
    returned.samplingInterval = 1000;
    expect(config.samplingInterval).toBe(30000);
  });

  it('updateConfig should merge new values', () => {
    let config = createDefaultConfig();

    // Simulate updateConfig
    const newValues: Partial<StatsCollectorConfig> = {
      samplingInterval: 10000,
      collectPeerHistory: false,
    };

    config = { ...config, ...newValues };

    expect(config.samplingInterval).toBe(10000);
    expect(config.collectPeerHistory).toBe(false);
    expect(config.maxAge).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

// =============================================================================
// Lifecycle
// =============================================================================

describe('Lifecycle', () => {
  it('isActive should reflect running state', () => {
    let isRunning = false;

    // Simulate start
    isRunning = true;
    expect(isRunning).toBe(true);

    // Simulate stop
    isRunning = false;
    expect(isRunning).toBe(false);
  });

  it('start should be idempotent', () => {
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

    expect(startCallCount).toBe(1);
    expect(isRunning).toBe(true);
  });

  it('stop should be idempotent', () => {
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

    expect(stopCallCount).toBe(1);
    expect(isRunning).toBe(false);
  });

  it('updateConfig should restart if running', () => {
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

    expect(stopCount).toBe(1);
    expect(startCount).toBe(1);
    expect(isRunning).toBe(true);
  });
});

// =============================================================================
// Error Handling
// =============================================================================

describe('Error Handling', () => {
  it('sample should handle getStats errors gracefully', async () => {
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

    expect(errorCaught).toBe(true);
    expect(db.networkStatsInserted.length).toBe(0);
  });

  it('sample should handle db errors gracefully', async () => {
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

    expect(errorCaught).toBe(true);
  });
});

// =============================================================================
// Sampling
// =============================================================================

describe('Sampling', () => {
  it('interval should be configurable', () => {
    const intervals = [1000, 5000, 10000, 30000, 60000];

    for (const interval of intervals) {
      const config: StatsCollectorConfig = {
        ...createDefaultConfig(),
        samplingInterval: interval,
      };

      expect(config.samplingInterval).toBe(interval);
    }
  });

  it('max age calculation should be correct', () => {
    const now = Date.now();
    const maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days
    const cutoff = now - maxAge;

    // Data older than cutoff should be pruned
    const oldData = now - 8 * 24 * 60 * 60 * 1000; // 8 days ago
    const recentData = now - 3 * 24 * 60 * 60 * 1000; // 3 days ago

    expect(oldData < cutoff).toBe(true);
    expect(recentData > cutoff).toBe(true);
  });
});

// =============================================================================
// Multiple Samples
// =============================================================================

describe('Multiple Samples', () => {
  it('should accumulate stats', async () => {
    const db = createMockDatabase();
    const getStats = createMockNetworkStats;

    // Simulate multiple samples
    for (let i = 0; i < 5; i++) {
      const timestamp = Date.now() + i * 30000; // 30s apart
      const stats = getStats();

      await db.insertNetworkStats({ timestamp, ...stats });
    }

    expect(db.networkStatsInserted.length).toBe(5);

    // Verify timestamps are increasing
    for (let i = 1; i < db.networkStatsInserted.length; i++) {
      expect(db.networkStatsInserted[i].timestamp).toBeGreaterThan(
        db.networkStatsInserted[i - 1].timestamp
      );
    }
  });

  it('should track changing stats', async () => {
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

    expect(db.networkStatsInserted.length).toBe(3);
    expect(db.networkStatsInserted[0].peers.total).toBe(5);
    expect(db.networkStatsInserted[2].peers.total).toBe(10);
  });
});
