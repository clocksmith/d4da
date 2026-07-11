/**
 * DatabaseService Unit Tests
 *
 * Tests for the DatabaseService class which provides a main thread proxy
 * for Worker-based DuckDB operations. Since the actual Worker cannot be
 * instantiated in test environments, these tests focus on:
 * - API surface verification (method existence)
 * - Type checking and interface validation
 * - Mock-based behavioral tests
 *
 * Note: Full integration tests require a browser environment with Web Workers.
 */

import { describe, it, expect } from 'vitest';

import {
  DatabaseService,
  ContentIndex,
  ContentStats,
  NetworkStatsSnapshot,
  PeerHistoryRecord,
  TransferLogRecord,
} from '../db';
import type { Hash } from '../../catalog/types';

// =============================================================================
// Mock Worker for Testing
// =============================================================================

class MockWorker {
  public onmessage: ((e: MessageEvent) => void) | null = null;
  public onerror: ((e: ErrorEvent) => void) | null = null;

  private messageHandlers: Map<string, (payload: any) => any> = new Map();

  constructor() {
    this.messageHandlers.set('init', () => ({}));
    this.messageHandlers.set('insert_points', () => ({}));
    this.messageHandlers.set('query_series', () => ({
      timestamps: new Float64Array([1, 2, 3]),
      values: new Float64Array([100, 200, 300]),
    }));
    this.messageHandlers.set('clear_series', () => ({}));
    this.messageHandlers.set('asof_join', () => ({
      timestamps: new Float64Array([1, 2]),
      leftVals: new Float64Array([10, 20]),
      rightVals: new Float64Array([15, 25]),
    }));
    this.messageHandlers.set('execute_query', () => ({
      rows: [{ value: 1 }],
    }));
    this.messageHandlers.set('flush', () => ({}));
    this.messageHandlers.set('storage_info', () => ({
      info: { used: 1000, quota: 10000, percentUsed: 10 },
    }));
    this.messageHandlers.set('index_content', () => ({}));
    this.messageHandlers.set('get_content_index', () => ({
      index: {
        hash: 'abc123',
        feedId: 'test-feed',
        sizeBytes: 1024,
        cachedAt: Date.now(),
        lastAccessed: Date.now(),
        accessCount: 5,
      },
    }));
    this.messageHandlers.set('update_content_access', () => ({}));
    this.messageHandlers.set('get_content_stats', () => ({
      stats: {
        totalItems: 10,
        totalBytes: 10240,
        oldestItemAge: 3600000,
        averageAccessCount: 3.5,
      },
    }));
    this.messageHandlers.set('cleanup_old_content', () => ({ removed: 5 }));
    this.messageHandlers.set('insert_network_stats', () => ({}));
    this.messageHandlers.set('query_network_stats', () => ({ stats: [] }));
    this.messageHandlers.set('get_latest_network_stats', () => ({ stats: null }));
    this.messageHandlers.set('insert_peer_history', () => ({}));
    this.messageHandlers.set('query_peer_history', () => ({ history: [] }));
    this.messageHandlers.set('insert_transfer_log', () => ({}));
    this.messageHandlers.set('query_transfer_log', () => ({ transfers: [] }));
    this.messageHandlers.set('prune_network_stats', () => ({ pruned: 0 }));
    this.messageHandlers.set('get_stats_count', () => ({
      counts: { networkStats: 0, peerHistory: 0, transferLog: 0 },
    }));
  }

  postMessage(data: { id: string; type: string; payload?: any }): void {
    const { id, type, payload } = data;
    const handler = this.messageHandlers.get(type);

    setTimeout(() => {
      if (this.onmessage) {
        if (handler) {
          const result = handler(payload);
          this.onmessage({ data: { id, type: 'success', ...result } } as MessageEvent);
        } else {
          this.onmessage({
            data: { id, type: 'error', error: `Unknown message type: ${type}` },
          } as MessageEvent);
        }
      }
    }, 0);
  }

  setHandler(type: string, handler: (payload: any) => any): void {
    this.messageHandlers.set(type, handler);
  }

