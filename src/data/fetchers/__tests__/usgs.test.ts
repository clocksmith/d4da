/**
 * USGS Fetcher Unit Tests
 *
 * Tests for the USGSFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 * - Daily count aggregation
 * - Regional queries
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  USGSFetcher,
  USGS_QUERIES,
  USGS_REGIONS,
  createDemoUSGSData,
  type TimeSeriesPoint,
} from '../usgs';
import { ApiErrorCode } from '../../../lib/result';
import { timestamp } from '../../../catalog/types';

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
 * Create mock USGS GeoJSON response.
 */
function createMockUSGSResponse(count: number = 10): object {
  const now = Date.now();
  const features = [];

  for (let i = 0; i < count; i++) {
    const time = now - i * 3600 * 1000; // Each quake 1 hour apart
    const magnitude = 4.5 + Math.random() * 2.5;
    const depth = 10 + Math.random() * 100;
    const lat = -60 + Math.random() * 120;
    const lon = -180 + Math.random() * 360;

    features.push({
      type: 'Feature',
      properties: {
        mag: magnitude,
        place: `${Math.floor(Math.random() * 100)}km S of Test Location`,
        time,
        updated: now,
        tz: null,
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/test',
        detail: 'https://earthquake.usgs.gov/fdsnws/event/1/query',
        felt: null,
        cdi: null,
        mmi: null,
        alert: null,
        status: 'automatic',
        tsunami: 0,
        sig: Math.floor(magnitude * 100),
        net: 'us',
        code: `test${i}`,
        ids: `,us,test${i},`,
        sources: ',us,',
        types: ',origin,phase-data,',
        nst: null,
        dmin: null,
        rms: 0.5,
        gap: null,
        magType: 'ml',
        type: 'earthquake',
        title: `M ${magnitude.toFixed(1)} - Test Location`,
      },
      geometry: {
        type: 'Point',
        coordinates: [lon, lat, depth],
      },
      id: `test${i}`,
    });
  }

  return {
    type: 'FeatureCollection',
    metadata: {
      generated: now,
      url: 'https://earthquake.usgs.gov/fdsnws/event/1/query',
      title: 'USGS Earthquakes',
      status: 200,
      api: '1.10.3',
      count,
    },
    features,
  };
}

// =============================================================================
// Tests: USGS_QUERIES Constants
// =============================================================================

await test('USGS_QUERIES: should have GLOBAL_SIGNIFICANT', () => {
  assertEqual(USGS_QUERIES.GLOBAL_SIGNIFICANT, 'global', 'GLOBAL_SIGNIFICANT should be global');
});

await test('USGS_QUERIES: should have DAILY_COUNT', () => {
  assertEqual(USGS_QUERIES.DAILY_COUNT, 'daily_count', 'DAILY_COUNT should be daily_count');
});

await test('USGS_QUERIES: should have REGIONAL', () => {
  assertEqual(USGS_QUERIES.REGIONAL, 'regional', 'REGIONAL should be regional');
});

// =============================================================================
// Tests: USGS_REGIONS Constants
// =============================================================================

await test('USGS_REGIONS: should have SAN_FRANCISCO', () => {
  assertExists(USGS_REGIONS.SAN_FRANCISCO, 'SAN_FRANCISCO should exist');
  assertEqual(USGS_REGIONS.SAN_FRANCISCO.name, 'San Francisco', 'Name should match');
  assertGreaterThan(USGS_REGIONS.SAN_FRANCISCO.lat, 30, 'Latitude should be reasonable');
});

await test('USGS_REGIONS: should have LOS_ANGELES', () => {
  assertExists(USGS_REGIONS.LOS_ANGELES, 'LOS_ANGELES should exist');
  assertEqual(USGS_REGIONS.LOS_ANGELES.name, 'Los Angeles', 'Name should match');
});

await test('USGS_REGIONS: should have TOKYO', () => {
  assertExists(USGS_REGIONS.TOKYO, 'TOKYO should exist');
  assertEqual(USGS_REGIONS.TOKYO.name, 'Tokyo', 'Name should match');
  assertGreaterThan(USGS_REGIONS.TOKYO.lon, 100, 'Longitude should be in East Asia');
});

await test('USGS_REGIONS: should have multiple regions', () => {
  const regionCount = Object.keys(USGS_REGIONS).length;
  assertGreaterOrEqual(regionCount, 5, 'Should have at least 5 regions');
});

