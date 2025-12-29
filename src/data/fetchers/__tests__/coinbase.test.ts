/**
 * Coinbase Fetcher Unit Tests
 *
 * Tests for the CoinbaseFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  CoinbaseFetcher,
  COINBASE_PRODUCTS,
  createDemoCryptoData,
  type CoinbaseCandle,
  type TimeSeriesPoint,
} from '../coinbase';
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
 * Create mock Coinbase candle response.
 * Coinbase returns arrays: [time, low, high, open, close, volume]
 */
function createMockCandleResponse(count: number = 10): number[][] {
  const candles: number[][] = [];
  const now = Math.floor(Date.now() / 1000);

  for (let i = 0; i < count; i++) {
    const time = now - i * 86400;
    const basePrice = 50000 + Math.random() * 1000;
    candles.push([
      time,                         // time
      basePrice - 100,              // low
      basePrice + 100,              // high
      basePrice - 50,               // open
      basePrice + 50,               // close
      Math.random() * 1000000,      // volume
    ]);
  }

  return candles;
}

// =============================================================================
// Tests: COINBASE_PRODUCTS Constants
// =============================================================================

await test('COINBASE_PRODUCTS: should have BTC_USD', () => {
  assertEqual(COINBASE_PRODUCTS.BTC_USD, 'BTC-USD', 'BTC_USD should be BTC-USD');
});

await test('COINBASE_PRODUCTS: should have ETH_USD', () => {
  assertEqual(COINBASE_PRODUCTS.ETH_USD, 'ETH-USD', 'ETH_USD should be ETH-USD');
});

await test('COINBASE_PRODUCTS: should have SOL_USD', () => {
  assertEqual(COINBASE_PRODUCTS.SOL_USD, 'SOL-USD', 'SOL_USD should be SOL-USD');
});

await test('COINBASE_PRODUCTS: should have multiple products', () => {
  const productCount = Object.keys(COINBASE_PRODUCTS).length;
  assertGreaterOrEqual(productCount, 5, 'Should have at least 5 products');
});

// =============================================================================
// Tests: CoinbaseFetcher.getCandles
// =============================================================================

await test('CoinbaseFetcher.getCandles: should parse successful response', async () => {
  const mockCandles = createMockCandleResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockCandles), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getCandles('BTC-USD');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 candles');

    // Verify candle structure
    const candle = result.value[0];
    assertExists(candle.time, 'Candle should have time');
    assertExists(candle.low, 'Candle should have low');
    assertExists(candle.high, 'Candle should have high');
    assertExists(candle.open, 'Candle should have open');
    assertExists(candle.close, 'Candle should have close');
    assertExists(candle.volume, 'Candle should have volume');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher.getCandles: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getCandles('BTC-USD');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher.getCandles: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getCandles('INVALID-PRODUCT');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher.getCandles: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getCandles('BTC-USD');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher.getCandles: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getCandles('BTC-USD');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher.getCandles: should include date range in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    await fetcher.getCandles('BTC-USD', 86400, '2024-01-01', '2024-01-31');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('start='), 'URL should include start');
    assert(capturedUrl!.includes('end='), 'URL should include end');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: CoinbaseFetcher.getDailyPrices
// =============================================================================

