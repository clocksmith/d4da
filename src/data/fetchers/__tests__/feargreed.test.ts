/**
 * Fear & Greed Index Fetcher Unit Tests
 *
 * Tests for the FearGreedFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors, invalid responses)
 * - Demo data generation
 * - Classification labels
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  FearGreedFetcher,
  FEAR_GREED_LABELS,
  createDemoFearGreedData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../feargreed';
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
 * Create mock Fear & Greed API response.
 * API returns timestamps in seconds and values as strings.
 */
function createMockFearGreedResponse(count: number = 10): {
  data: Array<{ value: string; value_classification: string; timestamp: string }>;
} {
  const now = Math.floor(Date.now() / 1000);
  const data: Array<{ value: string; value_classification: string; timestamp: string }> = [];

  for (let i = 0; i < count; i++) {
    const ts = now - (count - 1 - i) * 24 * 60 * 60;
    const value = Math.floor(Math.random() * 100);
    let classification: string;
    if (value <= 24) classification = 'Extreme Fear';
    else if (value <= 44) classification = 'Fear';
    else if (value <= 55) classification = 'Neutral';
    else if (value <= 74) classification = 'Greed';
    else classification = 'Extreme Greed';

    data.push({
      value: String(value),
      value_classification: classification,
      timestamp: String(ts),
    });
  }

  return { data };
}

// =============================================================================
// Tests: FEAR_GREED_LABELS Constants
// =============================================================================

await test('FEAR_GREED_LABELS: should have Extreme Fear label', () => {
  assertEqual(FEAR_GREED_LABELS['0-24'], 'Extreme Fear', 'Should have Extreme Fear');
});

await test('FEAR_GREED_LABELS: should have Fear label', () => {
  assertEqual(FEAR_GREED_LABELS['25-44'], 'Fear', 'Should have Fear');
});

await test('FEAR_GREED_LABELS: should have Neutral label', () => {
  assertEqual(FEAR_GREED_LABELS['45-55'], 'Neutral', 'Should have Neutral');
});

await test('FEAR_GREED_LABELS: should have Greed label', () => {
  assertEqual(FEAR_GREED_LABELS['56-74'], 'Greed', 'Should have Greed');
});

await test('FEAR_GREED_LABELS: should have Extreme Greed label', () => {
  assertEqual(FEAR_GREED_LABELS['75-100'], 'Extreme Greed', 'Should have Extreme Greed');
});

await test('FEAR_GREED_LABELS: should have 5 labels', () => {
  assertEqual(Object.keys(FEAR_GREED_LABELS).length, 5, 'Should have exactly 5 labels');
});

// =============================================================================
// Tests: FearGreedFetcher.fetchSeries
// =============================================================================

await test('FearGreedFetcher.fetchSeries: should parse successful response', async () => {
  const mockData = createMockFearGreedResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 10, 'Should have 10 points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: points should have classification', async () => {
  const mockData = createMockFearGreedResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value.points[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.classification, 'Point should have classification');
    assertGreaterOrEqual(point.value, 0, 'Value should be >= 0');
    assertLessOrEqual(point.value, 100, 'Value should be <= 100');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: should sort by time ascending', async () => {
  const mockData = createMockFearGreedResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    for (let i = 1; i < result.value.points.length; i++) {
      assertGreaterOrEqual(
        result.value.points[i].eventTime,
        result.value.points[i - 1].eventTime,
        'Points should be sorted ascending'
      );
    }
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(10);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assert(result.error.retryable === true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(10);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(10);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assert(result.error.retryable === true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(10);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assert(result.error.retryable === true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: should handle invalid response format', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({ invalid: true }), { status: 200 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(10);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.INVALID_RESPONSE, 'Should be invalid response error');
    assert(result.error.retryable === false, 'Invalid response should not be retryable');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: should compute data hash', async () => {
  const mockData = createMockFearGreedResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockData = createMockFearGreedResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result1 = await fetcher.fetchSeries(5);
    const result2 = await fetcher.fetchSeries(5);

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: source URL should include limit', async () => {
  const mockData = createMockFearGreedResponse(5);
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(30);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.sourceUrl.includes('limit=30'), 'Source URL should include limit');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoFearGreedData
// =============================================================================

await test('createDemoFearGreedData: should generate data', () => {
  const data = createDemoFearGreedData(30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.classification, 'Point should have classification');
});

await test('createDemoFearGreedData: values should be in range [15, 85]', () => {
  const data = createDemoFearGreedData(100);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 15, 'Value should be >= 15');
    assertLessOrEqual(point.value, 85, 'Value should be <= 85');
  }
});

await test('createDemoFearGreedData: values should be integers', () => {
  const data = createDemoFearGreedData(30);

  for (const point of data) {
    assertEqual(point.value, Math.round(point.value), 'Value should be an integer');
  }
});

await test('createDemoFearGreedData: should have valid classifications', () => {
  const validClassifications = ['Extreme Fear', 'Fear', 'Neutral', 'Greed', 'Extreme Greed'];
  const data = createDemoFearGreedData(100);

  for (const point of data) {
    assert(
      validClassifications.includes(point.classification),
      `Classification "${point.classification}" should be valid`
    );
  }
});

await test('createDemoFearGreedData: classification should match value', () => {
  const data = createDemoFearGreedData(100);

  for (const point of data) {
    if (point.value <= 24) {
      assertEqual(point.classification, 'Extreme Fear', 'Should classify as Extreme Fear');
    } else if (point.value <= 44) {
      assertEqual(point.classification, 'Fear', 'Should classify as Fear');
    } else if (point.value <= 55) {
      assertEqual(point.classification, 'Neutral', 'Should classify as Neutral');
    } else if (point.value <= 74) {
      assertEqual(point.classification, 'Greed', 'Should classify as Greed');
    } else {
      assertEqual(point.classification, 'Extreme Greed', 'Should classify as Extreme Greed');
    }
  }
});

await test('createDemoFearGreedData: should have ascending timestamps', () => {
  const data = createDemoFearGreedData(30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoFearGreedData: should handle zero days', () => {
  const data = createDemoFearGreedData(0);
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoFearGreedData: should handle large day counts', () => {
  const data = createDemoFearGreedData(1000);
  assertEqual(data.length, 1001, 'Should handle large day counts');

  // Mean should be near 50 due to mean reversion
  const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
  assertGreaterThan(avg, 30, 'Average should be near neutral');
  assertLessOrEqual(avg, 70, 'Average should be near neutral');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('FearGreedFetcher.fetchSeries: should handle empty data array', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 0, 'Should return empty points array');
  } finally {
    restoreFetch();
  }
});

await test('FearGreedFetcher.fetchSeries: should convert timestamp seconds to milliseconds', async () => {
  const tsSeconds = 1700000000; // Known timestamp in seconds
  installMockFetch(async () => {
    return new Response(JSON.stringify({
      data: [{
        value: '50',
        value_classification: 'Neutral',
        timestamp: String(tsSeconds),
      }],
    }), { status: 200 });
  });

  try {
    const fetcher = new FearGreedFetcher();
    const result = await fetcher.fetchSeries(1);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.points.length, 1, 'Should have 1 point');
    // eventTime should be in milliseconds (tsSeconds * 1000)
    assertEqual(
      result.value.points[0].eventTime as number,
      tsSeconds * 1000,
      'Should convert seconds to milliseconds'
    );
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
console.log('Fear & Greed Fetcher Tests Summary');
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
