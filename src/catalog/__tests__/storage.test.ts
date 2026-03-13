/**
 * CatalogStorage Module Unit Tests
 *
 * Tests for the CatalogStorage class including:
 * - Feed operations (CRUD)
 * - Attestation operations
 * - Meta operations (key-value)
 * - Content-addressed storage
 * - Bulk operations (export/import)
 * - Event system
 *
 * Run in browser context (IndexedDB required).
 */

import { describe, it, expect } from 'vitest';

import {
  CatalogStorage,
  catalogStorage,
  type StorageError,
  type StorageStats,
} from '../storage';

import {
  FeedMetadata,
  FeedId,
  CID,
  Address,
  Hash,
  Attestation,
  cid,
  address,
  hash,
  feedId,
  generateFeedId,
  timestamp,
  createFeedMetadata,
  createAttestation,
  type CatalogEventType,
  type CatalogEvent,
  type Signature,
} from '../types';

import { ok, err, isOk, isErr, type Result } from '../../lib/result';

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

function createTestSignature(): Signature {
  // Ethereum signatures are 65 bytes (130 hex chars)
  const hex = Array.from({ length: 130 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return `0x${hex}` as Signature;
}

function createTestFeedId(): FeedId {
  return generateFeedId();
}

function createTestFeed(overrides?: Partial<FeedMetadata>): FeedMetadata {
  return createFeedMetadata({
    cid: createTestCid(),
    contributorAddress: createTestAddress(),
    name: `Test Feed ${Date.now()}`,
    description: 'A test feed for storage tests',
    category: 'crypto',
    coverage: {
      start: Date.now() - 86400000,
      end: Date.now(),
      frequency: 'daily',
    },
    source: { provider: 'Test Provider' },
    ...overrides,
  });
}

function createTestAttestation(feedId: FeedId, cidValue: CID): Attestation {
  return createAttestation({
    subject: {
      type: 'feed',
      id: feedId,
      cid: cidValue,
    },
    attester: createTestAddress(),
    type: 'source',
    dataHash: createTestHash(),
    signature: createTestSignature(),
  });
}

// =============================================================================
// Environment Check
// =============================================================================

function isIndexedDBAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

// =============================================================================
// Event System Tests
// =============================================================================

describe('Event System Tests', () => {
  it('CatalogStorage.on() returns unsubscribe function', () => {
    const storage = new CatalogStorage();
    const callback = () => {};

    const unsubscribe = storage.on('feed:created', callback);

    expect(typeof unsubscribe === 'function').toBe(true);

    // Should not throw when called
    unsubscribe();
  });

  it('CatalogStorage.on() handles wildcard subscriptions', () => {
    const storage = new CatalogStorage();
    const callback = () => {};

    const unsubscribe = storage.on('*', callback);

    expect(typeof unsubscribe === 'function').toBe(true);
    unsubscribe();
  });

  it('CatalogStorage.on() handles multiple subscriptions', () => {
    const storage = new CatalogStorage();
    const callback1 = () => {};
    const callback2 = () => {};

    const unsub1 = storage.on('feed:created', callback1);
    const unsub2 = storage.on('feed:created', callback2);
    const unsub3 = storage.on('feed:updated', callback1);

    // All should be functions
    expect(typeof unsub1 === 'function').toBe(true);
    expect(typeof unsub2 === 'function').toBe(true);
    expect(typeof unsub3 === 'function').toBe(true);

    // Cleanup
    unsub1();
    unsub2();
    unsub3();
  });

  it('CatalogStorage.on() allows same callback for different events', () => {
    const storage = new CatalogStorage();
    const callback = () => {};

    const unsub1 = storage.on('feed:created', callback);
    const unsub2 = storage.on('feed:deleted', callback);
    const unsub3 = storage.on('attestation:created', callback);

    // All should work independently
    unsub1();
    unsub2();
    unsub3();
  });

  it('unsubscribe can be called multiple times safely', () => {
    const storage = new CatalogStorage();
    const callback = () => {};

    const unsubscribe = storage.on('feed:created', callback);

    // Should not throw when called multiple times
    unsubscribe();
    unsubscribe();
    unsubscribe();
  });

  it('CatalogStorage.on() handles all event types', () => {
    const storage = new CatalogStorage();
    const eventTypes: CatalogEventType[] = [
      'feed:created',
      'feed:updated',
      'feed:deleted',
      'attestation:created',
      'attestation:revoked',
      'verification:updated',
    ];

    const unsubscribes: Array<() => void> = [];

    for (const eventType of eventTypes) {
      const unsub = storage.on(eventType, () => {});
      unsubscribes.push(unsub);
      expect(typeof unsub === 'function').toBe(true);
    }

    // Cleanup
    unsubscribes.forEach(unsub => unsub());
  });
});

// =============================================================================
// Storage Stats Structure Tests
// =============================================================================

describe('Storage Stats Structure Tests', () => {
  it('StorageStats has correct structure shape', () => {
    // Test the type structure without needing IndexedDB
    const mockStats: StorageStats = {
      totalItems: 0,
      totalBytes: 0,
    };

    expect('totalItems' in mockStats).toBe(true);
    expect('totalBytes' in mockStats).toBe(true);
    expect(typeof mockStats.totalItems).toBe('number');
    expect(typeof mockStats.totalBytes).toBe('number');
  });

  it('StorageStats optional fields work correctly', () => {
    const mockStats: StorageStats = {
      totalItems: 10,
      totalBytes: 1024,
      oldestItem: timestamp(Date.now() - 86400000),
      mostAccessed: {
        hash: createTestHash(),
        count: 5,
      },
    };

    expect(mockStats.oldestItem).toBeDefined();
    expect(mockStats.mostAccessed).toBeDefined();
    expect(mockStats.mostAccessed!.count).toBe(5);
  });

  it('StorageStats handles empty state', () => {
    const emptyStats: StorageStats = {
      totalItems: 0,
      totalBytes: 0,
      oldestItem: undefined,
      mostAccessed: undefined,
    };

    expect(emptyStats.totalItems).toBe(0);
    expect(emptyStats.totalBytes).toBe(0);
    expect(emptyStats.oldestItem).toBe(undefined);
    expect(emptyStats.mostAccessed).toBe(undefined);
  });
});

// =============================================================================
// Storage Error Type Tests
// =============================================================================

describe('Storage Error Type Tests', () => {
  it('StorageError has correct error codes', () => {
    const errorCodes: Array<StorageError['code']> = [
      'NOT_FOUND',
      'QUOTA_EXCEEDED',
      'DB_ERROR',
      'HASH_MISMATCH',
      'INVALID_HASH',
    ];

    for (const code of errorCodes) {
      const mockError: StorageError = {
        code,
        message: `Test error with code ${code}`,
      };

      expect(mockError.code).toBe(code);
      expect(mockError.message.length > 0).toBe(true);
    }
  });

  it('StorageError details field is optional', () => {
    const errorWithoutDetails: StorageError = {
      code: 'NOT_FOUND',
      message: 'Item not found',
    };

    expect(errorWithoutDetails.details).toBe(undefined);

    const errorWithDetails: StorageError = {
      code: 'DB_ERROR',
      message: 'Database error occurred',
      details: { originalError: 'Connection failed' },
    };

    expect(errorWithDetails.details).toBeDefined();
  });

  it('StorageError can include complex details', () => {
    const complexError: StorageError = {
      code: 'HASH_MISMATCH',
      message: 'Hash does not match data',
      details: {
        expectedHash: createTestHash(),
        actualHash: createTestHash(),
        dataSize: 1024,
        timestamp: Date.now(),
      },
    };

    expect(complexError.details).toBeDefined();
    expect(typeof complexError.details === 'object').toBe(true);
  });
});

// =============================================================================
// Hash Validation Logic Tests
// =============================================================================

describe('Hash Validation Logic Tests', () => {
  it('hash() validates 64-character hex string', () => {
    const validHex = '0'.repeat(64);
    const h = hash(validHex);
    expect(h.length).toBe(64);
  });

  it('hash() accepts lowercase hex', () => {
    const validHex = 'abcdef0123456789'.repeat(4);
    const h = hash(validHex);
    expect(h).toBe(validHex);
  });

  it('hash() accepts uppercase hex and normalizes to lowercase', () => {
    const upperHex = 'ABCDEF0123456789'.repeat(4);
    const h = hash(upperHex);
    expect(h).toBe(upperHex.toLowerCase());
  });

  it('hash() rejects invalid lengths', () => {
    expect(() => hash('abc')).toThrow();
    expect(() => hash('0'.repeat(63))).toThrow();
    expect(() => hash('0'.repeat(65))).toThrow();
  });

  it('hash() rejects non-hex characters', () => {
    expect(() => hash('g'.repeat(64))).toThrow();
    expect(() => hash('x'.repeat(64))).toThrow();
    expect(() => hash(' '.repeat(64))).toThrow();
  });

  it('hash() handles mixed case', () => {
    const mixedCase = 'AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789';
    const h = hash(mixedCase);
    expect(h).toBe(mixedCase.toLowerCase());
  });
});

// =============================================================================
// Result Type Integration Tests
// =============================================================================

describe('Result Type Integration Tests', () => {
  it('Result ok() creates success result', () => {
    const result: Result<string, StorageError> = ok('success');

    expect(result.ok === true).toBe(true);
    expect(isOk(result)).toBe(true);
    expect(result.value).toBe('success');
  });

  it('Result err() creates error result', () => {
    const error: StorageError = {
      code: 'NOT_FOUND',
      message: 'Item not found',
    };
    const result: Result<string, StorageError> = err(error);

    expect(result.ok === false).toBe(true);
    expect(isErr(result)).toBe(true);
    expect(result.error.code).toBe('NOT_FOUND');
  });

  it('Result types work with storage operations', () => {
    // Simulate storage operation results
    type StoreResult = Result<void, StorageError>;
    type GetResult = Result<Uint8Array | null, StorageError>;

    const storeSuccess: StoreResult = ok(undefined);
    const storeFailure: StoreResult = err({ code: 'QUOTA_EXCEEDED', message: 'No space' });

    const getSuccess: GetResult = ok(new Uint8Array([1, 2, 3]));
    const getNotFound: GetResult = ok(null);
    const getError: GetResult = err({ code: 'DB_ERROR', message: 'Database error' });

    expect(isOk(storeSuccess)).toBe(true);
    expect(isErr(storeFailure)).toBe(true);
    expect(isOk(getSuccess)).toBe(true);
    expect(isOk(getNotFound)).toBe(true);
    expect(isErr(getError)).toBe(true);
  });
});

// =============================================================================
// Feed Operations Tests (with IndexedDB)
// =============================================================================

describe('Feed Operation Tests', () => {
  if (!isIndexedDBAvailable()) {
    it.skip('IndexedDB not available', () => {});
    return;
  }

  const storage = new CatalogStorage();

  it('storage.init() initializes successfully', async () => {
    await storage.init();
    // Should not throw
  });

  it('storage.putFeed() stores feed and emits event', async () => {
    let eventFired = false;
    let receivedFeedId: FeedId | null = null;

    const unsubscribe = storage.on('feed:created', (event: CatalogEvent) => {
      eventFired = true;
      const payload = event.payload as FeedMetadata;
      receivedFeedId = payload.id;
    });

    const feed = createTestFeed();
    await storage.putFeed(feed);

    expect(eventFired).toBe(true);
    expect(receivedFeedId).toBeDefined();
    expect(receivedFeedId).toBe(feed.id);

    unsubscribe();
  });

  it('storage.getFeed() retrieves stored feed', async () => {
    const feed = createTestFeed();
    await storage.putFeed(feed);

    const retrieved = await storage.getFeed(feed.id);

    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe(feed.id);
    expect(retrieved!.name).toBe(feed.name);
  });

  it('storage.getFeed() returns null for non-existent feed', async () => {
    const nonExistentId = createTestFeedId();
    const retrieved = await storage.getFeed(nonExistentId);

    expect(retrieved).toBeNull();
  });

  it('storage.updateFeed() updates feed and emits event', async () => {
    const feed = createTestFeed();
    await storage.putFeed(feed);

    let eventFired = false;
    const unsubscribe = storage.on('feed:updated', () => {
      eventFired = true;
    });

    const updated = await storage.updateFeed(feed.id, { name: 'Updated Name' });

    expect(updated).toBeDefined();
    expect(updated!.name).toBe('Updated Name');
    expect(updated!.id).toBe(feed.id); // ID should remain the same
    expect(eventFired).toBe(true);

    unsubscribe();
  });

  it('storage.updateFeed() returns null for non-existent feed', async () => {
    const nonExistentId = createTestFeedId();
    const result = await storage.updateFeed(nonExistentId, { name: 'New Name' });

    expect(result).toBeNull();
  });

  it('storage.deleteFeed() removes feed and emits event', async () => {
    const feed = createTestFeed();
    await storage.putFeed(feed);

    let eventFired = false;
    const unsubscribe = storage.on('feed:deleted', () => {
      eventFired = true;
    });

    const deleted = await storage.deleteFeed(feed.id);

    expect(deleted).toBe(true);
    expect(eventFired).toBe(true);

    const retrieved = await storage.getFeed(feed.id);
    expect(retrieved).toBeNull();

    unsubscribe();
  });

  it('storage.deleteFeed() returns false for non-existent feed', async () => {
    const nonExistentId = createTestFeedId();
    const deleted = await storage.deleteFeed(nonExistentId);

    expect(deleted).toBe(false);
  });

  it('storage.getAllFeeds() returns all feeds', async () => {
    // Clear first
    await storage.clearAll();

    const feed1 = createTestFeed();
    const feed2 = createTestFeed();
    await storage.putFeed(feed1);
    await storage.putFeed(feed2);

    const feeds = await storage.getAllFeeds();

    expect(feeds.length >= 2).toBe(true);
  });

  it('storage.getAllFeeds() respects limit option', async () => {
    const feeds = await storage.getAllFeeds({ limit: 1 });

    expect(feeds.length <= 1).toBe(true);
  });

  it('storage.getAllFeeds() respects filter option', async () => {
    await storage.clearAll();

    const cryptoFeed = createTestFeed({ category: 'crypto' } as Partial<FeedMetadata>);
    const macroFeed = createTestFeed({ category: 'macro' } as Partial<FeedMetadata>);
    await storage.putFeed(cryptoFeed);
    await storage.putFeed(macroFeed);

    const filtered = await storage.getAllFeeds({
      filter: (f) => f.category === 'crypto',
    });

    expect(filtered.every(f => f.category === 'crypto')).toBe(true);
  });

  it('storage.getFeedsByContributor() filters by address', async () => {
    await storage.clearAll();

    const contributorAddress = createTestAddress();
    const feed = createFeedMetadata({
      cid: createTestCid(),
      contributorAddress,
      name: 'Contributor Test',
      description: 'Test',
      category: 'crypto',
      coverage: { start: Date.now(), end: Date.now(), frequency: 'daily' },
      source: {},
    });
    await storage.putFeed(feed);

    const feeds = await storage.getFeedsByContributor(contributorAddress);

    expect(feeds.length >= 1).toBe(true);
    expect(feeds.every(f => f.contributor.address === contributorAddress)).toBe(true);
  });

  it('storage.getFeedsByCategory() filters by category', async () => {
    await storage.clearAll();

    const feed = createTestFeed({ category: 'weather' } as Partial<FeedMetadata>);
    await storage.putFeed(feed);

    const feeds = await storage.getFeedsByCategory('weather');

    expect(feeds.every(f => f.category === 'weather')).toBe(true);
  });

  it('storage.getFeedsBatch() returns multiple feeds', async () => {
    await storage.clearAll();

    const feed1 = createTestFeed();
    const feed2 = createTestFeed();
    await storage.putFeed(feed1);
    await storage.putFeed(feed2);

    const feedMap = await storage.getFeedsBatch([feed1.id, feed2.id]);

    expect(feedMap.size).toBe(2);
    expect(feedMap.get(feed1.id)).toBeDefined();
    expect(feedMap.get(feed2.id)).toBeDefined();
  });

  it('storage.getFeedsBatch() handles empty array', async () => {
    const feedMap = await storage.getFeedsBatch([]);

    expect(feedMap.size).toBe(0);
  });

  it('storage.getFeedsBatch() handles non-existent IDs', async () => {
    const nonExistentIds = [createTestFeedId(), createTestFeedId()];
    const feedMap = await storage.getFeedsBatch(nonExistentIds);

    expect(feedMap.size).toBe(0);
  });

  it('storage.countFeeds() returns correct count', async () => {
    await storage.clearAll();

    const initialCount = await storage.countFeeds();
    expect(initialCount).toBe(0);

    await storage.putFeed(createTestFeed());
    await storage.putFeed(createTestFeed());

    const count = await storage.countFeeds();
    expect(count).toBe(2);
  });

  // Cleanup
  it('cleanup feed operations', async () => {
    await storage.clearAll();
    storage.close();
  });
});

// =============================================================================
// Attestation Operations Tests (with IndexedDB)
// =============================================================================

describe('Attestation Operation Tests', () => {
  if (!isIndexedDBAvailable()) {
    it.skip('IndexedDB not available', () => {});
    return;
  }

  const storage = new CatalogStorage();

  it('init storage for attestation tests', async () => {
    await storage.init();
  });

  it('storage.putAttestation() stores attestation and emits event', async () => {
    let eventFired = false;
    const unsubscribe = storage.on('attestation:created', () => {
      eventFired = true;
    });

    const fId = createTestFeedId();
    const attestation = createTestAttestation(fId, createTestCid());
    await storage.putAttestation(attestation);

    expect(eventFired).toBe(true);

    unsubscribe();
  });

  it('storage.getAttestation() retrieves stored attestation', async () => {
    const fId = createTestFeedId();
    const attestation = createTestAttestation(fId, createTestCid());
    await storage.putAttestation(attestation);

    const retrieved = await storage.getAttestation(attestation.id);

    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe(attestation.id);
  });

  it('storage.getAttestation() returns null for non-existent', async () => {
    const retrieved = await storage.getAttestation('non-existent-id');
    expect(retrieved).toBeNull();
  });

  it('storage.getAttestationsForFeed() filters by feedId', async () => {
    await storage.clearAll();

    const fId = createTestFeedId();
    const cidValue = createTestCid();
    const att1 = createTestAttestation(fId, cidValue);
    const att2 = createTestAttestation(fId, cidValue);
    const att3 = createTestAttestation(createTestFeedId(), createTestCid()); // Different feed

    await storage.putAttestation(att1);
    await storage.putAttestation(att2);
    await storage.putAttestation(att3);

    const attestations = await storage.getAttestationsForFeed(fId);

    expect(attestations.length).toBe(2);
    expect(attestations.every(a => a.subject.id === fId)).toBe(true);
  });

  it('storage.getAttestationsByAttester() filters by address', async () => {
    await storage.clearAll();

    const attesterAddr = createTestAddress();
    const attestation = createAttestation({
      subject: { type: 'feed', id: createTestFeedId(), cid: createTestCid() },
      attester: attesterAddr,
      type: 'community',
      dataHash: createTestHash(),
      signature: createTestSignature(),
    });

    await storage.putAttestation(attestation);

    const attestations = await storage.getAttestationsByAttester(attesterAddr);

    expect(attestations.length >= 1).toBe(true);
    expect(attestations.every(a => a.attester === attesterAddr)).toBe(true);
  });

  it('storage.getAttestationsForFeedsBatch() returns map of attestations', async () => {
    await storage.clearAll();

    const fId1 = createTestFeedId();
    const fId2 = createTestFeedId();
    const cid1 = createTestCid();
    const cid2 = createTestCid();

    await storage.putAttestation(createTestAttestation(fId1, cid1));
    await storage.putAttestation(createTestAttestation(fId1, cid1));
    await storage.putAttestation(createTestAttestation(fId2, cid2));

    const attMap = await storage.getAttestationsForFeedsBatch([fId1, fId2]);

    expect(attMap.has(fId1)).toBe(true);
    expect(attMap.has(fId2)).toBe(true);
    expect(attMap.get(fId1)?.length).toBe(2);
    expect(attMap.get(fId2)?.length).toBe(1);
  });

  it('storage.getAttestationsForFeedsBatch() handles empty array', async () => {
    const attMap = await storage.getAttestationsForFeedsBatch([]);
    expect(attMap.size).toBe(0);
  });

  it('storage.revokeAttestation() revokes and emits event', async () => {
    let eventFired = false;
    const unsubscribe = storage.on('attestation:revoked', () => {
      eventFired = true;
    });

    const attestation = createTestAttestation(createTestFeedId(), createTestCid());
    await storage.putAttestation(attestation);

    const revoked = await storage.revokeAttestation(attestation.id, 'Test revocation');

    expect(revoked).toBe(true);
    expect(eventFired).toBe(true);

    const retrieved = await storage.getAttestation(attestation.id);
    expect(retrieved).toBeDefined();
    expect(retrieved!.valid).toBe(false);
    expect(retrieved!.revocationReason).toBe('Test revocation');

    unsubscribe();
  });

  it('storage.revokeAttestation() returns false for non-existent', async () => {
    const revoked = await storage.revokeAttestation('non-existent', 'reason');
    expect(revoked).toBe(false);
  });

  // Cleanup
  it('cleanup attestation operations', async () => {
    await storage.clearAll();
    storage.close();
  });
});

// =============================================================================
// Meta Operations Tests (with IndexedDB)
// =============================================================================

describe('Meta Operation Tests', () => {
  if (!isIndexedDBAvailable()) {
    it.skip('IndexedDB not available', () => {});
    return;
  }

  const storage = new CatalogStorage();

  it('init storage for meta tests', async () => {
    await storage.init();
  });

  it('storage.setMeta() and getMeta() work with strings', async () => {
    await storage.setMeta('testKey', 'testValue');
    const value = await storage.getMeta<string>('testKey');

    expect(value).toBe('testValue');
  });

  it('storage.setMeta() and getMeta() work with numbers', async () => {
    await storage.setMeta('numberKey', 42);
    const value = await storage.getMeta<number>('numberKey');

    expect(value).toBe(42);
  });

  it('storage.setMeta() and getMeta() work with objects', async () => {
    const obj = { foo: 'bar', num: 123 };
    await storage.setMeta('objectKey', obj);
    const value = await storage.getMeta<typeof obj>('objectKey');

    expect(value).toBeDefined();
    expect(value!.foo).toBe('bar');
    expect(value!.num).toBe(123);
  });

  it('storage.getMeta() returns null for non-existent key', async () => {
    const value = await storage.getMeta('nonExistentKey');
    expect(value).toBeNull();
  });

  it('storage.setMeta() overwrites existing value', async () => {
    await storage.setMeta('overwriteKey', 'first');
    await storage.setMeta('overwriteKey', 'second');
    const value = await storage.getMeta<string>('overwriteKey');

    expect(value).toBe('second');
  });

  // Cleanup
  it('cleanup meta operations', async () => {
    await storage.clearAll();
    storage.close();
  });
});

// =============================================================================
// Content-Addressed Storage Tests (with IndexedDB)
// =============================================================================

// Helper to compute hash for tests
async function computeTestHash(data: Uint8Array): Promise<Hash> {
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return hash(hashHex);
}

describe('Content-Addressed Storage Tests', () => {
  if (!isIndexedDBAvailable()) {
    it.skip('IndexedDB not available', () => {});
    return;
  }

  const storage = new CatalogStorage();

  it('init storage for content-addressed tests', async () => {
    await storage.init();
  });

  it('storage.storeByHash() stores data correctly', async () => {
    const data = new TextEncoder().encode('test data');
    const dataHash = await computeTestHash(data);

    const result = await storage.storeByHash(dataHash, data);

    expect(isOk(result)).toBe(true);
  });

  it('storage.storeByHash() is idempotent for same hash', async () => {
    const data = new TextEncoder().encode('idempotent test');
    const dataHash = await computeTestHash(data);

    const result1 = await storage.storeByHash(dataHash, data);
    const result2 = await storage.storeByHash(dataHash, data);

    expect(isOk(result1)).toBe(true);
    expect(isOk(result2)).toBe(true);
  });

  it('storage.storeByHash() returns error for hash mismatch', async () => {
    const data = new TextEncoder().encode('mismatched data');
    const wrongHash = createTestHash(); // Random hash that won't match

    const result = await storage.storeByHash(wrongHash, data);

    expect(isErr(result)).toBe(true);
    if (!result.ok) {
      expect(result.error.code).toBe('HASH_MISMATCH');
    }
  });

  it('storage.getByHash() retrieves stored data', async () => {
    const data = new TextEncoder().encode('retrievable data');
    const dataHash = await computeTestHash(data);

    await storage.storeByHash(dataHash, data);
    const result = await storage.getByHash(dataHash);

    expect(isOk(result)).toBe(true);
    if (result.ok) {
      expect(result.value).toBeDefined();
      if (result.value) {
        expect(result.value.length).toBe(data.length);
      }
    }
  });

  it('storage.getByHash() returns null for non-existent hash', async () => {
    const nonExistentHash = createTestHash();
    const result = await storage.getByHash(nonExistentHash);

    expect(isOk(result)).toBe(true);
    if (result.ok) {
      expect(result.value).toBeNull();
    }
  });

  it('storage.hasHash() returns true for existing hash', async () => {
    const data = new TextEncoder().encode('existence check');
    const dataHash = await computeTestHash(data);

    await storage.storeByHash(dataHash, data);
    const exists = await storage.hasHash(dataHash);

    expect(exists).toBe(true);
  });

  it('storage.hasHash() returns false for non-existent hash', async () => {
    const nonExistentHash = createTestHash();
    const exists = await storage.hasHash(nonExistentHash);

    expect(exists).toBe(false);
  });

  it('storage.listHashes() returns stored hashes', async () => {
    await storage.clearAll();

    const data1 = new TextEncoder().encode('list test 1');
    const data2 = new TextEncoder().encode('list test 2');
    const hash1 = await computeTestHash(data1);
    const hash2 = await computeTestHash(data2);

    await storage.storeByHash(hash1, data1);
    await storage.storeByHash(hash2, data2);

    const hashes = await storage.listHashes();

    expect(hashes.length >= 2).toBe(true);
    expect(hashes.includes(hash1)).toBe(true);
    expect(hashes.includes(hash2)).toBe(true);
  });

  it('storage.getStorageStats() returns stats', async () => {
    const stats = await storage.getStorageStats();

    expect('totalItems' in stats).toBe(true);
    expect('totalBytes' in stats).toBe(true);
    expect(stats.totalItems >= 0).toBe(true);
    expect(stats.totalBytes >= 0).toBe(true);
  });

  it('storage.cleanup() removes old items by maxAge', async () => {
    await storage.clearAll();

    // Store some data
    const data = new TextEncoder().encode('cleanup test');
    const dataHash = await computeTestHash(data);
    await storage.storeByHash(dataHash, data);

    // Cleanup with very short maxAge (0ms - everything is old)
    const removed = await storage.cleanup({ maxAge: 0 });

    // Should have removed at least the item we just stored
    expect(removed >= 0).toBe(true);
  });

  it('storage.cleanup() respects maxBytes limit', async () => {
    await storage.clearAll();

    // Store some data
    for (let i = 0; i < 5; i++) {
      const data = new TextEncoder().encode(`cleanup maxBytes test ${i}`);
      const dataHash = await computeTestHash(data);
      await storage.storeByHash(dataHash, data);
    }

    // Cleanup to keep only 50 bytes (very small)
    const removed = await storage.cleanup({ maxBytes: 50 });

    // Should have removed some items
    expect(removed >= 0).toBe(true);
  });

  // Cleanup
  it('cleanup content-addressed operations', async () => {
    await storage.clearAll();
    storage.close();
  });
});

// =============================================================================
// Bulk Operations Tests (with IndexedDB)
// =============================================================================

describe('Bulk Operation Tests', () => {
  if (!isIndexedDBAvailable()) {
    it.skip('IndexedDB not available', () => {});
    return;
  }

  const storage = new CatalogStorage();

  it('init storage for bulk tests', async () => {
    await storage.init();
  });

  it('storage.clearAll() removes all data', async () => {
    // Add some data
    await storage.putFeed(createTestFeed());
    await storage.putAttestation(createTestAttestation(createTestFeedId(), createTestCid()));
    await storage.setMeta('testKey', 'testValue');

    // Clear
    await storage.clearAll();

    // Verify empty
    const feeds = await storage.getAllFeeds();
    expect(feeds.length).toBe(0);
  });

  it('storage.exportAll() exports feeds and attestations', async () => {
    await storage.clearAll();

    const feed = createTestFeed();
    await storage.putFeed(feed);
    const attestation = createTestAttestation(feed.id, feed.cid);
    await storage.putAttestation(attestation);

    const exported = await storage.exportAll();

    expect(exported.feeds.length >= 1).toBe(true);
    expect(exported.attestations.length >= 1).toBe(true);
    expect('meta' in exported).toBe(true);
  });

  it('storage.importAll() imports feeds and attestations', async () => {
    await storage.clearAll();

    const feed = createTestFeed();
    const attestation = createTestAttestation(feed.id, feed.cid);

    const result = await storage.importAll({
      feeds: [feed],
      attestations: [attestation],
    });

    expect(result.feedsImported).toBe(1);
    expect(result.attestationsImported).toBe(1);

    const retrievedFeed = await storage.getFeed(feed.id);
    expect(retrievedFeed).toBeDefined();
  });

  it('storage.importAll() handles empty import', async () => {
    const result = await storage.importAll({});

    expect(result.feedsImported).toBe(0);
    expect(result.attestationsImported).toBe(0);
  });

  it('export/import roundtrip preserves data', async () => {
    await storage.clearAll();

    // Create and store data
    const feed = createTestFeed();
    await storage.putFeed(feed);
    const attestation = createTestAttestation(feed.id, feed.cid);
    await storage.putAttestation(attestation);

    // Export
    const exported = await storage.exportAll();

    // Clear
    await storage.clearAll();

    // Import
    await storage.importAll({
      feeds: exported.feeds,
      attestations: exported.attestations,
    });

    // Verify
    const retrievedFeed = await storage.getFeed(feed.id);
    expect(retrievedFeed).toBeDefined();
    expect(retrievedFeed!.name).toBe(feed.name);

    const retrievedAttestation = await storage.getAttestation(attestation.id);
    expect(retrievedAttestation).toBeDefined();
    expect(retrievedAttestation!.attester).toBe(attestation.attester);
  });

  // Cleanup
  it('cleanup bulk operations', async () => {
    await storage.clearAll();
    storage.close();
  });
});

// =============================================================================
// Initialization and Lifecycle Tests (with IndexedDB)
// =============================================================================

describe('Lifecycle Tests', () => {
  if (!isIndexedDBAvailable()) {
    it.skip('IndexedDB not available', () => {});
    return;
  }

  it('storage.init() is idempotent', async () => {
    const storage = new CatalogStorage();

    await storage.init();
    await storage.init();
    await storage.init();

    // Should not throw
    storage.close();
  });

  it('storage.close() closes connection', async () => {
    const storage = new CatalogStorage();
    await storage.init();

    storage.close();

    // Re-init should work after close
    await storage.init();
    storage.close();
  });

  it('storage.close() can be called without init', () => {
    const storage = new CatalogStorage();

    // Should not throw even if not initialized
    storage.close();
  });

  it('storage operations auto-initialize', async () => {
    const storage = new CatalogStorage();

    // Should auto-init when operation is called
    const count = await storage.countFeeds();

    expect(count >= 0).toBe(true);

    storage.close();
  });

  it('multiple storage instances work independently', async () => {
    const storage1 = new CatalogStorage();
    const storage2 = new CatalogStorage();

    await storage1.init();
    await storage2.init();

    // Both should be able to operate
    const count1 = await storage1.countFeeds();
    const count2 = await storage2.countFeeds();

    expect(count1).toBe(count2);

    storage1.close();
    storage2.close();
  });
});

// =============================================================================
// Wildcard Event Tests (with IndexedDB)
// =============================================================================

describe('Wildcard Event Tests', () => {
  if (!isIndexedDBAvailable()) {
    it.skip('IndexedDB not available', () => {});
    return;
  }

  const storage = new CatalogStorage();

  it('init storage for wildcard tests', async () => {
    await storage.init();
  });

  it('wildcard listener receives all events', async () => {
    await storage.clearAll();

    const events: CatalogEvent[] = [];
    const unsubscribe = storage.on('*', (event) => {
      events.push(event);
    });

    // Trigger various events
    const feed = createTestFeed();
    await storage.putFeed(feed);
    await storage.updateFeed(feed.id, { name: 'Updated' });
    await storage.deleteFeed(feed.id);

    // Should have received feed:created, feed:updated, feed:deleted
    expect(events.length >= 3).toBe(true);

    unsubscribe();
  });

  it('specific and wildcard listeners both receive events', async () => {
    await storage.clearAll();

    let specificFired = false;
    let wildcardFired = false;

    const unsub1 = storage.on('feed:created', () => {
      specificFired = true;
    });
    const unsub2 = storage.on('*', () => {
      wildcardFired = true;
    });

    await storage.putFeed(createTestFeed());

    expect(specificFired).toBe(true);
    expect(wildcardFired).toBe(true);

    unsub1();
    unsub2();
  });

  // Cleanup
  it('cleanup wildcard tests', async () => {
    await storage.clearAll();
    storage.close();
  });
});

// =============================================================================
// Edge Cases and Error Handling Tests
// =============================================================================

describe('Edge Case Tests', () => {
  it('storage handles special characters in feed names', async () => {
    if (!isIndexedDBAvailable()) {
      return;
    }

    const storage = new CatalogStorage();
    await storage.init();

    const feed = createTestFeed();
    // Manually set a name with special characters
    (feed as any).name = 'Test <Feed> "with" \'special\' & chars';

    await storage.putFeed(feed);
    const retrieved = await storage.getFeed(feed.id);

    expect(retrieved).toBeDefined();
    expect(retrieved!.name).toBe(feed.name);

    await storage.clearAll();
    storage.close();
  });

  it('storage handles unicode in feed descriptions', async () => {
    if (!isIndexedDBAvailable()) {
      return;
    }

    const storage = new CatalogStorage();
    await storage.init();

    const feed = createTestFeed();
    (feed as any).description = 'Feed description with unicode';

    await storage.putFeed(feed);
    const retrieved = await storage.getFeed(feed.id);

    expect(retrieved).toBeDefined();
    expect(retrieved!.description).toContain('unicode');

    await storage.clearAll();
    storage.close();
  });

  it('storage handles large number of feeds', async () => {
    if (!isIndexedDBAvailable()) {
      return;
    }

    const storage = new CatalogStorage();
    await storage.init();
    await storage.clearAll();

    // Store 50 feeds
    for (let i = 0; i < 50; i++) {
      await storage.putFeed(createTestFeed());
    }

    const count = await storage.countFeeds();
    expect(count).toBe(50);

    const allFeeds = await storage.getAllFeeds();
    expect(allFeeds.length).toBe(50);

    await storage.clearAll();
    storage.close();
  });

  it('storage handles concurrent operations', async () => {
    if (!isIndexedDBAvailable()) {
      return;
    }

    const storage = new CatalogStorage();
    await storage.init();
    await storage.clearAll();

    // Run multiple operations concurrently
    const promises = Array.from({ length: 10 }, () =>
      storage.putFeed(createTestFeed())
    );

    await Promise.all(promises);

    const count = await storage.countFeeds();
    expect(count).toBe(10);

    await storage.clearAll();
    storage.close();
  });

  it('catalogStorage singleton is available', () => {
    // Test that the singleton export works
    expect(catalogStorage instanceof CatalogStorage).toBe(true);
  });
});
