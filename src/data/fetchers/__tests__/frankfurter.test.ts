/**
 * Frankfurter Fetcher Unit Tests
 *
 * Tests for the FrankfurterFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  FrankfurterFetcher,
  FRANKFURTER_CURRENCIES,
  createDemoFrankfurterData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../frankfurter';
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
 * Create mock Frankfurter time-series response.
 */
function createMockTimeSeriesResponse(currency: string, days: number = 5): {
  amount: number;
  base: string;
  start_date: string;
  end_date: string;
  rates: Record<string, Record<string, number>>;
} {
  const now = Date.now();
  const rates: Record<string, Record<string, number>> = {};
  let rate = currency === 'JPY' ? 149.5 : currency === 'GBP' ? 0.79 : 0.92;

  for (let i = days; i >= 0; i--) {
    const date = new Date(now - i * 24 * 60 * 60 * 1000);
    const dateStr = date.toISOString().slice(0, 10);
    rate = rate * (1 + (Math.random() - 0.5) * 0.006);
    rates[dateStr] = { [currency]: Math.round(rate * 10000) / 10000 };
  }

  const dates = Object.keys(rates).sort();
  return {
    amount: 1,
    base: 'USD',
    start_date: dates[0],
    end_date: dates[dates.length - 1],
    rates,
  };
}

// =============================================================================
// Tests: FRANKFURTER_CURRENCIES Constants
// =============================================================================

await test('FRANKFURTER_CURRENCIES: should have EUR', () => {
  assertEqual(FRANKFURTER_CURRENCIES.EUR, 'EUR', 'EUR should be EUR');
});

await test('FRANKFURTER_CURRENCIES: should have GBP', () => {
  assertEqual(FRANKFURTER_CURRENCIES.GBP, 'GBP', 'GBP should be GBP');
});

await test('FRANKFURTER_CURRENCIES: should have JPY', () => {
  assertEqual(FRANKFURTER_CURRENCIES.JPY, 'JPY', 'JPY should be JPY');
});

await test('FRANKFURTER_CURRENCIES: should have multiple currencies', () => {
  const count = Object.keys(FRANKFURTER_CURRENCIES).length;
  assertGreaterOrEqual(count, 10, 'Should have at least 10 currencies');
});

// =============================================================================
// Tests: FrankfurterFetcher.getTimeSeries
// =============================================================================

