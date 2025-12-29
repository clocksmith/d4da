/**
 * Open-Meteo Fetcher Unit Tests
 *
 * Tests for the OpenMeteoFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 * - Location constants
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  OpenMeteoFetcher,
  OPENMETEO_LOCATIONS,
  createDemoWeatherData,
  type Location,
  type WeatherPoint,
  type TimeSeriesPoint,
} from '../openmeteo';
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

function assertApproxEqual(actual: number, expected: number, tolerance: number, message: string): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${message}: expected ${actual} to be within ${tolerance} of ${expected}`);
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
 * Create mock Open-Meteo historical response.
 */
function createMockHistoricalResponse(count: number = 10): object {
  const times: string[] = [];
  const tempMean: number[] = [];
  const tempMax: number[] = [];
  const tempMin: number[] = [];
  const precipitation: number[] = [];
  const windSpeed: number[] = [];

  const now = new Date();

  for (let i = count - 1; i >= 0; i--) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    times.push(date.toISOString().split('T')[0]);
    const baseTemp = 15 + Math.random() * 10;
    tempMean.push(Math.round(baseTemp * 10) / 10);
    tempMax.push(Math.round((baseTemp + 5) * 10) / 10);
    tempMin.push(Math.round((baseTemp - 5) * 10) / 10);
    precipitation.push(Math.round(Math.random() * 10 * 10) / 10);
    windSpeed.push(Math.round((5 + Math.random() * 15) * 10) / 10);
  }

  return {
    latitude: 40.7128,
    longitude: -74.006,
    generationtime_ms: 0.5,
    utc_offset_seconds: 0,
    timezone: 'UTC',
    timezone_abbreviation: 'UTC',
    elevation: 10,
    daily_units: {
      time: 'iso8601',
      temperature_2m_mean: 'C',
      temperature_2m_max: 'C',
      temperature_2m_min: 'C',
      precipitation_sum: 'mm',
      wind_speed_10m_max: 'km/h',
    },
    daily: {
      time: times,
      temperature_2m_mean: tempMean,
      temperature_2m_max: tempMax,
      temperature_2m_min: tempMin,
      precipitation_sum: precipitation,
      wind_speed_10m_max: windSpeed,
    },
  };
}

// =============================================================================
// Tests: OPENMETEO_LOCATIONS Constants
// =============================================================================

await test('OPENMETEO_LOCATIONS: should have NEW_YORK', () => {
  const loc = OPENMETEO_LOCATIONS.NEW_YORK;
  assertExists(loc, 'NEW_YORK should exist');
  assertApproxEqual(loc.lat, 40.7128, 0.01, 'NEW_YORK latitude');
  assertApproxEqual(loc.lon, -74.006, 0.01, 'NEW_YORK longitude');
  assertEqual(loc.name, 'New York', 'NEW_YORK name');
});

await test('OPENMETEO_LOCATIONS: should have LOS_ANGELES', () => {
  const loc = OPENMETEO_LOCATIONS.LOS_ANGELES;
  assertExists(loc, 'LOS_ANGELES should exist');
  assertApproxEqual(loc.lat, 34.0522, 0.01, 'LOS_ANGELES latitude');
  assertApproxEqual(loc.lon, -118.2437, 0.01, 'LOS_ANGELES longitude');
  assertEqual(loc.name, 'Los Angeles', 'LOS_ANGELES name');
});

await test('OPENMETEO_LOCATIONS: should have TOKYO', () => {
  const loc = OPENMETEO_LOCATIONS.TOKYO;
  assertExists(loc, 'TOKYO should exist');
  assertApproxEqual(loc.lat, 35.6762, 0.01, 'TOKYO latitude');
  assertApproxEqual(loc.lon, 139.6503, 0.01, 'TOKYO longitude');
  assertEqual(loc.name, 'Tokyo', 'TOKYO name');
});

await test('OPENMETEO_LOCATIONS: should have SYDNEY (southern hemisphere)', () => {
  const loc = OPENMETEO_LOCATIONS.SYDNEY;
  assertExists(loc, 'SYDNEY should exist');
  assertLessOrEqual(loc.lat, 0, 'SYDNEY should be in southern hemisphere');
  assertEqual(loc.name, 'Sydney', 'SYDNEY name');
});

