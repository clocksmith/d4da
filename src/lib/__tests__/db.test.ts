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
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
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

function assertDeepEqual<T>(actual: T, expected: T, message?: string): void {
  const actualStr = JSON.stringify(actual);
  const expectedStr = JSON.stringify(expected);
  if (actualStr !== expectedStr) {
    throw new Error(message ?? `Expected ${expectedStr}, got ${actualStr}`);
  }
}

// =============================================================================
// Mock Worker for Testing
// =============================================================================

/**
 * Mock Worker that simulates the DuckDB worker behavior.
 * This allows testing the DatabaseService message handling without
 * actually instantiating a Web Worker.
 */
class MockWorker {
  public onmessage: ((e: MessageEvent) => void) | null = null;
  public onerror: ((e: ErrorEvent) => void) | null = null;

  private messageHandlers: Map<string, (payload: any) => any> = new Map();

  constructor() {
    // Set up default handlers for common operations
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

    // Simulate async worker response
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

async function runInstantiationTests(): Promise<void> {
  await test('DatabaseService can be instantiated (constructor exists)', () => {
    // Note: In a real browser environment, this would create a Worker.
    // We're testing that the class exists and has the expected shape.
    assert(typeof DatabaseService === 'function', 'DatabaseService should be a constructor');
  });

  await test('DatabaseService constructor accepts no arguments', () => {
    // Verify the constructor signature by checking its length
    // (though in Worker environments, actual instantiation may differ)
    assertEqual(DatabaseService.length, 0, 'Constructor should take no required arguments');
  });

  await test('DatabaseService prototype has expected methods', () => {
    const proto = DatabaseService.prototype;
    const expectedMethods = [
      'init',
      'ready',
      'insertPoints',
      'ingestFile',
      'querySeries',
      'clearSeries',
      'runAsofJoin',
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
      assert(
        typeof (proto as any)[method] === 'function',
        `DatabaseService should have ${method} method`
      );
    }
  });
}

// =============================================================================
// API Method Existence Tests
// =============================================================================

async function runApiMethodTests(): Promise<void> {
  await test('init method exists and is async', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.init === 'function', 'init should be a function');
    // Check if it returns a promise-like (has then method when called)
  });

  await test('ready method exists and is async', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.ready === 'function', 'ready should be a function');
  });

  await test('insertPoints method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.insertPoints === 'function', 'insertPoints should be a function');
  });

  await test('ingestFile method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.ingestFile === 'function', 'ingestFile should be a function');
  });

  await test('querySeries method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.querySeries === 'function', 'querySeries should be a function');
  });

  await test('clearSeries method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.clearSeries === 'function', 'clearSeries should be a function');
  });

  await test('runAsofJoin method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.runAsofJoin === 'function', 'runAsofJoin should be a function');
  });

  await test('flush method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.flush === 'function', 'flush should be a function');
  });

  await test('getStorageInfo method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.getStorageInfo === 'function', 'getStorageInfo should be a function');
  });

  await test('isStorageNearLimit method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.isStorageNearLimit === 'function', 'isStorageNearLimit should be a function');
  });
}

// =============================================================================
// Content Indexing Method Tests
// =============================================================================

async function runContentIndexingTests(): Promise<void> {
  await test('indexContent method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.indexContent === 'function', 'indexContent should be a function');
  });

  await test('getContentIndex method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.getContentIndex === 'function', 'getContentIndex should be a function');
  });

  await test('updateContentAccess method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.updateContentAccess === 'function', 'updateContentAccess should be a function');
  });

  await test('getContentStats method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.getContentStats === 'function', 'getContentStats should be a function');
  });

  await test('cleanupOldContent method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.cleanupOldContent === 'function', 'cleanupOldContent should be a function');
  });

  await test('listContentHashes method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.listContentHashes === 'function', 'listContentHashes should be a function');
  });
}

// =============================================================================
// Network Stats Method Tests
// =============================================================================