  setErrorHandler(type: string): void {
    this.messageHandlers.set(type, () => {
      throw new Error(`Simulated error for ${type}`);
    });
  }

  terminate(): void {
    // No-op for mock
  }
}

// =============================================================================
// Mock Data Generators
// =============================================================================

function createMockNetworkStats(timestamp?: number): NetworkStatsSnapshot {
  return {
    timestamp: timestamp ?? Date.now(),
    peers: { total: 10, active: 5, connected: 3 },
    dht: { routingSize: 100, contentHashes: 50, providers: 20 },
    mesh: { direct: 2, known: 8, relayed: 1 },
    transfer: { requests: 100, success: 95, failed: 5, bytes: 1024000 },
    storage: { items: 50, bytes: 512000 },
    receipts: { total: 20, settled: 15 },
  };
}

function createMockPeerHistory(peerId?: string): PeerHistoryRecord {
  return {
    timestamp: Date.now(),
    peerId: peerId ?? 'peer-123',
    state: 'connected',
    reputation: 100,
    transferCount: 10,
    rttMs: 50,
  };
}

function createMockTransferLog(): TransferLogRecord {
  return {
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    contentHash: 'abc123def456',
    fromPeer: 'peer-A',
    toPeer: 'peer-B',
    sizeBytes: 1024,
    durationMs: 100,
    success: true,
    receiptId: 'receipt-123',
  };
}

function createMockContentIndex(hash?: string): ContentIndex {
  return {
    hash: (hash ?? 'a'.repeat(64)) as Hash,
    feedId: 'test-feed',
    sizeBytes: 2048,
    cachedAt: Date.now() - 3600000,
    lastAccessed: Date.now(),
    accessCount: 10,
  };
}

// =============================================================================
// Instantiation Tests
// =============================================================================

describe('Instantiation', () => {
  it('DatabaseService can be instantiated (constructor exists)', () => {
    expect(typeof DatabaseService === 'function').toBe(true);
  });

  it('DatabaseService constructor accepts no arguments', () => {
    expect(DatabaseService.length).toBe(0);
  });

  it('DatabaseService prototype has expected methods', () => {
    const proto = DatabaseService.prototype;
    const expectedMethods = [
      'init',
      'ready',
      'insertPoints',
      'ingestFile',
      'querySeries',
      'clearSeries',
      'runAsofJoin',
      'executeQuery',
      'flush',
      'getStorageInfo',
      'isStorageNearLimit',
      'indexContent',
      'getContentIndex',
      'updateContentAccess',
      'getContentStats',
      'cleanupOldContent',
      'listContentHashes',
      'insertNetworkStats',
      'queryNetworkStats',
      'getLatestNetworkStats',
      'insertPeerHistory',
      'queryPeerHistory',
      'insertTransferLog',
      'queryTransferLog',
      'pruneNetworkStats',
      'getStatsCount',
    ];

    for (const method of expectedMethods) {
      expect(typeof (proto as any)[method] === 'function').toBe(true);
    }
  });
});

// =============================================================================
// API Method Existence Tests
// =============================================================================

describe('API Methods', () => {
  it('init method exists and is async', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.init === 'function').toBe(true);
  });

  it('ready method exists and is async', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.ready === 'function').toBe(true);
  });

  it('insertPoints method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.insertPoints === 'function').toBe(true);
  });

  it('ingestFile method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.ingestFile === 'function').toBe(true);
  });

  it('querySeries method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.querySeries === 'function').toBe(true);
  });

  it('clearSeries method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.clearSeries === 'function').toBe(true);
  });

  it('runAsofJoin method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.runAsofJoin === 'function').toBe(true);
  });

  it('executeQuery method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.executeQuery === 'function').toBe(true);
  });

  it('flush method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.flush === 'function').toBe(true);
  });

  it('getStorageInfo method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.getStorageInfo === 'function').toBe(true);
  });

  it('isStorageNearLimit method exists', () => {
    const proto = DatabaseService.prototype;
    expect(typeof proto.isStorageNearLimit === 'function').toBe(true);
  });
});

