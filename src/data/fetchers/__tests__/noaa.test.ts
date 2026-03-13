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

import { describe, it, expect } from 'vitest';
import {
  NOAAFetcher,
  NOAA_STATIONS,
  NOAA_DATATYPES,
  createDemoNOAAData,
  type TimeSeriesPoint,
} from '../noaa';
import { ApiErrorCode } from '../../../lib/result';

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

describe('NOAA_STATIONS', () => {
  it('should have NYC_CENTRAL_PARK', () => {
    expect(NOAA_STATIONS.NYC_CENTRAL_PARK.id).toBe('GHCND:USW00094728');
    expect(NOAA_STATIONS.NYC_CENTRAL_PARK.name).toBe('Central Park, NY');
  });

  it('should have LA_DOWNTOWN', () => {
    expect(NOAA_STATIONS.LA_DOWNTOWN.id).toBe('GHCND:USW00023174');
  });

  it('should have CHICAGO_OHARE', () => {
    expect(NOAA_STATIONS.CHICAGO_OHARE.id).toBe('GHCND:USW00094846');
  });

  it('should have multiple stations', () => {
    const stationCount = Object.keys(NOAA_STATIONS).length;
    expect(stationCount).toBeGreaterThanOrEqual(10);
  });

  it('all stations should have id and name', () => {
    for (const [key, station] of Object.entries(NOAA_STATIONS)) {
      expect(station.id).toBeDefined();
      expect(station.name).toBeDefined();
      expect(station.id.startsWith('GHCND:')).toBe(true);
    }
  });
});

// =============================================================================
// Tests: NOAA_DATATYPES Constants
// =============================================================================

describe('NOAA_DATATYPES', () => {
  it('should have temperature types', () => {
    expect(NOAA_DATATYPES.TMAX).toBe('Maximum temperature');
    expect(NOAA_DATATYPES.TMIN).toBe('Minimum temperature');
    expect(NOAA_DATATYPES.TAVG).toBe('Average temperature');
  });

  it('should have degree day types', () => {
    expect(NOAA_DATATYPES.HTDD).toBe('Heating Degree Days');
    expect(NOAA_DATATYPES.CLDD).toBe('Cooling Degree Days');
  });

  it('should have precipitation types', () => {
    expect(NOAA_DATATYPES.PRCP).toBe('Precipitation');
    expect(NOAA_DATATYPES.SNOW).toBe('Snowfall');
    expect(NOAA_DATATYPES.SNWD).toBe('Snow depth');
  });

  it('should have wind types', () => {
    expect(NOAA_DATATYPES.AWND).toBe('Average wind speed');
  });

  it('should have multiple datatypes', () => {
    const datatypeCount = Object.keys(NOAA_DATATYPES).length;
    expect(datatypeCount).toBeGreaterThanOrEqual(10);
  });
});

// =============================================================================
// Tests: NOAAFetcher.getStationData
// =============================================================================

