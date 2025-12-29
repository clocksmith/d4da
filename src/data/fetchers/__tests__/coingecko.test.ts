/**
 * CoinGecko Fetcher Unit Tests
 *
 * Tests for the CoinGeckoFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  CoinGeckoFetcher,
  COINGECKO_COINS,
  createDemoCoinGeckoData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../coingecko';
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
 * Create mock CoinGecko market chart response.
 * CoinGecko returns { prices: [[ts, value], ...], market_caps: [...], total_volumes: [...] }
 */
function createMockMarketChartResponse(count: number = 10): {
  prices: [number, number][];
  market_caps: [number, number][];
  total_volumes: [number, number][];
} {
  const now = Date.now();
  const prices: [number, number][] = [];
  const market_caps: [number, number][] = [];
  const total_volumes: [number, number][] = [];

  let basePrice = 50000;

  for (let i = 0; i < count; i++) {
    const ts = now - (count - 1 - i) * 24 * 60 * 60 * 1000;
    basePrice = basePrice * (1 + (Math.random() - 0.5) * 0.02);

    prices.push([ts, basePrice]);
    market_caps.push([ts, basePrice * 19_000_000]); // ~19M BTC supply
    total_volumes.push([ts, basePrice * 50000 * Math.random()]);
  }

  return { prices, market_caps, total_volumes };
}

// =============================================================================
// Tests: COINGECKO_COINS Constants
// =============================================================================

await test('COINGECKO_COINS: should have BITCOIN', () => {
  assertEqual(COINGECKO_COINS.BITCOIN, 'bitcoin', 'BITCOIN should be bitcoin');
});

await test('COINGECKO_COINS: should have ETHEREUM', () => {
  assertEqual(COINGECKO_COINS.ETHEREUM, 'ethereum', 'ETHEREUM should be ethereum');
});

await test('COINGECKO_COINS: should have SOLANA', () => {
  assertEqual(COINGECKO_COINS.SOLANA, 'solana', 'SOLANA should be solana');
});

await test('COINGECKO_COINS: should have CARDANO', () => {
  assertEqual(COINGECKO_COINS.CARDANO, 'cardano', 'CARDANO should be cardano');
});

await test('COINGECKO_COINS: should have DOGECOIN', () => {
  assertEqual(COINGECKO_COINS.DOGECOIN, 'dogecoin', 'DOGECOIN should be dogecoin');
});

await test('COINGECKO_COINS: should have multiple coins', () => {
  const coinCount = Object.keys(COINGECKO_COINS).length;
  assertGreaterOrEqual(coinCount, 5, 'Should have at least 5 coins');
});

// =============================================================================
// Tests: CoinGeckoFetcher.getMarketChart
// =============================================================================