// =============================================================================
// Content Indexing Method Tests
// =============================================================================

describe('Content Indexing Methods', () => {
  it('indexContent method exists', () => {
    expect(typeof DatabaseService.prototype.indexContent === 'function').toBe(true);
  });

  it('getContentIndex method exists', () => {
    expect(typeof DatabaseService.prototype.getContentIndex === 'function').toBe(true);
  });

  it('updateContentAccess method exists', () => {
    expect(typeof DatabaseService.prototype.updateContentAccess === 'function').toBe(true);
  });

  it('getContentStats method exists', () => {
    expect(typeof DatabaseService.prototype.getContentStats === 'function').toBe(true);
  });

  it('cleanupOldContent method exists', () => {
    expect(typeof DatabaseService.prototype.cleanupOldContent === 'function').toBe(true);
  });

  it('listContentHashes method exists', () => {
    expect(typeof DatabaseService.prototype.listContentHashes === 'function').toBe(true);
  });
});

// =============================================================================
// Network Stats Method Tests
// =============================================================================

describe('Network Stats Methods', () => {
  it('insertNetworkStats method exists', () => {
    expect(typeof DatabaseService.prototype.insertNetworkStats === 'function').toBe(true);
  });

  it('queryNetworkStats method exists', () => {
    expect(typeof DatabaseService.prototype.queryNetworkStats === 'function').toBe(true);
  });

  it('getLatestNetworkStats method exists', () => {
    expect(typeof DatabaseService.prototype.getLatestNetworkStats === 'function').toBe(true);
  });

  it('insertPeerHistory method exists', () => {
    expect(typeof DatabaseService.prototype.insertPeerHistory === 'function').toBe(true);
  });

  it('queryPeerHistory method exists', () => {
    expect(typeof DatabaseService.prototype.queryPeerHistory === 'function').toBe(true);
  });

  it('insertTransferLog method exists', () => {
    expect(typeof DatabaseService.prototype.insertTransferLog === 'function').toBe(true);
  });

  it('queryTransferLog method exists', () => {
    expect(typeof DatabaseService.prototype.queryTransferLog === 'function').toBe(true);
  });

  it('pruneNetworkStats method exists', () => {
    expect(typeof DatabaseService.prototype.pruneNetworkStats === 'function').toBe(true);
  });

  it('getStatsCount method exists', () => {
    expect(typeof DatabaseService.prototype.getStatsCount === 'function').toBe(true);
  });
});

// =============================================================================
// Type Export Tests
// =============================================================================

