/**
 * BLS Fetcher Unit Tests
 *
 * Tests for the BLSFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 * - Period parsing (M01-M12, Q01-Q04, A01)
 * - BLS_SERIES and BLS_SERIES_TITLES constants
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  BLSFetcher,
  BLS_SERIES,
  BLS_SERIES_TITLES,
  createDemoBLSData,
  type TimeSeriesPoint,
} from '../bls';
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
 * Create mock BLS API response.
 */
function createMockBLSResponse(
  seriesId: string,
  count: number = 10,
  periodType: 'monthly' | 'quarterly' | 'annual' = 'monthly'
): {
  status: string;
  responseTime: number;
  message: string[];
  Results: {
    series: {
      seriesID: string;
      data: {
        year: string;
        period: string;
        periodName: string;
        latest: string;
        value: string;
        footnotes: { code: string; text: string }[];
      }[];
    }[];
  };
} {
  const currentYear = new Date().getFullYear();
  const data: {
    year: string;
    period: string;
    periodName: string;
    latest: string;
    value: string;
    footnotes: { code: string; text: string }[];
  }[] = [];

  const months = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  const quarters = ['1st Quarter', '2nd Quarter', '3rd Quarter', '4th Quarter'];

  for (let i = 0; i < count; i++) {
    let period: string;
    let periodName: string;
    let year: number;

    if (periodType === 'monthly') {
      const monthOffset = i;
      year = currentYear - Math.floor(monthOffset / 12);
      const monthIndex = 11 - (monthOffset % 12);
      period = `M${String(monthIndex + 1).padStart(2, '0')}`;
      periodName = months[monthIndex];
    } else if (periodType === 'quarterly') {
      const quarterOffset = i;
      year = currentYear - Math.floor(quarterOffset / 4);
      const quarterIndex = 3 - (quarterOffset % 4);
      period = `Q${String(quarterIndex + 1).padStart(2, '0')}`;
      periodName = quarters[quarterIndex];
    } else {
      year = currentYear - i;
      period = 'A01';
      periodName = 'Annual';
    }

    const baseValue = seriesId.startsWith('LNS14') ? 4.5 : 150000;
    const value = baseValue + (Math.random() - 0.5) * baseValue * 0.1;

    data.push({
      year: String(year),
      period,
      periodName,
      latest: i === 0 ? 'true' : 'false',
      value: value.toFixed(1),
      footnotes: i === 0 ? [{ code: 'P', text: 'Preliminary' }] : [],
    });
  }

  return {
    status: 'REQUEST_SUCCEEDED',
    responseTime: 100,
    message: [],
    Results: {
      series: [{
        seriesID: seriesId,
        data,
      }],
    },
  };
}

/**
 * Create mock BLS error response.
 */
function createMockBLSErrorResponse(message: string): {
  status: string;
  responseTime: number;
  message: string[];
  Results: { series: never[] };
} {
  return {
    status: 'REQUEST_FAILED',
    responseTime: 50,
    message: [message],
    Results: { series: [] },
  };
}

// =============================================================================
// Tests: BLS_SERIES Constants
// =============================================================================

await test('BLS_SERIES: should have UNEMPLOYMENT_RATE', () => {
  assertEqual(BLS_SERIES.UNEMPLOYMENT_RATE, 'LNS14000000', 'UNEMPLOYMENT_RATE should be LNS14000000');
});

await test('BLS_SERIES: should have LABOR_FORCE_PARTICIPATION', () => {
  assertEqual(BLS_SERIES.LABOR_FORCE_PARTICIPATION, 'LNS11300000', 'LABOR_FORCE_PARTICIPATION should be LNS11300000');
});

await test('BLS_SERIES: should have TOTAL_NONFARM', () => {
  assertEqual(BLS_SERIES.TOTAL_NONFARM, 'CES0000000001', 'TOTAL_NONFARM should be CES0000000001');
});

await test('BLS_SERIES: should have MANUFACTURING', () => {
  assertEqual(BLS_SERIES.MANUFACTURING, 'CES3000000001', 'MANUFACTURING should be CES3000000001');
});

await test('BLS_SERIES: should have multiple series', () => {
  const seriesCount = Object.keys(BLS_SERIES).length;
  assertGreaterOrEqual(seriesCount, 10, 'Should have at least 10 series');
});

// =============================================================================
// Tests: BLS_SERIES_TITLES Constants
// =============================================================================