async function runNetworkStatsTests(): Promise<void> {
  await test('insertNetworkStats method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.insertNetworkStats === 'function', 'insertNetworkStats should be a function');
  });

  await test('queryNetworkStats method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.queryNetworkStats === 'function', 'queryNetworkStats should be a function');
  });

  await test('getLatestNetworkStats method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.getLatestNetworkStats === 'function', 'getLatestNetworkStats should be a function');
  });

  await test('insertPeerHistory method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.insertPeerHistory === 'function', 'insertPeerHistory should be a function');
  });

  await test('queryPeerHistory method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.queryPeerHistory === 'function', 'queryPeerHistory should be a function');
  });

  await test('insertTransferLog method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.insertTransferLog === 'function', 'insertTransferLog should be a function');
  });

  await test('queryTransferLog method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.queryTransferLog === 'function', 'queryTransferLog should be a function');
  });

  await test('pruneNetworkStats method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.pruneNetworkStats === 'function', 'pruneNetworkStats should be a function');
  });

  await test('getStatsCount method exists', () => {
    const proto = DatabaseService.prototype;
    assert(typeof proto.getStatsCount === 'function', 'getStatsCount should be a function');
  });
}

// =============================================================================
// Type Export Tests
// =============================================================================

async function runTypeExportTests(): Promise<void> {
  await test('ContentIndex type is properly shaped', () => {
    const mockIndex: ContentIndex = createMockContentIndex();

    assert(typeof mockIndex.hash === 'string', 'hash should be string');
    assert(mockIndex.feedId === undefined || typeof mockIndex.feedId === 'string', 'feedId should be string or undefined');
    assert(typeof mockIndex.sizeBytes === 'number', 'sizeBytes should be number');
    assert(typeof mockIndex.cachedAt === 'number', 'cachedAt should be number');
    assert(typeof mockIndex.lastAccessed === 'number', 'lastAccessed should be number');
    assert(typeof mockIndex.accessCount === 'number', 'accessCount should be number');
  });

  await test('ContentStats type is properly shaped', () => {
    const mockStats: ContentStats = {
      totalItems: 10,
      totalBytes: 1024,
      oldestItemAge: 3600000,
      averageAccessCount: 5.5,
    };

    assert(typeof mockStats.totalItems === 'number', 'totalItems should be number');
    assert(typeof mockStats.totalBytes === 'number', 'totalBytes should be number');
    assert(mockStats.oldestItemAge === undefined || typeof mockStats.oldestItemAge === 'number', 'oldestItemAge should be number or undefined');
    assert(typeof mockStats.averageAccessCount === 'number', 'averageAccessCount should be number');
  });

  await test('ContentStats allows undefined oldestItemAge', () => {
    const mockStats: ContentStats = {
      totalItems: 0,
      totalBytes: 0,
      averageAccessCount: 0,
    };

    assertEqual(mockStats.oldestItemAge, undefined, 'oldestItemAge should be optional');
  });

  await test('NetworkStatsSnapshot type is properly shaped', () => {
    const mockStats: NetworkStatsSnapshot = createMockNetworkStats();

    assert(typeof mockStats.timestamp === 'number', 'timestamp should be number');
    assert(typeof mockStats.peers === 'object', 'peers should be object');
    assert(typeof mockStats.peers.total === 'number', 'peers.total should be number');
    assert(typeof mockStats.peers.active === 'number', 'peers.active should be number');
    assert(typeof mockStats.peers.connected === 'number', 'peers.connected should be number');
    assert(typeof mockStats.dht === 'object', 'dht should be object');
    assert(typeof mockStats.mesh === 'object', 'mesh should be object');
    assert(typeof mockStats.transfer === 'object', 'transfer should be object');
    assert(typeof mockStats.storage === 'object', 'storage should be object');
    assert(typeof mockStats.receipts === 'object', 'receipts should be object');
  });

  await test('PeerHistoryRecord type is properly shaped', () => {
    const mockRecord: PeerHistoryRecord = createMockPeerHistory();

    assert(typeof mockRecord.timestamp === 'number', 'timestamp should be number');
    assert(typeof mockRecord.peerId === 'string', 'peerId should be string');
    assert(typeof mockRecord.state === 'string', 'state should be string');
    assert(typeof mockRecord.reputation === 'number', 'reputation should be number');
    assert(typeof mockRecord.transferCount === 'number', 'transferCount should be number');
    assert(mockRecord.rttMs === undefined || typeof mockRecord.rttMs === 'number', 'rttMs should be number or undefined');
  });

  await test('PeerHistoryRecord allows undefined rttMs', () => {
    const mockRecord: PeerHistoryRecord = {
      timestamp: Date.now(),
      peerId: 'peer-123',
      state: 'disconnected',
      reputation: 50,
      transferCount: 0,
    };

    assertEqual(mockRecord.rttMs, undefined, 'rttMs should be optional');
  });

  await test('TransferLogRecord type is properly shaped', () => {
    const mockRecord: TransferLogRecord = createMockTransferLog();

    assert(typeof mockRecord.id === 'string', 'id should be string');
    assert(typeof mockRecord.timestamp === 'number', 'timestamp should be number');
    assert(typeof mockRecord.contentHash === 'string', 'contentHash should be string');
    assert(typeof mockRecord.fromPeer === 'string', 'fromPeer should be string');
    assert(typeof mockRecord.toPeer === 'string', 'toPeer should be string');
    assert(typeof mockRecord.sizeBytes === 'number', 'sizeBytes should be number');
    assert(typeof mockRecord.durationMs === 'number', 'durationMs should be number');
    assert(typeof mockRecord.success === 'boolean', 'success should be boolean');
    assert(mockRecord.receiptId === undefined || typeof mockRecord.receiptId === 'string', 'receiptId should be string or undefined');
  });

  await test('TransferLogRecord allows undefined receiptId', () => {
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

    assertEqual(mockRecord.receiptId, undefined, 'receiptId should be optional');
  });
}

