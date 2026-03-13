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

import { describe, it, expect } from 'vitest';
import {
  PersistentReceiptStorage,
  getPersistentReceiptStorage,
} from '../persistent-receipts';
import type { TransferReceipt, Hash, FeedId, Address, TxHash, Timestamp, Signature } from '../../catalog/types';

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

describe('PersistentReceiptStorage', () => {
  it('should create instance', () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    expect(storage).toBeDefined();
  });

  it('should store receipt', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const receipt = createReceipt();

    await storage.store(receipt);

    const stored = MockIndexedDB.store.data.get(receipt.id);
    expect(stored).toBeDefined();
    expect(stored!.id).toBe(receipt.id);
  });

  it('should get receipt by ID', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const receipt = createReceipt();

    await storage.store(receipt);
    const retrieved = await storage.get(receipt.id);

    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe(receipt.id);
    expect(retrieved!.dataHash).toBe(receipt.dataHash);
  });

  it('should return null for non-existent receipt', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    const retrieved = await storage.get('non-existent-id');

    expect(retrieved).toBeNull();
  });

  it('should get receipts by hash', async () => {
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

    expect(retrieved.length).toBe(2);
  });

  it('should get all receipts', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    await storage.store(createReceipt());
    await storage.store(createReceipt());
    await storage.store(createReceipt());

    const all = await storage.getAll();

    expect(all.length).toBe(3);
  });

  it('should get unsettled receipts', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    await storage.store(createReceipt({ settled: false }));
    await storage.store(createReceipt({ settled: false }));
    await storage.store(createReceipt({ settled: true }));

    const unsettled = await storage.getUnsettled();

    expect(unsettled.length).toBe(2);
  });

  it('should mark receipt as settled', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const receipt = createReceipt({ settled: false });
    const txHash = '0xabc123' as TxHash;

    await storage.store(receipt);
    await storage.markSettled(receipt.id, txHash);

    const retrieved = await storage.get(receipt.id);
    expect(retrieved).toBeDefined();
    expect(retrieved!.settled).toBe(true);
    expect(retrieved!.settlementTx).toBe(txHash);
  });

  it('should throw when marking non-existent receipt', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    let threw = false;
    try {
      await storage.markSettled('non-existent', '0xabc' as TxHash);
    } catch (err) {
      threw = true;
      expect((err as Error).message).toContain('not found');
    }

    expect(threw).toBe(true);
  });

  it('should get receipts by address', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const address = '0xtest' as Address;

    await storage.store(createReceipt({ from: address }));
    await storage.store(createReceipt({ to: address }));
    await storage.store(createReceipt()); // Different address

    const retrieved = await storage.getByAddress(address);

    expect(retrieved.length).toBe(2);
  });

  it('should get receipts by feedId', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const feedId = 'test-feed' as FeedId;

    await storage.store(createReceipt({ feedId }));
    await storage.store(createReceipt({ feedId }));
    await storage.store(createReceipt()); // Different feed

    const retrieved = await storage.getByFeedId(feedId);

    expect(retrieved.length).toBe(2);
  });

  it('should delete receipt', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const receipt = createReceipt();

    await storage.store(receipt);
    let retrieved = await storage.get(receipt.id);
    expect(retrieved).toBeDefined();

    await storage.delete(receipt.id);

    retrieved = await storage.get(receipt.id);
    expect(retrieved).toBeNull();
  });

  it('should clear all receipts', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    await storage.store(createReceipt());
    await storage.store(createReceipt());
    await storage.store(createReceipt());

    let all = await storage.getAll();
    expect(all.length).toBe(3);

    await storage.clear();

    all = await storage.getAll();
    expect(all.length).toBe(0);
  });

  it('should clear settled receipts', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    await storage.store(createReceipt({ settled: true }));
    await storage.store(createReceipt({ settled: true }));
    await storage.store(createReceipt({ settled: false }));

    const deleted = await storage.clearSettled();

    expect(deleted).toBe(2);

    const all = await storage.getAll();
    expect(all.length).toBe(1);
    expect(all[0].settled).toBe(false);
  });

  it('should delete receipts older than timestamp', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const now = Date.now();

    await storage.store(createReceipt({ timestamp: (now - 100000) as Timestamp })); // Old
    await storage.store(createReceipt({ timestamp: (now - 100000) as Timestamp })); // Old
    await storage.store(createReceipt({ timestamp: now as Timestamp })); // New

    const deleted = await storage.deleteOlderThan(now - 50000);

    expect(deleted).toBe(2);

    const all = await storage.getAll();
    expect(all.length).toBe(1);
  });

  it('should get receipts older than timestamp', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const now = Date.now();

    await storage.store(createReceipt({ timestamp: (now - 100000) as Timestamp }));
    await storage.store(createReceipt({ timestamp: (now - 100000) as Timestamp }));
    await storage.store(createReceipt({ timestamp: now as Timestamp }));

    const old = await storage.getOlderThan(now - 50000);

    expect(old.length).toBe(2);
  });

  it('should get stats', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    await storage.store(createReceipt({ settled: false, sizeBytes: 100 }));
    await storage.store(createReceipt({ settled: true, sizeBytes: 200 }));
    await storage.store(createReceipt({ settled: false, sizeBytes: 300 }));

    const stats = await storage.getStats();

    expect(stats.total).toBe(3);
    expect(stats.settled).toBe(1);
    expect(stats.unsettled).toBe(2);
    expect(stats.totalSizeBytes).toBe(600);
  });
});