await test('CoinbaseFetcher.getDailyPrices: should return time series points', async () => {
  const mockCandles = createMockCandleResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockCandles), { status: 200 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getDailyPrices('BTC-USD', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertExists(point.open, 'Point should have open');
    assertExists(point.high, 'Point should have high');
    assertExists(point.low, 'Point should have low');
    assertExists(point.volume, 'Point should have volume');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher.getDailyPrices: should sort by time ascending', async () => {
  // Create candles in descending order (as Coinbase returns them)
  const mockCandles = createMockCandleResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockCandles), { status: 200 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getDailyPrices('BTC-USD', 5);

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

await test('CoinbaseFetcher.getDailyPrices: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getDailyPrices('BTC-USD', 10);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: CoinbaseFetcher.fetchSeries
// =============================================================================

await test('CoinbaseFetcher.fetchSeries: should return complete fetch result', async () => {
  const mockCandles = createMockCandleResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockCandles), { status: 200 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.fetchSeries('BTC-USD', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertEqual(result.value.productId, 'BTC-USD', 'Product ID should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher.fetchSeries: should compute data hash', async () => {
  const mockCandles = createMockCandleResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockCandles), { status: 200 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.fetchSeries('BTC-USD', 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockCandles = createMockCandleResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockCandles), { status: 200 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result1 = await fetcher.fetchSeries('BTC-USD', 5);
    const result2 = await fetcher.fetchSeries('BTC-USD', 5);

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoCryptoData
// =============================================================================

await test('createDemoCryptoData: should generate BTC data', () => {
  const data = createDemoCryptoData('BTC-USD', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertExists(point.open, 'Point should have open');
  assertExists(point.high, 'Point should have high');
  assertExists(point.low, 'Point should have low');
  assertExists(point.volume, 'Point should have volume');
});

await test('createDemoCryptoData: should generate ETH data with different base price', () => {
  const btcData = createDemoCryptoData('BTC-USD', 10);
  const ethData = createDemoCryptoData('ETH-USD', 10);

  // BTC should have higher values than ETH
  const btcAvg = btcData.reduce((sum, p) => sum + p.value, 0) / btcData.length;
  const ethAvg = ethData.reduce((sum, p) => sum + p.value, 0) / ethData.length;

  assertGreaterThan(btcAvg, ethAvg, 'BTC average should be higher than ETH');
});

await test('createDemoCryptoData: should generate SOL data', () => {
  const data = createDemoCryptoData('SOL-USD', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoCryptoData: should generate data for unknown products', () => {
  const data = createDemoCryptoData('UNKNOWN-USD', 10);

  assertGreaterThan(data.length, 0, 'Should generate data even for unknown products');
});

await test('createDemoCryptoData: OHLC should be consistent', () => {
  const data = createDemoCryptoData('BTC-USD', 30);

  for (const point of data) {
    assertLessOrEqual(point.low!, point.open!, 'Low should be <= open');
    assertLessOrEqual(point.low!, point.value, 'Low should be <= close/value');
    assertLessOrEqual(point.low!, point.high!, 'Low should be <= high');
    assertGreaterOrEqual(point.high!, point.open!, 'High should be >= open');
    assertGreaterOrEqual(point.high!, point.value, 'High should be >= close/value');
  }
});

await test('createDemoCryptoData: should have ascending timestamps', () => {
  const data = createDemoCryptoData('BTC-USD', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoCryptoData: volume should be positive', () => {
  const data = createDemoCryptoData('BTC-USD', 30);

  for (const point of data) {
    assertGreaterThan(point.volume!, 0, 'Volume should be positive');
  }
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('CoinbaseFetcher.getCandles: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CoinbaseFetcher();
    const result = await fetcher.getCandles('BTC-USD');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('CoinbaseFetcher: should use different granularities', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CoinbaseFetcher();

    // Test hourly granularity (3600 seconds)
    await fetcher.getCandles('BTC-USD', 3600);
    assert(capturedUrl!.includes('granularity=3600'), 'Should use hourly granularity');

    // Test 5-minute granularity (300 seconds)
    await fetcher.getCandles('BTC-USD', 300);
    assert(capturedUrl!.includes('granularity=300'), 'Should use 5-minute granularity');
  } finally {
    restoreFetch();
  }
});

await test('createDemoCryptoData: should handle zero days', () => {
  const data = createDemoCryptoData('BTC-USD', 0);

  // Should have 1 point (day 0)
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoCryptoData: should handle large day counts', () => {
  const data = createDemoCryptoData('BTC-USD', 1000);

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
console.log('Coinbase Fetcher Tests Summary');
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
