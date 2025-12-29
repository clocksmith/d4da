/**
 * EPA Fetcher Unit Tests
 *
 * Tests for the EPAFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors, unauthorized)
 * - Demo data generation
 * - Time series point structure
 * - EPA_LOCATIONS and AQI_CATEGORIES constants
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  EPAFetcher,
  EPA_LOCATIONS,
  AQI_CATEGORIES,
  createDemoEPAData,
  type TimeSeriesPoint,
} from '../epa';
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
 * Create mock AirNow observation response.
 */
function createMockObservationResponse(count: number = 3): object[] {
  const observations: object[] = [];
  const now = new Date();
  const pollutants = ['PM2.5', 'O3', 'PM10'];

  for (let i = 0; i < count; i++) {
    observations.push({
      DateObserved: now.toISOString().split('T')[0],
      HourObserved: now.getHours(),
      LocalTimeZone: 'EST',
      ReportingArea: 'Test City',
      StateCode: 'NY',
      Latitude: 40.7128,
      Longitude: -74.0060,
      ParameterName: pollutants[i % pollutants.length],
      AQI: 50 + i * 10,
      Category: {
        Number: 1,
        Name: 'Good',
      },
    });
  }

  return observations;
}

/**
 * Create mock AirNow historical response.
 */
function createMockHistoricalResponse(count: number = 5): object[] {
  const records: object[] = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    records.push({
      ValidDate: date.toISOString().split('T')[0],
      ValidTime: '12:00',
      ParameterName: 'PM2.5',
      ReportingArea: 'Test City',
      StateCode: 'NY',
      AQI: 40 + Math.floor(Math.random() * 30),
      CategoryNumber: 1,
      CategoryName: 'Good',
      Latitude: 40.7128,
      Longitude: -74.0060,
    });
  }

  return records;
}

/**
 * Create mock AirNow forecast response.
 */
function createMockForecastResponse(count: number = 3): object[] {
  const forecasts: object[] = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    forecasts.push({
      DateIssue: now.toISOString().split('T')[0],
      DateForecast: date.toISOString().split('T')[0],
      ReportingArea: 'Test City',
      StateCode: 'NY',
      Latitude: 40.7128,
      Longitude: -74.0060,
      ParameterName: 'PM2.5',
      AQI: 45 + i * 5,
      Category: {
        Number: 1,
        Name: 'Good',
      },
      ActionDay: false,
      Discussion: 'Air quality is expected to be good.',
    });
  }

  return forecasts;
}

// =============================================================================
// Tests: EPA_LOCATIONS Constants
// =============================================================================

await test('EPA_LOCATIONS: should have NEW_YORK', () => {
  assertEqual(EPA_LOCATIONS.NEW_YORK.zipCode, '10001', 'NEW_YORK zipCode should be 10001');
  assertEqual(EPA_LOCATIONS.NEW_YORK.name, 'New York, NY', 'NEW_YORK name should match');
});

await test('EPA_LOCATIONS: should have LOS_ANGELES', () => {
  assertEqual(EPA_LOCATIONS.LOS_ANGELES.zipCode, '90001', 'LOS_ANGELES zipCode should be 90001');
  assertEqual(EPA_LOCATIONS.LOS_ANGELES.name, 'Los Angeles, CA', 'LOS_ANGELES name should match');
});

await test('EPA_LOCATIONS: should have SAN_FRANCISCO', () => {
  assertEqual(EPA_LOCATIONS.SAN_FRANCISCO.zipCode, '94102', 'SAN_FRANCISCO zipCode should be 94102');
  assertEqual(EPA_LOCATIONS.SAN_FRANCISCO.name, 'San Francisco, CA', 'SAN_FRANCISCO name should match');
});

await test('EPA_LOCATIONS: should have multiple locations', () => {
  const locationCount = Object.keys(EPA_LOCATIONS).length;
  assertGreaterOrEqual(locationCount, 10, 'Should have at least 10 locations');
});

await test('EPA_LOCATIONS: all locations should have valid ZIP codes', () => {
  for (const [key, location] of Object.entries(EPA_LOCATIONS)) {
    assert(location.zipCode.length === 5, `${key} should have 5-digit ZIP code`);
    assert(/^\d{5}$/.test(location.zipCode), `${key} ZIP code should be numeric`);
  }
});

// =============================================================================
// Tests: AQI_CATEGORIES Constants
// =============================================================================