await test('BLS_SERIES_TITLES: should have title for UNEMPLOYMENT_RATE', () => {
  assertEqual(BLS_SERIES_TITLES['LNS14000000'], 'Unemployment Rate', 'Should have correct title');
});

await test('BLS_SERIES_TITLES: should have title for LABOR_FORCE_PARTICIPATION', () => {
  assertEqual(BLS_SERIES_TITLES['LNS11300000'], 'Labor Force Participation Rate', 'Should have correct title');
});

await test('BLS_SERIES_TITLES: should have title for TOTAL_NONFARM', () => {
  assertEqual(BLS_SERIES_TITLES['CES0000000001'], 'Total Nonfarm Employment', 'Should have correct title');
});

await test('BLS_SERIES_TITLES: should have titles for all BLS_SERIES entries', () => {
  for (const [key, seriesId] of Object.entries(BLS_SERIES)) {
    const title = BLS_SERIES_TITLES[seriesId];
    assertExists(title, `BLS_SERIES.${key} (${seriesId}) should have a title`);
  }
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

await test('TimeSeriesPoint: should have required fields from demo data', () => {
  const data = createDemoBLSData('LNS14000000', 5);
  const point = data[0];

  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
});

await test('TimeSeriesPoint: should have optional metadata fields', () => {
  const data = createDemoBLSData('LNS14000000', 5);
  const point = data[0];

  assertExists(point.period, 'Point should have period');
  assertExists(point.periodName, 'Point should have periodName');
});

// =============================================================================
// Tests: BLSFetcher.getSeries
// =============================================================================

await test('BLSFetcher.getSeries: should parse successful monthly response', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 12, 'monthly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 12, 'Should have 12 points');

    // Verify point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertExists(point.period, 'Point should have period');
    assertExists(point.periodName, 'Point should have periodName');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should parse quarterly period data', async () => {
  const mockResponse = createMockBLSResponse('TEST_SERIES', 8, 'quarterly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('TEST_SERIES');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 8, 'Should have 8 quarterly points');

    // Verify quarterly period format
    const point = result.value[0];
    assert(point.period!.startsWith('Q'), 'Period should start with Q');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should parse annual period data', async () => {
  const mockResponse = createMockBLSResponse('TEST_SERIES', 5, 'annual');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('TEST_SERIES');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 annual points');

    // Verify annual period format
    const point = result.value[0];
    assertEqual(point.period, 'A01', 'Period should be A01');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should handle API error response', async () => {
  const mockResponse = createMockBLSErrorResponse('Invalid series ID');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('INVALID_SERIES');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.INVALID_RESPONSE, 'Should be invalid response error');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should handle series not found', async () => {
  const mockResponse = {
    status: 'REQUEST_SUCCEEDED',
    responseTime: 50,
    message: [],
    Results: { series: [] },
  };

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('NONEXISTENT');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should sort points by time ascending', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 24, 'monthly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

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

await test('BLSFetcher.getSeries: should skip invalid values (NaN)', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');
  mockResponse.Results.series[0].data[2].value = 'N/A';

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 4, 'Should skip invalid value');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should include API key in request when provided', async () => {
  let capturedBody: string | undefined;

  installMockFetch(async (_url, options) => {
    capturedBody = options?.body as string;
    const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new BLSFetcher('test-api-key-12345');
    await fetcher.getSeries('LNS14000000');

    assertExists(capturedBody, 'Request body should be captured');
    const body = JSON.parse(capturedBody!);
    assertEqual(body.registrationkey, 'test-api-key-12345', 'API key should be included');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should not include API key when not provided', async () => {
  let capturedBody: string | undefined;

  installMockFetch(async (_url, options) => {
    capturedBody = options?.body as string;
    const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new BLSFetcher();
    await fetcher.getSeries('LNS14000000');

    assertExists(capturedBody, 'Request body should be captured');
    const body = JSON.parse(capturedBody!);
    assertEqual(body.registrationkey, undefined, 'API key should not be included');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: BLSFetcher.getMultipleSeries
// =============================================================================

await test('BLSFetcher.getMultipleSeries: should fetch multiple series', async () => {
  const mockResponse = {
    status: 'REQUEST_SUCCEEDED',
    responseTime: 100,
    message: [],
    Results: {
      series: [
        createMockBLSResponse('LNS14000000', 5, 'monthly').Results.series[0],
        createMockBLSResponse('LNS11300000', 5, 'monthly').Results.series[0],
      ],
    },
  };

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getMultipleSeries(['LNS14000000', 'LNS11300000']);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.size, 2, 'Should have 2 series');
    assert(result.value.has('LNS14000000'), 'Should have unemployment rate');
    assert(result.value.has('LNS11300000'), 'Should have labor force participation');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getMultipleSeries: should handle API error', async () => {
  installMockFetch(async () => {
    return new Response('Server error', { status: 500 });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getMultipleSeries(['LNS14000000', 'LNS11300000']);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: BLSFetcher.fetchSeries
// =============================================================================

await test('BLSFetcher.fetchSeries: should return complete fetch result', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 10, 'monthly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.fetchSeries('LNS14000000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertEqual(result.value.seriesId, 'LNS14000000', 'Series ID should match');
    assertEqual(result.value.seriesTitle, 'Unemployment Rate', 'Series title should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.fetchSeries: should compute data hash', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.fetchSeries('LNS14000000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result1 = await fetcher.fetchSeries('LNS14000000');
    const result2 = await fetcher.fetchSeries('LNS14000000');

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.fetchSeries: source URL should include series ID', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.fetchSeries('LNS14000000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.sourceUrl.includes('LNS14000000'), 'Source URL should include series ID');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: Period Parsing
// =============================================================================

await test('Period parsing: M01-M12 monthly periods', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 12, 'monthly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // All periods should start with M
    for (const point of result.value) {
      assert(point.period!.startsWith('M'), `Period ${point.period} should start with M`);
      const monthNum = parseInt(point.period!.slice(1));
      assertGreaterOrEqual(monthNum, 1, 'Month should be >= 1');
      assertLessOrEqual(monthNum, 12, 'Month should be <= 12');
    }
  } finally {
    restoreFetch();
  }
});

await test('Period parsing: Q01-Q04 quarterly periods', async () => {
  const mockResponse = createMockBLSResponse('TEST_SERIES', 4, 'quarterly');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('TEST_SERIES');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // All periods should start with Q
    for (const point of result.value) {
      assert(point.period!.startsWith('Q'), `Period ${point.period} should start with Q`);
      const quarterNum = parseInt(point.period!.slice(1));
      assertGreaterOrEqual(quarterNum, 1, 'Quarter should be >= 1');
      assertLessOrEqual(quarterNum, 4, 'Quarter should be <= 4');
    }
  } finally {
    restoreFetch();
  }
});

await test('Period parsing: A01 annual period', async () => {
  const mockResponse = createMockBLSResponse('TEST_SERIES', 3, 'annual');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('TEST_SERIES');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // All periods should be A01
    for (const point of result.value) {
      assertEqual(point.period, 'A01', 'Annual period should be A01');
    }
  } finally {
    restoreFetch();
  }
});

await test('Period parsing: should skip unknown period format', async () => {
  const mockResponse = createMockBLSResponse('TEST_SERIES', 5, 'monthly');
  // Add data with unknown period format
  mockResponse.Results.series[0].data.push({
    year: '2024',
    period: 'X99',
    periodName: 'Unknown',
    latest: 'false',
    value: '100.0',
    footnotes: [],
  });

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('TEST_SERIES');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should skip unknown period format');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoBLSData
// =============================================================================

await test('createDemoBLSData: should generate unemployment rate data', () => {
  const data = createDemoBLSData('LNS14000000', 30);

  assertEqual(data.length, 31, 'Should generate months + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertExists(point.period, 'Point should have period');
  assertExists(point.periodName, 'Point should have periodName');
});

await test('createDemoBLSData: unemployment rate should be in reasonable range', () => {
  const data = createDemoBLSData('LNS14000000', 120);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 1, 'Unemployment rate should be >= 1%');
    assertLessOrEqual(point.value, 15, 'Unemployment rate should be <= 15%');
  }
});

await test('createDemoBLSData: labor force participation should be in reasonable range', () => {
  const data = createDemoBLSData('LNS11300000', 120);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 1, 'Labor force participation should be >= 1%');
    assertLessOrEqual(point.value, 15, 'Labor force participation should be <= 15%');
  }
});

await test('createDemoBLSData: should generate CES employment data with different characteristics', () => {
  const unemploymentData = createDemoBLSData('LNS14000000', 10);
  const nonfarmData = createDemoBLSData('CES0000000001', 10);

  // Unemployment rate is small percentage, nonfarm is large count
  const unemploymentAvg = unemploymentData.reduce((sum, p) => sum + p.value, 0) / unemploymentData.length;
  const nonfarmAvg = nonfarmData.reduce((sum, p) => sum + p.value, 0) / nonfarmData.length;

  assertGreaterThan(nonfarmAvg, unemploymentAvg * 1000, 'Nonfarm employment should be much larger than unemployment rate');
});

await test('createDemoBLSData: should generate manufacturing data', () => {
  const data = createDemoBLSData('CES3000000001', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoBLSData: should generate data for unknown series', () => {
  const data = createDemoBLSData('UNKNOWN_SERIES', 10);

  assertGreaterThan(data.length, 0, 'Should generate data even for unknown series');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoBLSData: should have ascending timestamps', () => {
  const data = createDemoBLSData('LNS14000000', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoBLSData: should have monthly period format', () => {
  const data = createDemoBLSData('LNS14000000', 24);

  for (const point of data) {
    assert(point.period!.startsWith('M'), 'Period should start with M');
    const monthNum = parseInt(point.period!.slice(1));
    assertGreaterOrEqual(monthNum, 1, 'Month should be >= 1');
    assertLessOrEqual(monthNum, 12, 'Month should be <= 12');
  }
});

await test('createDemoBLSData: should have period names', () => {
  const data = createDemoBLSData('LNS14000000', 5);

  for (const point of data) {
    assertExists(point.periodName, 'Point should have periodName');
    assertGreaterThan(point.periodName!.length, 0, 'Period name should not be empty');
  }
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('BLSFetcher.getSeries: should handle empty data array', async () => {
  const mockResponse = {
    status: 'REQUEST_SUCCEEDED',
    responseTime: 50,
    message: [],
    Results: {
      series: [{
        seriesID: 'LNS14000000',
        data: [],
      }],
    },
  };

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should use custom year range', async () => {
  let capturedBody: string | undefined;

  installMockFetch(async (_url, options) => {
    capturedBody = options?.body as string;
    const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new BLSFetcher();
    await fetcher.getSeries('LNS14000000', 2010, 2015);

    assertExists(capturedBody, 'Request body should be captured');
    const body = JSON.parse(capturedBody!);
    assertEqual(body.startyear, '2010', 'Start year should be 2010');
    assertEqual(body.endyear, '2015', 'End year should be 2015');
  } finally {
    restoreFetch();
  }
});

await test('BLSFetcher.getSeries: should include footnotes', async () => {
  const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');
  mockResponse.Results.series[0].data[0].footnotes = [
    { code: 'P', text: 'Preliminary' },
    { code: 'R', text: 'Revised' },
  ];

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new BLSFetcher();
    const result = await fetcher.getSeries('LNS14000000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Find point with footnotes (should be latest)
    const pointWithFootnotes = result.value.find(p => p.footnotes);
    assertExists(pointWithFootnotes, 'Should have point with footnotes');
    assert(pointWithFootnotes!.footnotes!.includes('Preliminary'), 'Should include Preliminary footnote');
    assert(pointWithFootnotes!.footnotes!.includes('Revised'), 'Should include Revised footnote');
  } finally {
    restoreFetch();
  }
});

await test('createDemoBLSData: should handle zero months', () => {
  const data = createDemoBLSData('LNS14000000', 0);

  // Should have 1 point (month 0)
  assertEqual(data.length, 1, 'Should have one point for zero months');
});

await test('createDemoBLSData: should handle large month counts', () => {
  const data = createDemoBLSData('LNS14000000', 500);

  assertEqual(data.length, 501, 'Should handle large month counts');

  // Values should still be reasonable (clamped)
  for (const point of data) {
    assertGreaterOrEqual(point.value, 1, 'Value should be >= 1');
    assertLessOrEqual(point.value, 15, 'Value should be <= 15 for rate series');
  }
});

await test('BLSFetcher: constructor should accept no arguments', () => {
  const fetcher = new BLSFetcher();
  assertExists(fetcher, 'Should create fetcher without API key');
});

await test('BLSFetcher: constructor should accept API key', () => {
  const fetcher = new BLSFetcher('test-key');
  assertExists(fetcher, 'Should create fetcher with API key');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('BLS Fetcher Tests Summary');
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
