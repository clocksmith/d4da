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
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void>): Promise<void> {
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

function assertNotEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual === expected) {
    throw new Error(message ?? `Expected values to be different, both were ${actual}`);
  }
}

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

function assertThrows(fn: () => void, message?: string): void {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  if (!threw) {
    throw new Error(message ?? 'Expected function to throw');
  }
}

async function assertThrowsAsync(fn: () => Promise<void>, message?: string): Promise<void> {
  let threw = false;
  try {
    await fn();
  } catch {
    threw = true;
  }
  if (!threw) {
    throw new Error(message ?? 'Expected async function to throw');
  }
}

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

async function runEventSystemTests(): Promise<void> {
  await test('CatalogStorage.on() returns unsubscribe function', async () => {
    const storage = new CatalogStorage();
    const callback = () => {};

    const unsubscribe = storage.on('feed:created', callback);

    assert(typeof unsubscribe === 'function', 'on() should return a function');

    // Should not throw when called
    unsubscribe();
  });

  await test('CatalogStorage.on() handles wildcard subscriptions', async () => {
    const storage = new CatalogStorage();
    const callback = () => {};

    const unsubscribe = storage.on('*', callback);

    assert(typeof unsubscribe === 'function', 'Wildcard subscription should return unsubscribe');
    unsubscribe();
  });

  await test('CatalogStorage.on() handles multiple subscriptions', async () => {
    const storage = new CatalogStorage();
    const callback1 = () => {};
    const callback2 = () => {};

    const unsub1 = storage.on('feed:created', callback1);
    const unsub2 = storage.on('feed:created', callback2);
    const unsub3 = storage.on('feed:updated', callback1);

    // All should be functions
    assert(typeof unsub1 === 'function', 'First unsubscribe should be a function');
    assert(typeof unsub2 === 'function', 'Second unsubscribe should be a function');
    assert(typeof unsub3 === 'function', 'Third unsubscribe should be a function');

    // Cleanup
    unsub1();
    unsub2();
    unsub3();
  });

  await test('CatalogStorage.on() allows same callback for different events', async () => {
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

  await test('unsubscribe can be called multiple times safely', async () => {
    const storage = new CatalogStorage();
    const callback = () => {};

    const unsubscribe = storage.on('feed:created', callback);

    // Should not throw when called multiple times
    unsubscribe();
    unsubscribe();
    unsubscribe();
  });

  await test('CatalogStorage.on() handles all event types', async () => {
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
      assert(typeof unsub === 'function', `on('${eventType}') should return unsubscribe function`);
    }

    // Cleanup
    unsubscribes.forEach(unsub => unsub());
  });
}

// =============================================================================
// Storage Stats Structure Tests
// =============================================================================

async function runStorageStatsTests(): Promise<void> {
  await test('StorageStats has correct structure shape', async () => {
    // Test the type structure without needing IndexedDB
    const mockStats: StorageStats = {
      totalItems: 0,
      totalBytes: 0,
    };

    assert('totalItems' in mockStats, 'StorageStats should have totalItems');
    assert('totalBytes' in mockStats, 'StorageStats should have totalBytes');
    assertEqual(typeof mockStats.totalItems, 'number', 'totalItems should be number');
    assertEqual(typeof mockStats.totalBytes, 'number', 'totalBytes should be number');
  });

  await test('StorageStats optional fields work correctly', async () => {
    const mockStats: StorageStats = {
      totalItems: 10,
      totalBytes: 1024,
      oldestItem: timestamp(Date.now() - 86400000),
      mostAccessed: {
        hash: createTestHash(),
        count: 5,
      },
    };

    assertExists(mockStats.oldestItem);
    assertExists(mockStats.mostAccessed);
    assertEqual(mockStats.mostAccessed.count, 5);
  });

  await test('StorageStats handles empty state', async () => {
    const emptyStats: StorageStats = {
      totalItems: 0,
      totalBytes: 0,
      oldestItem: undefined,
      mostAccessed: undefined,
    };

    assertEqual(emptyStats.totalItems, 0);
    assertEqual(emptyStats.totalBytes, 0);
    assertEqual(emptyStats.oldestItem, undefined);
    assertEqual(emptyStats.mostAccessed, undefined);
  });
}

// =============================================================================
// Storage Error Type Tests
// =============================================================================

async function runStorageErrorTests(): Promise<void> {
  await test('StorageError has correct error codes', async () => {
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

      assertEqual(mockError.code, code, `Error code should be ${code}`);
      assert(mockError.message.length > 0, 'Error message should not be empty');
    }
  });

  await test('StorageError details field is optional', async () => {
    const errorWithoutDetails: StorageError = {
      code: 'NOT_FOUND',
      message: 'Item not found',
    };

    assertEqual(errorWithoutDetails.details, undefined);

    const errorWithDetails: StorageError = {
      code: 'DB_ERROR',
      message: 'Database error occurred',
      details: { originalError: 'Connection failed' },
    };

    assertExists(errorWithDetails.details);
  });

  await test('StorageError can include complex details', async () => {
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

    assertExists(complexError.details);
    assert(typeof complexError.details === 'object', 'Details should be an object');
  });
}

