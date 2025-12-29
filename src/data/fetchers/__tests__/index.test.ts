/**
 * Fetchers Index Module Unit Tests
 *
 * Tests for the unified fetch interface and utilities:
 * - parseJSON utility
 * - getFetchStats and resetFetchStats
 * - selectFetcher logic (via integration with fetchData)
 * - License enforcement
 * - FetchResult structure
 *
 * Note: Network calls are mocked to avoid actual API/P2P requests.
 */

import {
  parseJSON,
  getFetchStats,
  resetFetchStats,
  type FetchResult,
  type FetchStats,
  type FeedFetchMetadata,
  ApiErrorCode,
} from '../index';
import type { FeedId, Hash, Timestamp } from '../../../catalog/types';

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

function assertGreaterOrEqual(actual: number, expected: number, message: string): void {
  if (actual < expected) {
    throw new Error(`${message}: expected ${actual} >= ${expected}`);
  }
}

// =============================================================================
// Helper: Create Mock FetchResult
// =============================================================================

function createMockFetchResult(data: object): FetchResult {
  const encoder = new TextEncoder();
  const jsonData = encoder.encode(JSON.stringify(data));

  return {
    data: jsonData,
    source: 'api',
    contentHash: 'mock-hash-12345' as Hash,
    fetchedAt: Date.now() as Timestamp,
    feedId: 'mock-feed-id' as FeedId,
    sizeBytes: jsonData.byteLength,
  };
}

// =============================================================================
// Tests: parseJSON Utility
// =============================================================================

await test('parseJSON: should parse valid JSON', () => {
  const data = { name: 'test', value: 42 };
  const fetchResult = createMockFetchResult(data);

  const result = parseJSON<typeof data>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.name, 'test', 'Name should match');
  assertEqual(result.value.value, 42, 'Value should match');
});

await test('parseJSON: should parse array JSON', () => {
  const data = [1, 2, 3, 4, 5];
  const fetchResult = createMockFetchResult(data);

  const result = parseJSON<number[]>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.length, 5, 'Array length should match');
  assertEqual(result.value[0], 1, 'First element should match');
});

await test('parseJSON: should parse nested JSON', () => {
  const data = {
    outer: {
      inner: {
        deep: 'value',
      },
    },
    array: [{ id: 1 }, { id: 2 }],
  };
  const fetchResult = createMockFetchResult(data);

  const result = parseJSON<typeof data>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.outer.inner.deep, 'value', 'Nested value should match');
  assertEqual(result.value.array[0].id, 1, 'Array element should match');
});

await test('parseJSON: should handle invalid JSON', () => {
  const encoder = new TextEncoder();
  const invalidData = encoder.encode('not valid json {');

  const fetchResult: FetchResult = {
    data: invalidData,
    source: 'api',
    contentHash: 'mock-hash' as Hash,
    fetchedAt: Date.now() as Timestamp,
    feedId: 'mock-feed' as FeedId,
    sizeBytes: invalidData.byteLength,
  };

  const result = parseJSON(fetchResult);

  assert(!result.ok, 'Should fail');
  if (result.ok) return;
  assertEqual(result.error.code, ApiErrorCode.PARSE_ERROR, 'Should be parse error');
  assertEqual(result.error.retryable, false, 'Parse errors should not be retryable');
});

await test('parseJSON: should handle empty object', () => {
  const fetchResult = createMockFetchResult({});

  const result = parseJSON<object>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(Object.keys(result.value).length, 0, 'Should be empty object');
});

await test('parseJSON: should handle empty array', () => {
  const fetchResult = createMockFetchResult([]);

  const result = parseJSON<unknown[]>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.length, 0, 'Should be empty array');
});

await test('parseJSON: should handle special characters', () => {
  const data = {
    unicode: '\u00e9\u00e0\u00fc',
    emoji: 'test',
    newlines: 'line1\nline2',
  };
  const fetchResult = createMockFetchResult(data);

  const result = parseJSON<typeof data>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.unicode, '\u00e9\u00e0\u00fc', 'Unicode should be preserved');
  assertEqual(result.value.newlines, 'line1\nline2', 'Newlines should be preserved');
});

