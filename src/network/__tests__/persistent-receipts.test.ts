/**
 * PersistentReceiptStorage Unit Tests
 *
 * Tests for the PersistentReceiptStorage class which handles:
 * - IndexedDB-backed receipt storage
 * - CRUD operations for transfer receipts
 * - Settlement status tracking
 * - Cleanup of old and settled receipts
 *
 * Note: These tests mock IndexedDB since no browser API is available.
 */

import {
  PersistentReceiptStorage,
  getPersistentReceiptStorage,
} from '../persistent-receipts';
import type { TransferReceipt, Hash, FeedId, Address, TxHash, Timestamp, Signature } from '../../catalog/types';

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

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

// =============================================================================
// Mock IndexedDB
// =============================================================================

class MockIDBRequest<T> {
  result: T | undefined;
  error: Error | null = null;
  onsuccess: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  simulateSuccess(result: T): void {
    this.result = result;
    this.onsuccess?.(new Event('success'));
  }

  simulateError(error: Error): void {
    this.error = error;
    this.onerror?.(new Event('error'));
  }
}

class MockIDBIndex {
  private store: MockIDBObjectStore;
  name: string;

  constructor(store: MockIDBObjectStore, name: string) {
    this.store = store;
    this.name = name;
  }

  getAll(key?: IDBValidKey): MockIDBRequest<TransferReceipt[]> {
    const request = new MockIDBRequest<TransferReceipt[]>();
    setTimeout(() => {
      const results = Array.from(this.store.data.values()).filter(r => {
        if (!key) return true;
        return (r as unknown as Record<string, unknown>)[this.name] === key;
      });
      request.simulateSuccess(results);
    }, 0);
    return request;
  }
}

class MockIDBObjectStore {
  data = new Map<string, TransferReceipt>();
  name = 'receipts';
  keyPath = 'id';
  private indexes = new Map<string, MockIDBIndex>();

  put(value: TransferReceipt): MockIDBRequest<IDBValidKey> {
    const request = new MockIDBRequest<IDBValidKey>();
    setTimeout(() => {
      this.data.set(value.id, value);
      request.simulateSuccess(value.id);
    }, 0);
    return request;
  }

  get(key: string): MockIDBRequest<TransferReceipt | undefined> {
    const request = new MockIDBRequest<TransferReceipt | undefined>();
    setTimeout(() => {
      request.simulateSuccess(this.data.get(key));
    }, 0);
    return request;
  }

  getAll(): MockIDBRequest<TransferReceipt[]> {
    const request = new MockIDBRequest<TransferReceipt[]>();
    setTimeout(() => {
      request.simulateSuccess(Array.from(this.data.values()));
    }, 0);
    return request;
  }

  delete(key: string): MockIDBRequest<undefined> {
    const request = new MockIDBRequest<undefined>();
    setTimeout(() => {
      this.data.delete(key);
      request.simulateSuccess(undefined);
    }, 0);
    return request;
  }

  clear(): MockIDBRequest<undefined> {
    const request = new MockIDBRequest<undefined>();
    setTimeout(() => {
      this.data.clear();
      request.simulateSuccess(undefined);
    }, 0);
    return request;
  }

  index(name: string): MockIDBIndex {
    if (!this.indexes.has(name)) {
      this.indexes.set(name, new MockIDBIndex(this, name));
    }
    return this.indexes.get(name)!;
  }

  createIndex(name: string): MockIDBIndex {
    const index = new MockIDBIndex(this, name);
    this.indexes.set(name, index);
    return index;
  }
}

class MockIDBTransaction {
  objectStore(_name: string): MockIDBObjectStore {
    return MockIndexedDB.store;
  }
}

class MockIDBDatabase {
  objectStoreNames = { contains: (_name: string) => true };

  transaction(_stores: string | string[], _mode?: IDBTransactionMode): MockIDBTransaction {
    return new MockIDBTransaction();
  }