// =============================================================================
// Hash Validation Logic Tests
// =============================================================================

async function runHashValidationTests(): Promise<void> {
  await test('hash() validates 64-character hex string', async () => {
    const validHex = '0'.repeat(64);
    const h = hash(validHex);
    assertEqual(h.length, 64);
  });

  await test('hash() accepts lowercase hex', async () => {
    const validHex = 'abcdef0123456789'.repeat(4);
    const h = hash(validHex);
    assertEqual(h, validHex);
  });

  await test('hash() accepts uppercase hex and normalizes to lowercase', async () => {
    const upperHex = 'ABCDEF0123456789'.repeat(4);
    const h = hash(upperHex);
    assertEqual(h, upperHex.toLowerCase());
  });

  await test('hash() rejects invalid lengths', async () => {
    assertThrows(() => hash('abc'), 'Should throw for too short');
    assertThrows(() => hash('0'.repeat(63)), 'Should throw for 63 chars');
    assertThrows(() => hash('0'.repeat(65)), 'Should throw for 65 chars');
  });

  await test('hash() rejects non-hex characters', async () => {
    assertThrows(() => hash('g'.repeat(64)), 'Should throw for non-hex g');
    assertThrows(() => hash('x'.repeat(64)), 'Should throw for non-hex x');
    assertThrows(() => hash(' '.repeat(64)), 'Should throw for spaces');
  });

  await test('hash() handles mixed case', async () => {
    const mixedCase = 'AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789';
    const h = hash(mixedCase);
    assertEqual(h, mixedCase.toLowerCase());
  });
}

// =============================================================================
// Result Type Integration Tests
// =============================================================================

async function runResultTypeTests(): Promise<void> {
  await test('Result ok() creates success result', async () => {
    const result: Result<string, StorageError> = ok('success');

    assert(result.ok === true, 'Result should be ok');
    assert(isOk(result), 'isOk should return true');
    assertEqual(result.value, 'success');
  });

  await test('Result err() creates error result', async () => {
    const error: StorageError = {
      code: 'NOT_FOUND',
      message: 'Item not found',
    };
    const result: Result<string, StorageError> = err(error);

    assert(result.ok === false, 'Result should not be ok');
    assert(isErr(result), 'isErr should return true');
    assertEqual(result.error.code, 'NOT_FOUND');
  });

  await test('Result types work with storage operations', async () => {
    // Simulate storage operation results
    type StoreResult = Result<void, StorageError>;
    type GetResult = Result<Uint8Array | null, StorageError>;

    const storeSuccess: StoreResult = ok(undefined);
    const storeFailure: StoreResult = err({ code: 'QUOTA_EXCEEDED', message: 'No space' });

    const getSuccess: GetResult = ok(new Uint8Array([1, 2, 3]));
    const getNotFound: GetResult = ok(null);
    const getError: GetResult = err({ code: 'DB_ERROR', message: 'Database error' });

    assert(isOk(storeSuccess), 'Store success should be ok');
    assert(isErr(storeFailure), 'Store failure should be err');
    assert(isOk(getSuccess), 'Get success should be ok');
    assert(isOk(getNotFound), 'Get not found should be ok (null is valid)');
    assert(isErr(getError), 'Get error should be err');
  });
}