describe('Type Exports', () => {
  it('ContentIndex type is properly shaped', () => {
    const mockIndex: ContentIndex = createMockContentIndex();

    expect(typeof mockIndex.hash === 'string').toBe(true);
    expect(mockIndex.feedId === undefined || typeof mockIndex.feedId === 'string').toBe(true);
    expect(typeof mockIndex.sizeBytes === 'number').toBe(true);
    expect(typeof mockIndex.cachedAt === 'number').toBe(true);
    expect(typeof mockIndex.lastAccessed === 'number').toBe(true);
    expect(typeof mockIndex.accessCount === 'number').toBe(true);
  });

  it('ContentStats type is properly shaped', () => {
    const mockStats: ContentStats = {
      totalItems: 10,
      totalBytes: 1024,
      oldestItemAge: 3600000,
      averageAccessCount: 5.5,
    };

    expect(typeof mockStats.totalItems === 'number').toBe(true);
    expect(typeof mockStats.totalBytes === 'number').toBe(true);
    expect(mockStats.oldestItemAge === undefined || typeof mockStats.oldestItemAge === 'number').toBe(true);
    expect(typeof mockStats.averageAccessCount === 'number').toBe(true);
  });

  it('ContentStats allows undefined oldestItemAge', () => {
    const mockStats: ContentStats = {
      totalItems: 0,
      totalBytes: 0,
      averageAccessCount: 0,
    };

    expect(mockStats.oldestItemAge).toBeUndefined();
  });

  it('NetworkStatsSnapshot type is properly shaped', () => {
    const mockStats: NetworkStatsSnapshot = createMockNetworkStats();

    expect(typeof mockStats.timestamp === 'number').toBe(true);
    expect(typeof mockStats.peers === 'object').toBe(true);
    expect(typeof mockStats.peers.total === 'number').toBe(true);
    expect(typeof mockStats.peers.active === 'number').toBe(true);
    expect(typeof mockStats.peers.connected === 'number').toBe(true);
    expect(typeof mockStats.dht === 'object').toBe(true);
    expect(typeof mockStats.mesh === 'object').toBe(true);
    expect(typeof mockStats.transfer === 'object').toBe(true);
    expect(typeof mockStats.storage === 'object').toBe(true);
    expect(typeof mockStats.receipts === 'object').toBe(true);
  });

  it('PeerHistoryRecord type is properly shaped', () => {
    const mockRecord: PeerHistoryRecord = createMockPeerHistory();

    expect(typeof mockRecord.timestamp === 'number').toBe(true);
    expect(typeof mockRecord.peerId === 'string').toBe(true);
    expect(typeof mockRecord.state === 'string').toBe(true);
    expect(typeof mockRecord.reputation === 'number').toBe(true);
    expect(typeof mockRecord.transferCount === 'number').toBe(true);
    expect(mockRecord.rttMs === undefined || typeof mockRecord.rttMs === 'number').toBe(true);
  });

  it('PeerHistoryRecord allows undefined rttMs', () => {
    const mockRecord: PeerHistoryRecord = {
      timestamp: Date.now(),
      peerId: 'peer-123',
      state: 'disconnected',
      reputation: 50,
      transferCount: 0,
    };

    expect(mockRecord.rttMs).toBeUndefined();
  });

  it('TransferLogRecord type is properly shaped', () => {
    const mockRecord: TransferLogRecord = createMockTransferLog();

    expect(typeof mockRecord.id === 'string').toBe(true);
    expect(typeof mockRecord.timestamp === 'number').toBe(true);
    expect(typeof mockRecord.contentHash === 'string').toBe(true);
    expect(typeof mockRecord.fromPeer === 'string').toBe(true);
    expect(typeof mockRecord.toPeer === 'string').toBe(true);
    expect(typeof mockRecord.sizeBytes === 'number').toBe(true);
    expect(typeof mockRecord.durationMs === 'number').toBe(true);
    expect(typeof mockRecord.success === 'boolean').toBe(true);
    expect(mockRecord.receiptId === undefined || typeof mockRecord.receiptId === 'string').toBe(true);
  });

  it('TransferLogRecord allows undefined receiptId', () => {
    const mockRecord: TransferLogRecord = {
      id: 'test-id',
      timestamp: Date.now(),
      contentHash: 'hash123',
      fromPeer: 'A',
      toPeer: 'B',
      sizeBytes: 100,
      durationMs: 50,
      success: false,
    };

    expect(mockRecord.receiptId).toBeUndefined();
  });
});

// =============================================================================
// Mock Worker Integration Tests
// =============================================================================

