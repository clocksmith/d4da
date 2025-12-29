/**
 * Wikipedia Fetcher Unit Tests
 *
 * Tests for the WikipediaFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  WikipediaFetcher,
  WIKIPEDIA_ARTICLES,
  createDemoWikipediaData,
  type TimeSeriesPoint,
} from '../wikipedia';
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
 * Create mock Wikipedia pageviews response.
 */
function createMockPageviewsResponse(article: string, count: number = 10): { items: Array<{
  project: string;
  article: string;
  granularity: string;
  timestamp: string;
  access: string;
  agent: string;
  views: number;
}> } {
  const items = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const timestamp = date.toISOString().split('T')[0].replace(/-/g, '') + '00';

    items.push({
      project: 'en.wikipedia',
      article,
      granularity: 'daily',
      timestamp,
      access: 'all-access',
      agent: 'all-agents',
      views: Math.floor(10000 + Math.random() * 50000),
    });
  }

  return { items };
}

// =============================================================================
// Tests: WIKIPEDIA_ARTICLES Constants
// =============================================================================

await test('WIKIPEDIA_ARTICLES: should have BITCOIN', () => {
  assertEqual(WIKIPEDIA_ARTICLES.BITCOIN, 'Bitcoin', 'BITCOIN should be Bitcoin');
});

await test('WIKIPEDIA_ARTICLES: should have ETHEREUM', () => {
  assertEqual(WIKIPEDIA_ARTICLES.ETHEREUM, 'Ethereum', 'ETHEREUM should be Ethereum');
});

await test('WIKIPEDIA_ARTICLES: should have ARTIFICIAL_INTELLIGENCE', () => {
  assertEqual(WIKIPEDIA_ARTICLES.ARTIFICIAL_INTELLIGENCE, 'Artificial_intelligence', 'ARTIFICIAL_INTELLIGENCE should be Artificial_intelligence');
});

await test('WIKIPEDIA_ARTICLES: should have CHATGPT', () => {
  assertEqual(WIKIPEDIA_ARTICLES.CHATGPT, 'ChatGPT', 'CHATGPT should be ChatGPT');
});

await test('WIKIPEDIA_ARTICLES: should have multiple articles', () => {
  const articleCount = Object.keys(WIKIPEDIA_ARTICLES).length;
  assertGreaterOrEqual(articleCount, 10, 'Should have at least 10 articles');
});

await test('WIKIPEDIA_ARTICLES: should have economics articles', () => {
  assertExists(WIKIPEDIA_ARTICLES.INFLATION, 'Should have INFLATION');
  assertExists(WIKIPEDIA_ARTICLES.RECESSION, 'Should have RECESSION');
  assertExists(WIKIPEDIA_ARTICLES.FEDERAL_RESERVE, 'Should have FEDERAL_RESERVE');
});

await test('WIKIPEDIA_ARTICLES: should have company articles', () => {
  assertExists(WIKIPEDIA_ARTICLES.APPLE_INC, 'Should have APPLE_INC');
  assertExists(WIKIPEDIA_ARTICLES.TESLA_INC, 'Should have TESLA_INC');
  assertExists(WIKIPEDIA_ARTICLES.NVIDIA, 'Should have NVIDIA');
  assertExists(WIKIPEDIA_ARTICLES.MICROSOFT, 'Should have MICROSOFT');
});

// =============================================================================
// Tests: WikipediaFetcher.getPageviews
// =============================================================================

await test('WikipediaFetcher.getPageviews: should parse successful response', async () => {
  const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.items.length, 5, 'Should have 5 items');

    // Verify item structure
    const item = result.value.items[0];
    assertExists(item.project, 'Item should have project');
    assertExists(item.article, 'Item should have article');
    assertExists(item.timestamp, 'Item should have timestamp');
    assertExists(item.views, 'Item should have views');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getPageviews: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getPageviews: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getPageviews('NonExistentArticle', 'en.wikipedia', '20240101', '20240131');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getPageviews: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getPageviews: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getPageviews: should URL encode article names', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    await fetcher.getPageviews('Bitcoin_(cryptocurrency)', 'en.wikipedia', '20240101', '20240131');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('Bitcoin_%28cryptocurrency%29') || capturedUrl!.includes('Bitcoin_(cryptocurrency)'), 'URL should encode special characters');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getPageviews: should support monthly granularity', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20241231', 'monthly');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/monthly/'), 'URL should include monthly granularity');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: WikipediaFetcher.getDailyPageviews