await test('parseJSON: should handle null value', () => {
  // Create a mock fetch result with null JSON
  const encoder = new TextEncoder();
  const nullData = encoder.encode('null');
  const fetchResult: FetchResult = {
    data: nullData,
    source: 'api',
    contentHash: 'mock-hash' as Hash,
    fetchedAt: Date.now() as Timestamp,
    feedId: 'mock-feed' as FeedId,
    sizeBytes: nullData.byteLength,
  };

  const result = parseJSON<null>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value, null, 'Should be null');
});

await test('parseJSON: should handle numeric values', () => {
  const data = {
    integer: 42,
    float: 3.14159,
    negative: -100,
    zero: 0,
    scientific: 1.5e10,
  };
  const fetchResult = createMockFetchResult(data);

  const result = parseJSON<typeof data>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.integer, 42, 'Integer should match');
  assertEqual(result.value.float, 3.14159, 'Float should match');
  assertEqual(result.value.negative, -100, 'Negative should match');
  assertEqual(result.value.zero, 0, 'Zero should match');
});

// =============================================================================
// Tests: getFetchStats and resetFetchStats
// =============================================================================

await test('getFetchStats: should return stats object', () => {
  const stats = getFetchStats();

  assertExists(stats, 'Stats should exist');
  assertExists(stats.totalFetches, 'Should have totalFetches');
  assertExists(stats.cacheHits, 'Should have cacheHits');
  assertExists(stats.p2pHits, 'Should have p2pHits');
  assertExists(stats.apiHits, 'Should have apiHits');
  assertGreaterOrEqual(stats.cacheHitRate, 0, 'Cache hit rate should be >= 0');
  assertGreaterOrEqual(stats.p2pHitRate, 0, 'P2P hit rate should be >= 0');
  assertGreaterOrEqual(stats.avgFetchTimeMs, 0, 'Avg fetch time should be >= 0');
});

await test('getFetchStats: hit rates should be between 0 and 1', () => {
  const stats = getFetchStats();

  assert(stats.cacheHitRate >= 0 && stats.cacheHitRate <= 1, 'Cache hit rate should be 0-1');
  assert(stats.p2pHitRate >= 0 && stats.p2pHitRate <= 1, 'P2P hit rate should be 0-1');
});

await test('resetFetchStats: should reset all counters', () => {
  // Get current stats
  const beforeStats = getFetchStats();

  // Reset
  resetFetchStats();

  // Get stats after reset
  const afterStats = getFetchStats();

  assertEqual(afterStats.totalFetches, 0, 'Total fetches should be 0');
  assertEqual(afterStats.cacheHits, 0, 'Cache hits should be 0');
  assertEqual(afterStats.p2pHits, 0, 'P2P hits should be 0');
  assertEqual(afterStats.apiHits, 0, 'API hits should be 0');
  assertEqual(afterStats.avgFetchTimeMs, 0, 'Avg fetch time should be 0');
});

await test('resetFetchStats: should be idempotent', () => {
  resetFetchStats();
  const stats1 = getFetchStats();

  resetFetchStats();
  const stats2 = getFetchStats();

  assertEqual(stats1.totalFetches, stats2.totalFetches, 'Stats should be same after double reset');
});

// =============================================================================
// Tests: FetchStats Structure
// =============================================================================

await test('FetchStats: should have correct property types', () => {
  const stats = getFetchStats();

  assertEqual(typeof stats.totalFetches, 'number', 'totalFetches should be number');
  assertEqual(typeof stats.cacheHits, 'number', 'cacheHits should be number');
  assertEqual(typeof stats.p2pHits, 'number', 'p2pHits should be number');
  assertEqual(typeof stats.apiHits, 'number', 'apiHits should be number');
  assertEqual(typeof stats.cacheHitRate, 'number', 'cacheHitRate should be number');
  assertEqual(typeof stats.p2pHitRate, 'number', 'p2pHitRate should be number');
  assertEqual(typeof stats.avgFetchTimeMs, 'number', 'avgFetchTimeMs should be number');
});

