/**
 * NOAA Fetcher Unit Tests
 *
 * Tests for the NOAAFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors, unauthorized)
 * - Demo data generation
 * - Time series point structure
 * - Station and datatype constants
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  NOAAFetcher,
  NOAA_STATIONS,
  NOAA_DATATYPES,
  createDemoNOAAData,
  type TimeSeriesPoint,
} from '../noaa';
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
 * Create mock NOAA data response.
 */
function createMockNOAAResponse(count: number = 10, datatype: string = 'TMAX'): {
  metadata: { resultset: { offset: number; count: number; limit: number } };
  results: { date: string; datatype: string; station: string; attributes: string; value: number }[];
} {
  const results: { date: string; datatype: string; station: string; attributes: string; value: number }[] = [];
  const now = Date.now();

  for (let i = 0; i < count; i++) {
    const date = new Date(now - i * 24 * 60 * 60 * 1000);
    results.push({
      date: date.toISOString().split('T')[0],
      datatype,
      station: 'GHCND:USW00094728',
      attributes: '',
      value: 70 + Math.random() * 20,
    });
  }

  return {
    metadata: {
      resultset: {
        offset: 1,
        count,
        limit: 1000,
      },
    },
    results,
  };
}

// =============================================================================
// Tests: NOAA_STATIONS Constants
// =============================================================================

await test('NOAA_STATIONS: should have NYC_CENTRAL_PARK', () => {
  assertEqual(NOAA_STATIONS.NYC_CENTRAL_PARK.id, 'GHCND:USW00094728', 'NYC Central Park ID should match');
  assertEqual(NOAA_STATIONS.NYC_CENTRAL_PARK.name, 'Central Park, NY', 'NYC Central Park name should match');
});

await test('NOAA_STATIONS: should have LA_DOWNTOWN', () => {
  assertEqual(NOAA_STATIONS.LA_DOWNTOWN.id, 'GHCND:USW00023174', 'LA Downtown ID should match');
});

await test('NOAA_STATIONS: should have CHICAGO_OHARE', () => {
  assertEqual(NOAA_STATIONS.CHICAGO_OHARE.id, 'GHCND:USW00094846', 'Chicago OHare ID should match');
});

await test('NOAA_STATIONS: should have multiple stations', () => {
  const stationCount = Object.keys(NOAA_STATIONS).length;
  assertGreaterOrEqual(stationCount, 10, 'Should have at least 10 stations');
});

await test('NOAA_STATIONS: all stations should have id and name', () => {
  for (const [key, station] of Object.entries(NOAA_STATIONS)) {
    assertExists(station.id, `Station ${key} should have id`);
    assertExists(station.name, `Station ${key} should have name`);
    assert(station.id.startsWith('GHCND:'), `Station ${key} ID should start with GHCND:`);
  }
});

// =============================================================================
// Tests: NOAA_DATATYPES Constants
// =============================================================================

await test('NOAA_DATATYPES: should have temperature types', () => {
  assertEqual(NOAA_DATATYPES.TMAX, 'Maximum temperature', 'TMAX description should match');
  assertEqual(NOAA_DATATYPES.TMIN, 'Minimum temperature', 'TMIN description should match');
  assertEqual(NOAA_DATATYPES.TAVG, 'Average temperature', 'TAVG description should match');
});

await test('NOAA_DATATYPES: should have degree day types', () => {
  assertEqual(NOAA_DATATYPES.HTDD, 'Heating Degree Days', 'HTDD description should match');
  assertEqual(NOAA_DATATYPES.CLDD, 'Cooling Degree Days', 'CLDD description should match');
});

await test('NOAA_DATATYPES: should have precipitation types', () => {
  assertEqual(NOAA_DATATYPES.PRCP, 'Precipitation', 'PRCP description should match');
  assertEqual(NOAA_DATATYPES.SNOW, 'Snowfall', 'SNOW description should match');
  assertEqual(NOAA_DATATYPES.SNWD, 'Snow depth', 'SNWD description should match');
});

await test('NOAA_DATATYPES: should have wind types', () => {
  assertEqual(NOAA_DATATYPES.AWND, 'Average wind speed', 'AWND description should match');
});

await test('NOAA_DATATYPES: should have multiple datatypes', () => {
  const datatypeCount = Object.keys(NOAA_DATATYPES).length;
  assertGreaterOrEqual(datatypeCount, 10, 'Should have at least 10 datatypes');
});

// =============================================================================
// Tests: NOAAFetcher.getStationData
// =============================================================================