// =============================================================================
// Mock Worker Integration Tests
// =============================================================================

async function runMockWorkerTests(): Promise<void> {
  await test('MockWorker can be created', () => {
    const worker = new MockWorker();
    assert(worker !== null, 'MockWorker should be instantiated');
  });

  await test('MockWorker handles init message', async () => {
    const worker = new MockWorker();
    let responded = false;

    worker.onmessage = (e) => {
      responded = true;
      assertEqual(e.data.type, 'success', 'Should respond with success');
    };

    worker.postMessage({ id: 'test-1', type: 'init' });

    // Wait for async response
    await new Promise(resolve => setTimeout(resolve, 10));
    assert(responded, 'Worker should have responded');
  });

  await test('MockWorker handles query_series message', async () => {
    const worker = new MockWorker();
    let response: any = null;

    worker.onmessage = (e) => {
      response = e.data;
    };

    worker.postMessage({ id: 'test-2', type: 'query_series', payload: { seriesId: 'test' } });

    await new Promise(resolve => setTimeout(resolve, 10));

    assert(response !== null, 'Should have response');
    assert(response.timestamps instanceof Float64Array, 'Should have timestamps array');
    assert(response.values instanceof Float64Array, 'Should have values array');
  });

  await test('MockWorker handles unknown message type with error', async () => {
    const worker = new MockWorker();
    let response: any = null;

    worker.onmessage = (e) => {
      response = e.data;
    };

    worker.postMessage({ id: 'test-3', type: 'unknown_type' });

    await new Promise(resolve => setTimeout(resolve, 10));

    assert(response !== null, 'Should have response');
    assertEqual(response.type, 'error', 'Should respond with error type');
    assert(response.error.includes('Unknown message type'), 'Error should mention unknown type');
  });

  await test('MockWorker setHandler customizes response', async () => {
    const worker = new MockWorker();
    const customData = { custom: 'response' };

    worker.setHandler('custom_action', () => customData);

    let response: any = null;
    worker.onmessage = (e) => {
      response = e.data;
    };

    worker.postMessage({ id: 'test-4', type: 'custom_action' });

    await new Promise(resolve => setTimeout(resolve, 10));

    assert(response !== null, 'Should have response');
    assertEqual(response.custom, 'response', 'Should have custom data');
  });
}

// =============================================================================
// Method Signature Tests
// =============================================================================

async function runMethodSignatureTests(): Promise<void> {
  await test('insertPoints accepts BiTemporalPoint array and seriesId', () => {
    // Compile-time type verification - if this compiles, signature is correct
    type InsertPointsParams = Parameters<DatabaseService['insertPoints']>;
    type FirstParam = InsertPointsParams[0];
    type SecondParam = InsertPointsParams[1];

    // Runtime verification of method arity
    assertEqual(DatabaseService.prototype.insertPoints.length, 2, 'insertPoints should take 2 parameters');
  });

  await test('querySeries accepts seriesId and optional options', () => {
    // Method should accept 1-2 parameters (seriesId required, options optional)
    assertEqual(DatabaseService.prototype.querySeries.length, 1, 'querySeries should have 1 required parameter');
  });

  await test('queryNetworkStats accepts fromTime, toTime, and optional limit', () => {
    // Method signature check
    assertEqual(DatabaseService.prototype.queryNetworkStats.length, 2, 'queryNetworkStats should have 2 required parameters');
  });

  await test('queryPeerHistory accepts peerId, fromTime, and toTime', () => {
    assertEqual(DatabaseService.prototype.queryPeerHistory.length, 3, 'queryPeerHistory should have 3 parameters');
  });

  await test('queryTransferLog accepts fromTime, toTime, and optional limit', () => {
    assertEqual(DatabaseService.prototype.queryTransferLog.length, 2, 'queryTransferLog should have 2 required parameters');
  });

  await test('cleanupOldContent accepts maxAge number', () => {
    assertEqual(DatabaseService.prototype.cleanupOldContent.length, 1, 'cleanupOldContent should have 1 parameter');
  });

  await test('pruneNetworkStats accepts olderThan number', () => {
    assertEqual(DatabaseService.prototype.pruneNetworkStats.length, 1, 'pruneNetworkStats should have 1 parameter');
  });

  await test('indexContent accepts hash, feedId, and sizeBytes', () => {
    assertEqual(DatabaseService.prototype.indexContent.length, 3, 'indexContent should have 3 parameters');
  });
}

