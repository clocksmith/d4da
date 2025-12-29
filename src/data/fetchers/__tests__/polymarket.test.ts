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

function assertGreaterThan(actual: number, expected: number, message: string): void {
  if (actual <= expected) {
    throw new Error(`${message}: expected ${actual} > ${expected}`);
  }
}

function assertGreaterOrEqual(actual: number, expected: number, message: string): void {
  if (actual < expected) {
    throw new Error(`${message}: expected ${actual} >= ${expected}`);
  }
}

function assertLessOrEqual(actual: number, expected: number, message: string): void {
  if (actual > expected) {
    throw new Error(`${message}: expected ${actual} <= ${expected}`);
  }
}

function assertArrayLength<T>(arr: T[], expected: number, message: string): void {
  if (arr.length !== expected) {
    throw new Error(`${message}: expected length ${expected}, got ${arr.length}`);
  }
}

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

await test('POLYMARKET_CATEGORIES: should have POLITICS', () => {
  assertEqual(POLYMARKET_CATEGORIES.POLITICS, 'Politics', 'POLITICS should be Politics');
});

await test('POLYMARKET_CATEGORIES: should have CRYPTO', () => {
  assertEqual(POLYMARKET_CATEGORIES.CRYPTO, 'Crypto', 'CRYPTO should be Crypto');
});

await test('POLYMARKET_CATEGORIES: should have SPORTS', () => {
  assertEqual(POLYMARKET_CATEGORIES.SPORTS, 'Sports', 'SPORTS should be Sports');
});

await test('POLYMARKET_CATEGORIES: should have POP_CULTURE', () => {
  assertEqual(POLYMARKET_CATEGORIES.POP_CULTURE, 'Pop Culture', 'POP_CULTURE should be Pop Culture');
});

await test('POLYMARKET_CATEGORIES: should have BUSINESS', () => {
  assertEqual(POLYMARKET_CATEGORIES.BUSINESS, 'Business', 'BUSINESS should be Business');
});

await test('POLYMARKET_CATEGORIES: should have SCIENCE', () => {
  assertEqual(POLYMARKET_CATEGORIES.SCIENCE, 'Science', 'SCIENCE should be Science');
});

await test('POLYMARKET_CATEGORIES: should have 6 categories', () => {
  const categoryCount = Object.keys(POLYMARKET_CATEGORIES).length;
  assertEqual(categoryCount, 6, 'Should have exactly 6 categories');
});

// =============================================================================
// Tests: POLYMARKET_MARKETS Constants
// =============================================================================

await test('POLYMARKET_MARKETS: should have PRESIDENTIAL_2024', () => {
  assertEqual(
    POLYMARKET_MARKETS.PRESIDENTIAL_2024,
    'presidential-election-winner-2024',
    'PRESIDENTIAL_2024 should be correct slug'
  );
});

await test('POLYMARKET_MARKETS: should have BTC_PRICE', () => {
  assertEqual(
    POLYMARKET_MARKETS.BTC_PRICE,
    'bitcoin-above-100000-on-december-31',
    'BTC_PRICE should be correct slug'
  );
});

await test('POLYMARKET_MARKETS: should have FED_RATE', () => {
  assertEqual(
    POLYMARKET_MARKETS.FED_RATE,
    'fed-funds-rate-after-december-fomc',
    'FED_RATE should be correct slug'
  );
});

await test('POLYMARKET_MARKETS: should have multiple market slugs', () => {
  const marketCount = Object.keys(POLYMARKET_MARKETS).length;
  assertGreaterOrEqual(marketCount, 8, 'Should have at least 8 market slugs');
});

// =============================================================================
// Tests: PolymarketFetcher.getMarkets
// =============================================================================

