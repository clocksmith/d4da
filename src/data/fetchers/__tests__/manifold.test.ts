/**
 * Manifold Markets Fetcher Unit Tests
 *
 * Tests for the ManifoldFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Market search and filtering
 * - Probability history reconstruction
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  ManifoldFetcher,
  MANIFOLD_TOPICS,
  MANIFOLD_MARKETS,
  createDemoManifoldData,
  type ManifoldMarket,
  type ManifoldBet,
  type TimeSeriesPoint,
  type FetchResult,
} from '../manifold';
import { ApiErrorCode } from '../../../lib/result';

// =============================================================================
// Mock Fetch
// =============================================================================

type FetchFn = typeof globalThis.fetch;
let originalFetch: FetchFn | undefined;

function installMockFetch(handler: FetchFn): void {
  originalFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: FetchFn }).fetch = handler;
}

function restoreFetch(): void {
  if (originalFetch) {
    (globalThis as unknown as { fetch: FetchFn }).fetch = originalFetch;
    originalFetch = undefined;
  }
}

/**
 * Create mock Manifold market response.
 */
function createMockMarket(overrides: Partial<ManifoldMarket> = {}): ManifoldMarket {
  return {
    id: 'test-market-123',
    creatorId: 'creator-456',
    creatorUsername: 'testuser',
    creatorName: 'Test User',
    createdTime: Date.now() - 30 * 24 * 60 * 60 * 1000,
    closeTime: Date.now() + 30 * 24 * 60 * 60 * 1000,
    question: 'Will this test pass?',
    slug: 'will-this-test-pass',
    url: 'https://manifold.markets/testuser/will-this-test-pass',
    pool: { YES: 1000, NO: 1000 },
    probability: 0.65,
    p: 0.65,
    totalLiquidity: 2000,
    outcomeType: 'BINARY',
    mechanism: 'cpmm-1',
    volume: 5000,
    volume24Hours: 500,
    isResolved: false,
    uniqueBettorCount: 25,
    lastUpdatedTime: Date.now(),
    lastBetTime: Date.now() - 60000,
    textDescription: 'A test market for unit testing',
    groupSlugs: ['technology', 'ai'],
    ...overrides,
  };
}

/**
 * Create mock Manifold bet response.
 */
function createMockBets(count: number = 10): ManifoldBet[] {
  const bets: ManifoldBet[] = [];
  const now = Date.now();
  let prob = 0.5;

  for (let i = 0; i < count; i++) {
    const amount = Math.random() * 100;
    const outcome = Math.random() > 0.5 ? 'YES' : 'NO';
    const probBefore = prob;
    prob = Math.max(0.01, Math.min(0.99, prob + (outcome === 'YES' ? 0.02 : -0.02)));

    bets.push({
      id: `bet-${i}`,
      contractId: 'test-market-123',
      userId: `user-${i % 5}`,
      createdTime: now - (count - i) * 24 * 60 * 60 * 1000,
      amount,
      outcome,
      shares: amount / probBefore,
      probBefore,
      probAfter: prob,
      isApi: false,
      isRedemption: false,
    });
  }

  return bets;
}

// =============================================================================
// Tests: Type Interfaces
// =============================================================================

describe('Type Interfaces', () => {
  it('ManifoldMarket: should have required fields', () => {
    const market = createMockMarket();

    expect(market.id).toBeDefined();
    expect(market.question).toBeDefined();
    expect(market.outcomeType).toBeDefined();
    expect(market.mechanism).toBeDefined();
    expect(typeof market.volume).toBe('number');
    expect(typeof market.isResolved).toBe('boolean');
    expect(typeof market.uniqueBettorCount).toBe('number');
  });

  it('ManifoldBet: should have required fields', () => {
    const bets = createMockBets(1);
    const bet = bets[0];

    expect(bet.id).toBeDefined();
    expect(bet.contractId).toBeDefined();
    expect(bet.userId).toBeDefined();
    expect(typeof bet.createdTime).toBe('number');
    expect(typeof bet.amount).toBe('number');
    expect(typeof bet.probBefore).toBe('number');
    expect(typeof bet.probAfter).toBe('number');
  });

  it('TimeSeriesPoint: should have required fields from demo data', () => {
    const points = createDemoManifoldData('test-market', 10);
    const point = points[0];

    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(typeof point.value).toBe('number');
    expect(typeof point.volume).toBe('number');
    expect(typeof point.traderCount).toBe('number');
  });
});

// =============================================================================
// Tests: MANIFOLD_TOPICS Constants
// =============================================================================