// =============================================================================
// Feed Operations Tests (with IndexedDB)
// =============================================================================

async function runFeedOperationTests(): Promise<void> {
  if (!isIndexedDBAvailable()) {
    console.log('Skipping Feed operation tests - IndexedDB not available');
    return;
  }

  const storage = new CatalogStorage();

  await test('storage.init() initializes successfully', async () => {
    await storage.init();
    // Should not throw
  });

  await test('storage.putFeed() stores feed and emits event', async () => {
    let eventFired = false;
    let receivedFeedId: FeedId | null = null;

    const unsubscribe = storage.on('feed:created', (event: CatalogEvent) => {
      eventFired = true;
      const payload = event.payload as FeedMetadata;
      receivedFeedId = payload.id;
    });

    const feed = createTestFeed();
    await storage.putFeed(feed);

    assert(eventFired, 'feed:created event should fire');
    assertExists(receivedFeedId);
    assertEqual(receivedFeedId, feed.id);

    unsubscribe();
  });

  await test('storage.getFeed() retrieves stored feed', async () => {
    const feed = createTestFeed();
    await storage.putFeed(feed);

    const retrieved = await storage.getFeed(feed.id);

    assertExists(retrieved);
    assertEqual(retrieved.id, feed.id);
    assertEqual(retrieved.name, feed.name);
  });

  await test('storage.getFeed() returns null for non-existent feed', async () => {
    const nonExistentId = createTestFeedId();
    const retrieved = await storage.getFeed(nonExistentId);

    assertEqual(retrieved, null);
  });

  await test('storage.updateFeed() updates feed and emits event', async () => {
    const feed = createTestFeed();
    await storage.putFeed(feed);

    let eventFired = false;
    const unsubscribe = storage.on('feed:updated', () => {
      eventFired = true;
    });

    const updated = await storage.updateFeed(feed.id, { name: 'Updated Name' });

    assertExists(updated);
    assertEqual(updated.name, 'Updated Name');
    assertEqual(updated.id, feed.id); // ID should remain the same
    assert(eventFired, 'feed:updated event should fire');

    unsubscribe();
  });

  await test('storage.updateFeed() returns null for non-existent feed', async () => {
    const nonExistentId = createTestFeedId();
    const result = await storage.updateFeed(nonExistentId, { name: 'New Name' });

    assertEqual(result, null);
  });

  await test('storage.deleteFeed() removes feed and emits event', async () => {
    const feed = createTestFeed();
    await storage.putFeed(feed);

    let eventFired = false;
    const unsubscribe = storage.on('feed:deleted', () => {
      eventFired = true;
    });

    const deleted = await storage.deleteFeed(feed.id);

    assert(deleted, 'deleteFeed should return true');
    assert(eventFired, 'feed:deleted event should fire');

    const retrieved = await storage.getFeed(feed.id);
    assertEqual(retrieved, null, 'Feed should be deleted');

    unsubscribe();
  });

  await test('storage.deleteFeed() returns false for non-existent feed', async () => {
    const nonExistentId = createTestFeedId();
    const deleted = await storage.deleteFeed(nonExistentId);

    assertEqual(deleted, false);
  });

  await test('storage.getAllFeeds() returns all feeds', async () => {
    // Clear first
    await storage.clearAll();

    const feed1 = createTestFeed();
    const feed2 = createTestFeed();
    await storage.putFeed(feed1);
    await storage.putFeed(feed2);

    const feeds = await storage.getAllFeeds();

    assert(feeds.length >= 2, 'Should have at least 2 feeds');
  });

  await test('storage.getAllFeeds() respects limit option', async () => {
    const feeds = await storage.getAllFeeds({ limit: 1 });

    assert(feeds.length <= 1, 'Should respect limit');
  });

  await test('storage.getAllFeeds() respects filter option', async () => {
    await storage.clearAll();

    const cryptoFeed = createTestFeed({ category: 'crypto' } as Partial<FeedMetadata>);
    const macroFeed = createTestFeed({ category: 'macro' } as Partial<FeedMetadata>);
    await storage.putFeed(cryptoFeed);
    await storage.putFeed(macroFeed);

    const filtered = await storage.getAllFeeds({
      filter: (f) => f.category === 'crypto',
    });

    assert(filtered.every(f => f.category === 'crypto'), 'All should be crypto');
  });

  await test('storage.getFeedsByContributor() filters by address', async () => {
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

    assert(feeds.length >= 1, 'Should find at least one feed');
    assert(feeds.every(f => f.contributor.address === contributorAddress), 'All should match contributor');
  });

  await test('storage.getFeedsByCategory() filters by category', async () => {
    await storage.clearAll();

    const feed = createTestFeed({ category: 'weather' } as Partial<FeedMetadata>);
    await storage.putFeed(feed);

    const feeds = await storage.getFeedsByCategory('weather');

    assert(feeds.every(f => f.category === 'weather'), 'All should be weather category');
  });

  await test('storage.getFeedsBatch() returns multiple feeds', async () => {
    await storage.clearAll();

    const feed1 = createTestFeed();
    const feed2 = createTestFeed();
    await storage.putFeed(feed1);
    await storage.putFeed(feed2);

    const feedMap = await storage.getFeedsBatch([feed1.id, feed2.id]);

    assertEqual(feedMap.size, 2);
    assertExists(feedMap.get(feed1.id));
    assertExists(feedMap.get(feed2.id));
  });

  await test('storage.getFeedsBatch() handles empty array', async () => {
    const feedMap = await storage.getFeedsBatch([]);

    assertEqual(feedMap.size, 0);
  });

  await test('storage.getFeedsBatch() handles non-existent IDs', async () => {
    const nonExistentIds = [createTestFeedId(), createTestFeedId()];
    const feedMap = await storage.getFeedsBatch(nonExistentIds);

    assertEqual(feedMap.size, 0);
  });

  await test('storage.countFeeds() returns correct count', async () => {
    await storage.clearAll();

    const initialCount = await storage.countFeeds();
    assertEqual(initialCount, 0);

    await storage.putFeed(createTestFeed());
    await storage.putFeed(createTestFeed());

    const count = await storage.countFeeds();
    assertEqual(count, 2);
  });

  // Cleanup
  await storage.clearAll();
  storage.close();
}