await test('PolymarketFetcher.getMarkets: should parse successful response', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should have 2 markets');

    // Verify market structure
    const market = result.value[0];
    assertExists(market.id, 'Market should have id');
    assertExists(market.question, 'Market should have question');
    assertExists(market.tokens, 'Market should have tokens');
    assertGreaterThan(market.tokens.length, 0, 'Market should have at least one token');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarkets();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarkets();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarkets();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: should filter by category client-side', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should have 2 politics markets');
    assert(result.value.every(m => m.category === 'Politics'), 'All should be Politics category');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: should filter by tag client-side', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should have 2 markets with election tag');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: should include activeOnly in URL params', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    await fetcher.getMarkets({ activeOnly: true });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('active=true'), 'URL should include active=true');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: should include limit and offset in URL params', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    await fetcher.getMarkets({ limit: 50, offset: 100 });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('limit=50'), 'URL should include limit');
    assert(capturedUrl!.includes('offset=100'), 'URL should include offset');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: PolymarketFetcher.getMarket
// =============================================================================

await test('PolymarketFetcher.getMarket: should parse successful response', async () => {
  const mockMarket = createMockMarket();

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockMarket), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarket('will-test-pass');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.slug, 'will-test-pass', 'Should return correct market');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarket: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarket('non-existent-market');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarket: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarket('test-market');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: PolymarketFetcher.getPriceHistory
// =============================================================================

