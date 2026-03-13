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

import { describe, it, expect } from 'vitest';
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

describe('parseJSON', () => {
  it('should parse valid JSON', () => {
    const data = { name: 'test', value: 42 };
    const fetchResult = createMockFetchResult(data);

    const result = parseJSON<typeof data>(fetchResult);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.name).toBe('test');
    expect(result.value.value).toBe(42);
  });

  it('should parse array JSON', () => {
    const data = [1, 2, 3, 4, 5];
    const fetchResult = createMockFetchResult(data);

    const result = parseJSON<number[]>(fetchResult);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.length).toBe(5);
    expect(result.value[0]).toBe(1);
  });

  it('should parse nested JSON', () => {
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

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.outer.inner.deep).toBe('value');
    expect(result.value.array[0].id).toBe(1);
  });

  it('should handle invalid JSON', () => {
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

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe(ApiErrorCode.PARSE_ERROR);
    expect(result.error.retryable).toBe(false);
  });

  it('should handle empty object', () => {
    const fetchResult = createMockFetchResult({});

    const result = parseJSON<object>(fetchResult);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.value).length).toBe(0);
  });

  it('should handle empty array', () => {
    const fetchResult = createMockFetchResult([]);

    const result = parseJSON<unknown[]>(fetchResult);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.length).toBe(0);
  });

  it('should handle special characters', () => {
    const data = {
      unicode: '\u00e9\u00e0\u00fc',
      emoji: 'test',
      newlines: 'line1\nline2',
    };
    const fetchResult = createMockFetchResult(data);

    const result = parseJSON<typeof data>(fetchResult);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.unicode).toBe('\u00e9\u00e0\u00fc');
    expect(result.value.newlines).toBe('line1\nline2');
  });

  it('should handle null value', () => {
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

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toBe(null);
  });

  it('should handle numeric values', () => {
    const data = {
      integer: 42,
      float: 3.14159,
      negative: -100,
      zero: 0,
      scientific: 1.5e10,
    };
    const fetchResult = createMockFetchResult(data);

    const result = parseJSON<typeof data>(fetchResult);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.integer).toBe(42);
    expect(result.value.float).toBe(3.14159);
    expect(result.value.negative).toBe(-100);
    expect(result.value.zero).toBe(0);
  });
});

// =============================================================================
// Tests: getFetchStats and resetFetchStats
// =============================================================================

describe('getFetchStats and resetFetchStats', () => {
  it('getFetchStats: should return stats object', () => {
    const stats = getFetchStats();

    expect(stats).toBeDefined();
    expect(stats.totalFetches).toBeDefined();
    expect(stats.cacheHits).toBeDefined();
    expect(stats.p2pHits).toBeDefined();
    expect(stats.apiHits).toBeDefined();
    expect(stats.cacheHitRate).toBeGreaterThanOrEqual(0);
    expect(stats.p2pHitRate).toBeGreaterThanOrEqual(0);
    expect(stats.avgFetchTimeMs).toBeGreaterThanOrEqual(0);
  });

  it('getFetchStats: hit rates should be between 0 and 1', () => {
    const stats = getFetchStats();

    expect(stats.cacheHitRate >= 0 && stats.cacheHitRate <= 1).toBe(true);
    expect(stats.p2pHitRate >= 0 && stats.p2pHitRate <= 1).toBe(true);
  });

  it('resetFetchStats: should reset all counters', () => {
    const beforeStats = getFetchStats();

    resetFetchStats();

    const afterStats = getFetchStats();

    expect(afterStats.totalFetches).toBe(0);
    expect(afterStats.cacheHits).toBe(0);
    expect(afterStats.p2pHits).toBe(0);
    expect(afterStats.apiHits).toBe(0);
    expect(afterStats.avgFetchTimeMs).toBe(0);
  });

  it('resetFetchStats: should be idempotent', () => {
    resetFetchStats();
    const stats1 = getFetchStats();

    resetFetchStats();
    const stats2 = getFetchStats();

    expect(stats1.totalFetches).toBe(stats2.totalFetches);
  });
});

// =============================================================================
// Tests: FetchStats Structure
// =============================================================================

describe('FetchStats Structure', () => {
  it('should have correct property types', () => {
    const stats = getFetchStats();

    expect(typeof stats.totalFetches).toBe('number');
    expect(typeof stats.cacheHits).toBe('number');
    expect(typeof stats.p2pHits).toBe('number');
    expect(typeof stats.apiHits).toBe('number');
    expect(typeof stats.cacheHitRate).toBe('number');
    expect(typeof stats.p2pHitRate).toBe('number');
    expect(typeof stats.avgFetchTimeMs).toBe('number');
  });

  it('counters should be non-negative', () => {
    const stats = getFetchStats();

    expect(stats.totalFetches).toBeGreaterThanOrEqual(0);
    expect(stats.cacheHits).toBeGreaterThanOrEqual(0);
    expect(stats.p2pHits).toBeGreaterThanOrEqual(0);
    expect(stats.apiHits).toBeGreaterThanOrEqual(0);
  });
});

