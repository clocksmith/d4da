/**
 * Catalog Integration Tests
 *
 * These tests verify the catalog layer works correctly.
 * Run in browser context (IndexedDB required).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Stub indexedDB for Node test environment (CatalogStorage uses indexedDB.open)
beforeAll(() => {
  // Minimal in-memory IndexedDB stub sufficient for CatalogStorage
  const stores: Record<string, Map<string, unknown>> = {};
  const indexes: Record<string, Record<string, string>> = {}; // storeName -> indexName -> keyPath

  function getOrCreateStore(name: string): Map<string, unknown> {
    if (!stores[name]) stores[name] = new Map();
    return stores[name];
  }

  function makeRequest<T>(result: T, error?: Error): IDBRequest<T> {
    const req = { result, error: error ?? null } as unknown as IDBRequest<T>;
    Promise.resolve().then(() => {
      if (error) {
        (req as any).onerror?.();
      } else {
        (req as any).onsuccess?.();
      }
    });
    return req;
  }

  function makeTransaction(storeNames: string[], _mode: string): IDBTransaction {
    const tx: any = {
      objectStore(name: string) {
        return makeObjectStore(name);
      },
      commit() {},
      oncomplete: null,
      onerror: null,
    };
    Promise.resolve().then(() => tx.oncomplete?.());
    return tx as IDBTransaction;
  }

  function makeObjectStore(name: string): IDBObjectStore {
    const store = getOrCreateStore(name);
    const storeIndexes = indexes[name] ?? {};

    const obj: any = {
      keyPath: 'id',
      put(value: any) {
        const key = value[(obj.keyPath as string) ?? 'id'] ?? value;
        store.set(String(key), value);
        return makeRequest(key);
      },
      get(key: unknown) {
        return makeRequest(store.get(String(key)) ?? null);
      },
      delete(key: unknown) {
        store.delete(String(key));
        return makeRequest(undefined);
      },
      getAll() {
        return makeRequest([...store.values()]);
      },
      getAllKeys() {
        return makeRequest([...store.keys()]);
      },
      count() {
        return makeRequest(store.size);
      },
      clear() {
        store.clear();
        return makeRequest(undefined);
      },
      createIndex(indexName: string, keyPath: string, _options?: unknown) {
        if (!indexes[name]) indexes[name] = {};
        indexes[name][indexName] = keyPath;
        return makeIndex(name, indexName, keyPath, store);
      },
      index(indexName: string) {
        const keyPath = storeIndexes[indexName] ?? indexName;
        return makeIndex(name, indexName, keyPath, store);
      },
      openCursor() {
        const values = [...store.values()];
        let i = 0;
        const advance = () => {
          if (i >= values.length) {
            return makeRequest(null);
          }
          const entry = values[i++];
          const cursor: any = {
            value: entry,
            continue() {
              Promise.resolve().then(() => (req as any).onsuccess?.({ target: { result: i < values.length ? { value: values[i++], continue: cursor.continue } : null } }));
            },
          };
          return cursor;
        };
        const firstCursor = i < values.length ? { value: values[i++], continue: advance } : null;
        const req = makeRequest(firstCursor);
        return req;
      },
      transaction: makeTransaction([], 'readwrite'),
    };
    return obj as IDBObjectStore;
  }

  function makeIndex(storeName: string, _indexName: string, keyPath: string, store: Map<string, unknown>): IDBIndex {
    return {
      getAll(query?: unknown) {
        const allValues = [...store.values()] as any[];
        if (query === undefined) {
          return makeRequest(allValues);
        }
        const filtered = allValues.filter((v: any) => {
          const parts = (keyPath as string).split('.');
          let val: any = v;
          for (const p of parts) val = val?.[p];
          return val === query;
        });
        return makeRequest(filtered);
      },
      get(key: unknown) {
        const allValues = [...store.values()] as any[];
        const parts = (keyPath as string).split('.');
        const found = allValues.find((v: any) => {
          let val: any = v;
          for (const p of parts) val = val?.[p];
          return val === key;
        }) ?? null;
        return makeRequest(found);
      },
      count(query?: unknown) {
        if (query === undefined) return makeRequest(store.size);
        const allValues = [...store.values()] as any[];
        const parts = (keyPath as string).split('.');
        const cnt = allValues.filter((v: any) => {
          let val: any = v;
          for (const p of parts) val = val?.[p];
          return val === query;
        }).length;
        return makeRequest(cnt);
      },
      openCursor() {
        return makeRequest(null);
      },
    } as unknown as IDBIndex;
  }

  const mockDB: any = {
    transaction(storeNames: string[], mode: string): IDBTransaction {
      const tx: any = {
        objectStore(name: string) {
          return makeObjectStore(name);
        },
        commit() {},
        oncomplete: null,
        onerror: null,
        onabort: null,
      };
      Promise.resolve().then(() => tx.oncomplete?.());
      return tx as IDBTransaction;
    },
    createObjectStore(name: string, options?: { keyPath?: string }): IDBObjectStore {
      getOrCreateStore(name);
      const obj = makeObjectStore(name);
      if (options?.keyPath) (obj as any).keyPath = options.keyPath;
      return obj;
    },
    objectStoreNames: { contains: (_name: string) => false },
    close() {},
  };

  const mockIndexedDB: any = {
    open(_name: string, _version?: number): IDBOpenDBRequest {
      const req: any = {
        result: mockDB,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      Promise.resolve().then(() => {
        req.onupgradeneeded?.({ oldVersion: 0, target: { result: mockDB } });
        Promise.resolve().then(() => req.onsuccess?.({ target: { result: mockDB } }));
      });
      return req as IDBOpenDBRequest;
    },
    deleteDatabase(_name: string): IDBOpenDBRequest {
      return makeRequest(undefined) as unknown as IDBOpenDBRequest;
    },
  };

  vi.stubGlobal('indexedDB', mockIndexedDB);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

import {
  catalog,
  DataCatalog,
  CatalogError,
  catalogStorage,
  CatalogStorage,
} from '../index';

import {
  FeedMetadata,
  FeedId,
  CID,
  Address,
  Hash,
  cid,
  address,
  hash,
  feedId,
  generateFeedId,
  timestamp,
  validateFeedMetadata,
  createFeedMetadata,
} from '../types';

import {
  sha256,
  hashJson,
  hashMultiple,
  verifySource,
  attestation,
  createPortableTruthMetadata,
  encodePortableTruthMetadata,
  decodePortableTruthMetadata,
  verifyPortableTruth,
} from '../attestation';

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestAddress(): Address {
  const hex = Array.from({ length: 40 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return address(`0x${hex}`);
}

function createTestCid(): CID {
  // Create a valid-looking CIDv1 (base32)
  const chars = 'abcdefghijklmnopqrstuvwxyz234567';
  const suffix = Array.from({ length: 59 }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join('');
  return cid(`b${suffix}`);
}

function createTestHash(): Hash {
  const hex = Array.from({ length: 64 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return hash(hex);
}

// =============================================================================
// Type Tests
// =============================================================================

describe('Type Tests', () => {
  it('feedId() validates UUID format', () => {
    // Valid UUID
    const valid = feedId('550e8400-e29b-41d4-a716-446655440000');
    expect(valid).toBe('550e8400-e29b-41d4-a716-446655440000');

    // Invalid UUID should throw
    let threw = false;
    try {
      feedId('not-a-uuid');
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  });

  it('address() validates Ethereum format', () => {
    const valid = address('0x1234567890abcdef1234567890abcdef12345678');
    expect(valid.startsWith('0x')).toBe(true);

    let threw = false;
    try {
      address('invalid');
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  });

  it('generateFeedId() creates valid UUIDs', () => {
    const id1 = generateFeedId();
    const id2 = generateFeedId();

    expect(id1 !== id2).toBe(true);
    expect(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id1)).toBe(true);
  });

  it('validateFeedMetadata() catches errors', () => {
    // Empty feed should have errors
    const result1 = validateFeedMetadata({});
    expect(result1.valid).toBe(false);
    expect(result1.errors.length > 0).toBe(true);

    // Name too long
    const result2 = validateFeedMetadata({
      id: generateFeedId(),
      name: 'x'.repeat(101),
    });
    expect(result2.valid).toBe(false);
    expect(result2.errors.some((e) => e.field === 'name')).toBe(true);
  });

  it('createFeedMetadata() creates valid structure', () => {
    const feed = createFeedMetadata({
      cid: createTestCid(),
      contributorAddress: createTestAddress(),
      name: 'Test Feed',
      description: 'A test feed for testing',
      category: 'crypto',
      coverage: {
        start: Date.now() - 86400000,
        end: Date.now(),
        frequency: 'daily',
      },
      source: {
        url: 'https://example.com/data',
        provider: 'Test Provider',
      },
    });

    expect(feed.id !== undefined).toBe(true);
    expect(feed.schemaVersion === 1).toBe(true);
    expect(feed.verification.level).toBe('unverified');
    expect(feed.pricing.type).toBe('free');
  });
});

// =============================================================================
// Hashing Tests
// =============================================================================

describe('Hashing Tests', () => {
  it('sha256() hashes strings correctly', async () => {
    const h = await sha256('hello world');
    // Known SHA-256 of "hello world"
    expect(h).toBe(
      'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'
    );
  });

  it('sha256() handles Uint8Array', async () => {
    const data = new Uint8Array([104, 101, 108, 108, 111]); // "hello"
    const h = await sha256(data);
    expect(h).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    );
  });

  it('hashJson() is deterministic', async () => {
    const obj1 = { b: 2, a: 1 };
    const obj2 = { a: 1, b: 2 };

    const h1 = await hashJson(obj1);
    const h2 = await hashJson(obj2);

    expect(h1).toBe(h2);
  });

  it('hashMultiple() concatenates and hashes', async () => {
    const h1 = await hashMultiple('hello', ' ', 'world');
    const h2 = await sha256('hello world');

    expect(h1).toBe(h2);
  });
});

// =============================================================================
// Storage Tests
// =============================================================================

describe('Storage Tests', () => {
  // Use fresh storage instance for isolation
  const storage = new CatalogStorage();

  it('storage.init() initializes IndexedDB', async () => {
    await storage.init();
    // Should not throw
  });

  it('storage.putFeed() and getFeed() work', async () => {
    const feed = createFeedMetadata({
      cid: createTestCid(),
      contributorAddress: createTestAddress(),
      name: 'Storage Test Feed',
      description: 'Testing storage',
      category: 'macro',
      coverage: {
        start: Date.now() - 86400000,
        end: Date.now(),
        frequency: 'daily',
      },
      source: { provider: 'Test' },
    });

    await storage.putFeed(feed);

    const retrieved = await storage.getFeed(feed.id);
    expect(retrieved).toBeDefined();
    expect(retrieved!.name).toBe('Storage Test Feed');
  });

  it('storage.updateFeed() updates fields', async () => {
    const feeds = await storage.getAllFeeds({ limit: 1 });
    expect(feeds[0]).toBeDefined();

    const updated = await storage.updateFeed(feeds[0].id, {
      name: 'Updated Name',
    });

    expect(updated).toBeDefined();
    expect(updated!.name).toBe('Updated Name');
  });

  it('storage.deleteFeed() removes feed', async () => {
    const feed = createFeedMetadata({
      cid: createTestCid(),
      contributorAddress: createTestAddress(),
      name: 'To Delete',
      description: 'Will be deleted',
      category: 'crypto',
      coverage: {
        start: Date.now(),
        end: Date.now(),
        frequency: 'daily',
      },
      source: {},
    });

    await storage.putFeed(feed);
    const deleted = await storage.deleteFeed(feed.id);
    expect(deleted).toBe(true);

    const retrieved = await storage.getFeed(feed.id);
    expect(retrieved === null).toBe(true);
  });

  it('storage events fire correctly', async () => {
    let eventFired = false;

    const unsubscribe = storage.on('feed:created', () => {
      eventFired = true;
    });

    const feed = createFeedMetadata({
      cid: createTestCid(),
      contributorAddress: createTestAddress(),
      name: 'Event Test',
      description: 'Testing events',
      category: 'weather',
      coverage: {
        start: Date.now(),
        end: Date.now(),
        frequency: 'hourly',
      },
      source: {},
    });

    await storage.putFeed(feed);
    expect(eventFired).toBe(true);

    unsubscribe();
  });

  // Cleanup
  it('cleanup', async () => {
    await storage.clearAll();
    storage.close();
  });
});

// =============================================================================
// Catalog API Tests
// =============================================================================

describe('Catalog API Tests', () => {
  // Use fresh catalog instance
  const testCatalog = new DataCatalog(new CatalogStorage());
  const testAddress = createTestAddress();

  it('init catalog', async () => {
    await testCatalog.init();
  });

  it('catalog.publish() creates feed', async () => {
    const result = await testCatalog.publish(testAddress, {
      cid: createTestCid(),
      name: 'Bitcoin Price',
      description: 'Daily Bitcoin price from Coinbase',
      category: 'crypto',
      tags: ['bitcoin', 'price', 'crypto'],
      coverage: {
        start: Date.now() - 30 * 86400000,
        end: Date.now(),
        frequency: 'daily',
      },
      source: {
        url: 'https://api.coinbase.com/v2/prices/BTC-USD/spot',
        provider: 'Coinbase',
      },
      license: {
        type: 'public_domain',
        redistributionAllowed: true,
      },
      rowCount: 30,
    });

    expect(result.feed).toBeDefined();
    expect(result.feed.name).toBe('Bitcoin Price');
    expect(result.feed.contributor.address).toBe(testAddress);
  });

  it('catalog.search() finds feeds by text', async () => {
    const result = await testCatalog.search({ query: 'bitcoin' });
    expect(result.feeds.length > 0).toBe(true);
    expect(result.feeds[0].name.toLowerCase().includes('bitcoin')).toBe(true);
  });

  it('catalog.search() filters by category', async () => {
    const result = await testCatalog.search({ category: 'crypto' });
    expect(result.feeds.length > 0).toBe(true);
    expect(result.feeds.every((f) => f.category === 'crypto')).toBe(true);
  });

  it('catalog.search() filters by tags', async () => {
    const result = await testCatalog.search({ tags: ['price'] });
    expect(result.feeds.length > 0).toBe(true);
  });

  it('catalog.getFeed() retrieves by ID', async () => {
    const searchResult = await testCatalog.search({ limit: 1 });
    expect(searchResult.feeds[0]).toBeDefined();

    const feed = await testCatalog.getFeed(searchResult.feeds[0].id);
    expect(feed).toBeDefined();
    expect(feed!.id).toBe(searchResult.feeds[0].id);
  });

  it('catalog.updateFeed() updates with ownership check', async () => {
    // Search specifically for the Bitcoin feed we published with testAddress
    const searchResult = await testCatalog.search({ query: 'Bitcoin Price' });
    const bitcoinFeed = searchResult.feeds.find((f) => f.name === 'Bitcoin Price' && f.contributor.address === testAddress);
    expect(bitcoinFeed).toBeDefined();

    // Should succeed with correct owner
    const updated = await testCatalog.updateFeed(
      bitcoinFeed!.id,
      testAddress,
      { description: 'Updated description' }
    );
    expect(updated.description).toBe('Updated description');

    // Should fail with wrong owner
    let threw = false;
    try {
      await testCatalog.updateFeed(
        searchResult.feeds[0].id,
        createTestAddress(), // Different address
        { description: 'Should fail' }
      );
    } catch (e) {
      threw = e instanceof CatalogError && e.code === 'UNAUTHORIZED';
    }
    expect(threw).toBe(true);
  });

  it('catalog.getStats() returns statistics', async () => {
    const stats = await testCatalog.getStats();
    expect(stats.totalFeeds > 0).toBe(true);
    expect('crypto' in stats.feedsByCategory).toBe(true);
  });

  // Cleanup
  it('cleanup', async () => {
    await testCatalog.clear();
  });
});

// =============================================================================
// Portable Truth Tests
// =============================================================================

describe('Portable Truth Tests', () => {
  it('createPortableTruthMetadata() creates valid metadata', async () => {
    const data = new TextEncoder().encode('test data');
    const metadata = await createPortableTruthMetadata({
      feedId: generateFeedId(),
      cid: createTestCid(),
      data: data.buffer,
      query: 'SELECT * FROM test',
    });

    expect(metadata.dataHash).toBeDefined();
    expect(metadata.queryHash).toBeDefined();
    expect(metadata.version).toBe('2.0.0');
  });

  it('encode/decode Portable Truth roundtrips', async () => {
    const data = new TextEncoder().encode('test data');
    const original = await createPortableTruthMetadata({
      feedId: generateFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    const encoded = encodePortableTruthMetadata(original);
    const decoded = decodePortableTruthMetadata(encoded);

    expect(decoded).toBeDefined();
    expect(decoded!.feedId).toBe(original.feedId);
    expect(decoded!.dataHash).toBe(original.dataHash);
  });

  it('verifyPortableTruth() validates data integrity', async () => {
    const data = new TextEncoder().encode('original data');
    const metadata = await createPortableTruthMetadata({
      feedId: generateFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    // Same data should verify
    const result1 = await verifyPortableTruth(metadata, data.buffer);
    expect(result1.valid).toBe(true);
    expect(result1.dataMatches).toBe(true);

    // Different data should fail
    const differentData = new TextEncoder().encode('different data');
    const result2 = await verifyPortableTruth(metadata, differentData.buffer);
    expect(result2.valid).toBe(false);
    expect(result2.dataMatches).toBe(false);
  });
});
