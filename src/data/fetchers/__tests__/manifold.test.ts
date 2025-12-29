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

await test('ManifoldMarket: should have required fields', () => {
  const market = createMockMarket();

  assertExists(market.id, 'Market should have id');
  assertExists(market.question, 'Market should have question');
  assertExists(market.outcomeType, 'Market should have outcomeType');
  assertExists(market.mechanism, 'Market should have mechanism');
  assertEqual(typeof market.volume, 'number', 'Volume should be number');
  assertEqual(typeof market.isResolved, 'boolean', 'isResolved should be boolean');
  assertEqual(typeof market.uniqueBettorCount, 'number', 'uniqueBettorCount should be number');
});

await test('ManifoldBet: should have required fields', () => {
  const bets = createMockBets(1);
  const bet = bets[0];

  assertExists(bet.id, 'Bet should have id');
  assertExists(bet.contractId, 'Bet should have contractId');
  assertExists(bet.userId, 'Bet should have userId');
  assertEqual(typeof bet.createdTime, 'number', 'createdTime should be number');
  assertEqual(typeof bet.amount, 'number', 'amount should be number');
  assertEqual(typeof bet.probBefore, 'number', 'probBefore should be number');
  assertEqual(typeof bet.probAfter, 'number', 'probAfter should be number');
});

await test('TimeSeriesPoint: should have required fields from demo data', () => {
  const points = createDemoManifoldData('test-market', 10);
  const point = points[0];

  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertEqual(typeof point.value, 'number', 'value should be number');
  assertEqual(typeof point.volume, 'number', 'volume should be number');
  assertEqual(typeof point.traderCount, 'number', 'traderCount should be number');
});

// =============================================================================
// Tests: MANIFOLD_TOPICS Constants
// =============================================================================

await test('MANIFOLD_TOPICS: should have US_POLITICS', () => {
  assertEqual(MANIFOLD_TOPICS.US_POLITICS, 'us-politics', 'US_POLITICS should be us-politics');
});

await test('MANIFOLD_TOPICS: should have AI', () => {
  assertEqual(MANIFOLD_TOPICS.AI, 'ai', 'AI should be ai');
});

await test('MANIFOLD_TOPICS: should have CRYPTO', () => {
  assertEqual(MANIFOLD_TOPICS.CRYPTO, 'crypto-prices', 'CRYPTO should be crypto-prices');
});

await test('MANIFOLD_TOPICS: should have ELECTIONS_2024', () => {
  assertEqual(MANIFOLD_TOPICS.ELECTIONS_2024, '2024-us-presidential-election', 'ELECTIONS_2024 should be 2024-us-presidential-election');
});

await test('MANIFOLD_TOPICS: should have multiple topics', () => {
  const topicCount = Object.keys(MANIFOLD_TOPICS).length;
  assertGreaterOrEqual(topicCount, 10, 'Should have at least 10 topics');
});

// =============================================================================
// Tests: MANIFOLD_MARKETS Constants
// =============================================================================

await test('MANIFOLD_MARKETS: should have AGI_BY_2030', () => {
  assertExists(MANIFOLD_MARKETS.AGI_BY_2030, 'Should have AGI_BY_2030');
});

await test('MANIFOLD_MARKETS: should have BTC_100K', () => {
  assertExists(MANIFOLD_MARKETS.BTC_100K, 'Should have BTC_100K');
});

await test('MANIFOLD_MARKETS: should have multiple markets', () => {
  const marketCount = Object.keys(MANIFOLD_MARKETS).length;
  assertGreaterOrEqual(marketCount, 5, 'Should have at least 5 well-known markets');
});

// =============================================================================
// Tests: ManifoldFetcher.getMarket
// =============================================================================

await test('ManifoldFetcher.getMarket: should parse successful response', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.id, 'test-market-123', 'Market ID should match');
    assertEqual(result.value.question, 'Will this test pass?', 'Question should match');
    assertEqual(result.value.probability, 0.65, 'Probability should match');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.getMarket: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.getMarket('test-market');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.getMarket: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.getMarket('nonexistent-market');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.getMarket: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.getMarket('test-market');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.getMarket: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.getMarket('test-market');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: ManifoldFetcher.searchMarkets
// =============================================================================

await test('ManifoldFetcher.searchMarkets: should parse successful response', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should have 2 markets');
    assertEqual(result.value[0].id, 'market-1', 'First market ID should match');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.searchMarkets: should filter by groupSlug', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    await fetcher.searchMarkets({ groupSlug: 'ai' });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('groupSlug=ai'), 'URL should include groupSlug');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.searchMarkets: should filter resolved only', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should have 2 resolved markets');
    assert(result.value.every(m => m.isResolved), 'All should be resolved');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.searchMarkets: should filter open only', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should have 2 open markets');
    assert(result.value.every(m => !m.isResolved), 'All should be open');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.searchMarkets: should limit results', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    await fetcher.searchMarkets({ limit: 50 });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('limit=50'), 'URL should include limit');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.searchMarkets: should cap limit at 1000', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    await fetcher.searchMarkets({ limit: 5000 });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('limit=1000'), 'URL should cap limit at 1000');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: ManifoldFetcher.getMarketBets
// =============================================================================