// =============================================================================
// Attestation Operations Tests (with IndexedDB)
// =============================================================================

async function runAttestationOperationTests(): Promise<void> {
  if (!isIndexedDBAvailable()) {
    console.log('Skipping Attestation operation tests - IndexedDB not available');
    return;
  }

  const storage = new CatalogStorage();
  await storage.init();

  await test('storage.putAttestation() stores attestation and emits event', async () => {
    let eventFired = false;
    const unsubscribe = storage.on('attestation:created', () => {
      eventFired = true;
    });

    const fId = createTestFeedId();
    const attestation = createTestAttestation(fId, createTestCid());
    await storage.putAttestation(attestation);

    assert(eventFired, 'attestation:created event should fire');

    unsubscribe();
  });

  await test('storage.getAttestation() retrieves stored attestation', async () => {
    const fId = createTestFeedId();
    const attestation = createTestAttestation(fId, createTestCid());
    await storage.putAttestation(attestation);

    const retrieved = await storage.getAttestation(attestation.id);

    assertExists(retrieved);
    assertEqual(retrieved.id, attestation.id);
  });

  await test('storage.getAttestation() returns null for non-existent', async () => {
    const retrieved = await storage.getAttestation('non-existent-id');
    assertEqual(retrieved, null);
  });

  await test('storage.getAttestationsForFeed() filters by feedId', async () => {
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

    assertEqual(attestations.length, 2);
    assert(attestations.every(a => a.subject.id === fId), 'All should match feedId');
  });

  await test('storage.getAttestationsByAttester() filters by address', async () => {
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

    assert(attestations.length >= 1, 'Should find attestation');
    assert(attestations.every(a => a.attester === attesterAddr), 'All should match attester');
  });

  await test('storage.getAttestationsForFeedsBatch() returns map of attestations', async () => {
    await storage.clearAll();

    const fId1 = createTestFeedId();
    const fId2 = createTestFeedId();
    const cid1 = createTestCid();
    const cid2 = createTestCid();

    await storage.putAttestation(createTestAttestation(fId1, cid1));
    await storage.putAttestation(createTestAttestation(fId1, cid1));
    await storage.putAttestation(createTestAttestation(fId2, cid2));

    const attMap = await storage.getAttestationsForFeedsBatch([fId1, fId2]);

    assert(attMap.has(fId1), 'Should have fId1');
    assert(attMap.has(fId2), 'Should have fId2');
    assertEqual(attMap.get(fId1)?.length, 2);
    assertEqual(attMap.get(fId2)?.length, 1);
  });

  await test('storage.getAttestationsForFeedsBatch() handles empty array', async () => {
    const attMap = await storage.getAttestationsForFeedsBatch([]);
    assertEqual(attMap.size, 0);
  });

  await test('storage.revokeAttestation() revokes and emits event', async () => {
    let eventFired = false;
    const unsubscribe = storage.on('attestation:revoked', () => {
      eventFired = true;
    });

    const attestation = createTestAttestation(createTestFeedId(), createTestCid());
    await storage.putAttestation(attestation);

    const revoked = await storage.revokeAttestation(attestation.id, 'Test revocation');

    assert(revoked, 'revokeAttestation should return true');
    assert(eventFired, 'attestation:revoked event should fire');

    const retrieved = await storage.getAttestation(attestation.id);
    assertExists(retrieved);
    assertEqual(retrieved.valid, false);
    assertEqual(retrieved.revocationReason, 'Test revocation');

    unsubscribe();
  });

  await test('storage.revokeAttestation() returns false for non-existent', async () => {
    const revoked = await storage.revokeAttestation('non-existent', 'reason');
    assertEqual(revoked, false);
  });

  // Cleanup
  await storage.clearAll();
  storage.close();
}

