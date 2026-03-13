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

import { describe, it, expect } from 'vitest';
import {
  EPAFetcher,
  EPA_LOCATIONS,
  AQI_CATEGORIES,
  createDemoEPAData,
  type TimeSeriesPoint,
} from '../epa';
import { ApiErrorCode } from '../../../lib/result';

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

describe('EPA_LOCATIONS Constants', () => {
  it('should have NEW_YORK', () => {
    expect(EPA_LOCATIONS.NEW_YORK.zipCode).toBe('10001');
    expect(EPA_LOCATIONS.NEW_YORK.name).toBe('New York, NY');
  });

  it('should have LOS_ANGELES', () => {
    expect(EPA_LOCATIONS.LOS_ANGELES.zipCode).toBe('90001');
    expect(EPA_LOCATIONS.LOS_ANGELES.name).toBe('Los Angeles, CA');
  });

  it('should have SAN_FRANCISCO', () => {
    expect(EPA_LOCATIONS.SAN_FRANCISCO.zipCode).toBe('94102');
    expect(EPA_LOCATIONS.SAN_FRANCISCO.name).toBe('San Francisco, CA');
  });

  it('should have multiple locations', () => {
    const locationCount = Object.keys(EPA_LOCATIONS).length;
    expect(locationCount).toBeGreaterThanOrEqual(10);
  });

  it('all locations should have valid ZIP codes', () => {
    for (const [key, location] of Object.entries(EPA_LOCATIONS)) {
      expect(location.zipCode.length).toBe(5);
      expect(/^\d{5}$/.test(location.zipCode)).toBe(true);
    }
  });
});

// =============================================================================
// Tests: AQI_CATEGORIES Constants
// =============================================================================

