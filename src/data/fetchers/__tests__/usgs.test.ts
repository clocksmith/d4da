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

import { describe, it, expect } from 'vitest';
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

describe('USGS_QUERIES Constants', () => {
  it('should have GLOBAL_SIGNIFICANT', () => {
    expect(USGS_QUERIES.GLOBAL_SIGNIFICANT).toBe('global');
  });

  it('should have DAILY_COUNT', () => {
    expect(USGS_QUERIES.DAILY_COUNT).toBe('daily_count');
  });

  it('should have REGIONAL', () => {
    expect(USGS_QUERIES.REGIONAL).toBe('regional');
  });
});

// =============================================================================
// Tests: USGS_REGIONS Constants
// =============================================================================

describe('USGS_REGIONS Constants', () => {
  it('should have SAN_FRANCISCO', () => {
    expect(USGS_REGIONS.SAN_FRANCISCO).toBeDefined();
    expect(USGS_REGIONS.SAN_FRANCISCO.name).toBe('San Francisco');
    expect(USGS_REGIONS.SAN_FRANCISCO.lat).toBeGreaterThan(30);
  });

  it('should have LOS_ANGELES', () => {
    expect(USGS_REGIONS.LOS_ANGELES).toBeDefined();
    expect(USGS_REGIONS.LOS_ANGELES.name).toBe('Los Angeles');
  });

  it('should have TOKYO', () => {
    expect(USGS_REGIONS.TOKYO).toBeDefined();
    expect(USGS_REGIONS.TOKYO.name).toBe('Tokyo');
    expect(USGS_REGIONS.TOKYO.lon).toBeGreaterThan(100);
  });

  it('should have multiple regions', () => {
    const regionCount = Object.keys(USGS_REGIONS).length;
    expect(regionCount).toBeGreaterThanOrEqual(5);
  });

  it('all regions should have lat, lon, name', () => {
    for (const [key, region] of Object.entries(USGS_REGIONS)) {
      expect(region.lat).toBeDefined();
      expect(region.lon).toBeDefined();
      expect(region.name).toBeDefined();
      expect(region.lat).toBeGreaterThanOrEqual(-90);
      expect(region.lat).toBeLessThanOrEqual(90);
      expect(region.lon).toBeGreaterThanOrEqual(-180);
      expect(region.lon).toBeLessThanOrEqual(180);
    }
  });
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

describe('TimeSeriesPoint Structure', () => {
  it('should have required fields', () => {
    const now = timestamp(Date.now());
    const point: TimeSeriesPoint = {
      eventTime: now,
      ingestTime: now,
      value: 5.5,
    };
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('should support optional earthquake fields', () => {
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
    expect(point.depth).toBe(15.5);
    expect(point.latitude).toBe(35.6762);
    expect(point.longitude).toBe(139.6503);
    expect(point.place).toBe('Near Tokyo, Japan');
  });
});

// =============================================================================
// Tests: USGSFetcher.getEarthquakes
// =============================================================================

describe('USGSFetcher.getEarthquakes', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.depth).toBeDefined();
      expect(point.latitude).toBeDefined();
      expect(point.longitude).toBeDefined();
      expect(point.place).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.getEarthquakes(4.5);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle server error', async () => {
    installMockFetch(async () => {
      return new Response('Internal error', { status: 500 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.getEarthquakes(4.5);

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
      const fetcher = new USGSFetcher();
      const result = await fetcher.getEarthquakes(4.5);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockResponse = createMockUSGSResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.getEarthquakes(4.5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should include parameters in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      await fetcher.getEarthquakes(5.0, '2024-01-01', '2024-01-31', 500);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('minmagnitude=5')).toBe(true);
      expect(capturedUrl!.includes('starttime=')).toBe(true);
      expect(capturedUrl!.includes('endtime=')).toBe(true);
      expect(capturedUrl!.includes('limit=500')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should filter invalid magnitudes', async () => {
    const mockResponse = createMockUSGSResponse(3);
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(3);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({
        type: 'FeatureCollection',
        metadata: { count: 0 },
        features: [],
      }), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.getEarthquakes(9.0);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle Date objects', async () => {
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

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('2024-01-01')).toBe(true);
      expect(capturedUrl!.includes('2024-01-31')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should use defaults without parameters', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      await fetcher.getEarthquakes();

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('minmagnitude=4.5')).toBe(true);
      expect(capturedUrl!.includes('limit=1000')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: USGSFetcher.getEarthquakesNearLocation
// =============================================================================

describe('USGSFetcher.getEarthquakesNearLocation', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);
    } finally {
      restoreFetch();
    }
  });

  it('should include location in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      await fetcher.getEarthquakesNearLocation(35.6762, 139.6503, 300, 3.0, 60);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('latitude=35.6762')).toBe(true);
      expect(capturedUrl!.includes('longitude=139.6503')).toBe(true);
      expect(capturedUrl!.includes('maxradiuskm=300')).toBe(true);
      expect(capturedUrl!.includes('minmagnitude=3')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle error', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 503 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.getEarthquakesNearLocation(0, 0);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should use defaults', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockUSGSResponse(0)), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      await fetcher.getEarthquakesNearLocation(0, 0);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('maxradiuskm=500')).toBe(true);
      expect(capturedUrl!.includes('minmagnitude=2.5')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: USGSFetcher.getDailyCount
// =============================================================================

describe('USGSFetcher.getDailyCount', () => {
  it('should aggregate by day', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.length).toBe(2);

      // Use value-based matching to avoid timezone-sensitive date comparisons
      const sortedValues = result.value.map(p => p.value).sort((a, b) => a - b);
      expect(sortedValues[0]).toBe(2);
      expect(sortedValues[1]).toBe(3);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.getDailyCount(4.5, 30);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockResponse = createMockUSGSResponse(20);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.getDailyCount(4.5, 30);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: USGSFetcher.fetchSeries
// =============================================================================

describe('USGSFetcher.fetchSeries', () => {
  it('should return complete fetch result for global', async () => {
    const mockResponse = createMockUSGSResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.fetchSeries('global', { minMagnitude: 5.0, days: 30 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.queryType).toBe('global');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
      expect(result.value.sourceUrl.includes('earthquake.usgs.gov')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should return fetch result for daily_count', async () => {
    const mockResponse = createMockUSGSResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result = await fetcher.fetchSeries('daily_count', { minMagnitude: 4.5, days: 7 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.queryType).toBe('daily_count');
      expect(result.value.dataHash).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should return fetch result for regional', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.queryType).toBe('regional');
      expect(result.value.sourceUrl.includes('latitude=')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('regional should fail without coordinates', async () => {
    const fetcher = new USGSFetcher();
    const result = await fetcher.fetchSeries('regional', { minMagnitude: 4.5 });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message.includes('latitude')).toBe(true);
  });

  it('should compute deterministic data hash', async () => {
    const mockResponse = createMockUSGSResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new USGSFetcher();
      const result1 = await fetcher.fetchSeries('global', { days: 30 });
      const result2 = await fetcher.fetchSeries('global', { days: 30 });

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;

      expect(result1.value.dataHash).toBe(result2.value.dataHash);
      expect(result1.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle unknown query type', async () => {
    const fetcher = new USGSFetcher();
    // @ts-expect-error Testing invalid query type
    const result = await fetcher.fetchSeries('invalid_type', {});

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message.includes('Unknown query type')).toBe(true);
  });
});

// =============================================================================
// Tests: createDemoUSGSData
// =============================================================================

describe('createDemoUSGSData', () => {
  it('should generate daily_count data', () => {
    const data = createDemoUSGSData('daily_count', 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();

    for (const p of data) {
      expect(p.value).toBeGreaterThanOrEqual(15);
      expect(p.value).toBeLessThanOrEqual(30);
    }
  });

  it('should generate global earthquake data', () => {
    const data = createDemoUSGSData('global', 30);

    expect(data.length).toBeGreaterThan(0);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.depth).toBeDefined();
    expect(point.latitude).toBeDefined();
    expect(point.longitude).toBeDefined();
    expect(point.place).toBeDefined();
  });

  it('global magnitudes should be >= 4.5', () => {
    const data = createDemoUSGSData('global', 30);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('global should have reasonable count', () => {
    const data = createDemoUSGSData('global', 30);

    expect(data.length).toBeGreaterThanOrEqual(500);
    expect(data.length).toBeLessThanOrEqual(700);
  });

  it('global should have valid coordinates', () => {
    const data = createDemoUSGSData('global', 10);

    for (const point of data) {
      expect(point.latitude).toBeDefined();
      expect(point.longitude).toBeDefined();
      expect(point.latitude!).toBeGreaterThanOrEqual(-90);
      expect(point.latitude!).toBeLessThanOrEqual(90);
      expect(point.longitude!).toBeGreaterThanOrEqual(-180);
      expect(point.longitude!).toBeLessThanOrEqual(180);
    }
  });

  it('global should have positive depth', () => {
    const data = createDemoUSGSData('global', 10);

    for (const point of data) {
      expect(point.depth).toBeDefined();
      expect(point.depth!).toBeGreaterThan(0);
    }
  });

  it('daily_count should have ascending timestamps', () => {
    const data = createDemoUSGSData('daily_count', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('global should be sorted by time', () => {
    const data = createDemoUSGSData('global', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThanOrEqual(data[i - 1].eventTime);
    }
  });

  it('should handle zero days for daily_count', () => {
    const data = createDemoUSGSData('daily_count', 0);
    expect(data.length).toBe(1);
  });

  it('should handle zero days for global', () => {
    const data = createDemoUSGSData('global', 0);
    expect(data.length).toBeGreaterThanOrEqual(0);
  });
});