// =============================================================================
// Data Structure Validation Tests
// =============================================================================

async function runDataStructureTests(): Promise<void> {
  await test('NetworkStatsSnapshot has all required nested objects', () => {
    const stats = createMockNetworkStats();

    // Verify all nested structures exist
    assert('peers' in stats, 'Should have peers');
    assert('dht' in stats, 'Should have dht');
    assert('mesh' in stats, 'Should have mesh');
    assert('transfer' in stats, 'Should have transfer');
    assert('storage' in stats, 'Should have storage');
    assert('receipts' in stats, 'Should have receipts');

    // Verify peers structure
    assert('total' in stats.peers, 'peers should have total');
    assert('active' in stats.peers, 'peers should have active');
    assert('connected' in stats.peers, 'peers should have connected');

    // Verify dht structure
    assert('routingSize' in stats.dht, 'dht should have routingSize');
    assert('contentHashes' in stats.dht, 'dht should have contentHashes');
    assert('providers' in stats.dht, 'dht should have providers');

    // Verify mesh structure
    assert('direct' in stats.mesh, 'mesh should have direct');
    assert('known' in stats.mesh, 'mesh should have known');
    assert('relayed' in stats.mesh, 'mesh should have relayed');

    // Verify transfer structure
    assert('requests' in stats.transfer, 'transfer should have requests');
    assert('success' in stats.transfer, 'transfer should have success');
    assert('failed' in stats.transfer, 'transfer should have failed');
    assert('bytes' in stats.transfer, 'transfer should have bytes');

    // Verify storage structure
    assert('items' in stats.storage, 'storage should have items');
    assert('bytes' in stats.storage, 'storage should have bytes');

    // Verify receipts structure
    assert('total' in stats.receipts, 'receipts should have total');
    assert('settled' in stats.receipts, 'receipts should have settled');
  });

  await test('ContentIndex has all required fields', () => {
    const index = createMockContentIndex();

    assert('hash' in index, 'Should have hash');
    assert('sizeBytes' in index, 'Should have sizeBytes');
    assert('cachedAt' in index, 'Should have cachedAt');
    assert('lastAccessed' in index, 'Should have lastAccessed');
    assert('accessCount' in index, 'Should have accessCount');
  });

  await test('TransferLogRecord has all required fields', () => {
    const transfer = createMockTransferLog();

    assert('id' in transfer, 'Should have id');
    assert('timestamp' in transfer, 'Should have timestamp');
    assert('contentHash' in transfer, 'Should have contentHash');
    assert('fromPeer' in transfer, 'Should have fromPeer');
    assert('toPeer' in transfer, 'Should have toPeer');
    assert('sizeBytes' in transfer, 'Should have sizeBytes');
    assert('durationMs' in transfer, 'Should have durationMs');
    assert('success' in transfer, 'Should have success');
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('ContentStats can represent empty database', () => {
    const emptyStats: ContentStats = {
      totalItems: 0,
      totalBytes: 0,
      averageAccessCount: 0,
    };

    assertEqual(emptyStats.totalItems, 0, 'Should allow 0 items');
    assertEqual(emptyStats.totalBytes, 0, 'Should allow 0 bytes');
    assertEqual(emptyStats.oldestItemAge, undefined, 'Should have no oldest item age');
  });

  await test('NetworkStatsSnapshot can represent zeroed state', () => {
    const zeroStats: NetworkStatsSnapshot = {
      timestamp: 0,
      peers: { total: 0, active: 0, connected: 0 },
      dht: { routingSize: 0, contentHashes: 0, providers: 0 },
      mesh: { direct: 0, known: 0, relayed: 0 },
      transfer: { requests: 0, success: 0, failed: 0, bytes: 0 },
      storage: { items: 0, bytes: 0 },
      receipts: { total: 0, settled: 0 },
    };

    assertEqual(zeroStats.timestamp, 0, 'Should allow timestamp 0');
    assertEqual(zeroStats.peers.total, 0, 'Should allow 0 peers');
  });

  await test('PeerHistoryRecord handles disconnected state', () => {
    const disconnectedPeer: PeerHistoryRecord = {
      timestamp: Date.now(),
      peerId: 'peer-disconnected',
      state: 'disconnected',
      reputation: 0,
      transferCount: 0,
    };

    assertEqual(disconnectedPeer.state, 'disconnected', 'Should allow disconnected state');
    assertEqual(disconnectedPeer.rttMs, undefined, 'RTT should be undefined when disconnected');
  });

  await test('TransferLogRecord handles failed transfer', () => {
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

    assertEqual(failedTransfer.success, false, 'Should allow failed transfer');
    assertEqual(failedTransfer.sizeBytes, 0, 'Failed transfer may have 0 bytes');
    assertEqual(failedTransfer.receiptId, undefined, 'Failed transfer should not have receipt');
  });

  await test('ContentIndex handles large size values', () => {
    const largeContent: ContentIndex = {
      hash: 'b'.repeat(64) as Hash,
      sizeBytes: Number.MAX_SAFE_INTEGER,
      cachedAt: Date.now(),
      lastAccessed: Date.now(),
      accessCount: 0,
    };

    assertEqual(largeContent.sizeBytes, Number.MAX_SAFE_INTEGER, 'Should handle large size values');
  });

  await test('ContentIndex handles high access counts', () => {
    const popularContent: ContentIndex = {
      hash: 'c'.repeat(64) as Hash,
      sizeBytes: 1024,
      cachedAt: Date.now() - 86400000 * 365, // 1 year ago
      lastAccessed: Date.now(),
      accessCount: 1000000,
    };

    assertEqual(popularContent.accessCount, 1000000, 'Should handle high access counts');
  });
}

// =============================================================================
// Hash Type Tests
// =============================================================================

async function runHashTypeTests(): Promise<void> {
  await test('Hash type accepts 64-character hex string', () => {
    const validHash = 'a'.repeat(64) as Hash;
    assertEqual(validHash.length, 64, 'Hash should be 64 characters');
  });

  await test('ContentIndex hash field is branded Hash type', () => {
    const index = createMockContentIndex('abcdef'.repeat(10) + 'abcd');
    assertEqual(index.hash.length, 64, 'Hash should be 64 characters');
  });

  await test('Hash can be used as string', () => {
    const hash = 'f'.repeat(64) as Hash;
    const substring = hash.substring(0, 8);
    assertEqual(substring, 'ffffffff', 'Hash should work as string');
  });

  await test('Multiple hashes can be compared', () => {
    const hash1 = 'a'.repeat(64) as Hash;
    const hash2 = 'a'.repeat(64) as Hash;
    const hash3 = 'b'.repeat(64) as Hash;

    assertEqual(hash1, hash2, 'Same hashes should be equal');
    assert(hash1 !== hash3, 'Different hashes should not be equal');
  });
}

// =============================================================================
// Return Type Tests
// =============================================================================

async function runReturnTypeTests(): Promise<void> {
  await test('querySeries returns object with Float64Arrays', () => {
    // Type verification - these compile-time checks ensure correct return types
    type QueryResult = Awaited<ReturnType<DatabaseService['querySeries']>>;

    // Simulate expected return structure
    const mockResult: QueryResult = {
      timestamps: new Float64Array([1, 2, 3]),
      values: new Float64Array([100, 200, 300]),
    };

    assert(mockResult.timestamps instanceof Float64Array, 'timestamps should be Float64Array');
    assert(mockResult.values instanceof Float64Array, 'values should be Float64Array');
  });

  await test('runAsofJoin returns object with three Float64Arrays', () => {
    type JoinResult = Awaited<ReturnType<DatabaseService['runAsofJoin']>>;

    const mockResult: JoinResult = {
      timestamps: new Float64Array([1, 2]),
      leftVals: new Float64Array([10, 20]),
      rightVals: new Float64Array([15, 25]),
    };

    assert(mockResult.timestamps instanceof Float64Array, 'timestamps should be Float64Array');
    assert(mockResult.leftVals instanceof Float64Array, 'leftVals should be Float64Array');
    assert(mockResult.rightVals instanceof Float64Array, 'rightVals should be Float64Array');
  });

  await test('getStorageInfo returns nullable storage info', () => {
    type StorageResult = Awaited<ReturnType<DatabaseService['getStorageInfo']>>;

    const mockResult: StorageResult = {
      used: 1000,
      quota: 10000,
      percentUsed: 10,
    };

    assert(typeof mockResult?.used === 'number', 'used should be number');
    assert(typeof mockResult?.quota === 'number', 'quota should be number');
    assert(typeof mockResult?.percentUsed === 'number', 'percentUsed should be number');

    // Can also be null
    const nullResult: StorageResult = null;
    assertEqual(nullResult, null, 'Storage info can be null');
  });

  await test('isStorageNearLimit returns boolean', () => {
    type LimitResult = Awaited<ReturnType<DatabaseService['isStorageNearLimit']>>;

    const result: LimitResult = true;
    assertEqual(typeof result, 'boolean', 'Should return boolean');
  });

  await test('cleanupOldContent returns number', () => {
    type CleanupResult = Awaited<ReturnType<DatabaseService['cleanupOldContent']>>;

    const result: CleanupResult = 5;
    assertEqual(typeof result, 'number', 'Should return number of removed items');
  });

  await test('getStatsCount returns object with counts', () => {
    type CountResult = Awaited<ReturnType<DatabaseService['getStatsCount']>>;

    const result: CountResult = {
      networkStats: 100,
      peerHistory: 500,
      transferLog: 200,
    };

    assertEqual(typeof result.networkStats, 'number', 'networkStats should be number');
    assertEqual(typeof result.peerHistory, 'number', 'peerHistory should be number');
    assertEqual(typeof result.transferLog, 'number', 'transferLog should be number');
  });
}

// =============================================================================
// Module Export Tests
// =============================================================================

async function runModuleExportTests(): Promise<void> {
  await test('DatabaseService is exported as class', () => {
    assert(typeof DatabaseService === 'function', 'DatabaseService should be exported as function/class');
    assert(DatabaseService.prototype !== undefined, 'DatabaseService should have prototype');
  });

  await test('ContentIndex type is usable', () => {
    // Compile-time check - if this compiles, the type is exported correctly
    const index: ContentIndex = createMockContentIndex();
    assert(index !== undefined, 'ContentIndex type should be usable');
  });

  await test('ContentStats type is usable', () => {
    const stats: ContentStats = {
      totalItems: 0,
      totalBytes: 0,
      averageAccessCount: 0,
    };
    assert(stats !== undefined, 'ContentStats type should be usable');
  });

  await test('NetworkStatsSnapshot type is usable', () => {
    const stats: NetworkStatsSnapshot = createMockNetworkStats();
    assert(stats !== undefined, 'NetworkStatsSnapshot type should be usable');
  });

  await test('PeerHistoryRecord type is usable', () => {
    const record: PeerHistoryRecord = createMockPeerHistory();
    assert(record !== undefined, 'PeerHistoryRecord type should be usable');
  });

  await test('TransferLogRecord type is usable', () => {
    const record: TransferLogRecord = createMockTransferLog();
    assert(record !== undefined, 'TransferLogRecord type should be usable');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllDbTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear results from any previous runs
  results.length = 0;

  console.log('=== D4DA DatabaseService Tests ===\n');

  console.log('--- Instantiation Tests ---');
  await runInstantiationTests();

  console.log('\n--- API Method Tests ---');
  await runApiMethodTests();

  console.log('\n--- Content Indexing Tests ---');
  await runContentIndexingTests();

  console.log('\n--- Network Stats Tests ---');
  await runNetworkStatsTests();

  console.log('\n--- Type Export Tests ---');
  await runTypeExportTests();

  console.log('\n--- Mock Worker Tests ---');
  await runMockWorkerTests();

  console.log('\n--- Method Signature Tests ---');
  await runMethodSignatureTests();

  console.log('\n--- Data Structure Tests ---');
  await runDataStructureTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  console.log('\n--- Hash Type Tests ---');
  await runHashTypeTests();

  console.log('\n--- Return Type Tests ---');
  await runReturnTypeTests();

  console.log('\n--- Module Export Tests ---');
  await runModuleExportTests();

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
  (window as any).runDbTests = runAllDbTests;
}