await test('ManifoldFetcher.getMarketBets: should parse successful response', async () => {
  const mockBets = createMockBets(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockBets), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.getMarketBets('test-market-123');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 bets');
    assertExists(result.value[0].probAfter, 'Bet should have probAfter');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.getMarketBets: should include contractId in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    await fetcher.getMarketBets('my-market-id');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('contractId=my-market-id'), 'URL should include contractId');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.getMarketBets: should handle pagination', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    await fetcher.getMarketBets('test-market', { limit: 100, before: 'bet-123' });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('limit=100'), 'URL should include limit');
    assert(capturedUrl!.includes('before=bet-123'), 'URL should include before');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: ManifoldFetcher.getProbabilityHistory
// =============================================================================

await test('ManifoldFetcher.getProbabilityHistory: should aggregate bets to daily points', async () => {
  const mockBets = createMockBets(30);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockBets), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.getProbabilityHistory('test-market');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertGreaterThan(result.value.length, 0, 'Should have points');

    // Check point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertGreaterOrEqual(point.value, 0, 'Probability should be >= 0');
    assertLessOrEqual(point.value, 1, 'Probability should be <= 1');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.getProbabilityHistory: should handle empty bets', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.getProbabilityHistory('test-market');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should have no points for no bets');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.getProbabilityHistory: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.getProbabilityHistory('test-market');

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: ManifoldFetcher.fetchSeries
// =============================================================================

await test('ManifoldFetcher.fetchSeries: should return complete fetch result', async () => {
  const mockMarket = createMockMarket();
  const mockBets = createMockBets(20);
  let requestCount = 0;

  installMockFetch(async (url) => {
    requestCount++;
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertEqual(result.value.marketId, 'test-market-123', 'Market ID should match');
    assertEqual(result.value.question, 'Will this test pass?', 'Question should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
    assertEqual(result.value.isResolved, false, 'isResolved should match');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.fetchSeries: should compute data hash', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.fetchSeries: should include resolution for resolved market', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.isResolved, true, 'Should be resolved');
    assertEqual(result.value.resolution, 'YES', 'Resolution should be YES');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.fetchSeries: should use current probability if no bets', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 1, 'Should have one point from current probability');
    assertEqual(result.value.points[0].value, 0.75, 'Point should have current probability');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.fetchSeries: should propagate market error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    const result = await fetcher.fetchSeries('nonexistent');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: ManifoldFetcher.fetchMarketsByTopic
// =============================================================================

await test('ManifoldFetcher.fetchMarketsByTopic: should search by topic', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    await fetcher.fetchMarketsByTopic('ai');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('groupSlug=ai'), 'Should include groupSlug');
    assert(capturedUrl!.includes('sort=liquidity'), 'Should sort by liquidity');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher.fetchMarketsByTopic: should use custom limit', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    await fetcher.fetchMarketsByTopic('ai', { limit: 50 });

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('limit=50'), 'Should use custom limit');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoManifoldData
// =============================================================================

await test('createDemoManifoldData: should generate correct number of points', () => {
  const data = createDemoManifoldData('test-market', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');
});

await test('createDemoManifoldData: should have valid probability values', () => {
  const data = createDemoManifoldData('test-market', 100);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 0.01, 'Probability should be >= 0.01');
    assertLessOrEqual(point.value, 0.99, 'Probability should be <= 0.99');
  }
});

await test('createDemoManifoldData: should use initial probability', () => {
  const data = createDemoManifoldData('test-market', 5, 0.8);

  // First point should be close to initial probability
  const firstValue = data[0].value;
  assertGreaterOrEqual(firstValue, 0.6, 'First value should be close to initial');
  assertLessOrEqual(firstValue, 1.0, 'First value should be close to initial');
});

await test('createDemoManifoldData: should have ascending timestamps', () => {
  const data = createDemoManifoldData('test-market', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoManifoldData: should have positive volume', () => {
  const data = createDemoManifoldData('test-market', 30);

  for (const point of data) {
    assertExists(point.volume, 'Should have volume');
    assertGreaterOrEqual(point.volume!, 0, 'Volume should be >= 0');
  }
});

await test('createDemoManifoldData: should have positive trader count', () => {
  const data = createDemoManifoldData('test-market', 30);

  for (const point of data) {
    assertExists(point.traderCount, 'Should have traderCount');
    assertGreaterOrEqual(point.traderCount!, 1, 'Trader count should be >= 1');
  }
});

await test('createDemoManifoldData: should handle zero days', () => {
  const data = createDemoManifoldData('test-market', 0);

  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoManifoldData: should handle large day counts', () => {
  const data = createDemoManifoldData('test-market', 365);

  assertEqual(data.length, 366, 'Should handle large day counts');

  // Values should still be bounded
  for (const point of data) {
    assertGreaterOrEqual(point.value, 0.01, 'Probability should stay bounded');
    assertLessOrEqual(point.value, 0.99, 'Probability should stay bounded');
  }
});

await test('createDemoManifoldData: should simulate volatility changes', () => {
  const data = createDemoManifoldData('test-market', 100);

  // Find min and max to verify variation exists
  let min = Infinity;
  let max = -Infinity;
  for (const point of data) {
    if (point.value < min) min = point.value;
    if (point.value > max) max = point.value;
  }

  // Should have some variation (not flat)
  assertGreaterThan(max - min, 0.05, 'Data should have variation');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('ManifoldFetcher.getMarket: should URL encode market ID', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockMarket()), { status: 200 });
  });

  try {
    const fetcher = new ManifoldFetcher();
    await fetcher.getMarket('market/with/slashes');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('market%2Fwith%2Fslashes'), 'Should URL encode market ID');
  } finally {
    restoreFetch();
  }
});

await test('ManifoldFetcher: should handle market with no probability', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 0, 'Should have no points without probability');
  } finally {
    restoreFetch();
  }
});

await test('createDemoManifoldData: values should be rounded to 3 decimals', () => {
  const data = createDemoManifoldData('test-market', 10);

  for (const point of data) {
    const decimals = (point.value.toString().split('.')[1] || '').length;
    assertLessOrEqual(decimals, 3, 'Value should have at most 3 decimal places');
  }
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Manifold Fetcher Tests Summary');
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