await test('FrankfurterFetcher.getTimeSeries: should parse successful response', async () => {
  const mockData = createMockTimeSeriesResponse('EUR', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.base, 'USD', 'Base should be USD');
    assertGreaterThan(Object.keys(result.value.rates).length, 0, 'Should have rate entries');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.getTimeSeries: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assert(result.error.retryable === true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.getTimeSeries: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getTimeSeries('INVALID', '2025-01-01', '2025-01-06');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.getTimeSeries: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assert(result.error.retryable === true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.getTimeSeries: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assert(result.error.retryable === true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.getTimeSeries: should include currency in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    const mockData = createMockTimeSeriesResponse('GBP', 0);
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    await fetcher.getTimeSeries('GBP', '2025-01-01', '2025-01-06');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('to=GBP'), 'URL should include to=GBP');
    assert(capturedUrl!.includes('from=USD'), 'URL should include from=USD');
    assert(capturedUrl!.includes('2025-01-01'), 'URL should include start date');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: FrankfurterFetcher.getDailyRates
// =============================================================================

await test('FrankfurterFetcher.getDailyRates: should return time series points', async () => {
  const mockData = createMockTimeSeriesResponse('EUR', 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getDailyRates('EUR', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.getDailyRates: should sort by time ascending', async () => {
  const mockData = createMockTimeSeriesResponse('EUR', 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getDailyRates('EUR', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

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

await test('FrankfurterFetcher.getDailyRates: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getDailyRates('EUR', 10);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: FrankfurterFetcher.fetchSeries
// =============================================================================

await test('FrankfurterFetcher.fetchSeries: should return complete fetch result', async () => {
  const mockData = createMockTimeSeriesResponse('EUR', 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.fetchSeries('EUR', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.currency, 'EUR', 'Currency should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.fetchSeries: should compute data hash', async () => {
  const mockData = createMockTimeSeriesResponse('EUR', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.fetchSeries('EUR', 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockData = createMockTimeSeriesResponse('EUR', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result1 = await fetcher.fetchSeries('EUR', 5);
    const result2 = await fetcher.fetchSeries('EUR', 5);

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.fetchSeries: source URL should include currency', async () => {
  const mockData = createMockTimeSeriesResponse('GBP', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.fetchSeries('GBP', 30);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.sourceUrl.includes('GBP'), 'Source URL should include currency');
    assert(result.value.sourceUrl.includes('USD'), 'Source URL should include base currency');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoFrankfurterData
// =============================================================================

await test('createDemoFrankfurterData: should generate EUR data', () => {
  const data = createDemoFrankfurterData('EUR', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
});

await test('createDemoFrankfurterData: EUR and JPY should have different magnitudes', () => {
  const eurData = createDemoFrankfurterData('EUR', 10);
  const jpyData = createDemoFrankfurterData('JPY', 10);

  const eurAvg = eurData.reduce((sum, p) => sum + p.value, 0) / eurData.length;
  const jpyAvg = jpyData.reduce((sum, p) => sum + p.value, 0) / jpyData.length;

  assertGreaterThan(jpyAvg, eurAvg * 10, 'JPY should be much larger than EUR');
});

await test('createDemoFrankfurterData: should generate GBP data', () => {
  const data = createDemoFrankfurterData('GBP', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoFrankfurterData: should generate data for unknown currencies', () => {
  const data = createDemoFrankfurterData('XYZ', 10);

  assertGreaterThan(data.length, 0, 'Should generate data even for unknown currencies');
});

await test('createDemoFrankfurterData: should have ascending timestamps', () => {
  const data = createDemoFrankfurterData('EUR', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoFrankfurterData: values should be positive', () => {
  const data = createDemoFrankfurterData('EUR', 30);

  for (const point of data) {
    assertGreaterThan(point.value, 0, 'Value should be positive');
  }
});

await test('createDemoFrankfurterData: EUR values should be reasonable', () => {
  const data = createDemoFrankfurterData('EUR', 30);

  for (const point of data) {
    assertGreaterThan(point.value, 0.5, 'EUR rate should be > 0.5');
    assertLessOrEqual(point.value, 2.0, 'EUR rate should be <= 2.0');
  }
});

await test('createDemoFrankfurterData: should handle zero days', () => {
  const data = createDemoFrankfurterData('EUR', 0);
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoFrankfurterData: should handle large day counts', () => {
  const data = createDemoFrankfurterData('EUR', 1000);
  assertEqual(data.length, 1001, 'Should handle large day counts');

  const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
  assertGreaterThan(avg, 0.3, 'Average should be reasonable for EUR');
  assertLessOrEqual(avg, 3.0, 'Average should be reasonable for EUR');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('FrankfurterFetcher.getTimeSeries: should handle empty rates', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({
      amount: 1,
      base: 'USD',
      start_date: '2025-01-01',
      end_date: '2025-01-06',
      rates: {},
    }), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(Object.keys(result.value.rates).length, 0, 'Should return empty rates');
  } finally {
    restoreFetch();
  }
});

await test('FrankfurterFetcher.getDailyRates: should skip dates without target currency', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({
      amount: 1,
      base: 'USD',
      start_date: '2025-01-01',
      end_date: '2025-01-03',
      rates: {
        '2025-01-01': { EUR: 0.92 },
        '2025-01-02': { GBP: 0.79 },  // No EUR entry
        '2025-01-03': { EUR: 0.93 },
      },
    }), { status: 200 });
  });

  try {
    const fetcher = new FrankfurterFetcher();
    const result = await fetcher.getDailyRates('EUR', 3);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should only include dates with EUR');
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
console.log('Frankfurter Fetcher Tests Summary');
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