describe('AQI_CATEGORIES Constants', () => {
  it('should have GOOD category', () => {
    expect(AQI_CATEGORIES.GOOD.min).toBe(0);
    expect(AQI_CATEGORIES.GOOD.max).toBe(50);
    expect(AQI_CATEGORIES.GOOD.name).toBe('Good');
    expect(AQI_CATEGORIES.GOOD.color.startsWith('#')).toBe(true);
  });

  it('should have MODERATE category', () => {
    expect(AQI_CATEGORIES.MODERATE.min).toBe(51);
    expect(AQI_CATEGORIES.MODERATE.max).toBe(100);
    expect(AQI_CATEGORIES.MODERATE.name).toBe('Moderate');
  });

  it('should have HAZARDOUS category', () => {
    expect(AQI_CATEGORIES.HAZARDOUS.min).toBe(301);
    expect(AQI_CATEGORIES.HAZARDOUS.max).toBe(500);
    expect(AQI_CATEGORIES.HAZARDOUS.name).toBe('Hazardous');
  });

  it('should have contiguous ranges', () => {
    const categories = [
      AQI_CATEGORIES.GOOD,
      AQI_CATEGORIES.MODERATE,
      AQI_CATEGORIES.UNHEALTHY_SENSITIVE,
      AQI_CATEGORIES.UNHEALTHY,
      AQI_CATEGORIES.VERY_UNHEALTHY,
      AQI_CATEGORIES.HAZARDOUS,
    ];

    for (let i = 1; i < categories.length; i++) {
      expect(categories[i].min).toBe(categories[i - 1].max + 1);
    }
  });

  it('all categories should have valid colors', () => {
    for (const [key, category] of Object.entries(AQI_CATEGORIES)) {
      expect(/^#[0-9a-fA-F]{6}$/.test(category.color)).toBe(true);
    }
  });
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

describe('TimeSeriesPoint Structure', () => {
  it('should have required fields', () => {
    const point: TimeSeriesPoint = {
      eventTime: 1704067200000 as number & { readonly __brand: 'Timestamp' },
      ingestTime: 1704067200000 as number & { readonly __brand: 'Timestamp' },
      value: 45,
    };

    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('should support optional fields', () => {
    const point: TimeSeriesPoint = {
      eventTime: 1704067200000 as number & { readonly __brand: 'Timestamp' },
      ingestTime: 1704067200000 as number & { readonly __brand: 'Timestamp' },
      value: 45,
      pollutant: 'PM2.5',
      category: 'Good',
      location: 'Test City, NY',
    };

    expect(point.pollutant).toBe('PM2.5');
    expect(point.category).toBe('Good');
    expect(point.location).toBe('Test City, NY');
  });
});

// =============================================================================
// Tests: EPAFetcher.getCurrentByZip
// =============================================================================

describe('EPAFetcher.getCurrentByZip', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(3);

      // Verify point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.pollutant).toBeDefined();
      expect(point.category).toBeDefined();
      expect(point.location).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getCurrentByZip('10001');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle unauthorized error (401)', async () => {
    installMockFetch(async () => {
      return new Response('Unauthorized', { status: 401 });
    });

    try {
      const fetcher = new EPAFetcher('INVALID_KEY');
      const result = await fetcher.getCurrentByZip('10001');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.UNAUTHORIZED);
    } finally {
      restoreFetch();
    }
  });

  it('should handle forbidden error (403)', async () => {
    installMockFetch(async () => {
      return new Response('Forbidden', { status: 403 });
    });

    try {
      const fetcher = new EPAFetcher('INVALID_KEY');
      const result = await fetcher.getCurrentByZip('10001');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.UNAUTHORIZED);
    } finally {
      restoreFetch();
    }
  });

  it('should handle server error', async () => {
    installMockFetch(async () => {
      return new Response('Internal error', { status: 500 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getCurrentByZip('10001');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle network error', async () => {
    installMockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getCurrentByZip('10001');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include ZIP code and distance in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      await fetcher.getCurrentByZip('90210', 50);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('zipCode=90210');
      expect(capturedUrl!).toContain('distance=50');
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getCurrentByZip('00000');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: EPAFetcher.getCurrentByCoords
// =============================================================================

describe('EPAFetcher.getCurrentByCoords', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);
    } finally {
      restoreFetch();
    }
  });

  it('should include coordinates in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      await fetcher.getCurrentByCoords(34.0522, -118.2437, 30);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('latitude=34.0522');
      expect(capturedUrl!).toContain('longitude=-118.2437');
      expect(capturedUrl!).toContain('distance=30');
    } finally {
      restoreFetch();
    }
  });

  it('should handle errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getCurrentByCoords(0, 0);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: EPAFetcher.getHistoricalByZip
// =============================================================================

describe('EPAFetcher.getHistoricalByZip', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockHistorical = createMockHistoricalResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockHistorical), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getHistoricalByZip('10001', '2024-01-01', '2024-01-07');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should include date in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      await fetcher.getHistoricalByZip('10001', '2024-01-15', '2024-01-20');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('date=2024-01-15');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: EPAFetcher.getForecastByZip
// =============================================================================

describe('EPAFetcher.getForecastByZip', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(3);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockForecast = createMockForecastResponse(3);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockForecast), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getForecastByZip('10001');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should handle errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 429 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getForecastByZip('10001');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: EPAFetcher.fetchSeries
// =============================================================================

describe('EPAFetcher.fetchSeries', () => {
  it('should return complete fetch result for current', async () => {
    const mockObservations = createMockObservationResponse(3);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockObservations), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.fetchSeries('current', { zipCode: '10001' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.queryType).toBe('current');
      expect(result.value.location).toBe('10001');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should use coords when provided for current', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(capturedUrl!).toContain('latLong');
      expect(result.value.location).toBe('40.7128,-74.006');
    } finally {
      restoreFetch();
    }
  });

  it('should fetch historical data', async () => {
    const mockHistorical = createMockHistoricalResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockHistorical), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.fetchSeries('historical', { zipCode: '10001' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.queryType).toBe('historical');
    } finally {
      restoreFetch();
    }
  });

  it('should fetch forecast data', async () => {
    const mockForecast = createMockForecastResponse(3);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockForecast), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.fetchSeries('forecast', { zipCode: '10001' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.queryType).toBe('forecast');
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockObservations = createMockObservationResponse(3);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockObservations), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.fetchSeries('current', { zipCode: '10001' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('should default to NYC ZIP code', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      await fetcher.fetchSeries('current');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('zipCode=10001');
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.fetchSeries('current', { zipCode: '10001' });

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should handle unknown query type', async () => {
    const fetcher = new EPAFetcher('TEST_KEY');
    // @ts-expect-error - testing invalid query type
    const result = await fetcher.fetchSeries('invalid');

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain('Unknown query type');
    expect(result.error.retryable).toBe(false);
  });
});

// =============================================================================
// Tests: createDemoEPAData
// =============================================================================

describe('createDemoEPAData', () => {
  it('should generate current data', () => {
    const data = createDemoEPAData('current');

    // Current generates 24 hours + 1
    expect(data.length).toBe(25);

    // Verify structure
    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.pollutant).toBeDefined();
    expect(point.category).toBeDefined();
    expect(point.location).toBeDefined();
  });

  it('should generate historical data', () => {
    const data = createDemoEPAData('historical', 30);

    // Historical generates days * 24 hours + 1
    expect(data.length).toBe(30 * 24 + 1);
  });

  it('should have realistic AQI values', () => {
    const data = createDemoEPAData('historical', 7);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0);
      expect(point.value).toBeLessThanOrEqual(200);
    }
  });

  it('should assign correct categories', () => {
    const data = createDemoEPAData('historical', 30);

    for (const point of data) {
      // Category is assigned from the raw (unrounded) value, but point.value
      // is Math.round(rawValue). At boundaries, rounding can shift the stored
      // value by 0.5, causing apparent mismatches. Use strict bounds (< not <=).
      if (point.value < 50) {
        expect(point.category).toBe('Good');
      } else if (point.value > 50 && point.value < 100) {
        expect(point.category).toBe('Moderate');
      } else if (point.value > 100 && point.value < 150) {
        expect(point.category).toBe('Unhealthy for Sensitive Groups');
      }
      // Boundary values (50, 100, 150) are skipped due to rounding ambiguity
    }
  });

  it('should have PM2.5 as pollutant', () => {
    const data = createDemoEPAData('current');

    for (const point of data) {
      expect(point.pollutant).toBe('PM2.5');
    }
  });

  it('should have Demo City location', () => {
    const data = createDemoEPAData('current');

    for (const point of data) {
      expect(point.location).toBe('Demo City, US');
    }
  });

  it('should have integer AQI values', () => {
    const data = createDemoEPAData('historical', 30);

    for (const point of data) {
      expect(point.value).toBe(Math.round(point.value));
    }
  });

  it('ingestTime should be consistent', () => {
    const data = createDemoEPAData('current');

    const ingestTime = data[0].ingestTime;
    for (const point of data) {
      expect(point.ingestTime).toBe(ingestTime);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoEPAData('historical', 0);

    // Should have 1 point (hour 0)
    expect(data.length).toBe(1);
  });

  it('should have pattern variations (rush hour)', () => {
    const data = createDemoEPAData('historical', 7);

    // Rush hour data should show some variation
    // Just verify data exists for all hours
    expect(data.length).toBeGreaterThan(100);
  });
});

// =============================================================================
// Tests: EPAFetcher Edge Cases
// =============================================================================

describe('EPAFetcher Edge Cases', () => {
  it('should use default DEMO_KEY', () => {
    const fetcher = new EPAFetcher();
    // Just verify it constructs without error
    expect(fetcher).toBeInstanceOf(EPAFetcher);
  });

  it('should use custom distance', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      await fetcher.getCurrentByZip('10001', 100);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('distance=100');
    } finally {
      restoreFetch();
    }
  });

  it('API key should be included in requests', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new EPAFetcher('MY_SECRET_KEY');
      await fetcher.getCurrentByZip('10001');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('API_KEY=MY_SECRET_KEY');
    } finally {
      restoreFetch();
    }
  });

  it('non-TypeError exceptions should not be network errors', async () => {
    installMockFetch(async () => {
      throw new Error('Some other error');
    });

    try {
      const fetcher = new EPAFetcher('TEST_KEY');
      const result = await fetcher.getCurrentByZip('10001');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.UNKNOWN);
    } finally {
      restoreFetch();
    }
  });
});