await test('OPENMETEO_LOCATIONS: should have multiple locations', () => {
  const locationCount = Object.keys(OPENMETEO_LOCATIONS).length;
  assertGreaterOrEqual(locationCount, 10, 'Should have at least 10 locations');
});

await test('OPENMETEO_LOCATIONS: all locations should have valid coordinates', () => {
  for (const [key, loc] of Object.entries(OPENMETEO_LOCATIONS)) {
    assertGreaterOrEqual(loc.lat, -90, `${key} latitude should be >= -90`);
    assertLessOrEqual(loc.lat, 90, `${key} latitude should be <= 90`);
    assertGreaterOrEqual(loc.lon, -180, `${key} longitude should be >= -180`);
    assertLessOrEqual(loc.lon, 180, `${key} longitude should be <= 180`);
    assert(loc.name.length > 0, `${key} should have a name`);
  }
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

await test('TimeSeriesPoint: should be alias for WeatherPoint', () => {
  // TypeScript compile-time check - if this compiles, the types are compatible
  const point: TimeSeriesPoint = {
    eventTime: 1000 as any,
    ingestTime: 2000 as any,
    value: 15.5,
  };
  const weatherPoint: WeatherPoint = point;
  assertEqual(weatherPoint.value, 15.5, 'Types should be compatible');
});

// =============================================================================
// Tests: OpenMeteoFetcher.getHistorical
// =============================================================================

await test('OpenMeteoFetcher.getHistorical: should parse successful response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockHistoricalResponse(5)), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getHistorical(
      OPENMETEO_LOCATIONS.NEW_YORK,
      '2024-01-01',
      '2024-01-05'
    );

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertExists(result.value.daily, 'Should have daily data');
    assertExists(result.value.daily.time, 'Should have time array');
    assertEqual(result.value.daily.time.length, 5, 'Should have 5 days');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.getHistorical: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getHistorical(
      OPENMETEO_LOCATIONS.NEW_YORK,
      '2024-01-01',
      '2024-01-05'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.getHistorical: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getHistorical(
      OPENMETEO_LOCATIONS.NEW_YORK,
      '2024-01-01',
      '2024-01-05'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.getHistorical: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getHistorical(
      OPENMETEO_LOCATIONS.NEW_YORK,
      '2024-01-01',
      '2024-01-05'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.getHistorical: should include date range in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockHistoricalResponse(1)), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    await fetcher.getHistorical(
      OPENMETEO_LOCATIONS.NEW_YORK,
      '2024-01-01',
      '2024-01-31'
    );

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('start_date=2024-01-01'), 'URL should include start_date');
    assert(capturedUrl!.includes('end_date=2024-01-31'), 'URL should include end_date');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.getHistorical: should include coordinates in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockHistoricalResponse(1)), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    await fetcher.getHistorical(
      { lat: 51.5074, lon: -0.1278, name: 'London' },
      '2024-01-01',
      '2024-01-05'
    );

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('latitude=51.5074'), 'URL should include latitude');
    assert(capturedUrl!.includes('longitude=-0.1278'), 'URL should include longitude');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: OpenMeteoFetcher.getDailyWeather
// =============================================================================

await test('OpenMeteoFetcher.getDailyWeather: should return weather points', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockHistoricalResponse(10)), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value (temp mean)');
    assertExists(point.tempMax, 'Point should have tempMax');
    assertExists(point.tempMin, 'Point should have tempMin');
    assertExists(point.precipitation, 'Point should have precipitation');
    assertExists(point.windSpeed, 'Point should have windSpeed');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.getDailyWeather: should sort by time ascending', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockHistoricalResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 5);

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

await test('OpenMeteoFetcher.getDailyWeather: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 10);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.getDailyWeather: should handle missing optional fields', async () => {
  // Response with minimal data (no optional fields)
  const minimalResponse = {
    latitude: 40.7128,
    longitude: -74.006,
    generationtime_ms: 0.5,
    utc_offset_seconds: 0,
    timezone: 'UTC',
    timezone_abbreviation: 'UTC',
    elevation: 10,
    daily_units: {},
    daily: {
      time: ['2024-01-01', '2024-01-02'],
      temperature_2m_mean: [15.0, 16.0],
      // Missing: temperature_2m_max, temperature_2m_min, precipitation_sum, wind_speed_10m_max
    },
  };

  installMockFetch(async () => {
    return new Response(JSON.stringify(minimalResponse), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 2);

    assert(result.ok, 'Should succeed with minimal data');
    if (!result.ok) return;
    assertEqual(result.value.length, 2, 'Should have 2 points');
    assertEqual(result.value[0].value, 15.0, 'Should have temperature value');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: OpenMeteoFetcher.fetchSeries
// =============================================================================

await test('OpenMeteoFetcher.fetchSeries: should return complete fetch result', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockHistoricalResponse(10)), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertEqual(result.value.location.name, 'New York', 'Location should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.fetchSeries: should compute data hash', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockHistoricalResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockResponse = createMockHistoricalResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result1 = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 5);
    const result2 = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 5);

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher.fetchSeries: should include archive URL in sourceUrl', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockHistoricalResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(
      result.value.sourceUrl.includes('archive-api.open-meteo.com'),
      'Source URL should include archive API'
    );
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoWeatherData
// =============================================================================

await test('createDemoWeatherData: should generate weather data', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertExists(point.tempMax, 'Point should have tempMax');
  assertExists(point.tempMin, 'Point should have tempMin');
  assertExists(point.precipitation, 'Point should have precipitation');
  assertExists(point.windSpeed, 'Point should have windSpeed');
});

await test('createDemoWeatherData: should vary temperature by latitude', () => {
  const equatorData = createDemoWeatherData({ lat: 0, lon: 0, name: 'Equator' }, 30);
  const arcticData = createDemoWeatherData({ lat: 70, lon: 0, name: 'Arctic' }, 30);

  // Average temperature at equator should be higher than arctic
  const equatorAvg = equatorData.reduce((sum, p) => sum + p.value, 0) / equatorData.length;
  const arcticAvg = arcticData.reduce((sum, p) => sum + p.value, 0) / arcticData.length;

  assertGreaterThan(equatorAvg, arcticAvg, 'Equator should be warmer than arctic');
});

await test('createDemoWeatherData: should have seasonal variation', () => {
  // Generate a full year of data
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 365);

  // Find min and max temperatures
  let min = Infinity;
  let max = -Infinity;
  for (const point of data) {
    if (point.value < min) min = point.value;
    if (point.value > max) max = point.value;
  }

  // Should have significant seasonal variation (at least 10 degrees)
  assertGreaterThan(max - min, 10, 'Should have seasonal variation');
});

await test('createDemoWeatherData: should have ascending timestamps', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoWeatherData: tempMax should be >= tempMin', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

  for (const point of data) {
    assertGreaterOrEqual(
      point.tempMax!,
      point.tempMin!,
      'tempMax should be >= tempMin'
    );
  }
});

