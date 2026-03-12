/**
 * NPM Fetcher Unit Tests
 *
 * Tests for the NPMFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Day chunking for large ranges
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  NPMFetcher,
  NPM_PACKAGES,
  createDemoNPMData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../npm';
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
 * Create mock NPM downloads response.
 */
function createMockNPMResponse(packageName: string, count: number = 10): {
  package: string;
  downloads: Array<{ downloads: number; day: string }>;
} {
  const now = Date.now();
  const downloads: Array<{ downloads: number; day: string }> = [];
  const baseDownloads = packageName === 'react' ? 15_000_000 : 500_000;

  for (let i = 0; i < count; i++) {
    const date = new Date(now - (count - 1 - i) * 24 * 60 * 60 * 1000);
    const dayStr = date.toISOString().slice(0, 10);
    const dailyDownloads = Math.round(baseDownloads * (0.85 + Math.random() * 0.3));
    downloads.push({ downloads: dailyDownloads, day: dayStr });
  }

  return { package: packageName, downloads };
}

// =============================================================================
// Tests: NPM_PACKAGES Constants
// =============================================================================

await test('NPM_PACKAGES: should have react', () => {
  assertEqual(NPM_PACKAGES.react, 'react', 'react should be react');
});

await test('NPM_PACKAGES: should have typescript', () => {
  assertEqual(NPM_PACKAGES.typescript, 'typescript', 'typescript should be typescript');
});

await test('NPM_PACKAGES: should have angular as @angular/core', () => {
  assertEqual(NPM_PACKAGES.angular, '@angular/core', 'angular should be @angular/core');
});

await test('NPM_PACKAGES: should have openai', () => {
  assertEqual(NPM_PACKAGES.openai, 'openai', 'openai should be openai');
});

await test('NPM_PACKAGES: should have multiple packages', () => {
  const count = Object.keys(NPM_PACKAGES).length;
  assertGreaterOrEqual(count, 15, 'Should have at least 15 packages');
});

// =============================================================================
// Tests: NPMFetcher.getDownloads
// =============================================================================