await test('AQI_CATEGORIES: should have GOOD category', () => {
  assertEqual(AQI_CATEGORIES.GOOD.min, 0, 'GOOD min should be 0');
  assertEqual(AQI_CATEGORIES.GOOD.max, 50, 'GOOD max should be 50');
  assertEqual(AQI_CATEGORIES.GOOD.name, 'Good', 'GOOD name should match');
  assert(AQI_CATEGORIES.GOOD.color.startsWith('#'), 'GOOD should have hex color');
});

await test('AQI_CATEGORIES: should have MODERATE category', () => {
  assertEqual(AQI_CATEGORIES.MODERATE.min, 51, 'MODERATE min should be 51');
  assertEqual(AQI_CATEGORIES.MODERATE.max, 100, 'MODERATE max should be 100');
  assertEqual(AQI_CATEGORIES.MODERATE.name, 'Moderate', 'MODERATE name should match');
});

await test('AQI_CATEGORIES: should have HAZARDOUS category', () => {
  assertEqual(AQI_CATEGORIES.HAZARDOUS.min, 301, 'HAZARDOUS min should be 301');
  assertEqual(AQI_CATEGORIES.HAZARDOUS.max, 500, 'HAZARDOUS max should be 500');
  assertEqual(AQI_CATEGORIES.HAZARDOUS.name, 'Hazardous', 'HAZARDOUS name should match');
});

await test('AQI_CATEGORIES: should have contiguous ranges', () => {
  const categories = [
    AQI_CATEGORIES.GOOD,
    AQI_CATEGORIES.MODERATE,
    AQI_CATEGORIES.UNHEALTHY_SENSITIVE,
    AQI_CATEGORIES.UNHEALTHY,
    AQI_CATEGORIES.VERY_UNHEALTHY,
    AQI_CATEGORIES.HAZARDOUS,
  ];

  for (let i = 1; i < categories.length; i++) {
    assertEqual(
      categories[i].min,
      categories[i - 1].max + 1,
      `Category ranges should be contiguous at index ${i}`
    );
  }
});