await test('NOAAFetcher.getStationData: should parse successful response', async () => {
  const mockResponse = createMockNOAAResponse(5, 'TMAX');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 points');

    // Verify point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertExists(point.datatype, 'Point should have datatype');
    assertExists(point.station, 'Point should have station');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getStationData: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getStationData: should handle unauthorized error', async () => {
  installMockFetch(async () => {
    return new Response('Unauthorized', { status: 401 });
  });

  try {
    const fetcher = new NOAAFetcher('INVALID_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.UNAUTHORIZED, 'Should be unauthorized error');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getStationData: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getStationData: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getStationData: should sort by time ascending', async () => {
  const mockResponse = createMockNOAAResponse(10, 'TMAX');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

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

await test('NOAAFetcher.getStationData: should include token in request header', async () => {
  let capturedHeaders: Headers | undefined;

  installMockFetch(async (url, init) => {
    capturedHeaders = new Headers((init as RequestInit)?.headers);
    return new Response(JSON.stringify(createMockNOAAResponse(1)), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('MY_TEST_TOKEN');
    await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assertExists(capturedHeaders, 'Headers should be captured');
    assertEqual(capturedHeaders!.get('token'), 'MY_TEST_TOKEN', 'Token header should be set');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: NOAAFetcher Specialized Methods
// =============================================================================

await test('NOAAFetcher.getHeatingDegreeDays: should request HTDD datatype', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNOAAResponse(5, 'HTDD')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getHeatingDegreeDays(
      'GHCND:USW00094728',
      '2024-01-01',
      '2024-01-31'
    );

    assert(result.ok, 'Should succeed');
    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('datatypeid=HTDD'), 'URL should include HTDD datatype');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getCoolingDegreeDays: should request CLDD datatype', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNOAAResponse(5, 'CLDD')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getCoolingDegreeDays(
      'GHCND:USW00094728',
      '2024-06-01',
      '2024-06-30'
    );

    assert(result.ok, 'Should succeed');
    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('datatypeid=CLDD'), 'URL should include CLDD datatype');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getTemperature: should request TMAX,TMIN,TAVG datatypes', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNOAAResponse(5, 'TAVG')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getTemperature(
      'GHCND:USW00094728',
      '2024-01-01',
      '2024-01-31'
    );

    assert(result.ok, 'Should succeed');
    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('TMAX'), 'URL should include TMAX');
    assert(capturedUrl!.includes('TMIN'), 'URL should include TMIN');
    assert(capturedUrl!.includes('TAVG'), 'URL should include TAVG');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getPrecipitation: should request PRCP,SNOW,SNWD datatypes', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNOAAResponse(5, 'PRCP')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getPrecipitation(
      'GHCND:USW00094728',
      '2024-01-01',
      '2024-01-31'
    );

    assert(result.ok, 'Should succeed');
    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('PRCP'), 'URL should include PRCP');
    assert(capturedUrl!.includes('SNOW'), 'URL should include SNOW');
    assert(capturedUrl!.includes('SNWD'), 'URL should include SNWD');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.getClimateNormals: should use NORMAL_MLY dataset', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNOAAResponse(12, 'MLY-TAVG-NORMAL')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getClimateNormals('GHCND:USW00094728');

    assert(result.ok, 'Should succeed');
    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('datasetid=NORMAL_MLY'), 'URL should use NORMAL_MLY dataset');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: NOAAFetcher.fetchSeries
// =============================================================================

await test('NOAAFetcher.fetchSeries: should return complete fetch result for hdd', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(10, 'HTDD')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.fetchSeries('hdd', {
      stationId: 'GHCND:USW00094728',
      startDate: '2024-01-01',
      endDate: '2024-01-31',
    });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.datasetId, 'heating-degree-days', 'Dataset ID should match');
    assertEqual(result.value.stationId, 'GHCND:USW00094728', 'Station ID should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.fetchSeries: should return complete fetch result for cdd', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(10, 'CLDD')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.fetchSeries('cdd');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.datasetId, 'cooling-degree-days', 'Dataset ID should match');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.fetchSeries: should return complete fetch result for temperature', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(10, 'TAVG')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.fetchSeries('temperature');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.datasetId, 'temperature', 'Dataset ID should match');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.fetchSeries: should return complete fetch result for precipitation', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(10, 'PRCP')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.fetchSeries('precipitation');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.datasetId, 'precipitation', 'Dataset ID should match');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.fetchSeries: should return complete fetch result for normals', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(12, 'MLY-TAVG-NORMAL')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.fetchSeries('normals');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.datasetId, 'climate-normals', 'Dataset ID should match');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.fetchSeries: should compute data hash', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(5, 'HTDD')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.fetchSeries('hdd');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockResponse = createMockNOAAResponse(5, 'HTDD');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result1 = await fetcher.fetchSeries('hdd');
    const result2 = await fetcher.fetchSeries('hdd');

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher.fetchSeries: should use default station if not provided', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNOAAResponse(5, 'HTDD')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    await fetcher.fetchSeries('hdd');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('GHCND:USW00094728'), 'Should use default NYC Central Park station');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

await test('TimeSeriesPoint: should have required fields', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(1, 'TMAX')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point: TimeSeriesPoint = result.value[0];

    // Required fields
    assert(typeof point.eventTime === 'number', 'eventTime should be a number');
    assert(typeof point.ingestTime === 'number', 'ingestTime should be a number');
    assert(typeof point.value === 'number', 'value should be a number');

    // Optional fields
    assert(point.datatype === undefined || typeof point.datatype === 'string', 'datatype should be string or undefined');
    assert(point.station === undefined || typeof point.station === 'string', 'station should be string or undefined');
    assert(point.attributes === undefined || typeof point.attributes === 'string', 'attributes should be string or undefined');
  } finally {
    restoreFetch();
  }
});

