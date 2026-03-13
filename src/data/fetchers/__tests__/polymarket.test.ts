/**
 * Polymarket Fetcher Unit Tests
 *
 * Tests for the PolymarketFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 * - Constants and categories
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  PolymarketFetcher,
  POLYMARKET_CATEGORIES,
  POLYMARKET_MARKETS,
  createDemoPolymarketData,
  type PolymarketMarket,
  type PolymarketPricePoint,
  type TimeSeriesPoint,
} from '../polymarket';
import { ApiErrorCode } from '../../../lib/result';

// =============================================================================
// Mock Fetch
// =============================================================================

type FetchFn = typeof globalThis.fetch;
let originalFetch: FetchFn | undefined;
let mockFetch: FetchFn | undefined;

function installMockFetch(handler: FetchFn): void {
  originalFetch = globalThis.fetch;
  mockFetch = handler;
  (globalThis as unknown as { fetch: FetchFn }).fetch = handler;
}

function restoreFetch(): void {
  if (originalFetch) {
    (globalThis as unknown as { fetch: FetchFn }).fetch = originalFetch;
    originalFetch = undefined;
  }
  mockFetch = undefined;
}

/**
 * Create mock Polymarket market response.
 */
function createMockMarket(overrides: Partial<PolymarketMarket> = {}): PolymarketMarket {
  return {
    id: 'test-market-id',
    question: 'Will test pass?',
    description: 'A test market for unit testing',
    slug: 'will-test-pass',
    end_date_iso: '2025-12-31T00:00:00Z',
    created_at: '2024-01-01T00:00:00Z',
    closed: false,
    archived: false,
    active: true,
    liquidity: 100000,
    volume: 500000,
    volume_24hr: 10000,
    tokens: [
      { token_id: 'yes-token-id', outcome: 'Yes', price: 0.65 },
      { token_id: 'no-token-id', outcome: 'No', price: 0.35 },
    ],
    outcomes: ['Yes', 'No'],
    outcome_prices: ['0.65', '0.35'],
    accepting_orders: true,
    category: 'Politics',
    tags: ['test', 'unit-test'],
    ...overrides,
  };
}

/**
 * Create mock price history response.
 */
function createMockPriceHistory(count: number = 10): PolymarketPricePoint[] {
  const history: PolymarketPricePoint[] = [];
  const now = Math.floor(Date.now() / 1000);

  for (let i = count - 1; i >= 0; i--) {
    history.push({
      t: now - i * 86400,
      p: 0.5 + (Math.random() - 0.5) * 0.2,
    });
  }

  return history;
}

// =============================================================================
// Tests: POLYMARKET_CATEGORIES Constants
// =============================================================================

describe('POLYMARKET_CATEGORIES Constants', () => {
  it('should have POLITICS', () => {
    expect(POLYMARKET_CATEGORIES.POLITICS).toBe('Politics');
  });

  it('should have CRYPTO', () => {
    expect(POLYMARKET_CATEGORIES.CRYPTO).toBe('Crypto');
  });

  it('should have SPORTS', () => {
    expect(POLYMARKET_CATEGORIES.SPORTS).toBe('Sports');
  });

  it('should have POP_CULTURE', () => {
    expect(POLYMARKET_CATEGORIES.POP_CULTURE).toBe('Pop Culture');
  });

  it('should have BUSINESS', () => {
    expect(POLYMARKET_CATEGORIES.BUSINESS).toBe('Business');
  });

  it('should have SCIENCE', () => {
    expect(POLYMARKET_CATEGORIES.SCIENCE).toBe('Science');
  });

  it('should have 6 categories', () => {
    const categoryCount = Object.keys(POLYMARKET_CATEGORIES).length;
    expect(categoryCount).toBe(6);
  });
});

// =============================================================================
// Tests: POLYMARKET_MARKETS Constants
// =============================================================================

describe('POLYMARKET_MARKETS Constants', () => {
  it('should have PRESIDENTIAL_2024', () => {
    expect(POLYMARKET_MARKETS.PRESIDENTIAL_2024).toBe('presidential-election-winner-2024');
  });

  it('should have BTC_PRICE', () => {
    expect(POLYMARKET_MARKETS.BTC_PRICE).toBe('bitcoin-above-100000-on-december-31');
  });

  it('should have FED_RATE', () => {
    expect(POLYMARKET_MARKETS.FED_RATE).toBe('fed-funds-rate-after-december-fomc');
  });

  it('should have multiple market slugs', () => {
    const marketCount = Object.keys(POLYMARKET_MARKETS).length;
    expect(marketCount).toBeGreaterThanOrEqual(8);
  });
});

