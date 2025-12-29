/**
 * FRED Fetcher Unit Tests
 *
 * Tests for the FREDFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Series metadata fetching
 * - Missing value handling
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  FREDFetcher,
  FRED_SERIES,
  createDemoFREDData,
  type FREDSeries,
  type FREDObservation,
  type TimeSeriesPoint,
} from '../fred';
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
 * Create mock FRED series response.
 */
function createMockSeriesResponse(seriesId: string = 'DFF'): object {
  return {
    realtime_start: '2024-01-01',
    realtime_end: '2024-12-31',
    seriess: [
      {
        id: seriesId,
        title: 'Federal Funds Effective Rate',
        observation_start: '1954-07-01',
        observation_end: '2024-12-20',
        frequency: 'Daily',
        units: 'Percent',
        seasonal_adjustment: 'Not Seasonally Adjusted',
        last_updated: '2024-12-21',
      },
    ],
  };
}

/**
 * Create mock FRED observations response.
 */
function createMockObservationsResponse(count: number = 10): object {
  const observations: FREDObservation[] = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const dateStr = date.toISOString().split('T')[0];
    observations.push({
      date: dateStr,
      value: (5.0 + Math.random() * 0.5).toFixed(2),
      realtime_start: dateStr,
      realtime_end: dateStr,
    });
  }

  return {
    realtime_start: '2024-01-01',
    realtime_end: '2024-12-31',
    observation_start: '2024-01-01',
    observation_end: '2024-12-31',
    units: 'Percent',
    output_type: 1,
    file_type: 'json',
    order_by: 'observation_date',
    sort_order: 'asc',
    count: count,
    offset: 0,
    limit: 100000,
    observations: observations.reverse(), // FRED returns ascending order
  };
}

// =============================================================================
// Tests: FRED_SERIES Constants
// =============================================================================

await test('FRED_SERIES: should have FED_FUNDS_RATE', () => {
  assertEqual(FRED_SERIES.FED_FUNDS_RATE, 'DFF', 'FED_FUNDS_RATE should be DFF');
});

await test('FRED_SERIES: should have CPI', () => {
  assertEqual(FRED_SERIES.CPI, 'CPIAUCSL', 'CPI should be CPIAUCSL');
});

await test('FRED_SERIES: should have UNEMPLOYMENT', () => {
  assertEqual(FRED_SERIES.UNEMPLOYMENT, 'UNRATE', 'UNEMPLOYMENT should be UNRATE');
});

await test('FRED_SERIES: should have GDP', () => {
  assertEqual(FRED_SERIES.GDP, 'GDP', 'GDP should be GDP');
});

await test('FRED_SERIES: should have multiple series', () => {
  const seriesCount = Object.keys(FRED_SERIES).length;
  assertGreaterOrEqual(seriesCount, 8, 'Should have at least 8 series');
});

// =============================================================================
// Tests: FREDFetcher Constructor
// =============================================================================

await test('FREDFetcher: should use default API key', () => {
  const fetcher = new FREDFetcher();
  // Just verify it doesn't throw
  assertExists(fetcher, 'Fetcher should be created');
});

await test('FREDFetcher: should accept custom API key', () => {
  const fetcher = new FREDFetcher('custom-api-key-12345');
  assertExists(fetcher, 'Fetcher should be created with custom key');
});

// =============================================================================
// Tests: FREDFetcher.getSeriesInfo
// =============================================================================

await test('FREDFetcher.getSeriesInfo: should parse successful response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockSeriesResponse('DFF')), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.getSeriesInfo('DFF');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertExists(result.value, 'Should have series info');
    assertEqual(result.value!.id, 'DFF', 'Series ID should match');
    assertExists(result.value!.title, 'Should have title');
    assertExists(result.value!.frequency, 'Should have frequency');
    assertExists(result.value!.units, 'Should have units');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.getSeriesInfo: should handle empty series', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({
      realtime_start: '2024-01-01',
      realtime_end: '2024-12-31',
      seriess: [],
    }), { status: 200 });
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.getSeriesInfo('UNKNOWN');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value, null, 'Should return null for unknown series');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.getSeriesInfo: should handle rate limit', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.getSeriesInfo('DFF');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.getSeriesInfo: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.getSeriesInfo('DFF');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: FREDFetcher.getObservations
// =============================================================================

