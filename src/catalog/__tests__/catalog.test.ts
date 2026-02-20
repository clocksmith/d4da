/**
 * Catalog Integration Tests
 *
 * These tests verify the catalog layer works correctly.
 * Run in browser context (IndexedDB required).
 */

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

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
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

// =============================================================================
// Type Tests
// =============================================================================

async function runTypeTests(): Promise<void> {
  await test('feedId() validates UUID format', async () => {
    // Valid UUID
    const valid = feedId('550e8400-e29b-41d4-a716-446655440000');
    assertEqual(valid, '550e8400-e29b-41d4-a716-446655440000');

    // Invalid UUID should throw
    let threw = false;
    try {
      feedId('not-a-uuid');
    } catch {
      threw = true;
    }
    assert(threw, 'Should throw for invalid UUID');
  });

  await test('address() validates Ethereum format', async () => {
    const valid = address('0x1234567890abcdef1234567890abcdef12345678');
    assert(valid.startsWith('0x'), 'Should be lowercase with 0x prefix');

    let threw = false;
    try {
      address('invalid');
    } catch {
      threw = true;
    }
    assert(threw, 'Should throw for invalid address');
  });

  await test('generateFeedId() creates valid UUIDs', async () => {
    const id1 = generateFeedId();
    const id2 = generateFeedId();

    assert(id1 !== id2, 'Should generate unique IDs');
    assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id1), 'Should be valid UUID v4');
  });

  await test('validateFeedMetadata() catches errors', async () => {
    // Empty feed should have errors
    const result1 = validateFeedMetadata({});
    assert(!result1.valid, 'Empty feed should be invalid');
    assert(result1.errors.length > 0, 'Should have validation errors');

    // Name too long
    const result2 = validateFeedMetadata({
      id: generateFeedId(),
      name: 'x'.repeat(101),
    });
    assert(!result2.valid, 'Long name should be invalid');
    assert(result2.errors.some((e) => e.field === 'name'), 'Should have name error');
  });

  await test('createFeedMetadata() creates valid structure', async () => {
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

    assert(feed.id !== undefined, 'Should have ID');
    assert(feed.schemaVersion === 1, 'Should have schema version');
    assertEqual(feed.verification.level, 'unverified');
    assertEqual(feed.pricing.type, 'free');
  });
}

// =============================================================================
// Hashing Tests
// =============================================================================

async function runHashingTests(): Promise<void> {
  await test('sha256() hashes strings correctly', async () => {
    const h = await sha256('hello world');
    // Known SHA-256 of "hello world"
    assertEqual(
      h,
      'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'
    );
  });

  await test('sha256() handles Uint8Array', async () => {
    const data = new Uint8Array([104, 101, 108, 108, 111]); // "hello"
    const h = await sha256(data);
    assertEqual(
      h,
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    );
  });

  await test('hashJson() is deterministic', async () => {
    const obj1 = { b: 2, a: 1 };
    const obj2 = { a: 1, b: 2 };

    const h1 = await hashJson(obj1);
    const h2 = await hashJson(obj2);

    assertEqual(h1, h2, 'Same data in different order should produce same hash');
  });

  await test('hashMultiple() concatenates and hashes', async () => {
    const h1 = await hashMultiple('hello', ' ', 'world');
    const h2 = await sha256('hello world');

    assertEqual(h1, h2, 'Concatenated hash should match direct hash');
  });
}

// =============================================================================
// Storage Tests
// =============================================================================

async function runStorageTests(): Promise<void> {
  // Use fresh storage instance for isolation
  const storage = new CatalogStorage();

  await test('storage.init() initializes IndexedDB', async () => {
    await storage.init();
    // Should not throw
  });

  await test('storage.putFeed() and getFeed() work', async () => {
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
    assertExists(retrieved);
    assertEqual(retrieved.name, 'Storage Test Feed');
  });

  await test('storage.updateFeed() updates fields', async () => {
    const feeds = await storage.getAllFeeds({ limit: 1 });
    assertExists(feeds[0]);

    const updated = await storage.updateFeed(feeds[0].id, {
      name: 'Updated Name',
    });

    assertExists(updated);
    assertEqual(updated.name, 'Updated Name');
  });

  await test('storage.deleteFeed() removes feed', async () => {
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
    assert(deleted, 'Should return true');

    const retrieved = await storage.getFeed(feed.id);
    assert(retrieved === null, 'Should be null after deletion');
  });

  await test('storage events fire correctly', async () => {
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
    assert(eventFired, 'Event should have fired');

    unsubscribe();
  });

  // Cleanup
  await storage.clearAll();
  storage.close();
}