  createObjectStore(_name: string, _options?: IDBObjectStoreParameters): MockIDBObjectStore {
    return MockIndexedDB.store;
  }
}

class MockIndexedDB {
  static store = new MockIDBObjectStore();
  static database = new MockIDBDatabase();

  static open(_name: string, _version?: number): MockIDBRequest<MockIDBDatabase> {
    const request = new MockIDBRequest<MockIDBDatabase>() as MockIDBRequest<MockIDBDatabase> & {
      onupgradeneeded: ((event: IDBVersionChangeEvent) => void) | null;
    };
    request.onupgradeneeded = null;

    setTimeout(() => {
      request.simulateSuccess(MockIndexedDB.database);
    }, 0);

    return request;
  }

  static reset(): void {
    MockIndexedDB.store = new MockIDBObjectStore();
  }
}

// Install mock
const originalIndexedDB = (globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB;
(globalThis as unknown as { indexedDB: unknown }).indexedDB = MockIndexedDB;

// =============================================================================
// Test Helpers
// =============================================================================

function createReceipt(overrides: Partial<TransferReceipt> = {}): TransferReceipt {
  return {
    id: `receipt-${Math.random().toString(36).slice(2, 10)}`,
    dataHash: `hash-${Math.random().toString(36).slice(2, 10)}` as Hash,
    feedId: `feed-${Math.random().toString(36).slice(2, 10)}` as FeedId,
    from: `0x${Math.random().toString(16).slice(2, 42)}` as Address,
    to: `0x${Math.random().toString(16).slice(2, 42)}` as Address,
    timestamp: Date.now() as Timestamp,
    sizeBytes: Math.floor(Math.random() * 10000),
    settled: false,
    signature: `sig-${Math.random().toString(36).slice(2, 10)}` as Signature,
    ...overrides,
  };
}

// =============================================================================
// Tests: PersistentReceiptStorage Class
// =============================================================================

await test('PersistentReceiptStorage: should create instance', () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  assertExists(storage, 'Should create storage');
});

await test('PersistentReceiptStorage: should store receipt', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const receipt = createReceipt();

  await storage.store(receipt);

  const stored = MockIndexedDB.store.data.get(receipt.id);
  assertExists(stored, 'Receipt should be stored');
  assertEqual(stored.id, receipt.id, 'ID should match');
});

await test('PersistentReceiptStorage: should get receipt by ID', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const receipt = createReceipt();

  await storage.store(receipt);
  const retrieved = await storage.get(receipt.id);

  assertExists(retrieved, 'Should retrieve receipt');
  assertEqual(retrieved.id, receipt.id, 'ID should match');
  assertEqual(retrieved.dataHash, receipt.dataHash, 'Hash should match');
});

await test('PersistentReceiptStorage: should return null for non-existent receipt', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  const retrieved = await storage.get('non-existent-id');

  assertEqual(retrieved, null, 'Should return null');
});

await test('PersistentReceiptStorage: should get receipts by hash', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const hash = 'shared-hash' as Hash;

  const receipt1 = createReceipt({ dataHash: hash });
  const receipt2 = createReceipt({ dataHash: hash });
  const receipt3 = createReceipt(); // Different hash

  await storage.store(receipt1);
  await storage.store(receipt2);
  await storage.store(receipt3);

  const retrieved = await storage.getByHash(hash);

  assertEqual(retrieved.length, 2, 'Should retrieve two receipts');
});

await test('PersistentReceiptStorage: should get all receipts', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  await storage.store(createReceipt());
  await storage.store(createReceipt());
  await storage.store(createReceipt());

  const all = await storage.getAll();

  assertEqual(all.length, 3, 'Should retrieve all receipts');
});

await test('PersistentReceiptStorage: should get unsettled receipts', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  await storage.store(createReceipt({ settled: false }));
  await storage.store(createReceipt({ settled: false }));
  await storage.store(createReceipt({ settled: true }));

  const unsettled = await storage.getUnsettled();

  assertEqual(unsettled.length, 2, 'Should retrieve two unsettled receipts');
});