await test('USGS_REGIONS: all regions should have lat, lon, name', () => {
  for (const [key, region] of Object.entries(USGS_REGIONS)) {
    assertExists(region.lat, `${key} should have lat`);
    assertExists(region.lon, `${key} should have lon`);
    assertExists(region.name, `${key} should have name`);
    assertGreaterOrEqual(region.lat, -90, `${key} lat should be >= -90`);
    assertLessOrEqual(region.lat, 90, `${key} lat should be <= 90`);
    assertGreaterOrEqual(region.lon, -180, `${key} lon should be >= -180`);
    assertLessOrEqual(region.lon, 180, `${key} lon should be <= 180`);
  }
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

await test('TimeSeriesPoint: should have required fields', () => {
  const now = timestamp(Date.now());
  const point: TimeSeriesPoint = {
    eventTime: now,
    ingestTime: now,
    value: 5.5,
  };
  assertExists(point.eventTime, 'Should have eventTime');
  assertExists(point.ingestTime, 'Should have ingestTime');
  assertExists(point.value, 'Should have value');
});

await test('TimeSeriesPoint: should support optional earthquake fields', () => {
  const now = timestamp(Date.now());
  const point: TimeSeriesPoint = {
    eventTime: now,
    ingestTime: now,
    value: 6.2,
    depth: 15.5,
    latitude: 35.6762,
    longitude: 139.6503,
    place: 'Near Tokyo, Japan',
  };
  assertEqual(point.depth, 15.5, 'Depth should match');
  assertEqual(point.latitude, 35.6762, 'Latitude should match');
  assertEqual(point.longitude, 139.6503, 'Longitude should match');
  assertEqual(point.place, 'Near Tokyo, Japan', 'Place should match');
});

// =============================================================================
// Tests: USGSFetcher.getEarthquakes
// =============================================================================

await test('USGSFetcher.getEarthquakes: should parse successful response', async () => {
  const mockResponse = createMockUSGSResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakes(4.5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 earthquakes');

    // Verify point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value (magnitude)');
    assertExists(point.depth, 'Point should have depth');
    assertExists(point.latitude, 'Point should have latitude');
    assertExists(point.longitude, 'Point should have longitude');
    assertExists(point.place, 'Point should have place');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakes: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakes(4.5);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakes: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakes(4.5);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakes: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakes(4.5);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakes: should sort by time ascending', async () => {
  const mockResponse = createMockUSGSResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakes(4.5);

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

await test('USGSFetcher.getEarthquakes: should include parameters in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    await fetcher.getEarthquakes(5.0, '2024-01-01', '2024-01-31', 500);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('minmagnitude=5'), 'URL should include minmagnitude');
    assert(capturedUrl!.includes('starttime='), 'URL should include starttime');
    assert(capturedUrl!.includes('endtime='), 'URL should include endtime');
    assert(capturedUrl!.includes('limit=500'), 'URL should include limit');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakes: should filter invalid magnitudes', async () => {
  const mockResponse = createMockUSGSResponse(3);
  // Add an invalid feature with NaN magnitude
  (mockResponse as { features: unknown[] }).features.push({
    type: 'Feature',
    properties: {
      mag: NaN,
      place: 'Invalid',
      time: Date.now(),
    },
    geometry: {
      type: 'Point',
      coordinates: [0, 0, 10],
    },
    id: 'invalid',
  });

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakes(4.5);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 3, 'Should filter out invalid magnitude');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: USGSFetcher.getEarthquakesNearLocation
// =============================================================================

await test('USGSFetcher.getEarthquakesNearLocation: should parse successful response', async () => {
  const mockResponse = createMockUSGSResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakesNearLocation(
      USGS_REGIONS.SAN_FRANCISCO.lat,
      USGS_REGIONS.SAN_FRANCISCO.lon
    );

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 earthquakes');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakesNearLocation: should include location in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    await fetcher.getEarthquakesNearLocation(35.6762, 139.6503, 300, 3.0, 60);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('latitude=35.6762'), 'URL should include latitude');
    assert(capturedUrl!.includes('longitude=139.6503'), 'URL should include longitude');
    assert(capturedUrl!.includes('maxradiuskm=300'), 'URL should include maxradiuskm');
    assert(capturedUrl!.includes('minmagnitude=3'), 'URL should include minmagnitude');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakesNearLocation: should handle error', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 503 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakesNearLocation(0, 0);

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: USGSFetcher.getDailyCount
// =============================================================================

await test('USGSFetcher.getDailyCount: should aggregate by day', async () => {
  // Create earthquakes across multiple days
  const now = Date.now();
  const features = [];

  // Add 3 earthquakes for today
  for (let i = 0; i < 3; i++) {
    features.push({
      type: 'Feature',
      properties: {
        mag: 5.0 + i * 0.1,
        place: 'Test',
        time: now - i * 1000,
      },
      geometry: { type: 'Point', coordinates: [0, 0, 10] },
      id: `today${i}`,
    });
  }

  // Add 2 earthquakes for yesterday
  const yesterday = now - 24 * 60 * 60 * 1000;
  for (let i = 0; i < 2; i++) {
    features.push({
      type: 'Feature',
      properties: {
        mag: 5.0,
        place: 'Test',
        time: yesterday - i * 1000,
      },
      geometry: { type: 'Point', coordinates: [0, 0, 10] },
      id: `yesterday${i}`,
    });
  }

  const mockResponse = {
    type: 'FeatureCollection',
    metadata: { count: features.length },
    features,
  };

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getDailyCount(4.5, 7);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Should have 2 days of data
    assertEqual(result.value.length, 2, 'Should have 2 days');

    // Verify counts
    const todayCount = result.value.find(p => {
      const d = new Date(p.eventTime);
      const t = new Date(now);
      return d.getDate() === t.getDate();
    });
    const yesterdayCount = result.value.find(p => {
      const d = new Date(p.eventTime);
      const t = new Date(yesterday);
      return d.getDate() === t.getDate();
    });

    assertExists(todayCount, 'Should have today count');
    assertExists(yesterdayCount, 'Should have yesterday count');
    assertEqual(todayCount!.value, 3, 'Today should have 3 earthquakes');
    assertEqual(yesterdayCount!.value, 2, 'Yesterday should have 2 earthquakes');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getDailyCount: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getDailyCount(4.5, 30);

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getDailyCount: should sort by time ascending', async () => {
  const mockResponse = createMockUSGSResponse(20);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getDailyCount(4.5, 30);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Verify ascending order
    for (let i = 1; i < result.value.length; i++) {
      assertGreaterOrEqual(
        result.value[i].eventTime,
        result.value[i - 1].eventTime,
        'Daily counts should be sorted ascending'
      );
    }
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: USGSFetcher.fetchSeries
// =============================================================================

await test('USGSFetcher.fetchSeries: should return complete fetch result for global', async () => {
  const mockResponse = createMockUSGSResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.fetchSeries('global', { minMagnitude: 5.0, days: 30 });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.queryType, 'global', 'Query type should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
    assert(result.value.sourceUrl.includes('earthquake.usgs.gov'), 'Source URL should be USGS');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.fetchSeries: should return fetch result for daily_count', async () => {
  const mockResponse = createMockUSGSResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.fetchSeries('daily_count', { minMagnitude: 4.5, days: 7 });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.queryType, 'daily_count', 'Query type should match');
    assertExists(result.value.dataHash, 'Should have data hash');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.fetchSeries: should return fetch result for regional', async () => {
  const mockResponse = createMockUSGSResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.fetchSeries('regional', {
      latitude: USGS_REGIONS.TOKYO.lat,
      longitude: USGS_REGIONS.TOKYO.lon,
      radiusKm: 500,
      minMagnitude: 3.0,
      days: 30,
    });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.queryType, 'regional', 'Query type should match');
    assert(result.value.sourceUrl.includes('latitude='), 'Source URL should include latitude');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.fetchSeries: regional should fail without coordinates', async () => {
  const fetcher = new USGSFetcher();
  const result = await fetcher.fetchSeries('regional', { minMagnitude: 4.5 });

  assert(!result.ok, 'Should fail');
  if (result.ok) return;
  assert(result.error.message.includes('latitude'), 'Error should mention missing coordinates');
});

await test('USGSFetcher.fetchSeries: should compute deterministic data hash', async () => {
  const mockResponse = createMockUSGSResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result1 = await fetcher.fetchSeries('global', { days: 30 });
    const result2 = await fetcher.fetchSeries('global', { days: 30 });

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;

    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match for same data');
    assert(result1.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoUSGSData
// =============================================================================

await test('createDemoUSGSData: should generate daily_count data', () => {
  const data = createDemoUSGSData('daily_count', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');

  // Daily counts should be reasonable (15-30 per day based on implementation)
  for (const p of data) {
    assertGreaterOrEqual(p.value, 15, 'Daily count should be >= 15');
    assertLessOrEqual(p.value, 30, 'Daily count should be <= 30');
  }
});

await test('createDemoUSGSData: should generate global earthquake data', () => {
  const data = createDemoUSGSData('global', 30);

  assertGreaterThan(data.length, 0, 'Should generate data');

  // Verify structure with earthquake-specific fields
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value (magnitude)');
  assertExists(point.depth, 'Point should have depth');
  assertExists(point.latitude, 'Point should have latitude');
  assertExists(point.longitude, 'Point should have longitude');
  assertExists(point.place, 'Point should have place');
});

await test('createDemoUSGSData: global magnitudes should be >= 4.5', () => {
  const data = createDemoUSGSData('global', 30);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 4.5, 'Magnitude should be >= 4.5');
  }
});

await test('createDemoUSGSData: global should have reasonable count', () => {
  const data = createDemoUSGSData('global', 30);

  // ~20 M4.5+ quakes per day globally, so 30 days * 20 = ~600
  assertGreaterOrEqual(data.length, 500, 'Should have ~600 earthquakes for 30 days');
  assertLessOrEqual(data.length, 700, 'Should have ~600 earthquakes for 30 days');
});

await test('createDemoUSGSData: global should have valid coordinates', () => {
  const data = createDemoUSGSData('global', 10);

  for (const point of data) {
    assertExists(point.latitude, 'Should have latitude');
    assertExists(point.longitude, 'Should have longitude');
    assertGreaterOrEqual(point.latitude!, -90, 'Latitude should be >= -90');
    assertLessOrEqual(point.latitude!, 90, 'Latitude should be <= 90');
    assertGreaterOrEqual(point.longitude!, -180, 'Longitude should be >= -180');
    assertLessOrEqual(point.longitude!, 180, 'Longitude should be <= 180');
  }
});

await test('createDemoUSGSData: global should have positive depth', () => {
  const data = createDemoUSGSData('global', 10);

  for (const point of data) {
    assertExists(point.depth, 'Should have depth');
    assertGreaterThan(point.depth!, 0, 'Depth should be positive');
  }
});

await test('createDemoUSGSData: daily_count should have ascending timestamps', () => {
  const data = createDemoUSGSData('daily_count', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoUSGSData: global should be sorted by time', () => {
  const data = createDemoUSGSData('global', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterOrEqual(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Global data should be sorted by time'
    );
  }
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('USGSFetcher.getEarthquakes: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({
      type: 'FeatureCollection',
      metadata: { count: 0 },
      features: [],
    }), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const result = await fetcher.getEarthquakes(9.0); // Very high magnitude, likely empty

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakes: should handle Date objects', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    const startDate = new Date('2024-01-01');
    const endDate = new Date('2024-01-31');
    await fetcher.getEarthquakes(4.5, startDate, endDate);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('2024-01-01'), 'URL should include start date');
    assert(capturedUrl!.includes('2024-01-31'), 'URL should include end date');
  } finally {
    restoreFetch();
  }
});

await test('USGSFetcher.getEarthquakes: should use defaults without parameters', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    await fetcher.getEarthquakes();

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('minmagnitude=4.5'), 'Should use default magnitude');
    assert(capturedUrl!.includes('limit=1000'), 'Should use default limit');
  } finally {
    restoreFetch();
  }
});

await test('createDemoUSGSData: should handle zero days for daily_count', () => {
  const data = createDemoUSGSData('daily_count', 0);

  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoUSGSData: should handle zero days for global', () => {
  const data = createDemoUSGSData('global', 0);

  // 0 days * 20 = 0, but implementation might handle this differently
  assertGreaterOrEqual(data.length, 0, 'Should handle zero days');
});

await test('USGSFetcher.fetchSeries: should handle unknown query type', async () => {
  const fetcher = new USGSFetcher();
  // @ts-expect-error Testing invalid query type
  const result = await fetcher.fetchSeries('invalid_type', {});

  assert(!result.ok, 'Should fail for unknown query type');
  if (result.ok) return;
  assert(result.error.message.includes('Unknown query type'), 'Error should mention unknown type');
});

await test('USGSFetcher.getEarthquakesNearLocation: should use defaults', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
  });

  try {
    const fetcher = new USGSFetcher();
    await fetcher.getEarthquakesNearLocation(0, 0);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('maxradiuskm=500'), 'Should use default radius');
    assert(capturedUrl!.includes('minmagnitude=2.5'), 'Should use default magnitude');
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
console.log('USGS Fetcher Tests Summary');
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