describe('MANIFOLD_TOPICS', () => {
  it('should have US_POLITICS', () => {
    expect(MANIFOLD_TOPICS.US_POLITICS).toBe('us-politics');
  });

  it('should have AI', () => {
    expect(MANIFOLD_TOPICS.AI).toBe('ai');
  });

  it('should have CRYPTO', () => {
    expect(MANIFOLD_TOPICS.CRYPTO).toBe('crypto-prices');
  });

  it('should have ELECTIONS_2024', () => {
    expect(MANIFOLD_TOPICS.ELECTIONS_2024).toBe('2024-us-presidential-election');
  });

  it('should have multiple topics', () => {
    const topicCount = Object.keys(MANIFOLD_TOPICS).length;
    expect(topicCount).toBeGreaterThanOrEqual(10);
  });
});

// =============================================================================
// Tests: MANIFOLD_MARKETS Constants
// =============================================================================

describe('MANIFOLD_MARKETS', () => {
  it('should have AGI_BY_2030', () => {
    expect(MANIFOLD_MARKETS.AGI_BY_2030).toBeDefined();
  });

  it('should have BTC_100K', () => {
    expect(MANIFOLD_MARKETS.BTC_100K).toBeDefined();
  });

  it('should have multiple markets', () => {
    const marketCount = Object.keys(MANIFOLD_MARKETS).length;
    expect(marketCount).toBeGreaterThanOrEqual(5);
  });
});

// =============================================================================
// Tests: ManifoldFetcher.getMarket
// =============================================================================