await test('PersistentReceiptStorage: should mark receipt as settled', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const receipt = createReceipt({ settled: false });
  const txHash = '0xabc123' as TxHash;

  await storage.store(receipt);
  await storage.markSettled(receipt.id, txHash);

  const retrieved = await storage.get(receipt.id);
  assertExists(retrieved, 'Should retrieve receipt');
  assertEqual(retrieved.settled, true, 'Should be marked as settled');
  assertEqual(retrieved.settlementTx, txHash, 'Should have settlement tx hash');
});

await test('PersistentReceiptStorage: should throw when marking non-existent receipt', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  let threw = false;
  try {
    await storage.markSettled('non-existent', '0xabc' as TxHash);
  } catch (err) {
    threw = true;
    assert((err as Error).message.includes('not found'), 'Should mention not found');
  }

  assert(threw, 'Should throw for non-existent receipt');
});

await test('PersistentReceiptStorage: should get receipts by address', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const address = '0xtest' as Address;

  await storage.store(createReceipt({ from: address }));
  await storage.store(createReceipt({ to: address }));
  await storage.store(createReceipt()); // Different address

  const retrieved = await storage.getByAddress(address);

  assertEqual(retrieved.length, 2, 'Should retrieve receipts for address');
});

await test('PersistentReceiptStorage: should get receipts by feedId', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const feedId = 'test-feed' as FeedId;

  await storage.store(createReceipt({ feedId }));
  await storage.store(createReceipt({ feedId }));
  await storage.store(createReceipt()); // Different feed

  const retrieved = await storage.getByFeedId(feedId);

  assertEqual(retrieved.length, 2, 'Should retrieve receipts for feed');
});

await test('PersistentReceiptStorage: should delete receipt', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const receipt = createReceipt();

  await storage.store(receipt);
  let retrieved = await storage.get(receipt.id);
  assertExists(retrieved, 'Should exist before delete');

  await storage.delete(receipt.id);

  retrieved = await storage.get(receipt.id);
  assertEqual(retrieved, null, 'Should not exist after delete');
});

await test('PersistentReceiptStorage: should clear all receipts', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  await storage.store(createReceipt());
  await storage.store(createReceipt());
  await storage.store(createReceipt());

  let all = await storage.getAll();
  assertEqual(all.length, 3, 'Should have three receipts');

  await storage.clear();

  all = await storage.getAll();
  assertEqual(all.length, 0, 'Should have no receipts after clear');
});

await test('PersistentReceiptStorage: should clear settled receipts', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  await storage.store(createReceipt({ settled: true }));
  await storage.store(createReceipt({ settled: true }));
  await storage.store(createReceipt({ settled: false }));

  const deleted = await storage.clearSettled();

  assertEqual(deleted, 2, 'Should delete two settled receipts');

  const all = await storage.getAll();
  assertEqual(all.length, 1, 'Should have one remaining receipt');
  assertEqual(all[0].settled, false, 'Remaining should be unsettled');
});

await test('PersistentReceiptStorage: should delete receipts older than timestamp', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const now = Date.now();

  await storage.store(createReceipt({ timestamp: (now - 100000) as Timestamp })); // Old
  await storage.store(createReceipt({ timestamp: (now - 100000) as Timestamp })); // Old
  await storage.store(createReceipt({ timestamp: now as Timestamp })); // New

  const deleted = await storage.deleteOlderThan(now - 50000);

  assertEqual(deleted, 2, 'Should delete two old receipts');

  const all = await storage.getAll();
  assertEqual(all.length, 1, 'Should have one remaining receipt');
});

await test('PersistentReceiptStorage: should get receipts older than timestamp', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const now = Date.now();

  await storage.store(createReceipt({ timestamp: (now - 100000) as Timestamp }));
  await storage.store(createReceipt({ timestamp: (now - 100000) as Timestamp }));
  await storage.store(createReceipt({ timestamp: now as Timestamp }));

  const old = await storage.getOlderThan(now - 50000);

  assertEqual(old.length, 2, 'Should retrieve two old receipts');
});