// =============================================================================
// Catalog API Tests
// =============================================================================

async function runCatalogTests(): Promise<void> {
  // Use fresh catalog instance
  const testCatalog = new DataCatalog(new CatalogStorage());
  await testCatalog.init();

  const testAddress = createTestAddress();

  await test('catalog.publish() creates feed', async () => {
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

    assertExists(result.feed);
    assertEqual(result.feed.name, 'Bitcoin Price');
    assertEqual(result.feed.contributor.address, testAddress);
  });

  await test('catalog.search() finds feeds by text', async () => {
    const result = await testCatalog.search({ query: 'bitcoin' });
    assert(result.feeds.length > 0, 'Should find bitcoin feed');
    assert(result.feeds[0].name.toLowerCase().includes('bitcoin'), 'Should match');
  });

  await test('catalog.search() filters by category', async () => {
    const result = await testCatalog.search({ category: 'crypto' });
    assert(result.feeds.length > 0, 'Should find crypto feeds');
    assert(result.feeds.every((f) => f.category === 'crypto'), 'All should be crypto');
  });

  await test('catalog.search() filters by tags', async () => {
    const result = await testCatalog.search({ tags: ['price'] });
    assert(result.feeds.length > 0, 'Should find feeds with price tag');
  });

  await test('catalog.getFeed() retrieves by ID', async () => {
    const searchResult = await testCatalog.search({ limit: 1 });
    assertExists(searchResult.feeds[0]);

    const feed = await testCatalog.getFeed(searchResult.feeds[0].id);
    assertExists(feed);
    assertEqual(feed.id, searchResult.feeds[0].id);
  });

  await test('catalog.updateFeed() updates with ownership check', async () => {
    const searchResult = await testCatalog.search({ limit: 1 });
    assertExists(searchResult.feeds[0]);

    // Should succeed with correct owner
    const updated = await testCatalog.updateFeed(
      searchResult.feeds[0].id,
      testAddress,
      { description: 'Updated description' }
    );
    assertEqual(updated.description, 'Updated description');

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
    assert(threw, 'Should throw UNAUTHORIZED for wrong owner');
  });

  await test('catalog.getStats() returns statistics', async () => {
    const stats = await testCatalog.getStats();
    assert(stats.totalFeeds > 0, 'Should have feeds');
    assert('crypto' in stats.feedsByCategory, 'Should have crypto category');
  });

  // Cleanup
  await testCatalog.clear();
}

// =============================================================================
// Portable Truth Tests
// =============================================================================

async function runPortableTruthTests(): Promise<void> {
  await test('createPortableTruthMetadata() creates valid metadata', async () => {
    const data = new TextEncoder().encode('test data');
    const metadata = await createPortableTruthMetadata({
      feedId: generateFeedId(),
      cid: createTestCid(),
      data: data.buffer,
      query: 'SELECT * FROM test',
    });

    assertExists(metadata.dataHash);
    assertExists(metadata.queryHash);
    assertEqual(metadata.version, '2.0.0');
  });

  await test('encode/decode Portable Truth roundtrips', async () => {
    const data = new TextEncoder().encode('test data');
    const original = await createPortableTruthMetadata({
      feedId: generateFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    const encoded = encodePortableTruthMetadata(original);
    const decoded = decodePortableTruthMetadata(encoded);

    assertExists(decoded);
    assertEqual(decoded.feedId, original.feedId);
    assertEqual(decoded.dataHash, original.dataHash);
  });

  await test('verifyPortableTruth() validates data integrity', async () => {
    const data = new TextEncoder().encode('original data');
    const metadata = await createPortableTruthMetadata({
      feedId: generateFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    // Same data should verify
    const result1 = await verifyPortableTruth(metadata, data.buffer);
    assert(result1.valid, 'Same data should verify');
    assert(result1.dataMatches, 'Hashes should match');

    // Different data should fail
    const differentData = new TextEncoder().encode('different data');
    const result2 = await verifyPortableTruth(metadata, differentData.buffer);
    assert(!result2.valid, 'Different data should fail');
    assert(!result2.dataMatches, 'Hashes should not match');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  console.log('=== D4DA Catalog Tests ===\n');

  console.log('--- Type Tests ---');
  await runTypeTests();

  console.log('\n--- Hashing Tests ---');
  await runHashingTests();

  console.log('\n--- Storage Tests ---');
  await runStorageTests();

  console.log('\n--- Catalog API Tests ---');
  await runCatalogTests();

  console.log('\n--- Portable Truth Tests ---');
  await runPortableTruthTests();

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
  (window as any).runCatalogTests = runAllTests;
}