await test('createDemoWeatherData: precipitation should be non-negative', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

  for (const point of data) {
    assertGreaterOrEqual(point.precipitation!, 0, 'Precipitation should be >= 0');
  }
});

await test('createDemoWeatherData: wind speed should be positive', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

  for (const point of data) {
    assertGreaterThan(point.windSpeed!, 0, 'Wind speed should be positive');
  }
});

await test('createDemoWeatherData: southern hemisphere should have inverted seasons', () => {
  // Generate data for both hemispheres
  const northData = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 365);
  const southData = createDemoWeatherData(OPENMETEO_LOCATIONS.SYDNEY, 365);

  // Compare temperatures at day 0 and day 180 (roughly 6 months apart)
  // When it's warm in the north, it should be cool in the south
  const northDay0 = northData[0].value;
  const northDay180 = northData[180].value;
  const southDay0 = southData[0].value;
  const southDay180 = southData[180].value;

  // The temperature difference should have opposite signs
  const northDiff = northDay180 - northDay0;
  const southDiff = southDay180 - southDay0;

  // They should have opposite signs (when north warms up, south cools down)
  assert(
    northDiff * southDiff < 0 || Math.abs(northDiff) < 5 || Math.abs(southDiff) < 5,
    'Hemispheres should have inverted seasons or minimal variation'
  );
});