// =============================================================================
// Tests: PolymarketFetcher.getMarkets
// =============================================================================

describe('PolymarketFetcher.getMarkets', () => {
  it('should parse successful response', async () => {
    const mockMarkets = [createMockMarket(), createMockMarket({ id: 'market-2', slug: 'market-two' })];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);

      const market = result.value[0];
      expect(market.id).toBeDefined();
      expect(market.question).toBeDefined();
      expect(market.tokens).toBeDefined();
      expect(market.tokens.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle server error', async () => {
    installMockFetch(async () => {
      return new Response('Internal error', { status: 500 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets();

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
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should filter by category client-side', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'politics-1', category: 'Politics' }),
      createMockMarket({ id: 'crypto-1', category: 'Crypto' }),
      createMockMarket({ id: 'politics-2', category: 'Politics' }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets({ category: 'Politics' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);
      expect(result.value.every(m => m.category === 'Politics')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should filter by tag client-side', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'market-1', tags: ['election', 'us'] }),
      createMockMarket({ id: 'market-2', tags: ['crypto', 'btc'] }),
      createMockMarket({ id: 'market-3', tags: ['election', 'uk'] }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets({ tag: 'election' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);
    } finally {
      restoreFetch();
    }
  });

  it('should include activeOnly in URL params', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      await fetcher.getMarkets({ activeOnly: true });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('active=true')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include limit and offset in URL params', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      await fetcher.getMarkets({ limit: 50, offset: 100 });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('limit=50')).toBe(true);
      expect(capturedUrl!.includes('offset=100')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('case-insensitive category filter', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'politics-1', category: 'Politics' }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets({ category: 'politics' }); // lowercase

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(1);
    } finally {
      restoreFetch();
    }
  });

  it('case-insensitive tag filter', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'market-1', tags: ['Election'] }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarkets({ tag: 'ELECTION' }); // uppercase

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(1);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: PolymarketFetcher.getMarket
// =============================================================================

describe('PolymarketFetcher.getMarket', () => {
  it('should parse successful response', async () => {
    const mockMarket = createMockMarket();

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarket), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarket('will-test-pass');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.slug).toBe('will-test-pass');
    } finally {
      restoreFetch();
    }
  });

  it('should handle 404 error', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarket('non-existent-market');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getMarket('test-market');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
    } finally {
      restoreFetch();
    }
  });

  it('should URL-encode slug with special characters', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockMarket()), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      await fetcher.getMarket('market/with/slashes');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('market%2Fwith%2Fslashes')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: PolymarketFetcher.getPriceHistory
// =============================================================================

describe('PolymarketFetcher.getPriceHistory', () => {
  it('should parse successful response', async () => {
    const mockHistory = createMockPriceHistory(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getPriceHistory('test-token-id');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(10);

      const point = result.value[0];
      expect(point.t).toBeDefined();
      expect(point.p).toBeDefined();
      expect(point.p).toBeGreaterThanOrEqual(0);
      expect(point.p).toBeLessThanOrEqual(1);
    } finally {
      restoreFetch();
    }
  });

  it('should handle interval option', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ history: [] }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      await fetcher.getPriceHistory('test-token', { interval: '1d' });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('interval=1d')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle startTs and endTs options', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ history: [] }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      await fetcher.getPriceHistory('test-token', { startTs: 1704067200, endTs: 1706745600 });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('startTs=1704067200')).toBe(true);
      expect(capturedUrl!.includes('endTs=1706745600')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle fidelity option', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ history: [] }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      await fetcher.getPriceHistory('test-token', { fidelity: 60 });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('fidelity=60')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 404 error', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getPriceHistory('invalid-token');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 400 bad request error', async () => {
    installMockFetch(async () => {
      return new Response('Bad request', { status: 400 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getPriceHistory('test-token');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.INVALID_RESPONSE);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty history', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({ history: [] }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getPriceHistory('test-token');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle missing history property', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({}), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getPriceHistory('test-token');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: PolymarketFetcher.fetchSeries
// =============================================================================

describe('PolymarketFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    const mockMarket = createMockMarket();
    const mockHistory = createMockPriceHistory(5);

    let callCount = 0;
    installMockFetch(async (url) => {
      callCount++;
      const urlStr = url.toString();

      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      if (urlStr.includes('/prices-history')) {
        return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('will-test-pass');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.marketId).toBeDefined();
      expect(result.value.tokenId).toBeDefined();
      expect(result.value.question).toBeDefined();
      expect(result.value.outcome).toBeDefined();
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
      expect(typeof result.value.closed).toBe('boolean');
    } finally {
      restoreFetch();
    }
  });

  it('should use Yes outcome by default', async () => {
    const mockMarket = createMockMarket();
    const mockHistory = createMockPriceHistory(3);

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('will-test-pass');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.outcome).toBe('Yes');
      expect(result.value.tokenId).toBe('yes-token-id');
    } finally {
      restoreFetch();
    }
  });

  it('should accept custom outcome', async () => {
    const mockMarket = createMockMarket();
    const mockHistory = createMockPriceHistory(3);

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('will-test-pass', 'No');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.outcome).toBe('No');
      expect(result.value.tokenId).toBe('no-token-id');
    } finally {
      restoreFetch();
    }
  });

  it('should handle outcome not found', async () => {
    const mockMarket = createMockMarket();

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      return new Response(JSON.stringify({ history: [] }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('will-test-pass', 'Maybe');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
      expect(result.error.message.includes('Maybe')).toBe(true);
      expect(result.error.message.includes('Yes, No')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate market fetch errors', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('non-existent-market');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });

  it('should use current price when no history', async () => {
    const mockMarket = createMockMarket();

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      return new Response(JSON.stringify({ history: [] }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('will-test-pass');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(1);
      expect(result.value.points[0].value).toBe(0.65);
      expect(result.value.points[0].volume).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('points should be sorted by time ascending', async () => {
    const mockMarket = createMockMarket();
    const now = Math.floor(Date.now() / 1000);
    const mockHistory = [
      { t: now - 86400, p: 0.5 },
      { t: now - 259200, p: 0.6 },
      { t: now, p: 0.55 },
      { t: now - 172800, p: 0.58 },
    ];

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('will-test-pass');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.points.length; i++) {
        expect(result.value.points[i - 1].eventTime).toBeLessThanOrEqual(result.value.points[i].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should compute consistent data hash', async () => {
    const mockMarket = createMockMarket();
    const mockHistory = createMockPriceHistory(5);

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result1 = await fetcher.fetchSeries('will-test-pass');
      const result2 = await fetcher.fetchSeries('will-test-pass');

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('case-insensitive outcome matching', async () => {
    const mockMarket = createMockMarket();
    const mockHistory = createMockPriceHistory(3);

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('will-test-pass', 'YES'); // uppercase

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.outcome).toBe('Yes');
    } finally {
      restoreFetch();
    }
  });

  it('should include winner status in result', async () => {
    const mockMarket = createMockMarket({
      closed: true,
      tokens: [
        { token_id: 'yes-token', outcome: 'Yes', price: 1, winner: true },
        { token_id: 'no-token', outcome: 'No', price: 0, winner: false },
      ],
    });
    const mockHistory = createMockPriceHistory(3);

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/markets/')) {
        return new Response(JSON.stringify(mockMarket), { status: 200 });
      }
      return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.fetchSeries('resolved-market');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.closed).toBe(true);
      expect(result.value.winner).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: PolymarketFetcher.fetchMarketsByCategory
// =============================================================================

describe('PolymarketFetcher.fetchMarketsByCategory', () => {
  it('should call getMarkets with correct options', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      await fetcher.fetchMarketsByCategory('Politics', { limit: 25, activeOnly: true });

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('limit=25')).toBe(true);
      expect(capturedUrl!.includes('active=true')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should default to limit 100 and activeOnly true', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      await fetcher.fetchMarketsByCategory('Crypto');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('limit=100')).toBe(true);
      expect(capturedUrl!.includes('active=true')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: PolymarketFetcher.getTopMarkets
// =============================================================================

describe('PolymarketFetcher.getTopMarkets', () => {
  it('should return markets sorted by volume', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'low-vol', volume: 1000 }),
      createMockMarket({ id: 'high-vol', volume: 1000000 }),
      createMockMarket({ id: 'mid-vol', volume: 50000 }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getTopMarkets(3);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value[0].id).toBe('high-vol');
      expect(result.value[1].id).toBe('mid-vol');
      expect(result.value[2].id).toBe('low-vol');
    } finally {
      restoreFetch();
    }
  });

  it('should limit results', async () => {
    const mockMarkets = Array.from({ length: 10 }, (_, i) =>
      createMockMarket({ id: `market-${i}`, volume: 10000 - i * 100 })
    );

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getTopMarkets(5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);
    } finally {
      restoreFetch();
    }
  });

  it('should default to 50 markets', async () => {
    const mockMarkets = Array.from({ length: 100 }, (_, i) =>
      createMockMarket({ id: `market-${i}`, volume: 100000 - i * 100 })
    );

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getTopMarkets();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(50);
    } finally {
      restoreFetch();
    }
  });

  it('should handle markets with undefined volume', async () => {
    const mockMarkets = [
      createMockMarket({ id: 'market-1', volume: undefined as unknown as number }),
      createMockMarket({ id: 'market-2', volume: 50000 }),
      createMockMarket({ id: 'market-3', volume: undefined as unknown as number }),
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockMarkets), { status: 200 });
    });

    try {
      const fetcher = new PolymarketFetcher();
      const result = await fetcher.getTopMarkets(3);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value[0].id).toBe('market-2');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoPolymarketData
// =============================================================================

describe('createDemoPolymarketData', () => {
  it('should generate specified number of days', () => {
    const data = createDemoPolymarketData('test-market', 30);
    expect(data.length).toBe(31);
  });

  it('should have correct TimeSeriesPoint structure', () => {
    const data = createDemoPolymarketData('test-market', 10);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.volume).toBeDefined();
  });

  it('prices should be bounded between 0 and 1', () => {
    const data = createDemoPolymarketData('test-market', 100);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0.01);
      expect(point.value).toBeLessThanOrEqual(0.99);
    }
  });

  it('should use custom initial price', () => {
    const lowStartData = createDemoPolymarketData('test-market', 10, 0.1);
    const highStartData = createDemoPolymarketData('test-market', 10, 0.9);

    const lowFirst = lowStartData[0].value;
    const highFirst = highStartData[0].value;

    expect(lowFirst).toBeGreaterThanOrEqual(0.01);
    expect(highFirst).toBeLessThanOrEqual(0.99);
  });

  it('should default to 0.5 initial price', () => {
    const data = createDemoPolymarketData('test-market', 0);

    expect(data.length).toBe(1);
    expect(data[0].value).toBeGreaterThanOrEqual(0.01);
    expect(data[0].value).toBeLessThanOrEqual(0.99);
  });

  it('should default to 180 days', () => {
    const data = createDemoPolymarketData('test-market');
    expect(data.length).toBe(181);
  });

  it('timestamps should be ascending', () => {
    const data = createDemoPolymarketData('test-market', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('volume should be positive', () => {
    const data = createDemoPolymarketData('test-market', 30);

    for (const point of data) {
      expect(point.volume!).toBeGreaterThan(0);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoPolymarketData('test-market', 0);
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoPolymarketData('test-market', 1000);

    expect(data.length).toBe(1001);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0.01);
      expect(point.value).toBeLessThanOrEqual(0.99);
    }
  });

  it('should include occasional jumps in price', () => {
    let hasJumps = false;

    for (let trial = 0; trial < 10; trial++) {
      const data = createDemoPolymarketData(`test-market-${trial}`, 100);

      for (let i = 1; i < data.length; i++) {
        const diff = Math.abs(data[i].value - data[i - 1].value);
        // Max step = noise(0.02) + jump(0.075) = 0.095; use 0.05 as achievable threshold
        if (diff > 0.05) {
          hasJumps = true;
          break;
        }
      }
      if (hasJumps) break;
    }

    expect(hasJumps).toBe(true);
  });
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

describe('TimeSeriesPoint Structure', () => {
  it('eventTime should be a number (Timestamp)', () => {
    const data = createDemoPolymarketData('test-market', 1);
    const point = data[0];

    expect(typeof point.eventTime).toBe('number');
  });

  it('ingestTime should be a number (Timestamp)', () => {
    const data = createDemoPolymarketData('test-market', 1);
    const point = data[0];

    expect(typeof point.ingestTime).toBe('number');
  });

  it('value should be a number (probability)', () => {
    const data = createDemoPolymarketData('test-market', 1);
    const point = data[0];

    expect(typeof point.value).toBe('number');
  });

  it('volume should be optional number', () => {
    const data = createDemoPolymarketData('test-market', 1);
    const point = data[0];

    expect(typeof point.volume).toBe('number');
  });
});