await test('CoinGeckoFetcher.getMarketChart: should parse successful response', async () => {
  const mockChart = createMockMarketChartResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockChart), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getMarketChart('bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.prices.length, 5, 'Should have 5 price points');
    assertEqual(result.value.market_caps.length, 5, 'Should have 5 market cap points');
    assertEqual(result.value.total_volumes.length, 5, 'Should have 5 volume points');

    // Verify data point structure
    const pricePoint = result.value.prices[0];
    assertEqual(pricePoint.length, 2, 'Price point should be [timestamp, value]');
    assertExists(pricePoint[0], 'Price point should have timestamp');
    assertExists(pricePoint[1], 'Price point should have value');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.getMarketChart: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getMarketChart('bitcoin');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assert(result.error.retryable === true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.getMarketChart: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getMarketChart('invalid-coin-id');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.getMarketChart: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getMarketChart('bitcoin');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assert(result.error.retryable === true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.getMarketChart: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getMarketChart('bitcoin');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assert(result.error.retryable === true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.getMarketChart: should include days and currency in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ prices: [], market_caps: [], total_volumes: [] }), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    await fetcher.getMarketChart('bitcoin', 30, 'eur');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('days=30'), 'URL should include days=30');
    assert(capturedUrl!.includes('vs_currency=eur'), 'URL should include vs_currency=eur');
    assert(capturedUrl!.includes('/bitcoin/'), 'URL should include coin ID');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: CoinGeckoFetcher.getDailyPrices
// =============================================================================

await test('CoinGeckoFetcher.getDailyPrices: should return time series points', async () => {
  const mockChart = createMockMarketChartResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockChart), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getDailyPrices('bitcoin', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertExists(point.marketCap, 'Point should have marketCap');
    assertExists(point.volume, 'Point should have volume');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.getDailyPrices: should sort by time ascending', async () => {
  const mockChart = createMockMarketChartResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockChart), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getDailyPrices('bitcoin', 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Verify ascending order
    for (let i = 1; i < result.value.length; i++) {
      assertGreaterOrEqual(
        result.value[i].eventTime,
        result.value[i - 1].eventTime,
        'Points should be sorted ascending'
      );
    }
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.getDailyPrices: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getDailyPrices('bitcoin', 10);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: CoinGeckoFetcher.fetchSeries
// =============================================================================

await test('CoinGeckoFetcher.fetchSeries: should return complete fetch result', async () => {
  const mockChart = createMockMarketChartResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockChart), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.fetchSeries('bitcoin', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertEqual(result.value.coinId, 'bitcoin', 'Coin ID should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.fetchSeries: should compute data hash', async () => {
  const mockChart = createMockMarketChartResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockChart), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.fetchSeries('bitcoin', 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockChart = createMockMarketChartResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockChart), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result1 = await fetcher.fetchSeries('bitcoin', 5);
    const result2 = await fetcher.fetchSeries('bitcoin', 5);

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.fetchSeries: source URL should include coin and days', async () => {
  const mockChart = createMockMarketChartResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockChart), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.fetchSeries('ethereum', 30);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.sourceUrl.includes('ethereum'), 'Source URL should include coin ID');
    assert(result.value.sourceUrl.includes('days=30'), 'Source URL should include days');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoCoinGeckoData
// =============================================================================

await test('createDemoCoinGeckoData: should generate bitcoin data', () => {
  const data = createDemoCoinGeckoData('bitcoin', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertExists(point.marketCap, 'Point should have marketCap');
  assertExists(point.volume, 'Point should have volume');
});

await test('createDemoCoinGeckoData: should generate ethereum data with different base price', () => {
  const btcData = createDemoCoinGeckoData('bitcoin', 10);
  const ethData = createDemoCoinGeckoData('ethereum', 10);

  // BTC should have higher values than ETH
  const btcAvg = btcData.reduce((sum, p) => sum + p.value, 0) / btcData.length;
  const ethAvg = ethData.reduce((sum, p) => sum + p.value, 0) / ethData.length;

  assertGreaterThan(btcAvg, ethAvg, 'BTC average should be higher than ETH');
});

await test('createDemoCoinGeckoData: should generate solana data', () => {
  const data = createDemoCoinGeckoData('solana', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoCoinGeckoData: should generate cardano data', () => {
  const data = createDemoCoinGeckoData('cardano', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');
  // Cardano should be much cheaper than BTC
  const btcData = createDemoCoinGeckoData('bitcoin', 10);
  assertGreaterThan(btcData[0].value, data[0].value * 1000, 'BTC should be much more expensive than ADA');
});

await test('createDemoCoinGeckoData: should generate dogecoin data', () => {
  const data = createDemoCoinGeckoData('dogecoin', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoCoinGeckoData: should generate data for unknown coins', () => {
  const data = createDemoCoinGeckoData('unknown-coin', 10);

  assertGreaterThan(data.length, 0, 'Should generate data even for unknown coins');
});

await test('createDemoCoinGeckoData: should have ascending timestamps', () => {
  const data = createDemoCoinGeckoData('bitcoin', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoCoinGeckoData: volume should be positive', () => {
  const data = createDemoCoinGeckoData('bitcoin', 30);

  for (const point of data) {
    assertGreaterThan(point.volume!, 0, 'Volume should be positive');
  }
});

await test('createDemoCoinGeckoData: market cap should be positive', () => {
  const data = createDemoCoinGeckoData('bitcoin', 30);

  for (const point of data) {
    assertGreaterThan(point.marketCap!, 0, 'Market cap should be positive');
  }
});

await test('createDemoCoinGeckoData: values should be reasonable for bitcoin', () => {
  const data = createDemoCoinGeckoData('bitcoin', 30);

  for (const point of data) {
    assertGreaterThan(point.value, 1000, 'BTC price should be > $1000');
    assertLessOrEqual(point.value, 200000, 'BTC price should be <= $200000');
  }
});

// =============================================================================
// Tests: Type Interfaces
// =============================================================================

await test('TimeSeriesPoint: should have correct structure', () => {
  // Use demo data to verify the interface is correctly structured
  const data = createDemoCoinGeckoData('bitcoin', 1);
  const point = data[0];

  assertExists(point.eventTime, 'Should have eventTime');
  assertExists(point.ingestTime, 'Should have ingestTime');
  assertExists(point.value, 'Should have value');
  assertExists(point.marketCap, 'Should have marketCap');
  assertExists(point.volume, 'Should have volume');
});

await test('TimeSeriesPoint: marketCap and volume should be optional', () => {
  // Create a minimal point to verify optional fields
  const minimalPoint: TimeSeriesPoint = {
    eventTime: Date.now() as unknown as TimeSeriesPoint['eventTime'],
    ingestTime: Date.now() as unknown as TimeSeriesPoint['ingestTime'],
    value: 45000,
  };

  assertExists(minimalPoint.eventTime, 'Should have eventTime');
  assertExists(minimalPoint.value, 'Should have value');
  assertEqual(minimalPoint.marketCap, undefined, 'marketCap should be optional');
  assertEqual(minimalPoint.volume, undefined, 'volume should be optional');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('CoinGeckoFetcher.getMarketChart: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({ prices: [], market_caps: [], total_volumes: [] }), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    const result = await fetcher.getMarketChart('bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.prices.length, 0, 'Should return empty prices array');
  } finally {
    restoreFetch();
  }
});

await test('CoinGeckoFetcher.getMarketChart: should accept max days parameter', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ prices: [], market_caps: [], total_volumes: [] }), { status: 200 });
  });

  try {
    const fetcher = new CoinGeckoFetcher();
    await fetcher.getMarketChart('bitcoin', 'max');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('days=max'), 'URL should include days=max');
  } finally {
    restoreFetch();
  }
});

await test('createDemoCoinGeckoData: should handle zero days', () => {
  const data = createDemoCoinGeckoData('bitcoin', 0);

  // Should have 1 point (day 0)
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoCoinGeckoData: should handle large day counts', () => {
  const data = createDemoCoinGeckoData('bitcoin', 1000);

  assertEqual(data.length, 1001, 'Should handle large day counts');

  // Values should still be reasonable (mean reversion)
  const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
  assertGreaterThan(avg, 10000, 'Average should be reasonable for BTC');
  assertLessOrEqual(avg, 100000, 'Average should be reasonable for BTC');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('CoinGecko Fetcher Tests Summary');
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