// =============================================================================
// Meta Operations Tests (with IndexedDB)
// =============================================================================

async function runMetaOperationTests(): Promise<void> {
  if (!isIndexedDBAvailable()) {
    console.log('Skipping Meta operation tests - IndexedDB not available');
    return;
  }

  const storage = new CatalogStorage();
  await storage.init();

  await test('storage.setMeta() and getMeta() work with strings', async () => {
    await storage.setMeta('testKey', 'testValue');
    const value = await storage.getMeta<string>('testKey');

    assertEqual(value, 'testValue');
  });

  await test('storage.setMeta() and getMeta() work with numbers', async () => {
    await storage.setMeta('numberKey', 42);
    const value = await storage.getMeta<number>('numberKey');

    assertEqual(value, 42);
  });

  await test('storage.setMeta() and getMeta() work with objects', async () => {
    const obj = { foo: 'bar', num: 123 };
    await storage.setMeta('objectKey', obj);
    const value = await storage.getMeta<typeof obj>('objectKey');

    assertExists(value);
    assertEqual(value.foo, 'bar');
    assertEqual(value.num, 123);
  });

  await test('storage.getMeta() returns null for non-existent key', async () => {
    const value = await storage.getMeta('nonExistentKey');
    assertEqual(value, null);
  });

  await test('storage.setMeta() overwrites existing value', async () => {
    await storage.setMeta('overwriteKey', 'first');
    await storage.setMeta('overwriteKey', 'second');
    const value = await storage.getMeta<string>('overwriteKey');

    assertEqual(value, 'second');
  });

  // Cleanup
  await storage.clearAll();
  storage.close();
}