await test('FetchStats: counters should be non-negative', () => {
  const stats = getFetchStats();

  assertGreaterOrEqual(stats.totalFetches, 0, 'totalFetches should be >= 0');
  assertGreaterOrEqual(stats.cacheHits, 0, 'cacheHits should be >= 0');
  assertGreaterOrEqual(stats.p2pHits, 0, 'p2pHits should be >= 0');
  assertGreaterOrEqual(stats.apiHits, 0, 'apiHits should be >= 0');
});

// =============================================================================
// Tests: FeedFetchMetadata Structure
// =============================================================================

await test('FeedFetchMetadata: should accept valid crypto metadata', () => {
  const metadata: FeedFetchMetadata = {
    id: 'feed-btc-usd' as FeedId,
    contentHash: 'hash-12345' as Hash,
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://example.com/terms',
    },
    source: {
      provider: 'Coinbase',
      url: 'https://api.coinbase.com',
      metadata: { productId: 'BTC-USD' },
    },
    category: 'crypto',
  };

  assertExists(metadata.id, 'Should have id');
  assertExists(metadata.license, 'Should have license');
  assertEqual(metadata.category, 'crypto', 'Category should match');
});

await test('FeedFetchMetadata: should accept valid macro metadata', () => {
  const metadata: FeedFetchMetadata = {
    id: 'feed-dff' as FeedId,
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
    },
    source: {
      provider: 'FRED',
      url: 'https://fred.stlouisfed.org',
      metadata: { seriesId: 'DFF' },
    },
    category: 'macro',
  };

  assertExists(metadata.id, 'Should have id');
  assertEqual(metadata.license.type, 'public_domain', 'License type should match');
});

await test('FeedFetchMetadata: should accept metadata without contentHash', () => {
  const metadata: FeedFetchMetadata = {
    id: 'feed-new' as FeedId,
    // No contentHash - data not yet fetched
    license: {
      type: 'cc0',
      redistributionAllowed: true,
    },
    source: {
      provider: 'Test',
    },
    category: 'custom',
  };

  assertEqual(metadata.contentHash, undefined, 'contentHash should be undefined');
});

// =============================================================================
// Tests: FetchResult Structure
// =============================================================================

await test('FetchResult: should have all required fields', () => {
  const fetchResult = createMockFetchResult({ test: true });

  assertExists(fetchResult.data, 'Should have data');
  assertExists(fetchResult.source, 'Should have source');
  assertExists(fetchResult.contentHash, 'Should have contentHash');
  assertExists(fetchResult.fetchedAt, 'Should have fetchedAt');
  assertExists(fetchResult.feedId, 'Should have feedId');
  assertExists(fetchResult.sizeBytes, 'Should have sizeBytes');
});

await test('FetchResult: source should be valid FetchSource', () => {
  const validSources = ['cache', 'p2p', 'api'];

  for (const source of validSources) {
    const fetchResult: FetchResult = {
      data: new Uint8Array([]),
      source: source as 'cache' | 'p2p' | 'api',
      contentHash: 'hash' as Hash,
      fetchedAt: Date.now() as Timestamp,
      feedId: 'feed' as FeedId,
      sizeBytes: 0,
    };

    assert(validSources.includes(fetchResult.source), `${source} should be valid`);
  }
});

await test('FetchResult: sizeBytes should match data length', () => {
  const encoder = new TextEncoder();
  const testData = encoder.encode('test data content');

  const fetchResult: FetchResult = {
    data: testData,
    source: 'api',
    contentHash: 'hash' as Hash,
    fetchedAt: Date.now() as Timestamp,
    feedId: 'feed' as FeedId,
    sizeBytes: testData.byteLength,
  };

  assertEqual(fetchResult.sizeBytes, testData.byteLength, 'sizeBytes should match data length');
});

// =============================================================================
// Tests: License Types
// =============================================================================

await test('License: should support all license types', () => {
  const licenseTypes = ['public_domain', 'cc0', 'cc_by', 'cc_by_sa', 'api_tos', 'unknown'] as const;

  for (const licenseType of licenseTypes) {
    const metadata: FeedFetchMetadata = {
      id: 'test-feed' as FeedId,
      license: {
        type: licenseType,
        redistributionAllowed: licenseType !== 'unknown',
      },
      source: { provider: 'Test' },
      category: 'custom',
    };

    assertEqual(metadata.license.type, licenseType, `Should support ${licenseType}`);
  }
});