describe('ManifoldFetcher.getMarket', () => {
  it('should parse successful response', async () => {
    const mockMarket = createMockMarket();

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarket), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getMarket('test-market-123');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.id).toBe('test-market-123');
      expect(result.value.question).toBe('Will this test pass?');
      expect(result.value.probability).toBe(0.65);
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getMarket('test-market');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 404 error', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getMarket('nonexistent-market');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });

  it('should handle server error', async () => {
    installMockFetch(async () => {
      return new Response('Internal error', { status: 500 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getMarket('test-market');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle network error', async () => {
    installMockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getMarket('test-market');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: ManifoldFetcher.searchMarkets
// =============================================================================

describe('ManifoldFetcher.searchMarkets', () => {
  it('should parse successful response', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'market-1', question: 'Question 1' }),
      createMockMarket({ id: 'market-2', question: 'Question 2' }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.searchMarkets();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);
      expect(result.value[0].id).toBe('market-1');
    } finally {
      restoreFetch();
    }
  });

  it('should filter by groupSlug', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      await fetcher.searchMarkets({ groupSlug: 'ai' });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('groupSlug=ai')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should filter resolved only', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'market-1', isResolved: true }),
      createMockMarket({ id: 'market-2', isResolved: false }),
      createMockMarket({ id: 'market-3', isResolved: true }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.searchMarkets({ resolvedOnly: true });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);
      expect(result.value.every(m => m.isResolved)).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should filter open only', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'market-1', isResolved: true }),
      createMockMarket({ id: 'market-2', isResolved: false }),
      createMockMarket({ id: 'market-3', isResolved: false }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.searchMarkets({ openOnly: true });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);
      expect(result.value.every(m => !m.isResolved)).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should limit results', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      await fetcher.searchMarkets({ limit: 50 });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('limit=50')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should cap limit at 1000', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      await fetcher.searchMarkets({ limit: 5000 });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('limit=1000')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: ManifoldFetcher.getMarketBets
// =============================================================================

describe('ManifoldFetcher.getMarketBets', () => {
  it('should parse successful response', async () => {
    const mockBets = createMockBets(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockBets), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getMarketBets('test-market-123');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);
      expect(result.value[0].probAfter).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should include contractId in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      await fetcher.getMarketBets('my-market-id');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('contractId=my-market-id')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle pagination', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      await fetcher.getMarketBets('test-market', { limit: 100, before: 'bet-123' });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('limit=100')).toBe(true);
      expect(capturedUrl!.includes('before=bet-123')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: ManifoldFetcher.getProbabilityHistory
// =============================================================================

describe('ManifoldFetcher.getProbabilityHistory', () => {
  it('should aggregate bets to daily points', async () => {
    const mockBets = createMockBets(30);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockBets), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getProbabilityHistory('test-market');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBeGreaterThan(0);

      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeGreaterThanOrEqual(0);
      expect(point.value).toBeLessThanOrEqual(1);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty bets', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getProbabilityHistory('test-market');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.getProbabilityHistory('test-market');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: ManifoldFetcher.fetchSeries
// =============================================================================

describe('ManifoldFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    const mockMarket = createMockMarket();
    const mockBets = createMockBets(20);

    installMockFetch(async (url) => {
      const urlStr = url.toString();

      if (urlStr.includes('/market/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      } else if (urlStr.includes('/bets')) {
        return new Response(JSON.stringify(mockBets), { status: 200 });
      }

      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.fetchSeries('test-market-123');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.marketId).toBe('test-market-123');
      expect(result.value.question).toBe('Will this test pass?');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
      expect(result.value.isResolved).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockMarket = createMockMarket();
    const mockBets = createMockBets(10);

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/market/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      } else {
        return new Response(JSON.stringify(mockBets), { status: 200 });
      }
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.fetchSeries('test-market');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length > 0).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include resolution for resolved market', async () => {
    const mockMarket = createMockMarket({
      isResolved: true,
      resolution: 'YES',
      resolutionTime: Date.now(),
    });

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/market/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      } else {
        return new Response(JSON.stringify([]), { status: 200 });
      }
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.fetchSeries('test-market');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.isResolved).toBe(true);
      expect(result.value.resolution).toBe('YES');
    } finally {
      restoreFetch();
    }
  });

  it('should use current probability if no bets', async () => {
    const mockMarket = createMockMarket({ probability: 0.75 });

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/market/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      } else {
        return new Response(JSON.stringify([]), { status: 200 });
      }
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.fetchSeries('test-market');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(1);
      expect(result.value.points[0].value).toBe(0.75);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate market error', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.fetchSeries('nonexistent');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: ManifoldFetcher.fetchMarketsByTopic
// =============================================================================

describe('ManifoldFetcher.fetchMarketsByTopic', () => {
  it('should search by topic', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      await fetcher.fetchMarketsByTopic('ai');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('groupSlug=ai')).toBe(true);
      expect(capturedUrl!.includes('sort=liquidity')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should use custom limit', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      await fetcher.fetchMarketsByTopic('ai', { limit: 50 });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('limit=50')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoManifoldData
// =============================================================================

describe('createDemoManifoldData', () => {
  it('should generate correct number of points', () => {
    const data = createDemoManifoldData('test-market', 30);

    expect(data.length).toBe(31);
  });

  it('should have valid probability values', () => {
    const data = createDemoManifoldData('test-market', 100);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0.01);
      expect(point.value).toBeLessThanOrEqual(0.99);
    }
  });

  it('should use initial probability', () => {
    const data = createDemoManifoldData('test-market', 5, 0.8);

    const firstValue = data[0].value;
    expect(firstValue).toBeGreaterThanOrEqual(0.6);
    expect(firstValue).toBeLessThanOrEqual(1.0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoManifoldData('test-market', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('should have positive volume', () => {
    const data = createDemoManifoldData('test-market', 30);

    for (const point of data) {
      expect(point.volume).toBeDefined();
      expect(point.volume!).toBeGreaterThanOrEqual(0);
    }
  });

  it('should have positive trader count', () => {
    const data = createDemoManifoldData('test-market', 30);

    for (const point of data) {
      expect(point.traderCount).toBeDefined();
      expect(point.traderCount!).toBeGreaterThanOrEqual(1);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoManifoldData('test-market', 0);

    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoManifoldData('test-market', 365);

    expect(data.length).toBe(366);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0.01);
      expect(point.value).toBeLessThanOrEqual(0.99);
    }
  });

  it('should simulate volatility changes', () => {
    const data = createDemoManifoldData('test-market', 100);

    let min = Infinity;
    let max = -Infinity;
    for (const point of data) {
      if (point.value < min) min = point.value;
      if (point.value > max) max = point.value;
    }

    expect(max - min).toBeGreaterThan(0.05);
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('ManifoldFetcher.getMarket: should URL encode market ID', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockMarket()), { status: 200 });
    });

    try {
      const fetcher = new ManifoldFetcher();
      await fetcher.getMarket('market/with/slashes');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('market%2Fwith%2Fslashes')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('ManifoldFetcher: should handle market with no probability', async () => {
    const mockMarket = createMockMarket({ probability: undefined });

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/market/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      } else {
        return new Response(JSON.stringify([]), { status: 200 });
      }
    });

    try {
      const fetcher = new ManifoldFetcher();
      const result = await fetcher.fetchSeries('test-market');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('createDemoManifoldData: values should be rounded to 3 decimals', () => {
    const data = createDemoManifoldData('test-market', 10);

    for (const point of data) {
      const decimals = (point.value.toString().split('.')[1] || '').length;
      expect(decimals).toBeLessThanOrEqual(3);
    }
  });
});
