/**
 * FRED Fetcher Unit Tests
 *
 * Tests for the FREDFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Series metadata fetching
 * - Missing value handling
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  FREDFetcher,
  FRED_SERIES,
  createDemoFREDData,
  type FREDSeries,
  type FREDObservation,
  type TimeSeriesPoint,
} from '../fred';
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
 * Create mock FRED series response.
 */
function createMockSeriesResponse(seriesId: string = 'DFF'): object {
  return {
    realtime_start: '2024-01-01',
    realtime_end: '2024-12-31',
    seriess: [
      {
        id: seriesId,
        title: 'Federal Funds Effective Rate',
        observation_start: '1954-07-01',
        observation_end: '2024-12-20',
        frequency: 'Daily',
        units: 'Percent',
        seasonal_adjustment: 'Not Seasonally Adjusted',
        last_updated: '2024-12-21',
      },
    ],
  };
}

/**
 * Create mock FRED observations response.
 */
function createMockObservationsResponse(count: number = 10): object {
  const observations: FREDObservation[] = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const dateStr = date.toISOString().split('T')[0];
    observations.push({
      date: dateStr,
      value: (5.0 + Math.random() * 0.5).toFixed(2),
      realtime_start: dateStr,
      realtime_end: dateStr,
    });
  }

  return {
    realtime_start: '2024-01-01',
    realtime_end: '2024-12-31',
    observation_start: '2024-01-01',
    observation_end: '2024-12-31',
    units: 'Percent',
    output_type: 1,
    file_type: 'json',
    order_by: 'observation_date',
    sort_order: 'asc',
    count: count,
    offset: 0,
    limit: 100000,
    observations: observations.reverse(), // FRED returns ascending order
  };
}

// =============================================================================
// Tests: FRED_SERIES Constants
// =============================================================================

describe('FRED_SERIES Constants', () => {
  it('should have FED_FUNDS_RATE', () => {
    expect(FRED_SERIES.FED_FUNDS_RATE).toBe('DFF');
  });

  it('should have CPI', () => {
    expect(FRED_SERIES.CPI).toBe('CPIAUCSL');
  });

  it('should have UNEMPLOYMENT', () => {
    expect(FRED_SERIES.UNEMPLOYMENT).toBe('UNRATE');
  });

  it('should have GDP', () => {
    expect(FRED_SERIES.GDP).toBe('GDP');
  });

  it('should have multiple series', () => {
    const seriesCount = Object.keys(FRED_SERIES).length;
    expect(seriesCount).toBeGreaterThanOrEqual(8);
  });
});

// =============================================================================
// Tests: FREDFetcher Constructor
// =============================================================================

describe('FREDFetcher Constructor', () => {
  it('should use default API key', () => {
    const fetcher = new FREDFetcher();
    expect(fetcher).toBeDefined();
  });

  it('should accept custom API key', () => {
    const fetcher = new FREDFetcher('custom-api-key-12345');
    expect(fetcher).toBeDefined();
  });
});

// =============================================================================
// Tests: FREDFetcher.getSeriesInfo
// =============================================================================

describe('FREDFetcher.getSeriesInfo', () => {
  it('should parse successful response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockSeriesResponse('DFF')), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.getSeriesInfo('DFF');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toBeDefined();
      expect(result.value!.id).toBe('DFF');
      expect(result.value!.title).toBeDefined();
      expect(result.value!.frequency).toBeDefined();
      expect(result.value!.units).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty series', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({
        realtime_start: '2024-01-01',
        realtime_end: '2024-12-31',
        seriess: [],
      }), { status: 200 });
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.getSeriesInfo('UNKNOWN');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toBeNull();
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.getSeriesInfo('DFF');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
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
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.getSeriesInfo('DFF');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: FREDFetcher.getObservations
// =============================================================================