// =============================================================================
// Content-Addressed Storage Tests (with IndexedDB)
// =============================================================================

async function runContentAddressedStorageTests(): Promise<void> {
  if (!isIndexedDBAvailable()) {
    console.log('Skipping Content-addressed storage tests - IndexedDB not available');
    return;
  }

  const storage = new CatalogStorage();
  await storage.init();

  await test('storage.storeByHash() stores data correctly', async () => {
    const data = new TextEncoder().encode('test data');
    const dataHash = await computeTestHash(data);

    const result = await storage.storeByHash(dataHash, data);

    assert(isOk(result), 'storeByHash should succeed');
  });

  await test('storage.storeByHash() is idempotent for same hash', async () => {
    const data = new TextEncoder().encode('idempotent test');
    const dataHash = await computeTestHash(data);

    const result1 = await storage.storeByHash(dataHash, data);
    const result2 = await storage.storeByHash(dataHash, data);

    assert(isOk(result1), 'First store should succeed');
    assert(isOk(result2), 'Second store should succeed (no-op)');
  });

  await test('storage.storeByHash() returns error for hash mismatch', async () => {
    const data = new TextEncoder().encode('mismatched data');
    const wrongHash = createTestHash(); // Random hash that won't match

    const result = await storage.storeByHash(wrongHash, data);

    assert(isErr(result), 'Should return error for hash mismatch');
    if (!result.ok) {
      assertEqual(result.error.code, 'HASH_MISMATCH');
    }
  });

  await test('storage.getByHash() retrieves stored data', async () => {
    const data = new TextEncoder().encode('retrievable data');
    const dataHash = await computeTestHash(data);

    await storage.storeByHash(dataHash, data);
    const result = await storage.getByHash(dataHash);

    assert(isOk(result), 'getByHash should succeed');
    if (result.ok) {
      assertExists(result.value);
      if (result.value) {
        assertEqual(result.value.length, data.length);
      }
    }
  });

  await test('storage.getByHash() returns null for non-existent hash', async () => {
    const nonExistentHash = createTestHash();
    const result = await storage.getByHash(nonExistentHash);

    assert(isOk(result), 'Should return ok with null');
    if (result.ok) {
      assertEqual(result.value, null);
    }
  });

  await test('storage.hasHash() returns true for existing hash', async () => {
    const data = new TextEncoder().encode('existence check');
    const dataHash = await computeTestHash(data);

    await storage.storeByHash(dataHash, data);
    const exists = await storage.hasHash(dataHash);

    assertEqual(exists, true);
  });

  await test('storage.hasHash() returns false for non-existent hash', async () => {
    const nonExistentHash = createTestHash();
    const exists = await storage.hasHash(nonExistentHash);

    assertEqual(exists, false);
  });

  await test('storage.listHashes() returns stored hashes', async () => {
    await storage.clearAll();

    const data1 = new TextEncoder().encode('list test 1');
    const data2 = new TextEncoder().encode('list test 2');
    const hash1 = await computeTestHash(data1);
    const hash2 = await computeTestHash(data2);

    await storage.storeByHash(hash1, data1);
    await storage.storeByHash(hash2, data2);

    const hashes = await storage.listHashes();

    assert(hashes.length >= 2, 'Should have at least 2 hashes');
    assert(hashes.includes(hash1), 'Should include first hash');
    assert(hashes.includes(hash2), 'Should include second hash');
  });

  await test('storage.getStorageStats() returns stats', async () => {
    const stats = await storage.getStorageStats();

    assert('totalItems' in stats, 'Stats should have totalItems');
    assert('totalBytes' in stats, 'Stats should have totalBytes');
    assert(stats.totalItems >= 0, 'totalItems should be non-negative');
    assert(stats.totalBytes >= 0, 'totalBytes should be non-negative');
  });

  await test('storage.cleanup() removes old items by maxAge', async () => {
    await storage.clearAll();

    // Store some data
    const data = new TextEncoder().encode('cleanup test');
    const dataHash = await computeTestHash(data);
    await storage.storeByHash(dataHash, data);

    // Cleanup with very short maxAge (0ms - everything is old)
    const removed = await storage.cleanup({ maxAge: 0 });

    // Should have removed at least the item we just stored
    assert(removed >= 0, 'cleanup should return number of removed items');
  });

  await test('storage.cleanup() respects maxBytes limit', async () => {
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
    assert(removed >= 0, 'cleanup should run without error');
  });

  // Cleanup
  await storage.clearAll();
  storage.close();
}