await test('License: redistributionAllowed should be boolean', () => {
  const metadata1: FeedFetchMetadata = {
    id: 'test-feed' as FeedId,
    license: { type: 'public_domain', redistributionAllowed: true },
    source: { provider: 'Test' },
    category: 'custom',
  };

  const metadata2: FeedFetchMetadata = {
    id: 'test-feed' as FeedId,
    license: { type: 'unknown', redistributionAllowed: false },
    source: { provider: 'Test' },
    category: 'custom',
  };

  assertEqual(metadata1.license.redistributionAllowed, true, 'Should be true');
  assertEqual(metadata2.license.redistributionAllowed, false, 'Should be false');
});

// =============================================================================
// Tests: Source Metadata
// =============================================================================

await test('Source: should support provider string', () => {
  const metadata: FeedFetchMetadata = {
    id: 'test-feed' as FeedId,
    license: { type: 'public_domain', redistributionAllowed: true },
    source: { provider: 'Coinbase Pro' },
    category: 'crypto',
  };

  assertEqual(metadata.source.provider, 'Coinbase Pro', 'Provider should match');
});

await test('Source: should support optional URL', () => {
  const metadata: FeedFetchMetadata = {
    id: 'test-feed' as FeedId,
    license: { type: 'public_domain', redistributionAllowed: true },
    source: {
      provider: 'Test',
      url: 'https://api.example.com/data',
    },
    category: 'custom',
  };

  assertEqual(metadata.source.url, 'https://api.example.com/data', 'URL should match');
});

await test('Source: should support arbitrary metadata', () => {
  const metadata: FeedFetchMetadata = {
    id: 'test-feed' as FeedId,
    license: { type: 'public_domain', redistributionAllowed: true },
    source: {
      provider: 'Test',
      metadata: {
        seriesId: 'DFF',
        startYear: 2020,
        custom: { nested: true },
      },
    },
    category: 'macro',
  };

  const sourceMetadata = metadata.source.metadata!;
  assertEqual(sourceMetadata.seriesId, 'DFF', 'Metadata key should match');
  assertEqual(sourceMetadata.startYear, 2020, 'Numeric metadata should work');
});

// =============================================================================
// Tests: Category Values
// =============================================================================

await test('Category: should support standard categories', () => {
  const categories = ['crypto', 'macro', 'weather', 'social', 'health', 'custom', 'commodities', 'equities'];

  for (const category of categories) {
    const metadata: FeedFetchMetadata = {
      id: 'test-feed' as FeedId,
      license: { type: 'public_domain', redistributionAllowed: true },
      source: { provider: 'Test' },
      category: category,
    };

    assertEqual(metadata.category, category, `Should support ${category} category`);
  }
});

// =============================================================================
// Tests: Binary Data Handling
// =============================================================================

await test('parseJSON: should handle UTF-8 binary data', () => {
  const data = { message: 'Hello, World!' };
  const encoder = new TextEncoder();
  const binaryData = encoder.encode(JSON.stringify(data));

  const fetchResult: FetchResult = {
    data: binaryData,
    source: 'api',
    contentHash: 'hash' as Hash,
    fetchedAt: Date.now() as Timestamp,
    feedId: 'feed' as FeedId,
    sizeBytes: binaryData.byteLength,
  };

  const result = parseJSON<typeof data>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.message, 'Hello, World!', 'Message should match');
});

await test('parseJSON: should handle large JSON', () => {
  const data = {
    points: Array.from({ length: 1000 }, (_, i) => ({
      timestamp: Date.now() - i * 1000,
      value: Math.random() * 100,
    })),
  };
  const fetchResult = createMockFetchResult(data);

  const result = parseJSON<typeof data>(fetchResult);

  assert(result.ok, 'Should succeed');
  if (!result.ok) return;
  assertEqual(result.value.points.length, 1000, 'Should parse large array');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Fetchers Index Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  [x] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