await test('FREDFetcher.getObservations: should parse successful response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockObservationsResponse(5)), {
      status: 200,
    });
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.getObservations('DFF');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 observations');

    // Verify observation structure
    const obs = result.value[0];
    assertExists(obs.date, 'Should have date');
    assertExists(obs.value, 'Should have value');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.getObservations: should include date range in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockObservationsResponse(1)), { status: 200 });
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    await fetcher.getObservations('DFF', '2024-01-01', '2024-12-31');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('observation_start=2024-01-01'), 'URL should include start');
    assert(capturedUrl!.includes('observation_end=2024-12-31'), 'URL should include end');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.getObservations: should include API key in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockObservationsResponse(1)), { status: 200 });
  });

  try {
    const fetcher = new FREDFetcher('my-secret-key');
    await fetcher.getObservations('DFF');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('api_key=my-secret-key'), 'URL should include API key');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: FREDFetcher.fetchSeries
// =============================================================================

await test('FREDFetcher.fetchSeries: should return complete fetch result', async () => {
  let requestCount = 0;

  installMockFetch(async (url) => {
    requestCount++;
    const urlStr = url.toString();

    if (urlStr.includes('/series?')) {
      return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
    } else if (urlStr.includes('/observations?')) {
      return new Response(JSON.stringify(createMockObservationsResponse(10)), { status: 200 });
    }

    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.fetchSeries('DFF');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.seriesId, 'DFF', 'Series ID should match');
    assertExists(result.value.series, 'Should have series info');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.fetchSeries: should fetch in parallel', async () => {
  const requestTimes: number[] = [];

  installMockFetch(async (url) => {
    requestTimes.push(Date.now());
    // Add small delay to check parallelism
    await new Promise(r => setTimeout(r, 10));

    const urlStr = url.toString();
    if (urlStr.includes('/series?')) {
      return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
    } else {
      return new Response(JSON.stringify(createMockObservationsResponse(5)), { status: 200 });
    }
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    await fetcher.fetchSeries('DFF');

    assertEqual(requestTimes.length, 2, 'Should make 2 requests');
    // Requests should be nearly simultaneous (within 5ms)
    const timeDiff = Math.abs(requestTimes[1] - requestTimes[0]);
    assert(timeDiff < 20, `Requests should be parallel (diff: ${timeDiff}ms)`);
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.fetchSeries: should skip missing values', async () => {
  installMockFetch(async (url) => {
    const urlStr = url.toString();

    if (urlStr.includes('/series?')) {
      return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
    } else {
      // Response with missing values (FRED uses '.')
      return new Response(JSON.stringify({
        observations: [
          { date: '2024-01-01', value: '5.0', realtime_start: '2024-01-01', realtime_end: '2024-01-01' },
          { date: '2024-01-02', value: '.', realtime_start: '2024-01-02', realtime_end: '2024-01-02' },
          { date: '2024-01-03', value: '5.1', realtime_start: '2024-01-03', realtime_end: '2024-01-03' },
        ],
      }), { status: 200 });
    }
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.fetchSeries('DFF');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 2, 'Should skip missing value');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.fetchSeries: should skip NaN values', async () => {
  installMockFetch(async (url) => {
    const urlStr = url.toString();

    if (urlStr.includes('/series?')) {
      return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
    } else {
      return new Response(JSON.stringify({
        observations: [
          { date: '2024-01-01', value: '5.0', realtime_start: '2024-01-01', realtime_end: '2024-01-01' },
          { date: '2024-01-02', value: 'NaN', realtime_start: '2024-01-02', realtime_end: '2024-01-02' },
          { date: '2024-01-03', value: 'invalid', realtime_start: '2024-01-03', realtime_end: '2024-01-03' },
        ],
      }), { status: 200 });
    }
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.fetchSeries('DFF');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 1, 'Should skip invalid values');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.fetchSeries: should propagate series info error', async () => {
  installMockFetch(async (url) => {
    const urlStr = url.toString();

    if (urlStr.includes('/series?')) {
      return new Response('Error', { status: 500 });
    } else {
      return new Response(JSON.stringify(createMockObservationsResponse(5)), { status: 200 });
    }
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.fetchSeries('DFF');

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.fetchSeries: should propagate observations error', async () => {
  installMockFetch(async (url) => {
    const urlStr = url.toString();

    if (urlStr.includes('/series?')) {
      return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
    } else {
      return new Response('Error', { status: 500 });
    }
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.fetchSeries('DFF');

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoFREDData
// =============================================================================

await test('createDemoFREDData: should generate DFF data', () => {
  const data = createDemoFREDData('DFF', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
});

await test('createDemoFREDData: should generate CPI data with different values', () => {
  const dffData = createDemoFREDData('DFF', 10);
  const cpiData = createDemoFREDData('CPIAUCSL', 10);

  // CPI should have higher values than DFF (rate around 5%, CPI around 300)
  const dffAvg = dffData.reduce((sum, p) => sum + p.value, 0) / dffData.length;
  const cpiAvg = cpiData.reduce((sum, p) => sum + p.value, 0) / cpiData.length;

  assertGreaterThan(cpiAvg, dffAvg, 'CPI average should be higher than DFF');
});

await test('createDemoFREDData: should generate UNRATE data', () => {
  const data = createDemoFREDData('UNRATE', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');

  // Unemployment rate should be reasonable (0-20%)
  for (const point of data) {
    assertGreaterThan(point.value, 0, 'Value should be positive');
    assert(point.value < 20, 'Unemployment should be < 20%');
  }
});

await test('createDemoFREDData: should generate data for unknown series', () => {
  const data = createDemoFREDData('UNKNOWN_SERIES', 10);

  assertGreaterThan(data.length, 0, 'Should generate data even for unknown series');
});

await test('createDemoFREDData: should have ascending timestamps', () => {
  const data = createDemoFREDData('DFF', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoFREDData: should have sinusoidal pattern', () => {
  const data = createDemoFREDData('DFF', 100);

  // Find min and max
  let min = Infinity;
  let max = -Infinity;
  for (const point of data) {
    if (point.value < min) min = point.value;
    if (point.value > max) max = point.value;
  }

  // Should have some variation (not flat)
  assertGreaterThan(max - min, 0.1, 'Data should have variation');
});

await test('createDemoFREDData: should handle zero days', () => {
  const data = createDemoFREDData('DFF', 0);

  assertEqual(data.length, 1, 'Should have one point for zero days');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('FREDFetcher: should handle empty observations', async () => {
  installMockFetch(async (url) => {
    const urlStr = url.toString();

    if (urlStr.includes('/series?')) {
      return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
    } else {
      return new Response(JSON.stringify({ observations: [] }), { status: 200 });
    }
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.fetchSeries('DFF');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 0, 'Should return empty points');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockSeriesResponse = createMockSeriesResponse('DFF');
  const mockObsResponse = createMockObservationsResponse(5);

  installMockFetch(async (url) => {
    const urlStr = url.toString();
    if (urlStr.includes('/series?')) {
      return new Response(JSON.stringify(mockSeriesResponse), { status: 200 });
    } else {
      return new Response(JSON.stringify(mockObsResponse), { status: 200 });
    }
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result1 = await fetcher.fetchSeries('DFF');
    const result2 = await fetcher.fetchSeries('DFF');

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('FREDFetcher: should parse negative values', async () => {
  installMockFetch(async (url) => {
    const urlStr = url.toString();

    if (urlStr.includes('/series?')) {
      return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
    } else {
      return new Response(JSON.stringify({
        observations: [
          { date: '2024-01-01', value: '-0.5', realtime_start: '2024-01-01', realtime_end: '2024-01-01' },
          { date: '2024-01-02', value: '0.0', realtime_start: '2024-01-02', realtime_end: '2024-01-02' },
          { date: '2024-01-03', value: '0.25', realtime_start: '2024-01-03', realtime_end: '2024-01-03' },
        ],
      }), { status: 200 });
    }
  });

  try {
    const fetcher = new FREDFetcher('test-api-key');
    const result = await fetcher.fetchSeries('DFF');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 3, 'Should parse all values');
    assertEqual(result.value.points[0].value, -0.5, 'Should parse negative value');
    assertEqual(result.value.points[1].value, 0.0, 'Should parse zero');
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
console.log('FRED Fetcher Tests Summary');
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