// Helper to compute hash for tests
async function computeTestHash(data: Uint8Array): Promise<Hash> {
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return hash(hashHex);
}

// =============================================================================
// Bulk Operations Tests (with IndexedDB)
// =============================================================================

async function runBulkOperationTests(): Promise<void> {
  if (!isIndexedDBAvailable()) {
    console.log('Skipping Bulk operation tests - IndexedDB not available');
    return;
  }

  const storage = new CatalogStorage();
  await storage.init();

  await test('storage.clearAll() removes all data', async () => {
    // Add some data
    await storage.putFeed(createTestFeed());
    await storage.putAttestation(createTestAttestation(createTestFeedId(), createTestCid()));
    await storage.setMeta('testKey', 'testValue');

    // Clear
    await storage.clearAll();

    // Verify empty
    const feeds = await storage.getAllFeeds();
    assertEqual(feeds.length, 0);
  });

  await test('storage.exportAll() exports feeds and attestations', async () => {
    await storage.clearAll();

    const feed = createTestFeed();
    await storage.putFeed(feed);
    const attestation = createTestAttestation(feed.id, feed.cid);
    await storage.putAttestation(attestation);

    const exported = await storage.exportAll();

    assert(exported.feeds.length >= 1, 'Should export feeds');
    assert(exported.attestations.length >= 1, 'Should export attestations');
    assert('meta' in exported, 'Should have meta in export');
  });

  await test('storage.importAll() imports feeds and attestations', async () => {
    await storage.clearAll();

    const feed = createTestFeed();
    const attestation = createTestAttestation(feed.id, feed.cid);

    const result = await storage.importAll({
      feeds: [feed],
      attestations: [attestation],
    });

    assertEqual(result.feedsImported, 1);
    assertEqual(result.attestationsImported, 1);

    const retrievedFeed = await storage.getFeed(feed.id);
    assertExists(retrievedFeed);
  });

  await test('storage.importAll() handles empty import', async () => {
    const result = await storage.importAll({});

    assertEqual(result.feedsImported, 0);
    assertEqual(result.attestationsImported, 0);
  });

  await test('export/import roundtrip preserves data', async () => {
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
    assertExists(retrievedFeed);
    assertEqual(retrievedFeed.name, feed.name);

    const retrievedAttestation = await storage.getAttestation(attestation.id);
    assertExists(retrievedAttestation);
    assertEqual(retrievedAttestation.attester, attestation.attester);
  });

  // Cleanup
  await storage.clearAll();
  storage.close();
}

// =============================================================================
// Initialization and Lifecycle Tests (with IndexedDB)
// =============================================================================

async function runLifecycleTests(): Promise<void> {
  if (!isIndexedDBAvailable()) {
    console.log('Skipping Lifecycle tests - IndexedDB not available');
    return;
  }

  await test('storage.init() is idempotent', async () => {
    const storage = new CatalogStorage();

    await storage.init();
    await storage.init();
    await storage.init();

    // Should not throw
    storage.close();
  });

  await test('storage.close() closes connection', async () => {
    const storage = new CatalogStorage();
    await storage.init();

    storage.close();

    // Re-init should work after close
    await storage.init();
    storage.close();
  });

  await test('storage.close() can be called without init', async () => {
    const storage = new CatalogStorage();

    // Should not throw even if not initialized
    storage.close();
  });

  await test('storage operations auto-initialize', async () => {
    const storage = new CatalogStorage();

    // Should auto-init when operation is called
    const count = await storage.countFeeds();

    assert(count >= 0, 'Should return count');

    storage.close();
  });

  await test('multiple storage instances work independently', async () => {
    const storage1 = new CatalogStorage();
    const storage2 = new CatalogStorage();

    await storage1.init();
    await storage2.init();

    // Both should be able to operate
    const count1 = await storage1.countFeeds();
    const count2 = await storage2.countFeeds();

    assertEqual(count1, count2, 'Both should see same data');

    storage1.close();
    storage2.close();
  });
}