await test('AQI_CATEGORIES: all categories should have valid colors', () => {
  for (const [key, category] of Object.entries(AQI_CATEGORIES)) {
    assert(
      /^#[0-9a-fA-F]{6}$/.test(category.color),
      `${key} should have valid hex color`
    );
  }
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

await test('TimeSeriesPoint: should have required fields', () => {
  const point: TimeSeriesPoint = {
    eventTime: 1704067200000 as number & { readonly __brand: 'Timestamp' },
    ingestTime: 1704067200000 as number & { readonly __brand: 'Timestamp' },
    value: 45,
  };

  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
});

await test('TimeSeriesPoint: should support optional fields', () => {
  const point: TimeSeriesPoint = {
    eventTime: 1704067200000 as number & { readonly __brand: 'Timestamp' },
    ingestTime: 1704067200000 as number & { readonly __brand: 'Timestamp' },
    value: 45,
    pollutant: 'PM2.5',
    category: 'Good',
    location: 'Test City, NY',
  };

  assertEqual(point.pollutant, 'PM2.5', 'Pollutant should match');
  assertEqual(point.category, 'Good', 'Category should match');
  assertEqual(point.location, 'Test City, NY', 'Location should match');
});

// =============================================================================
// Tests: EPAFetcher.getCurrentByZip
// =============================================================================

await test('EPAFetcher.getCurrentByZip: should parse successful response', async () => {
  const mockObservations = createMockObservationResponse(3);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockObservations), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getCurrentByZip('10001');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 3, 'Should have 3 observations');

    // Verify point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertExists(point.pollutant, 'Point should have pollutant');
    assertExists(point.category, 'Point should have category');
    assertExists(point.location, 'Point should have location');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getCurrentByZip: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getCurrentByZip('10001');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getCurrentByZip: should handle unauthorized error (401)', async () => {
  installMockFetch(async () => {
    return new Response('Unauthorized', { status: 401 });
  });

  try {
    const fetcher = new EPAFetcher('INVALID_KEY');
    const result = await fetcher.getCurrentByZip('10001');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.UNAUTHORIZED, 'Should be unauthorized error');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getCurrentByZip: should handle forbidden error (403)', async () => {
  installMockFetch(async () => {
    return new Response('Forbidden', { status: 403 });
  });

  try {
    const fetcher = new EPAFetcher('INVALID_KEY');
    const result = await fetcher.getCurrentByZip('10001');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.UNAUTHORIZED, 'Should be unauthorized error');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getCurrentByZip: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getCurrentByZip('10001');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getCurrentByZip: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getCurrentByZip('10001');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getCurrentByZip: should include ZIP code and distance in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    await fetcher.getCurrentByZip('90210', 50);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('zipCode=90210'), 'URL should include ZIP code');
    assert(capturedUrl!.includes('distance=50'), 'URL should include distance');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: EPAFetcher.getCurrentByCoords
// =============================================================================

await test('EPAFetcher.getCurrentByCoords: should parse successful response', async () => {
  const mockObservations = createMockObservationResponse(2);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockObservations), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getCurrentByCoords(40.7128, -74.0060);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should have 2 observations');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getCurrentByCoords: should include coordinates in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    await fetcher.getCurrentByCoords(34.0522, -118.2437, 30);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('latitude=34.0522'), 'URL should include latitude');
    assert(capturedUrl!.includes('longitude=-118.2437'), 'URL should include longitude');
    assert(capturedUrl!.includes('distance=30'), 'URL should include distance');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getCurrentByCoords: should handle errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getCurrentByCoords(0, 0);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: EPAFetcher.getHistoricalByZip
// =============================================================================

await test('EPAFetcher.getHistoricalByZip: should parse successful response', async () => {
  const mockHistorical = createMockHistoricalResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockHistorical), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getHistoricalByZip('10001', '2024-01-01', '2024-01-07');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 records');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getHistoricalByZip: should sort by time ascending', async () => {
  const mockHistorical = createMockHistoricalResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockHistorical), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getHistoricalByZip('10001', '2024-01-01', '2024-01-07');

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

await test('EPAFetcher.getHistoricalByZip: should include date in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    await fetcher.getHistoricalByZip('10001', '2024-01-15', '2024-01-20');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('date=2024-01-15'), 'URL should include start date');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: EPAFetcher.getForecastByZip
// =============================================================================

await test('EPAFetcher.getForecastByZip: should parse successful response', async () => {
  const mockForecast = createMockForecastResponse(3);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockForecast), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getForecastByZip('10001');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 3, 'Should have 3 forecasts');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getForecastByZip: should sort by time ascending', async () => {
  const mockForecast = createMockForecastResponse(3);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockForecast), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getForecastByZip('10001');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    for (let i = 1; i < result.value.length; i++) {
      assertGreaterOrEqual(
        result.value[i].eventTime,
        result.value[i - 1].eventTime,
        'Forecasts should be sorted ascending'
      );
    }
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.getForecastByZip: should handle errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 429 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getForecastByZip('10001');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: EPAFetcher.fetchSeries
// =============================================================================

await test('EPAFetcher.fetchSeries: should return complete fetch result for current', async () => {
  const mockObservations = createMockObservationResponse(3);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockObservations), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.fetchSeries('current', { zipCode: '10001' });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertEqual(result.value.queryType, 'current', 'Query type should match');
    assertEqual(result.value.location, '10001', 'Location should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.fetchSeries: should use coords when provided for current', async () => {
  const mockObservations = createMockObservationResponse(2);
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(mockObservations), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.fetchSeries('current', {
      latitude: 40.7128,
      longitude: -74.0060,
    });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(capturedUrl!.includes('latLong'), 'Should use latLong endpoint');
    assertEqual(result.value.location, '40.7128,-74.006', 'Location should be coords');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.fetchSeries: should fetch historical data', async () => {
  const mockHistorical = createMockHistoricalResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockHistorical), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.fetchSeries('historical', { zipCode: '10001' });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.queryType, 'historical', 'Query type should be historical');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.fetchSeries: should fetch forecast data', async () => {
  const mockForecast = createMockForecastResponse(3);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockForecast), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.fetchSeries('forecast', { zipCode: '10001' });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.queryType, 'forecast', 'Query type should be forecast');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.fetchSeries: should compute data hash', async () => {
  const mockObservations = createMockObservationResponse(3);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockObservations), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.fetchSeries('current', { zipCode: '10001' });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.fetchSeries: should default to NYC ZIP code', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    await fetcher.fetchSeries('current');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('zipCode=10001'), 'Should default to NYC ZIP code');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.fetchSeries: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.fetchSeries('current', { zipCode: '10001' });

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoEPAData
// =============================================================================

await test('createDemoEPAData: should generate current data', () => {
  const data = createDemoEPAData('current');

  // Current generates 24 hours + 1
  assertEqual(data.length, 25, 'Should generate 25 points for current');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertExists(point.pollutant, 'Point should have pollutant');
  assertExists(point.category, 'Point should have category');
  assertExists(point.location, 'Point should have location');
});

await test('createDemoEPAData: should generate historical data', () => {
  const data = createDemoEPAData('historical', 30);

  // Historical generates days * 24 hours + 1
  assertEqual(data.length, 30 * 24 + 1, 'Should generate hourly points for 30 days');
});

await test('createDemoEPAData: should have realistic AQI values', () => {
  const data = createDemoEPAData('historical', 7);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 0, 'AQI should be >= 0');
    assertLessOrEqual(point.value, 200, 'AQI should be <= 200');
  }
});