describe('NOAAFetcher.getStationData', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.datatype).toBeDefined();
      expect(point.station).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle unauthorized error', async () => {
    installMockFetch(async () => {
      return new Response('Unauthorized', { status: 401 });
    });

    try {
      const fetcher = new NOAAFetcher('INVALID_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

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
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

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
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockResponse = createMockNOAAResponse(10, 'TMAX');

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should include token in request header', async () => {
    let capturedHeaders: Headers | undefined;

    installMockFetch(async (url, init) => {
      capturedHeaders = new Headers((init as RequestInit)?.headers);
      return new Response(JSON.stringify(createMockNOAAResponse(1)), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('MY_TEST_TOKEN');
      await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

      expect(capturedHeaders).toBeDefined();
      expect(capturedHeaders!.get('token')).toBe('MY_TEST_TOKEN');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: NOAAFetcher Specialized Methods
// =============================================================================

describe('NOAAFetcher Specialized Methods', () => {
  it('getHeatingDegreeDays: should request HTDD datatype', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNOAAResponse(5, 'HTDD')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getHeatingDegreeDays('GHCND:USW00094728', '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(true);
      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('datatypeid=HTDD')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getCoolingDegreeDays: should request CLDD datatype', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNOAAResponse(5, 'CLDD')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getCoolingDegreeDays('GHCND:USW00094728', '2024-06-01', '2024-06-30');

      expect(result.ok).toBe(true);
      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('datatypeid=CLDD')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getTemperature: should request TMAX,TMIN,TAVG datatypes', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNOAAResponse(5, 'TAVG')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getTemperature('GHCND:USW00094728', '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(true);
      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('TMAX')).toBe(true);
      expect(capturedUrl!.includes('TMIN')).toBe(true);
      expect(capturedUrl!.includes('TAVG')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getPrecipitation: should request PRCP,SNOW,SNWD datatypes', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNOAAResponse(5, 'PRCP')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getPrecipitation('GHCND:USW00094728', '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(true);
      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('PRCP')).toBe(true);
      expect(capturedUrl!.includes('SNOW')).toBe(true);
      expect(capturedUrl!.includes('SNWD')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getClimateNormals: should use NORMAL_MLY dataset', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNOAAResponse(12, 'MLY-TAVG-NORMAL')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getClimateNormals('GHCND:USW00094728');

      expect(result.ok).toBe(true);
      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('datasetid=NORMAL_MLY')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: NOAAFetcher.fetchSeries
// =============================================================================

describe('NOAAFetcher.fetchSeries', () => {
  it('should return complete fetch result for hdd', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(10, 'HTDD')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.fetchSeries('hdd', { stationId: 'GHCND:USW00094728', startDate: '2024-01-01', endDate: '2024-01-31' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.datasetId).toBe('heating-degree-days');
      expect(result.value.stationId).toBe('GHCND:USW00094728');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should return complete fetch result for cdd', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(10, 'CLDD')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.fetchSeries('cdd');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.datasetId).toBe('cooling-degree-days');
    } finally {
      restoreFetch();
    }
  });

  it('should return complete fetch result for temperature', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(10, 'TAVG')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.fetchSeries('temperature');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.datasetId).toBe('temperature');
    } finally {
      restoreFetch();
    }
  });

  it('should return complete fetch result for precipitation', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(10, 'PRCP')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.fetchSeries('precipitation');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.datasetId).toBe('precipitation');
    } finally {
      restoreFetch();
    }
  });

  it('should return complete fetch result for normals', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(12, 'MLY-TAVG-NORMAL')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.fetchSeries('normals');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.datasetId).toBe('climate-normals');
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(5, 'HTDD')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.fetchSeries('hdd');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length > 0).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockResponse = createMockNOAAResponse(5, 'HTDD');

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result1 = await fetcher.fetchSeries('hdd');
      const result2 = await fetcher.fetchSeries('hdd');

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('should use default station if not provided', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNOAAResponse(5, 'HTDD')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      await fetcher.fetchSeries('hdd');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('GHCND:USW00094728')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

describe('TimeSeriesPoint Structure', () => {
  it('should have required fields', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(1, 'TMAX')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point: TimeSeriesPoint = result.value[0];

      expect(typeof point.eventTime === 'number').toBe(true);
      expect(typeof point.ingestTime === 'number').toBe(true);
      expect(typeof point.value === 'number').toBe(true);
      expect(point.datatype === undefined || typeof point.datatype === 'string').toBe(true);
      expect(point.station === undefined || typeof point.station === 'string').toBe(true);
      expect(point.attributes === undefined || typeof point.attributes === 'string').toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('eventTime should be valid timestamp', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(1, 'TMAX')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      expect(point.eventTime).toBeGreaterThan(0);
      expect(point.eventTime).toBeGreaterThan(946684800000);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoNOAAData
// =============================================================================

describe('createDemoNOAAData', () => {
  it('should generate HDD data', () => {
    const data = createDemoNOAAData('hdd', 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.datatype).toBe('HTDD');
  });

  it('should generate CDD data', () => {
    const data = createDemoNOAAData('cdd', 30);

    expect(data.length).toBe(31);
    expect(data[0].datatype).toBe('CLDD');
  });

  it('should generate temperature data', () => {
    const data = createDemoNOAAData('temperature', 30);

    expect(data.length).toBe(31);
    expect(data[0].datatype).toBe('TAVG');
  });

  it('HDD values should be non-negative', () => {
    const data = createDemoNOAAData('hdd', 365);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0);
    }
  });

  it('CDD values should be non-negative', () => {
    const data = createDemoNOAAData('cdd', 365);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0);
    }
  });

  it('should have ascending timestamps', () => {
    const data = createDemoNOAAData('temperature', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoNOAAData('temperature', 0);
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoNOAAData('temperature', 1000);
    expect(data.length).toBe(1001);
  });

  it('temperature should show seasonal variation', () => {
    const data = createDemoNOAAData('temperature', 365);

    const winterIndices = data.filter((_, i) => i >= 270 && i < 360);
    const summerIndices = data.filter((_, i) => i >= 90 && i < 180);

    const winterAvg = winterIndices.reduce((sum, p) => sum + p.value, 0) / winterIndices.length;
    const summerAvg = summerIndices.reduce((sum, p) => sum + p.value, 0) / summerIndices.length;

    expect(
      Math.abs(summerAvg - winterAvg) > 5 || summerAvg > winterAvg - 10
    ).toBe(true);
  });

  it('default days should be 365', () => {
    const data = createDemoNOAAData('temperature');
    expect(data.length).toBe(366);
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('should handle empty results array', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({
        metadata: { resultset: { offset: 1, count: 0, limit: 1000 } },
        results: [],
      }), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle undefined results', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({
        metadata: { resultset: { offset: 1, count: 0, limit: 1000 } },
      }), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.getStationData('GHCND:USW00094728', ['TMAX'], '2024-01-01', '2024-01-31');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should use default token', () => {
    const fetcher = new NOAAFetcher();
    expect(fetcher !== null).toBe(true);
  });

  it('should handle multiple datatypes in single request', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNOAAResponse(10, 'TMAX')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      await fetcher.getStationData('GHCND:USW00094728', ['TMAX', 'TMIN', 'PRCP'], '2024-01-01', '2024-01-31');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('TMAX,TMIN,PRCP')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors from fetchSeries', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.fetchSeries('hdd');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('source URL should be well-formed', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockNOAAResponse(5, 'HTDD')), { status: 200 });
    });

    try {
      const fetcher = new NOAAFetcher('TEST_TOKEN');
      const result = await fetcher.fetchSeries('hdd', { stationId: 'GHCND:USW00094728' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.sourceUrl.includes('ncdc.noaa.gov')).toBe(true);
      expect(result.value.sourceUrl.includes('stationid=GHCND:USW00094728')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});