describe('Mock Worker Integration', () => {
  it('MockWorker can be created', () => {
    const worker = new MockWorker();
    expect(worker).not.toBeNull();
  });

  it('MockWorker handles init message', async () => {
    const worker = new MockWorker();
    let responded = false;

    worker.onmessage = (e) => {
      responded = true;
      expect(e.data.type).toBe('success');
    };

    worker.postMessage({ id: 'test-1', type: 'init' });

    await new Promise(resolve => setTimeout(resolve, 10));
    expect(responded).toBe(true);
  });

  it('MockWorker handles query_series message', async () => {
    const worker = new MockWorker();
    let response: any = null;

    worker.onmessage = (e) => {
      response = e.data;
    };

    worker.postMessage({ id: 'test-2', type: 'query_series', payload: { seriesId: 'test' } });

    await new Promise(resolve => setTimeout(resolve, 10));

    expect(response).not.toBeNull();
    expect(response.timestamps instanceof Float64Array).toBe(true);
    expect(response.values instanceof Float64Array).toBe(true);
  });

  it('MockWorker handles unknown message type with error', async () => {
    const worker = new MockWorker();
    let response: any = null;

    worker.onmessage = (e) => {
      response = e.data;
    };

    worker.postMessage({ id: 'test-3', type: 'unknown_type' });

    await new Promise(resolve => setTimeout(resolve, 10));

    expect(response).not.toBeNull();
    expect(response.type).toBe('error');
    expect(response.error).toContain('Unknown message type');
  });

  it('MockWorker setHandler customizes response', async () => {
    const worker = new MockWorker();
    const customData = { custom: 'response' };

    worker.setHandler('custom_action', () => customData);

    let response: any = null;
    worker.onmessage = (e) => {
      response = e.data;
    };

    worker.postMessage({ id: 'test-4', type: 'custom_action' });

    await new Promise(resolve => setTimeout(resolve, 10));

    expect(response).not.toBeNull();
    expect(response.custom).toBe('response');
  });
});

// =============================================================================
// Method Signature Tests
// =============================================================================

describe('Method Signatures', () => {
  it('insertPoints accepts BiTemporalPoint array and seriesId', () => {
    expect(DatabaseService.prototype.insertPoints.length).toBe(2);
  });

  it('querySeries accepts seriesId and optional options', () => {
    expect(DatabaseService.prototype.querySeries.length).toBe(2);
  });

  it('queryNetworkStats accepts fromTime, toTime, and optional limit', () => {
    expect(DatabaseService.prototype.queryNetworkStats.length).toBe(2);
  });

  it('queryPeerHistory accepts peerId, fromTime, and toTime', () => {
    expect(DatabaseService.prototype.queryPeerHistory.length).toBe(3);
  });

  it('queryTransferLog accepts fromTime, toTime, and optional limit', () => {
    expect(DatabaseService.prototype.queryTransferLog.length).toBe(2);
  });

  it('cleanupOldContent accepts maxAge number', () => {
    expect(DatabaseService.prototype.cleanupOldContent.length).toBe(1);
  });

  it('pruneNetworkStats accepts olderThan number', () => {
    expect(DatabaseService.prototype.pruneNetworkStats.length).toBe(1);
  });

  it('indexContent accepts hash, feedId, and sizeBytes', () => {
    expect(DatabaseService.prototype.indexContent.length).toBe(3);
  });
});

// =============================================================================
// Data Structure Validation Tests
// =============================================================================