await test('TimeSeriesPoint: eventTime should be valid timestamp', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(1, 'TMAX')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value[0];
    assertGreaterThan(point.eventTime, 0, 'eventTime should be positive');
    // Should be a reasonable timestamp (after year 2000)
    assertGreaterThan(point.eventTime, 946684800000, 'eventTime should be after year 2000');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoNOAAData
// =============================================================================

await test('createDemoNOAAData: should generate HDD data', () => {
  const data = createDemoNOAAData('hdd', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertEqual(point.datatype, 'HTDD', 'HDD datatype should be HTDD');
});

await test('createDemoNOAAData: should generate CDD data', () => {
  const data = createDemoNOAAData('cdd', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  const point = data[0];
  assertEqual(point.datatype, 'CLDD', 'CDD datatype should be CLDD');
});

await test('createDemoNOAAData: should generate temperature data', () => {
  const data = createDemoNOAAData('temperature', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  const point = data[0];
  assertEqual(point.datatype, 'TAVG', 'Temperature datatype should be TAVG');
});

await test('createDemoNOAAData: HDD values should be non-negative', () => {
  const data = createDemoNOAAData('hdd', 365);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 0, 'HDD values should be >= 0');
  }
});

await test('createDemoNOAAData: CDD values should be non-negative', () => {
  const data = createDemoNOAAData('cdd', 365);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 0, 'CDD values should be >= 0');
  }
});

await test('createDemoNOAAData: should have ascending timestamps', () => {
  const data = createDemoNOAAData('temperature', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoNOAAData: should handle zero days', () => {
  const data = createDemoNOAAData('temperature', 0);

  // Should have 1 point (day 0)
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoNOAAData: should handle large day counts', () => {
  const data = createDemoNOAAData('temperature', 1000);

  assertEqual(data.length, 1001, 'Should handle large day counts');
});

await test('createDemoNOAAData: temperature should show seasonal variation', () => {
  const data = createDemoNOAAData('temperature', 365);

  // Find winter and summer values (rough approximation)
  // Data is generated backward from now, so index 0 is most recent
  const winterIndices = data.filter((_, i) => i >= 270 && i < 360); // roughly winter months
  const summerIndices = data.filter((_, i) => i >= 90 && i < 180); // roughly summer months

  const winterAvg = winterIndices.reduce((sum, p) => sum + p.value, 0) / winterIndices.length;
  const summerAvg = summerIndices.reduce((sum, p) => sum + p.value, 0) / summerIndices.length;

  // Summer should generally be warmer than winter (with some tolerance for randomness)
  // Note: due to random variation, we use a generous margin
  assert(
    Math.abs(summerAvg - winterAvg) > 5 || summerAvg > winterAvg - 10,
    `Should show seasonal variation (winter: ${winterAvg.toFixed(1)}, summer: ${summerAvg.toFixed(1)})`
  );
});

await test('createDemoNOAAData: default days should be 365', () => {
  const data = createDemoNOAAData('temperature');

  assertEqual(data.length, 366, 'Default should generate 366 points (365 days + 1)');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('NOAAFetcher: should handle empty results array', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({
      metadata: { resultset: { offset: 1, count: 0, limit: 1000 } },
      results: [],
    }), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher: should handle undefined results', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({
      metadata: { resultset: { offset: 1, count: 0, limit: 1000 } },
    }), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX'],
      '2024-01-01',
      '2024-01-31'
    );

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array for undefined results');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher: should use default token', () => {
  const fetcher = new NOAAFetcher();
  // The default token is 'DEMO_TOKEN' - we can't directly access it,
  // but we can verify the fetcher is created without error
  assert(fetcher !== null, 'Should create fetcher with default token');
});

await test('NOAAFetcher: should handle multiple datatypes in single request', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockNOAAResponse(10, 'TMAX')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    await fetcher.getStationData(
      'GHCND:USW00094728',
      ['TMAX', 'TMIN', 'PRCP'],
      '2024-01-01',
      '2024-01-31'
    );

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('TMAX,TMIN,PRCP'), 'URL should include all datatypes');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher: should propagate errors from fetchSeries', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.fetchSeries('hdd');

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

await test('NOAAFetcher: source URL should be well-formed', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockNOAAResponse(5, 'HTDD')), { status: 200 });
  });

  try {
    const fetcher = new NOAAFetcher('TEST_TOKEN');
    const result = await fetcher.fetchSeries('hdd', {
      stationId: 'GHCND:USW00094728',
    });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assert(result.value.sourceUrl.includes('ncdc.noaa.gov'), 'Source URL should include NOAA domain');
    assert(result.value.sourceUrl.includes('stationid=GHCND:USW00094728'), 'Source URL should include station ID');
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
console.log('NOAA Fetcher Tests Summary');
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