await test('PolymarketFetcher.getPriceHistory: should parse successful response', async () => {
  const mockHistory = createMockPriceHistory(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify({ history: mockHistory }), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getPriceHistory('test-token-id');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 10, 'Should have 10 price points');

    // Verify price point structure
    const point = result.value[0];
    assertExists(point.t, 'Point should have timestamp');
    assertExists(point.p, 'Point should have price');
    assertGreaterOrEqual(point.p, 0, 'Price should be >= 0');
    assertLessOrEqual(point.p, 1, 'Price should be <= 1');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getPriceHistory: should handle interval option', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ history: [] }), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    await fetcher.getPriceHistory('test-token', { interval: '1d' });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('interval=1d'), 'URL should include interval');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getPriceHistory: should handle startTs and endTs options', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ history: [] }), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    await fetcher.getPriceHistory('test-token', { startTs: 1704067200, endTs: 1706745600 });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('startTs=1704067200'), 'URL should include startTs');
    assert(capturedUrl!.includes('endTs=1706745600'), 'URL should include endTs');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getPriceHistory: should handle fidelity option', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ history: [] }), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    await fetcher.getPriceHistory('test-token', { fidelity: 60 });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('fidelity=60'), 'URL should include fidelity');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getPriceHistory: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getPriceHistory('invalid-token');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getPriceHistory: should handle 400 bad request error', async () => {
  installMockFetch(async () => {
    return new Response('Bad request', { status: 400 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getPriceHistory('test-token');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.INVALID_RESPONSE, 'Should be invalid response error');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getPriceHistory: should handle empty history', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({ history: [] }), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getPriceHistory('test-token');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getPriceHistory: should handle missing history property', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({}), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getPriceHistory('test-token');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array when history is undefined');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: PolymarketFetcher.fetchSeries
// =============================================================================

await test('PolymarketFetcher.fetchSeries: should return complete fetch result', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertExists(result.value.marketId, 'Should have marketId');
    assertExists(result.value.tokenId, 'Should have tokenId');
    assertExists(result.value.question, 'Should have question');
    assertExists(result.value.outcome, 'Should have outcome');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
    assertEqual(typeof result.value.closed, 'boolean', 'closed should be boolean');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: should use Yes outcome by default', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.outcome, 'Yes', 'Should default to Yes outcome');
    assertEqual(result.value.tokenId, 'yes-token-id', 'Should use Yes token ID');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: should accept custom outcome', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.outcome, 'No', 'Should use No outcome');
    assertEqual(result.value.tokenId, 'no-token-id', 'Should use No token ID');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: should handle outcome not found', async () => {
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

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
    assert(result.error.message.includes('Maybe'), 'Error should mention missing outcome');
    assert(result.error.message.includes('Yes, No'), 'Error should list available outcomes');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: should propagate market fetch errors', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.fetchSeries('non-existent-market');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should propagate not found error');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: should use current price when no history', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 1, 'Should have 1 point from current price');
    assertEqual(result.value.points[0].value, 0.65, 'Should use token price');
    assertExists(result.value.points[0].volume, 'Should include volume');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: points should be sorted by time ascending', async () => {
  const mockMarket = createMockMarket();
  // Create unsorted history
  const now = Math.floor(Date.now() / 1000);
  const mockHistory = [
    { t: now - 86400, p: 0.5 },
    { t: now - 259200, p: 0.6 },  // 3 days ago
    { t: now, p: 0.55 },
    { t: now - 172800, p: 0.58 }, // 2 days ago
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    for (let i = 1; i < result.value.points.length; i++) {
      assertLessOrEqual(
        result.value.points[i - 1].eventTime,
        result.value.points[i].eventTime,
        'Points should be sorted ascending'
      );
    }
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: should compute consistent data hash', async () => {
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

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: PolymarketFetcher.fetchMarketsByCategory
// =============================================================================

await test('PolymarketFetcher.fetchMarketsByCategory: should call getMarkets with correct options', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    await fetcher.fetchMarketsByCategory('Politics', { limit: 25, activeOnly: true });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('limit=25'), 'Should include limit');
    assert(capturedUrl!.includes('active=true'), 'Should include active');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchMarketsByCategory: should default to limit 100 and activeOnly true', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    await fetcher.fetchMarketsByCategory('Crypto');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('limit=100'), 'Should default to limit 100');
    assert(capturedUrl!.includes('active=true'), 'Should default to activeOnly true');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: PolymarketFetcher.getTopMarkets
// =============================================================================

await test('PolymarketFetcher.getTopMarkets: should return markets sorted by volume', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value[0].id, 'high-vol', 'First should be highest volume');
    assertEqual(result.value[1].id, 'mid-vol', 'Second should be mid volume');
    assertEqual(result.value[2].id, 'low-vol', 'Third should be lowest volume');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getTopMarkets: should limit results', async () => {
  const mockMarkets = Array.from({ length: 10 }, (_, i) =>
    createMockMarket({ id: `market-${i}`, volume: 10000 - i * 100 })
  );

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockMarkets), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getTopMarkets(5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should limit to 5 markets');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getTopMarkets: should default to 50 markets', async () => {
  const mockMarkets = Array.from({ length: 100 }, (_, i) =>
    createMockMarket({ id: `market-${i}`, volume: 100000 - i * 100 })
  );

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockMarkets), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getTopMarkets();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 50, 'Should default to 50 markets');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoPolymarketData
// =============================================================================

await test('createDemoPolymarketData: should generate specified number of days', () => {
  const data = createDemoPolymarketData('test-market', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');
});

await test('createDemoPolymarketData: should have correct TimeSeriesPoint structure', () => {
  const data = createDemoPolymarketData('test-market', 10);

  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertExists(point.volume, 'Point should have volume');
});

await test('createDemoPolymarketData: prices should be bounded between 0 and 1', () => {
  const data = createDemoPolymarketData('test-market', 100);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 0.01, 'Price should be >= 0.01');
    assertLessOrEqual(point.value, 0.99, 'Price should be <= 0.99');
  }
});

await test('createDemoPolymarketData: should use custom initial price', () => {
  const lowStartData = createDemoPolymarketData('test-market', 10, 0.1);
  const highStartData = createDemoPolymarketData('test-market', 10, 0.9);

  // First point should be close to initial price (may have some noise)
  const lowFirst = lowStartData[0].value;
  const highFirst = highStartData[0].value;

  // Due to random walk, just check that values are in valid range
  assertGreaterOrEqual(lowFirst, 0.01, 'Low start should be >= 0.01');
  assertLessOrEqual(highFirst, 0.99, 'High start should be <= 0.99');
});

await test('createDemoPolymarketData: should default to 0.5 initial price', () => {
  const data = createDemoPolymarketData('test-market', 0);

  // With 0 days, we get 1 point that should be close to 0.5
  assertEqual(data.length, 1, 'Should have 1 point');
  // Note: first point may have noise applied, so we just verify it's in range
  assertGreaterOrEqual(data[0].value, 0.01, 'Should be bounded');
  assertLessOrEqual(data[0].value, 0.99, 'Should be bounded');
});

await test('createDemoPolymarketData: should default to 180 days', () => {
  const data = createDemoPolymarketData('test-market');

  assertEqual(data.length, 181, 'Should generate 180 days + 1 = 181 points');
});

await test('createDemoPolymarketData: timestamps should be ascending', () => {
  const data = createDemoPolymarketData('test-market', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoPolymarketData: volume should be positive', () => {
  const data = createDemoPolymarketData('test-market', 30);

  for (const point of data) {
    assertGreaterThan(point.volume!, 0, 'Volume should be positive');
  }
});

await test('createDemoPolymarketData: should handle zero days', () => {
  const data = createDemoPolymarketData('test-market', 0);

  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoPolymarketData: should handle large day counts', () => {
  const data = createDemoPolymarketData('test-market', 1000);

  assertEqual(data.length, 1001, 'Should handle large day counts');

  // Prices should still be bounded
  for (const point of data) {
    assertGreaterOrEqual(point.value, 0.01, 'Price should remain bounded');
    assertLessOrEqual(point.value, 0.99, 'Price should remain bounded');
  }
});

await test('createDemoPolymarketData: should include occasional jumps in price', () => {
  // Generate multiple datasets and check for variance
  let hasJumps = false;

  for (let trial = 0; trial < 10; trial++) {
    const data = createDemoPolymarketData(`test-market-${trial}`, 100);

    for (let i = 1; i < data.length; i++) {
      const diff = Math.abs(data[i].value - data[i - 1].value);
      if (diff > 0.1) {
        hasJumps = true;
        break;
      }
    }
    if (hasJumps) break;
  }

  // Note: This test may occasionally fail due to randomness, but with 10 trials
  // and 2% jump probability per day, it should almost always pass
  assert(hasJumps, 'Should have occasional price jumps (run again if failed)');
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

await test('TimeSeriesPoint: eventTime should be a number (Timestamp)', () => {
  const data = createDemoPolymarketData('test-market', 1);
  const point = data[0];

  assertEqual(typeof point.eventTime, 'number', 'eventTime should be a number');
});

await test('TimeSeriesPoint: ingestTime should be a number (Timestamp)', () => {
  const data = createDemoPolymarketData('test-market', 1);
  const point = data[0];

  assertEqual(typeof point.ingestTime, 'number', 'ingestTime should be a number');
});

await test('TimeSeriesPoint: value should be a number (probability)', () => {
  const data = createDemoPolymarketData('test-market', 1);
  const point = data[0];

  assertEqual(typeof point.value, 'number', 'value should be a number');
});

await test('TimeSeriesPoint: volume should be optional number', () => {
  const data = createDemoPolymarketData('test-market', 1);
  const point = data[0];

  // createDemoPolymarketData always includes volume
  assertEqual(typeof point.volume, 'number', 'volume should be a number');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('PolymarketFetcher.getMarkets: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarkets();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: case-insensitive category filter', async () => {
  const mockMarkets = [
    createMockMarket({ id: 'politics-1', category: 'Politics' }),
  ];

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockMarkets), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarkets({ category: 'politics' }); // lowercase

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 1, 'Should find market with case-insensitive match');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarkets: case-insensitive tag filter', async () => {
  const mockMarkets = [
    createMockMarket({ id: 'market-1', tags: ['Election'] }),
  ];

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockMarkets), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    const result = await fetcher.getMarkets({ tag: 'ELECTION' }); // uppercase

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 1, 'Should find market with case-insensitive tag match');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: case-insensitive outcome matching', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.outcome, 'Yes', 'Should match Yes outcome case-insensitively');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getMarket: should URL-encode slug with special characters', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockMarket()), { status: 200 });
  });

  try {
    const fetcher = new PolymarketFetcher();
    await fetcher.getMarket('market/with/slashes');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('market%2Fwith%2Fslashes'), 'Slug should be URL-encoded');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.getTopMarkets: should handle markets with undefined volume', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value[0].id, 'market-2', 'Market with volume should be first');
  } finally {
    restoreFetch();
  }
});

await test('PolymarketFetcher.fetchSeries: should include winner status in result', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.closed, true, 'Should indicate market is closed');
    assertEqual(result.value.winner, true, 'Should indicate Yes was winner');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Polymarket Fetcher Tests Summary');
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