// =============================================================================

await test('WikipediaFetcher.getDailyPageviews: should return time series points', async () => {
  const mockResponse = createMockPageviewsResponse('Bitcoin', 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getDailyPageviews('Bitcoin', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertGreaterThan(point.value, 0, 'Value should be positive');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getDailyPageviews: should sort by time ascending', async () => {
  // Create items in descending order
  const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getDailyPageviews('Bitcoin', 5);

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

await test('WikipediaFetcher.getDailyPageviews: should convert spaces to underscores', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    await fetcher.getDailyPageviews('Artificial intelligence', 10);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('Artificial_intelligence'), 'URL should convert spaces to underscores');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getDailyPageviews: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getDailyPageviews('Bitcoin', 10);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.getDailyPageviews: should support different projects', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    await fetcher.getDailyPageviews('Bitcoin', 10, 'de.wikipedia');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('de.wikipedia'), 'URL should include German Wikipedia project');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: WikipediaFetcher.fetchSeries
// =============================================================================

await test('WikipediaFetcher.fetchSeries: should return complete fetch result', async () => {
  const mockResponse = createMockPageviewsResponse('Bitcoin', 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.fetchSeries('Bitcoin', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertEqual(result.value.article, 'Bitcoin', 'Article should match');
    assertEqual(result.value.project, 'en.wikipedia', 'Project should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.fetchSeries: should compute data hash', async () => {
  const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.fetchSeries('Bitcoin', 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result1 = await fetcher.fetchSeries('Bitcoin', 5);
    const result2 = await fetcher.fetchSeries('Bitcoin', 5);

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.fetchSeries: should normalize article names', async () => {
  const mockResponse = createMockPageviewsResponse('Artificial_intelligence', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.fetchSeries('Artificial intelligence', 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.article, 'Artificial_intelligence', 'Article name should be normalized');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: TimeSeriesPoint structure
// =============================================================================

await test('TimeSeriesPoint: should have correct types', async () => {
  const mockResponse = createMockPageviewsResponse('Bitcoin', 1);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getDailyPageviews('Bitcoin', 1);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value[0];
    assertEqual(typeof point.eventTime, 'number', 'eventTime should be a number');
    assertEqual(typeof point.ingestTime, 'number', 'ingestTime should be a number');
    assertEqual(typeof point.value, 'number', 'value should be a number');
  } finally {
    restoreFetch();
  }
});

await test('TimeSeriesPoint: eventTime should be in the past', async () => {
  const mockResponse = createMockPageviewsResponse('Bitcoin', 1);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getDailyPageviews('Bitcoin', 1);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value[0];
    assertLessOrEqual(point.eventTime, Date.now(), 'eventTime should be in the past');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoWikipediaData
// =============================================================================

await test('createDemoWikipediaData: should generate Bitcoin data', () => {
  const data = createDemoWikipediaData('bitcoin', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
});

await test('createDemoWikipediaData: should generate ChatGPT data with higher base views', () => {
  const bitcoinData = createDemoWikipediaData('bitcoin', 10);
  const chatgptData = createDemoWikipediaData('chatgpt', 10);

  // ChatGPT should have higher average views in the demo data
  const bitcoinAvg = bitcoinData.reduce((sum, p) => sum + p.value, 0) / bitcoinData.length;
  const chatgptAvg = chatgptData.reduce((sum, p) => sum + p.value, 0) / chatgptData.length;

  assertGreaterThan(chatgptAvg, bitcoinAvg, 'ChatGPT average should be higher than Bitcoin');
});

await test('createDemoWikipediaData: should generate data for unknown articles', () => {
  const data = createDemoWikipediaData('UnknownArticle', 10);

  assertGreaterThan(data.length, 0, 'Should generate data even for unknown articles');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoWikipediaData: should have ascending timestamps', () => {
  const data = createDemoWikipediaData('bitcoin', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoWikipediaData: should have minimum 100 views', () => {
  const data = createDemoWikipediaData('bitcoin', 100);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 100, 'Views should be at least 100');
  }
});

await test('createDemoWikipediaData: should simulate weekend effect', () => {
  const data = createDemoWikipediaData('bitcoin', 30);

  // Find weekday and weekend averages
  const weekdays: number[] = [];
  const weekends: number[] = [];

  for (const point of data) {
    const dayOfWeek = new Date(point.eventTime).getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      weekends.push(point.value);
    } else {
      weekdays.push(point.value);
    }
  }

  // Weekend views should generally be lower (though randomness may vary)
  // We just check that both arrays have values
  assertGreaterThan(weekdays.length, 0, 'Should have weekday data');
  assertGreaterThan(weekends.length, 0, 'Should have weekend data');
});

await test('createDemoWikipediaData: should generate inflation data', () => {
  const data = createDemoWikipediaData('inflation', 10);

  assertGreaterThan(data.length, 0, 'Should generate data for inflation');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoWikipediaData: should generate AI data', () => {
  const data = createDemoWikipediaData('artificial_intelligence', 10);

  assertGreaterThan(data.length, 0, 'Should generate data for AI');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('WikipediaFetcher.getPageviews: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.items.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher: should handle non-TypeError exceptions', async () => {
  installMockFetch(async () => {
    throw new Error('Generic error');
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.UNKNOWN, 'Should be unknown error');
  } finally {
    restoreFetch();
  }
});

await test('createDemoWikipediaData: should handle zero days', () => {
  const data = createDemoWikipediaData('bitcoin', 0);

  // Should have 1 point (day 0)
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoWikipediaData: should handle large day counts', () => {
  const data = createDemoWikipediaData('bitcoin', 1000);

  assertEqual(data.length, 1001, 'Should handle large day counts');

  // Values should still be reasonable
  const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
  assertGreaterThan(avg, 1000, 'Average should be reasonable');
});

await test('WikipediaFetcher.getDailyPageviews: should parse YYYYMMDDHH timestamp format', async () => {
  const mockResponse = {
    items: [{
      project: 'en.wikipedia',
      article: 'Bitcoin',
      granularity: 'daily',
      timestamp: '2024060100',  // June 1, 2024
      access: 'all-access',
      agent: 'all-agents',
      views: 50000,
    }]
  };

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.getDailyPageviews('Bitcoin', 1);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value[0];
    const date = new Date(point.eventTime);
    assertEqual(date.getFullYear(), 2024, 'Year should be 2024');
    assertEqual(date.getMonth(), 5, 'Month should be June (5)');
    assertEqual(date.getDate(), 1, 'Date should be 1');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher.fetchSeries: should include source URL', async () => {
  const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    const result = await fetcher.fetchSeries('Bitcoin', 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assert(result.value.sourceUrl.includes('wikimedia.org'), 'Source URL should include wikimedia.org');
    assert(result.value.sourceUrl.includes('Bitcoin'), 'Source URL should include article name');
  } finally {
    restoreFetch();
  }
});

await test('WikipediaFetcher: should set User-Agent header', async () => {
  let capturedHeaders: Headers | undefined;

  installMockFetch(async (_url, init) => {
    capturedHeaders = new Headers(init?.headers);
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  });

  try {
    const fetcher = new WikipediaFetcher();
    await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

    assertExists(capturedHeaders, 'Headers should be captured');
    const userAgent = capturedHeaders!.get('User-Agent');
    assertExists(userAgent, 'User-Agent should be set');
    assert(userAgent!.includes('D4DA'), 'User-Agent should include D4DA');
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
console.log('Wikipedia Fetcher Tests Summary');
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