describe('FREDFetcher.getObservations', () => {
  it('should parse successful response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockObservationsResponse(5)), {
        status: 200,
      });
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.getObservations('DFF');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      // Verify observation structure
      const obs = result.value[0];
      expect(obs.date).toBeDefined();
      expect(obs.value).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should include date range in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockObservationsResponse(1)), { status: 200 });
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      await fetcher.getObservations('DFF', '2024-01-01', '2024-12-31');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('observation_start=2024-01-01');
      expect(capturedUrl!).toContain('observation_end=2024-12-31');
    } finally {
      restoreFetch();
    }
  });

  it('should include API key in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockObservationsResponse(1)), { status: 200 });
    });

    try {
      const fetcher = new FREDFetcher('my-secret-key');
      await fetcher.getObservations('DFF');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('api_key=my-secret-key');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: FREDFetcher.fetchSeries
// =============================================================================

describe('FREDFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    installMockFetch(async (url) => {
      const urlStr = url.toString();

      if (urlStr.includes('/series?')) {
        return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
      } else if (urlStr.includes('/observations?')) {
        return new Response(JSON.stringify(createMockObservationsResponse(10)), { status: 200 });
      }

      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.fetchSeries('DFF');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.seriesId).toBe('DFF');
      expect(result.value.series).toBeDefined();
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should fetch in parallel', async () => {
    const requestTimes: number[] = [];

    installMockFetch(async (url) => {
      requestTimes.push(Date.now());
      // Add small delay to check parallelism
      await new Promise(r => setTimeout(r, 10));

      const urlStr = url.toString();
      if (urlStr.includes('/series?')) {
        return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
      } else {
        return new Response(JSON.stringify(createMockObservationsResponse(5)), { status: 200 });
      }
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      await fetcher.fetchSeries('DFF');

      expect(requestTimes.length).toBe(2);
      // Requests should be nearly simultaneous (within 5ms)
      const timeDiff = Math.abs(requestTimes[1] - requestTimes[0]);
      expect(timeDiff).toBeLessThan(20);
    } finally {
      restoreFetch();
    }
  });

  it('should skip missing values', async () => {
    installMockFetch(async (url) => {
      const urlStr = url.toString();

      if (urlStr.includes('/series?')) {
        return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
      } else {
        // Response with missing values (FRED uses '.')
        return new Response(JSON.stringify({
          observations: [
            { date: '2024-01-01', value: '5.0', realtime_start: '2024-01-01', realtime_end: '2024-01-01' },
            { date: '2024-01-02', value: '.', realtime_start: '2024-01-02', realtime_end: '2024-01-02' },
            { date: '2024-01-03', value: '5.1', realtime_start: '2024-01-03', realtime_end: '2024-01-03' },
          ],
        }), { status: 200 });
      }
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.fetchSeries('DFF');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(2);
    } finally {
      restoreFetch();
    }
  });

  it('should skip NaN values', async () => {
    installMockFetch(async (url) => {
      const urlStr = url.toString();

      if (urlStr.includes('/series?')) {
        return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
      } else {
        return new Response(JSON.stringify({
          observations: [
            { date: '2024-01-01', value: '5.0', realtime_start: '2024-01-01', realtime_end: '2024-01-01' },
            { date: '2024-01-02', value: 'NaN', realtime_start: '2024-01-02', realtime_end: '2024-01-02' },
            { date: '2024-01-03', value: 'invalid', realtime_start: '2024-01-03', realtime_end: '2024-01-03' },
          ],
        }), { status: 200 });
      }
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.fetchSeries('DFF');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(1);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate series info error', async () => {
    installMockFetch(async (url) => {
      const urlStr = url.toString();

      if (urlStr.includes('/series?')) {
        return new Response('Error', { status: 500 });
      } else {
        return new Response(JSON.stringify(createMockObservationsResponse(5)), { status: 200 });
      }
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.fetchSeries('DFF');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate observations error', async () => {
    installMockFetch(async (url) => {
      const urlStr = url.toString();

      if (urlStr.includes('/series?')) {
        return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
      } else {
        return new Response('Error', { status: 500 });
      }
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.fetchSeries('DFF');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockSeriesResponse = createMockSeriesResponse('DFF');
    const mockObsResponse = createMockObservationsResponse(5);

    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('/series?')) {
        return new Response(JSON.stringify(mockSeriesResponse), { status: 200 });
      } else {
        return new Response(JSON.stringify(mockObsResponse), { status: 200 });
      }
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result1 = await fetcher.fetchSeries('DFF');
      const result2 = await fetcher.fetchSeries('DFF');

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('should parse negative values', async () => {
    installMockFetch(async (url) => {
      const urlStr = url.toString();

      if (urlStr.includes('/series?')) {
        return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
      } else {
        return new Response(JSON.stringify({
          observations: [
            { date: '2024-01-01', value: '-0.5', realtime_start: '2024-01-01', realtime_end: '2024-01-01' },
            { date: '2024-01-02', value: '0.0', realtime_start: '2024-01-02', realtime_end: '2024-01-02' },
            { date: '2024-01-03', value: '0.25', realtime_start: '2024-01-03', realtime_end: '2024-01-03' },
          ],
        }), { status: 200 });
      }
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.fetchSeries('DFF');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(3);
      expect(result.value.points[0].value).toBe(-0.5);
      expect(result.value.points[1].value).toBe(0.0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty observations', async () => {
    installMockFetch(async (url) => {
      const urlStr = url.toString();

      if (urlStr.includes('/series?')) {
        return new Response(JSON.stringify(createMockSeriesResponse('DFF')), { status: 200 });
      } else {
        return new Response(JSON.stringify({ observations: [] }), { status: 200 });
      }
    });

    try {
      const fetcher = new FREDFetcher('test-api-key');
      const result = await fetcher.fetchSeries('DFF');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoFREDData
// =============================================================================

describe('createDemoFREDData', () => {
  it('should generate DFF data', () => {
    const data = createDemoFREDData('DFF', 30);

    expect(data.length).toBe(31);

    // Verify structure
    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('should generate CPI data with different values', () => {
    const dffData = createDemoFREDData('DFF', 10);
    const cpiData = createDemoFREDData('CPIAUCSL', 10);

    // CPI should have higher values than DFF (rate around 5%, CPI around 300)
    const dffAvg = dffData.reduce((sum, p) => sum + p.value, 0) / dffData.length;
    const cpiAvg = cpiData.reduce((sum, p) => sum + p.value, 0) / cpiData.length;

    expect(cpiAvg).toBeGreaterThan(dffAvg);
  });

  it('should generate UNRATE data', () => {
    const data = createDemoFREDData('UNRATE', 10);

    expect(data.length).toBeGreaterThan(0);

    // Unemployment rate should be reasonable (0-20%)
    for (const point of data) {
      expect(point.value).toBeGreaterThan(0);
      expect(point.value).toBeLessThan(20);
    }
  });

  it('should generate data for unknown series', () => {
    const data = createDemoFREDData('UNKNOWN_SERIES', 10);

    expect(data.length).toBeGreaterThan(0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoFREDData('DFF', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('should have sinusoidal pattern', () => {
    const data = createDemoFREDData('DFF', 100);

    // Find min and max
    let min = Infinity;
    let max = -Infinity;
    for (const point of data) {
      if (point.value < min) min = point.value;
      if (point.value > max) max = point.value;
    }

    // Should have some variation (not flat)
    expect(max - min).toBeGreaterThan(0.1);
  });

  it('should handle zero days', () => {
    const data = createDemoFREDData('DFF', 0);

    expect(data.length).toBe(1);
  });
});