await test('PersistentReceiptStorage: should get stats', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  await storage.store(createReceipt({ settled: false, sizeBytes: 100 }));
  await storage.store(createReceipt({ settled: true, sizeBytes: 200 }));
  await storage.store(createReceipt({ settled: false, sizeBytes: 300 }));

  const stats = await storage.getStats();

  assertEqual(stats.total, 3, 'Total should be 3');
  assertEqual(stats.settled, 1, 'Settled should be 1');
  assertEqual(stats.unsettled, 2, 'Unsettled should be 2');
  assertEqual(stats.totalSizeBytes, 600, 'Total size should be 600');
});

// =============================================================================
// Tests: Singleton
// =============================================================================

await test('getPersistentReceiptStorage: should return singleton', () => {
  const first = getPersistentReceiptStorage();
  const second = getPersistentReceiptStorage();

  assertExists(first, 'Should return instance');
  assertEqual(first, second, 'Should return same instance');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('PersistentReceiptStorage: should handle empty store', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  const all = await storage.getAll();
  assertEqual(all.length, 0, 'Should return empty array');

  const unsettled = await storage.getUnsettled();
  assertEqual(unsettled.length, 0, 'Should return empty unsettled');

  const stats = await storage.getStats();
  assertEqual(stats.total, 0, 'Total should be 0');
});

await test('PersistentReceiptStorage: should update existing receipt', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const receipt = createReceipt({ sizeBytes: 100 });

  await storage.store(receipt);
  receipt.sizeBytes = 200;
  await storage.store(receipt);

  const retrieved = await storage.get(receipt.id);
  assertExists(retrieved, 'Should retrieve receipt');
  assertEqual(retrieved.sizeBytes, 200, 'Should have updated size');

  const all = await storage.getAll();
  assertEqual(all.length, 1, 'Should still have one receipt');
});

await test('PersistentReceiptStorage: should handle large receipt', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  const largeReceipt = createReceipt({
    sizeBytes: 1000000000, // 1GB
    signature: 'x'.repeat(10000) as Signature, // Large signature
  });

  await storage.store(largeReceipt);
  const retrieved = await storage.get(largeReceipt.id);

  assertExists(retrieved, 'Should retrieve large receipt');
  assertEqual(retrieved.sizeBytes, 1000000000, 'Size should be preserved');
});

await test('PersistentReceiptStorage: clearSettled should return 0 for no settled', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();

  await storage.store(createReceipt({ settled: false }));
  await storage.store(createReceipt({ settled: false }));

  const deleted = await storage.clearSettled();

  assertEqual(deleted, 0, 'Should delete zero');
});

await test('PersistentReceiptStorage: deleteOlderThan should return 0 for no old', async () => {
  MockIndexedDB.reset();
  const storage = new PersistentReceiptStorage();
  const now = Date.now();

  await storage.store(createReceipt({ timestamp: now as Timestamp }));
  await storage.store(createReceipt({ timestamp: now as Timestamp }));

  const deleted = await storage.deleteOlderThan(now - 100000);

  assertEqual(deleted, 0, 'Should delete zero');
});

// =============================================================================
// Test Summary
// =============================================================================

console.log('\n========================================');
console.log('PersistentReceiptStorage Test Results');
console.log('========================================');

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const total = results.length;

console.log(`\nTotal: ${total} | Passed: ${passed} | Failed: ${failed}`);

if (failed > 0) {
  console.log('\nFailed tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  - ${result.name}: ${result.error}`);
  }
}

const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);
console.log(`\nTotal duration: ${totalDuration.toFixed(2)}ms`);

// Restore original IndexedDB
if (originalIndexedDB) {
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = originalIndexedDB;
}

export { results };