await test('createDemoWeatherData: should handle zero days', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 0);

  // Should have 1 point (day 0)
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoWeatherData: should handle large day counts', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 1000);

  assertEqual(data.length, 1001, 'Should handle large day counts');
});

await test('createDemoWeatherData: values should be rounded to 1 decimal', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 10);

  for (const point of data) {
    const valueStr = point.value.toString();
    const decimalIndex = valueStr.indexOf('.');
    if (decimalIndex !== -1) {
      const decimals = valueStr.length - decimalIndex - 1;
      assertLessOrEqual(decimals, 1, 'Value should have at most 1 decimal place');
    }
  }
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('OpenMeteoFetcher.getHistorical: should handle empty response', async () => {
  const emptyResponse = {
    latitude: 40.7128,
    longitude: -74.006,
    generationtime_ms: 0.5,
    utc_offset_seconds: 0,
    timezone: 'UTC',
    timezone_abbreviation: 'UTC',
    elevation: 10,
    daily_units: {},
    daily: {
      time: [],
    },
  };

  installMockFetch(async () => {
    return new Response(JSON.stringify(emptyResponse), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 0);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher: should handle 400 bad request', async () => {
  installMockFetch(async () => {
    return new Response('Bad request', { status: 400 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getHistorical(
      OPENMETEO_LOCATIONS.NEW_YORK,
      'invalid-date',
      'also-invalid'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, false, '400 errors should not be retryable');
  } finally {
    restoreFetch();
  }
});

await test('OpenMeteoFetcher: should handle non-TypeError exceptions', async () => {
  installMockFetch(async () => {
    throw new Error('Generic error');
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    const result = await fetcher.getHistorical(
      OPENMETEO_LOCATIONS.NEW_YORK,
      '2024-01-01',
      '2024-01-05'
    );

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.UNKNOWN, 'Should be unknown error');
  } finally {
    restoreFetch();
  }
});

await test('Location: should accept custom location', async () => {
  const customLocation: Location = {
    lat: 48.8566,
    lon: 2.3522,
    name: 'Custom Paris',
  };

  const data = createDemoWeatherData(customLocation, 10);
  assertEqual(data.length, 11, 'Should work with custom location');
});

await test('createDemoWeatherData: extreme latitude locations', () => {
  // Test near pole
  const polarData = createDemoWeatherData({ lat: 89, lon: 0, name: 'Near Pole' }, 10);
  assertGreaterThan(polarData.length, 0, 'Should generate data for polar regions');

  // Test near equator
  const equatorData = createDemoWeatherData({ lat: 1, lon: 0, name: 'Near Equator' }, 10);
  assertGreaterThan(equatorData.length, 0, 'Should generate data for equatorial regions');
});

await test('OpenMeteoFetcher.getDailyWeather: should default to 365 days', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockHistoricalResponse(365)), { status: 200 });
  });

  try {
    const fetcher = new OpenMeteoFetcher();
    await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK);

    assertExists(capturedUrl, 'URL should be captured');
    // The URL should span roughly a year
    assert(capturedUrl!.includes('start_date='), 'URL should include start_date');
    assert(capturedUrl!.includes('end_date='), 'URL should include end_date');
  } finally {
    restoreFetch();
  }
});

await test('createDemoWeatherData: value should equal temperature mean', () => {
  const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 10);

  for (const point of data) {
    // The value field should represent temperature mean, which should be between min and max
    assertGreaterOrEqual(point.value, point.tempMin!, 'value should be >= tempMin');
    assertLessOrEqual(point.value, point.tempMax!, 'value should be <= tempMax');
  }
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Open-Meteo Fetcher Tests Summary');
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