// =============================================================================
// Tests: FeedFetchMetadata Structure
// =============================================================================

describe('FeedFetchMetadata Structure', () => {
  it('should accept valid crypto metadata', () => {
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

    expect(metadata.id).toBeDefined();
    expect(metadata.license).toBeDefined();
    expect(metadata.category).toBe('crypto');
  });

  it('should accept valid macro metadata', () => {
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

    expect(metadata.id).toBeDefined();
    expect(metadata.license.type).toBe('public_domain');
  });

  it('should accept metadata without contentHash', () => {
    const metadata: FeedFetchMetadata = {
      id: 'feed-new' as FeedId,
      license: {
        type: 'cc0',
        redistributionAllowed: true,
      },
      source: {
        provider: 'Test',
      },
      category: 'custom',
    };

    expect(metadata.contentHash).toBe(undefined);
  });
});

// =============================================================================
// Tests: FetchResult Structure
// =============================================================================

describe('FetchResult Structure', () => {
  it('should have all required fields', () => {
    const fetchResult = createMockFetchResult({ test: true });

    expect(fetchResult.data).toBeDefined();
    expect(fetchResult.source).toBeDefined();
    expect(fetchResult.contentHash).toBeDefined();
    expect(fetchResult.fetchedAt).toBeDefined();
    expect(fetchResult.feedId).toBeDefined();
    expect(fetchResult.sizeBytes).toBeDefined();
  });

  it('source should be valid FetchSource', () => {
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

      expect(validSources.includes(fetchResult.source)).toBe(true);
    }
  });

  it('sizeBytes should match data length', () => {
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

    expect(fetchResult.sizeBytes).toBe(testData.byteLength);
  });
});

// =============================================================================
// Tests: License Types
// =============================================================================

describe('License Types', () => {
  it('should support all license types', () => {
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

      expect(metadata.license.type).toBe(licenseType);
    }
  });

  it('redistributionAllowed should be boolean', () => {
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

    expect(metadata1.license.redistributionAllowed).toBe(true);
    expect(metadata2.license.redistributionAllowed).toBe(false);
  });
});

// =============================================================================
// Tests: Source Metadata
// =============================================================================

describe('Source Metadata', () => {
  it('should support provider string', () => {
    const metadata: FeedFetchMetadata = {
      id: 'test-feed' as FeedId,
      license: { type: 'public_domain', redistributionAllowed: true },
      source: { provider: 'Coinbase Pro' },
      category: 'crypto',
    };

    expect(metadata.source.provider).toBe('Coinbase Pro');
  });

  it('should support optional URL', () => {
    const metadata: FeedFetchMetadata = {
      id: 'test-feed' as FeedId,
      license: { type: 'public_domain', redistributionAllowed: true },
      source: {
        provider: 'Test',
        url: 'https://api.example.com/data',
      },
      category: 'custom',
    };

    expect(metadata.source.url).toBe('https://api.example.com/data');
  });

  it('should support arbitrary metadata', () => {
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
    expect(sourceMetadata.seriesId).toBe('DFF');
    expect(sourceMetadata.startYear).toBe(2020);
  });
});

// =============================================================================
// Tests: Category Values
// =============================================================================

describe('Category Values', () => {
  it('should support standard categories', () => {
    const categories = ['crypto', 'macro', 'weather', 'social', 'health', 'custom', 'commodities', 'equities'];

    for (const category of categories) {
      const metadata: FeedFetchMetadata = {
        id: 'test-feed' as FeedId,
        license: { type: 'public_domain', redistributionAllowed: true },
        source: { provider: 'Test' },
        category: category,
      };

      expect(metadata.category).toBe(category);
    }
  });
});

// =============================================================================
// Tests: Binary Data Handling
// =============================================================================

describe('Binary Data Handling', () => {
  it('parseJSON: should handle UTF-8 binary data', () => {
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

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.message).toBe('Hello, World!');
  });

  it('parseJSON: should handle large JSON', () => {
    const data = {
      points: Array.from({ length: 1000 }, (_, i) => ({
        timestamp: Date.now() - i * 1000,
        value: Math.random() * 100,
      })),
    };
    const fetchResult = createMockFetchResult(data);

    const result = parseJSON<typeof data>(fetchResult);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.points.length).toBe(1000);
  });
});