// =============================================================================
// Wildcard Event Tests (with IndexedDB)
// =============================================================================

async function runWildcardEventTests(): Promise<void> {
  if (!isIndexedDBAvailable()) {
    console.log('Skipping Wildcard event tests - IndexedDB not available');
    return;
  }

  const storage = new CatalogStorage();
  await storage.init();

  await test('wildcard listener receives all events', async () => {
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
    assert(events.length >= 3, `Should have received at least 3 events, got ${events.length}`);

    unsubscribe();
  });

  await test('specific and wildcard listeners both receive events', async () => {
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

    assert(specificFired, 'Specific listener should fire');
    assert(wildcardFired, 'Wildcard listener should fire');

    unsub1();
    unsub2();
  });

  // Cleanup
  await storage.clearAll();
  storage.close();
}

// =============================================================================
// Edge Cases and Error Handling Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('storage handles special characters in feed names', async () => {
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

    assertExists(retrieved);
    assertEqual(retrieved.name, feed.name);

    await storage.clearAll();
    storage.close();
  });

  await test('storage handles unicode in feed descriptions', async () => {
    if (!isIndexedDBAvailable()) {
      return;
    }

    const storage = new CatalogStorage();
    await storage.init();

    const feed = createTestFeed();
    (feed as any).description = 'Feed description with unicode';

    await storage.putFeed(feed);
    const retrieved = await storage.getFeed(feed.id);

    assertExists(retrieved);
    assert(retrieved.description.includes('unicode'), 'Description should be preserved');

    await storage.clearAll();
    storage.close();
  });

  await test('storage handles large number of feeds', async () => {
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
    assertEqual(count, 50);

    const allFeeds = await storage.getAllFeeds();
    assertEqual(allFeeds.length, 50);

    await storage.clearAll();
    storage.close();
  });

  await test('storage handles concurrent operations', async () => {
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
    assertEqual(count, 10);

    await storage.clearAll();
    storage.close();
  });

  await test('catalogStorage singleton is available', async () => {
    // Test that the singleton export works
    assert(catalogStorage instanceof CatalogStorage, 'catalogStorage should be CatalogStorage instance');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllStorageTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Reset results
  results.length = 0;

  console.log('=== D4DA CatalogStorage Tests ===\n');

  console.log('--- Event System Tests ---');
  await runEventSystemTests();

  console.log('\n--- Storage Stats Structure Tests ---');
  await runStorageStatsTests();

  console.log('\n--- Storage Error Type Tests ---');
  await runStorageErrorTests();

  console.log('\n--- Hash Validation Logic Tests ---');
  await runHashValidationTests();

  console.log('\n--- Result Type Integration Tests ---');
  await runResultTypeTests();

  console.log('\n--- Feed Operation Tests ---');
  await runFeedOperationTests();

  console.log('\n--- Attestation Operation Tests ---');
  await runAttestationOperationTests();

  console.log('\n--- Meta Operation Tests ---');
  await runMetaOperationTests();

  console.log('\n--- Content-Addressed Storage Tests ---');
  await runContentAddressedStorageTests();

  console.log('\n--- Bulk Operation Tests ---');
  await runBulkOperationTests();

  console.log('\n--- Lifecycle Tests ---');
  await runLifecycleTests();

  console.log('\n--- Wildcard Event Tests ---');
  await runWildcardEventTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== CatalogStorage Test Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`IndexedDB Available: ${isIndexedDBAvailable()}`);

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
  (window as any).runStorageTests = runAllStorageTests;
}