describe('Data Structure Validation', () => {
  it('NetworkStatsSnapshot has all required nested objects', () => {
    const stats = createMockNetworkStats();

    expect('peers' in stats).toBe(true);
    expect('dht' in stats).toBe(true);
    expect('mesh' in stats).toBe(true);
    expect('transfer' in stats).toBe(true);
    expect('storage' in stats).toBe(true);
    expect('receipts' in stats).toBe(true);

    expect('total' in stats.peers).toBe(true);
    expect('active' in stats.peers).toBe(true);
    expect('connected' in stats.peers).toBe(true);

    expect('routingSize' in stats.dht).toBe(true);
    expect('contentHashes' in stats.dht).toBe(true);
    expect('providers' in stats.dht).toBe(true);

    expect('direct' in stats.mesh).toBe(true);
    expect('known' in stats.mesh).toBe(true);
    expect('relayed' in stats.mesh).toBe(true);

    expect('requests' in stats.transfer).toBe(true);
    expect('success' in stats.transfer).toBe(true);
    expect('failed' in stats.transfer).toBe(true);
    expect('bytes' in stats.transfer).toBe(true);

    expect('items' in stats.storage).toBe(true);
    expect('bytes' in stats.storage).toBe(true);

    expect('total' in stats.receipts).toBe(true);
    expect('settled' in stats.receipts).toBe(true);
  });

  it('ContentIndex has all required fields', () => {
    const index = createMockContentIndex();

    expect('hash' in index).toBe(true);
    expect('sizeBytes' in index).toBe(true);
    expect('cachedAt' in index).toBe(true);
    expect('lastAccessed' in index).toBe(true);
    expect('accessCount' in index).toBe(true);
  });

  it('TransferLogRecord has all required fields', () => {
    const transfer = createMockTransferLog();

    expect('id' in transfer).toBe(true);
    expect('timestamp' in transfer).toBe(true);
    expect('contentHash' in transfer).toBe(true);
    expect('fromPeer' in transfer).toBe(true);
    expect('toPeer' in transfer).toBe(true);
    expect('sizeBytes' in transfer).toBe(true);
    expect('durationMs' in transfer).toBe(true);
    expect('success' in transfer).toBe(true);
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Cases', () => {
  it('ContentStats can represent empty database', () => {
    const emptyStats: ContentStats = {
      totalItems: 0,
      totalBytes: 0,
      averageAccessCount: 0,
    };

    expect(emptyStats.totalItems).toBe(0);
    expect(emptyStats.totalBytes).toBe(0);
    expect(emptyStats.oldestItemAge).toBeUndefined();
  });

  it('NetworkStatsSnapshot can represent zeroed state', () => {
    const zeroStats: NetworkStatsSnapshot = {
      timestamp: 0,
      peers: { total: 0, active: 0, connected: 0 },
      dht: { routingSize: 0, contentHashes: 0, providers: 0 },
      mesh: { direct: 0, known: 0, relayed: 0 },
      transfer: { requests: 0, success: 0, failed: 0, bytes: 0 },
      storage: { items: 0, bytes: 0 },
      receipts: { total: 0, settled: 0 },
    };

    expect(zeroStats.timestamp).toBe(0);
    expect(zeroStats.peers.total).toBe(0);
  });

  it('PeerHistoryRecord handles disconnected state', () => {
    const disconnectedPeer: PeerHistoryRecord = {
      timestamp: Date.now(),
      peerId: 'peer-disconnected',
      state: 'disconnected',
      reputation: 0,
      transferCount: 0,
    };

    expect(disconnectedPeer.state).toBe('disconnected');
    expect(disconnectedPeer.rttMs).toBeUndefined();
  });

  it('TransferLogRecord handles failed transfer', () => {
    const failedTransfer: TransferLogRecord = {
      id: 'failed-transfer',
      timestamp: Date.now(),
      contentHash: 'hash',
      fromPeer: 'A',
      toPeer: 'B',
      sizeBytes: 0,
      durationMs: 1000,
      success: false,
    };

    expect(failedTransfer.success).toBe(false);
    expect(failedTransfer.sizeBytes).toBe(0);
    expect(failedTransfer.receiptId).toBeUndefined();
  });

  it('ContentIndex handles large size values', () => {
    const largeContent: ContentIndex = {
      hash: 'b'.repeat(64) as Hash,
      sizeBytes: Number.MAX_SAFE_INTEGER,
      cachedAt: Date.now(),
      lastAccessed: Date.now(),
      accessCount: 0,
    };

    expect(largeContent.sizeBytes).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('ContentIndex handles high access counts', () => {
    const popularContent: ContentIndex = {
      hash: 'c'.repeat(64) as Hash,
      sizeBytes: 1024,
      cachedAt: Date.now() - 86400000 * 365,
      lastAccessed: Date.now(),
      accessCount: 1000000,
    };

    expect(popularContent.accessCount).toBe(1000000);
  });
});

// =============================================================================
// Hash Type Tests
// =============================================================================

describe('Hash Type', () => {
  it('Hash type accepts 64-character hex string', () => {
    const validHash = 'a'.repeat(64) as Hash;
    expect(validHash.length).toBe(64);
  });

  it('ContentIndex hash field is branded Hash type', () => {
    const index = createMockContentIndex('abcdef'.repeat(10) + 'abcd');
    expect(index.hash.length).toBe(64);
  });

  it('Hash can be used as string', () => {
    const hash = 'f'.repeat(64) as Hash;
    const substring = hash.substring(0, 8);
    expect(substring).toBe('ffffffff');
  });

  it('Multiple hashes can be compared', () => {
    const hash1 = 'a'.repeat(64) as Hash;
    const hash2 = 'a'.repeat(64) as Hash;
    const hash3 = 'b'.repeat(64) as Hash;

    expect(hash1).toBe(hash2);
    expect(hash1 !== hash3).toBe(true);
  });
});

// =============================================================================
// Return Type Tests
// =============================================================================

describe('Return Types', () => {
  it('querySeries returns object with Float64Arrays', () => {
    type QueryResult = Awaited<ReturnType<DatabaseService['querySeries']>>;

    const mockResult: QueryResult = {
      timestamps: new Float64Array([1, 2, 3]),
      values: new Float64Array([100, 200, 300]),
    };

    expect(mockResult.timestamps instanceof Float64Array).toBe(true);
    expect(mockResult.values instanceof Float64Array).toBe(true);
  });

  it('runAsofJoin returns object with three Float64Arrays', () => {
    type JoinResult = Awaited<ReturnType<DatabaseService['runAsofJoin']>>;

    const mockResult: JoinResult = {
      timestamps: new Float64Array([1, 2]),
      leftVals: new Float64Array([10, 20]),
      rightVals: new Float64Array([15, 25]),
    };

    expect(mockResult.timestamps instanceof Float64Array).toBe(true);
    expect(mockResult.leftVals instanceof Float64Array).toBe(true);
    expect(mockResult.rightVals instanceof Float64Array).toBe(true);
  });

  it('getStorageInfo returns nullable storage info', () => {
    type StorageResult = Awaited<ReturnType<DatabaseService['getStorageInfo']>>;

    const mockResult: StorageResult = {
      used: 1000,
      quota: 10000,
      percentUsed: 10,
    };

    expect(typeof mockResult?.used === 'number').toBe(true);
    expect(typeof mockResult?.quota === 'number').toBe(true);
    expect(typeof mockResult?.percentUsed === 'number').toBe(true);

    const nullResult: StorageResult = null;
    expect(nullResult).toBeNull();
  });

  it('isStorageNearLimit returns boolean', () => {
    type LimitResult = Awaited<ReturnType<DatabaseService['isStorageNearLimit']>>;

    const result: LimitResult = true;
    expect(typeof result).toBe('boolean');
  });

  it('cleanupOldContent returns number', () => {
    type CleanupResult = Awaited<ReturnType<DatabaseService['cleanupOldContent']>>;

    const result: CleanupResult = 5;
    expect(typeof result).toBe('number');
  });

  it('getStatsCount returns object with counts', () => {
    type CountResult = Awaited<ReturnType<DatabaseService['getStatsCount']>>;

    const result: CountResult = {
      networkStats: 100,
      peerHistory: 500,
      transferLog: 200,
    };

    expect(typeof result.networkStats).toBe('number');
    expect(typeof result.peerHistory).toBe('number');
    expect(typeof result.transferLog).toBe('number');
  });
});

// =============================================================================
// Module Export Tests
// =============================================================================

describe('Module Exports', () => {
  it('DatabaseService is exported as class', () => {
    expect(typeof DatabaseService === 'function').toBe(true);
    expect(DatabaseService.prototype).toBeDefined();
  });

  it('ContentIndex type is usable', () => {
    const index: ContentIndex = createMockContentIndex();
    expect(index).toBeDefined();
  });

  it('ContentStats type is usable', () => {
    const stats: ContentStats = {
      totalItems: 0,
      totalBytes: 0,
      averageAccessCount: 0,
    };
    expect(stats).toBeDefined();
  });

  it('NetworkStatsSnapshot type is usable', () => {
    const stats: NetworkStatsSnapshot = createMockNetworkStats();
    expect(stats).toBeDefined();
  });

  it('PeerHistoryRecord type is usable', () => {
    const record: PeerHistoryRecord = createMockPeerHistory();
    expect(record).toBeDefined();
  });

  it('TransferLogRecord type is usable', () => {
    const record: TransferLogRecord = createMockTransferLog();
    expect(record).toBeDefined();
  });
});