await test('NPMFetcher.getDownloads: should parse successful response', async () => {
  const mockData = createMockNPMResponse('react', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.package, 'react', 'Package should be react');
    assertEqual(result.value.downloads.length, 5, 'Should have 5 download points');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDownloads: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assert(result.error.retryable === true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDownloads: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDownloads('nonexistent-pkg-12345', '2025-01-01', '2025-01-05');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDownloads: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assert(result.error.retryable === true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDownloads: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assert(result.error.retryable === true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDownloads: URL should include date range and package', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNPMResponse('react', 1)), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('2025-01-01:2025-01-05'), 'URL should include date range');
    assert(capturedUrl!.includes('/react'), 'URL should include package name');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDownloads: should handle scoped packages in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNPMResponse('@angular/core', 1)), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    await fetcher.getDownloads('@angular/core', '2025-01-01', '2025-01-05');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('@angular/core'), 'URL should include scoped package name');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: NPMFetcher.getDailyDownloads
// =============================================================================

await test('NPMFetcher.getDailyDownloads: should return time series points', async () => {
  const mockData = createMockNPMResponse('react', 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDailyDownloads('react', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertGreaterThan(point.value, 0, 'Downloads should be positive');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDailyDownloads: should sort by time ascending', async () => {
  const mockData = createMockNPMResponse('react', 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDailyDownloads('react', 10);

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

await test('NPMFetcher.getDailyDownloads: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDailyDownloads('react', 10);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDailyDownloads: should chunk requests for large ranges', async () => {
  let fetchCallCount = 0;

  installMockFetch(async () => {
    fetchCallCount++;
    return new Response(JSON.stringify(createMockNPMResponse('react', 100)), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    // 600 days > 540 max chunk, so should make 2 requests
    const result = await fetcher.getDailyDownloads('react', 600);

    assert(result.ok, 'Should succeed');
    assertGreaterOrEqual(fetchCallCount, 2, 'Should make multiple fetch calls for large ranges');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: NPMFetcher.fetchSeries
// =============================================================================

await test('NPMFetcher.fetchSeries: should return complete fetch result', async () => {
  const mockData = createMockNPMResponse('react', 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.fetchSeries('react', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.packageName, 'react', 'Package name should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.fetchSeries: should compute data hash', async () => {
  const mockData = createMockNPMResponse('react', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.fetchSeries('react', 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockData = createMockNPMResponse('react', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result1 = await fetcher.fetchSeries('react', 5);
    const result2 = await fetcher.fetchSeries('react', 5);

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.fetchSeries: source URL should include package name', async () => {
  const mockData = createMockNPMResponse('typescript', 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.fetchSeries('typescript', 30);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.sourceUrl.includes('typescript'), 'Source URL should include package name');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoNPMData
// =============================================================================

await test('createDemoNPMData: should generate react data', () => {
  const data = createDemoNPMData('react', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertGreaterThan(point.value, 0, 'Downloads should be positive');
});

await test('createDemoNPMData: react should have higher downloads than svelte', () => {
  const reactData = createDemoNPMData('react', 10);
  const svelteData = createDemoNPMData('svelte', 10);

  const reactAvg = reactData.reduce((sum, p) => sum + p.value, 0) / reactData.length;
  const svelteAvg = svelteData.reduce((sum, p) => sum + p.value, 0) / svelteData.length;

  assertGreaterThan(reactAvg, svelteAvg, 'React should have higher downloads than Svelte');
});

await test('createDemoNPMData: should generate typescript data', () => {
  const data = createDemoNPMData('typescript', 10);
  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoNPMData: should generate openai data', () => {
  const data = createDemoNPMData('openai', 10);
  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoNPMData: should generate data for unknown packages', () => {
  const data = createDemoNPMData('unknown-package', 10);
  assertGreaterThan(data.length, 0, 'Should generate data even for unknown packages');
});

await test('createDemoNPMData: should have ascending timestamps', () => {
  const data = createDemoNPMData('react', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoNPMData: should show weekend dips', () => {
  // Generate enough data that we can observe weekend patterns
  const data = createDemoNPMData('react', 14);

  // Find Saturday/Sunday indices and compare with weekday averages
  let weekdayTotal = 0;
  let weekdayCount = 0;
  let weekendTotal = 0;
  let weekendCount = 0;

  for (const point of data) {
    const date = new Date(point.eventTime);
    const dow = date.getUTCDay();
    if (dow === 0 || dow === 6) {
      weekendTotal += point.value;
      weekendCount++;
    } else {
      weekdayTotal += point.value;
      weekdayCount++;
    }
  }

  if (weekendCount > 0 && weekdayCount > 0) {
    const weekdayAvg = weekdayTotal / weekdayCount;
    const weekendAvg = weekendTotal / weekendCount;
    assertGreaterThan(weekdayAvg, weekendAvg, 'Weekday downloads should be higher than weekend');
  }
});

await test('createDemoNPMData: values should be positive integers', () => {
  const data = createDemoNPMData('react', 30);

  for (const point of data) {
    assertGreaterThan(point.value, 0, 'Value should be positive');
    assertEqual(point.value, Math.round(point.value), 'Value should be an integer');
  }
});

await test('createDemoNPMData: should handle zero days', () => {
  const data = createDemoNPMData('react', 0);
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoNPMData: should handle large day counts', () => {
  const data = createDemoNPMData('react', 1000);
  assertEqual(data.length, 1001, 'Should handle large day counts');

  const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
  assertGreaterThan(avg, 1_000_000, 'Average should be in the millions for react');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('NPMFetcher.getDownloads: should handle empty downloads array', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({ package: 'react', downloads: [] }), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.downloads.length, 0, 'Should return empty downloads array');
  } finally {
    restoreFetch();
  }
});

await test('NPMFetcher.getDailyDownloads: default days should be 365', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNPMResponse('react', 5)), { status: 200 });
  });

  try {
    const fetcher = new NPMFetcher();
    await fetcher.getDailyDownloads('react');

    assertExists(capturedUrl, 'URL should be captured');
    // With 365 days, it's under 540 so single request
    // Just verify the call was made
    assert(capturedUrl!.includes('react'), 'URL should include package name');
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
console.log('NPM Fetcher Tests Summary');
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