// =============================================================================
// Tests: Singleton
// =============================================================================

describe('getPersistentReceiptStorage', () => {
  it('should return singleton', () => {
    const first = getPersistentReceiptStorage();
    const second = getPersistentReceiptStorage();

    expect(first).toBeDefined();
    expect(first).toBe(second);
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('PersistentReceiptStorage Edge Cases', () => {
  it('should handle empty store', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    const all = await storage.getAll();
    expect(all.length).toBe(0);

    const unsettled = await storage.getUnsettled();
    expect(unsettled.length).toBe(0);

    const stats = await storage.getStats();
    expect(stats.total).toBe(0);
  });

  it('should update existing receipt', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const receipt = createReceipt({ sizeBytes: 100 });

    await storage.store(receipt);
    receipt.sizeBytes = 200;
    await storage.store(receipt);

    const retrieved = await storage.get(receipt.id);
    expect(retrieved).toBeDefined();
    expect(retrieved!.sizeBytes).toBe(200);

    const all = await storage.getAll();
    expect(all.length).toBe(1);
  });

  it('should handle large receipt', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    const largeReceipt = createReceipt({
      sizeBytes: 1000000000, // 1GB
      signature: 'x'.repeat(10000) as Signature, // Large signature
    });

    await storage.store(largeReceipt);
    const retrieved = await storage.get(largeReceipt.id);

    expect(retrieved).toBeDefined();
    expect(retrieved!.sizeBytes).toBe(1000000000);
  });

  it('clearSettled should return 0 for no settled', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();

    await storage.store(createReceipt({ settled: false }));
    await storage.store(createReceipt({ settled: false }));

    const deleted = await storage.clearSettled();

    expect(deleted).toBe(0);
  });

  it('deleteOlderThan should return 0 for no old', async () => {
    MockIndexedDB.reset();
    const storage = new PersistentReceiptStorage();
    const now = Date.now();

    await storage.store(createReceipt({ timestamp: now as Timestamp }));
    await storage.store(createReceipt({ timestamp: now as Timestamp }));

    const deleted = await storage.deleteOlderThan(now - 100000);

    expect(deleted).toBe(0);
  });
});

// Restore original IndexedDB
if (originalIndexedDB) {
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = originalIndexedDB;
}