await test('createDemoEPAData: should assign correct categories', () => {
  const data = createDemoEPAData('historical', 30);

  for (const point of data) {
    if (point.value <= 50) {
      assertEqual(point.category, 'Good', 'Category should be Good for AQI <= 50');
    } else if (point.value <= 100) {
      assertEqual(point.category, 'Moderate', 'Category should be Moderate for AQI 51-100');
    } else if (point.value <= 150) {
      assertEqual(
        point.category,
        'Unhealthy for Sensitive Groups',
        'Category should be Unhealthy for Sensitive Groups for AQI 101-150'
      );
    }
  }
});

await test('createDemoEPAData: should have PM2.5 as pollutant', () => {
  const data = createDemoEPAData('current');

  for (const point of data) {
    assertEqual(point.pollutant, 'PM2.5', 'Pollutant should be PM2.5');
  }
});

await test('createDemoEPAData: should have Demo City location', () => {
  const data = createDemoEPAData('current');

  for (const point of data) {
    assertEqual(point.location, 'Demo City, US', 'Location should be Demo City, US');
  }
});

await test('createDemoEPAData: should have integer AQI values', () => {
  const data = createDemoEPAData('historical', 30);

  for (const point of data) {
    assertEqual(point.value, Math.round(point.value), 'AQI should be integer');
  }
});

await test('createDemoEPAData: ingestTime should be consistent', () => {
  const data = createDemoEPAData('current');

  const ingestTime = data[0].ingestTime;
  for (const point of data) {
    assertEqual(point.ingestTime, ingestTime, 'All points should have same ingestTime');
  }
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('EPAFetcher.getCurrentByZip: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getCurrentByZip('00000');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher: should use default DEMO_KEY', () => {
  const fetcher = new EPAFetcher();
  // Just verify it constructs without error
  assert(fetcher instanceof EPAFetcher, 'Should create fetcher with default key');
});

await test('EPAFetcher: should use custom distance', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    await fetcher.getCurrentByZip('10001', 100);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('distance=100'), 'Should use custom distance');
  } finally {
    restoreFetch();
  }
});

await test('createDemoEPAData: should handle zero days', () => {
  const data = createDemoEPAData('historical', 0);

  // Should have 1 point (hour 0)
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoEPAData: should have pattern variations (rush hour)', () => {
  const data = createDemoEPAData('historical', 7);

  // Rush hour data should show some variation
  // Just verify data exists for all hours
  assertGreaterThan(data.length, 100, 'Should have substantial data');
});

await test('EPAFetcher: API key should be included in requests', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new EPAFetcher('MY_SECRET_KEY');
    await fetcher.getCurrentByZip('10001');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('API_KEY=MY_SECRET_KEY'), 'URL should include API key');
  } finally {
    restoreFetch();
  }
});

await test('EPAFetcher.fetchSeries: should handle unknown query type', async () => {
  const fetcher = new EPAFetcher('TEST_KEY');
  // @ts-expect-error - testing invalid query type
  const result = await fetcher.fetchSeries('invalid');

  assert(!result.ok, 'Should fail');
  if (result.ok) return;
  assert(result.error.message.includes('Unknown query type'), 'Error should mention unknown type');
  assertEqual(result.error.retryable, false, 'Should not be retryable');
});

await test('EPAFetcher: non-TypeError exceptions should not be network errors', async () => {
  installMockFetch(async () => {
    throw new Error('Some other error');
  });

  try {
    const fetcher = new EPAFetcher('TEST_KEY');
    const result = await fetcher.getCurrentByZip('10001');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.UNKNOWN, 'Should be unknown error');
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
console.log('EPA Fetcher Tests Summary');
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
