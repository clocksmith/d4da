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

import { describe, it, expect } from 'vitest';
import {
  BLSFetcher,
  BLS_SERIES,
  BLS_SERIES_TITLES,
  createDemoBLSData,
  type TimeSeriesPoint,
} from '../bls';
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

describe('BLS_SERIES Constants', () => {
  it('should have UNEMPLOYMENT_RATE', () => {
    expect(BLS_SERIES.UNEMPLOYMENT_RATE).toBe('LNS14000000');
  });

  it('should have LABOR_FORCE_PARTICIPATION', () => {
    expect(BLS_SERIES.LABOR_FORCE_PARTICIPATION).toBe('LNS11300000');
  });

  it('should have TOTAL_NONFARM', () => {
    expect(BLS_SERIES.TOTAL_NONFARM).toBe('CES0000000001');
  });

  it('should have MANUFACTURING', () => {
    expect(BLS_SERIES.MANUFACTURING).toBe('CES3000000001');
  });

  it('should have multiple series', () => {
    const seriesCount = Object.keys(BLS_SERIES).length;
    expect(seriesCount).toBeGreaterThanOrEqual(10);
  });
});

// =============================================================================
// Tests: BLS_SERIES_TITLES Constants
// =============================================================================

describe('BLS_SERIES_TITLES Constants', () => {
  it('should have title for UNEMPLOYMENT_RATE', () => {
    expect(BLS_SERIES_TITLES['LNS14000000']).toBe('Unemployment Rate');
  });

  it('should have title for LABOR_FORCE_PARTICIPATION', () => {
    expect(BLS_SERIES_TITLES['LNS11300000']).toBe('Labor Force Participation Rate');
  });

  it('should have title for TOTAL_NONFARM', () => {
    expect(BLS_SERIES_TITLES['CES0000000001']).toBe('Total Nonfarm Employment');
  });

  it('should have titles for all BLS_SERIES entries', () => {
    for (const [key, seriesId] of Object.entries(BLS_SERIES)) {
      const title = BLS_SERIES_TITLES[seriesId];
      expect(title).toBeDefined();
    }
  });
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

describe('TimeSeriesPoint Structure', () => {
  it('should have required fields from demo data', () => {
    const data = createDemoBLSData('LNS14000000', 5);
    const point = data[0];

    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('should have optional metadata fields', () => {
    const data = createDemoBLSData('LNS14000000', 5);
    const point = data[0];

    expect(point.period).toBeDefined();
    expect(point.periodName).toBeDefined();
  });
});

// =============================================================================
// Tests: BLSFetcher.getSeries
// =============================================================================

describe('BLSFetcher.getSeries', () => {
  it('should parse successful monthly response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(12);

      // Verify point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.period).toBeDefined();
      expect(point.periodName).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should parse quarterly period data', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(8);

      // Verify quarterly period format
      const point = result.value[0];
      expect(point.period!.startsWith('Q')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should parse annual period data', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      // Verify annual period format
      const point = result.value[0];
      expect(point.period).toBe('A01');
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new BLSFetcher();
      const result = await fetcher.getSeries('LNS14000000');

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
      const fetcher = new BLSFetcher();
      const result = await fetcher.getSeries('LNS14000000');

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
      const fetcher = new BLSFetcher();
      const result = await fetcher.getSeries('LNS14000000');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle API error response', async () => {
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

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.INVALID_RESPONSE);
    } finally {
      restoreFetch();
    }
  });

  it('should handle series not found', async () => {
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

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });

  it('should sort points by time ascending', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Verify ascending order
      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should skip invalid values (NaN)', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(4);
    } finally {
      restoreFetch();
    }
  });

  it('should include API key in request when provided', async () => {
    let capturedBody: string | undefined;

    installMockFetch(async (_url, options) => {
      capturedBody = options?.body as string;
      const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new BLSFetcher('test-api-key-12345');
      await fetcher.getSeries('LNS14000000');

      expect(capturedBody).toBeDefined();
      const body = JSON.parse(capturedBody!);
      expect(body.registrationkey).toBe('test-api-key-12345');
    } finally {
      restoreFetch();
    }
  });

  it('should not include API key when not provided', async () => {
    let capturedBody: string | undefined;

    installMockFetch(async (_url, options) => {
      capturedBody = options?.body as string;
      const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new BLSFetcher();
      await fetcher.getSeries('LNS14000000');

      expect(capturedBody).toBeDefined();
      const body = JSON.parse(capturedBody!);
      expect(body.registrationkey).toBe(undefined);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty data array', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should use custom year range', async () => {
    let capturedBody: string | undefined;

    installMockFetch(async (_url, options) => {
      capturedBody = options?.body as string;
      const mockResponse = createMockBLSResponse('LNS14000000', 5, 'monthly');
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new BLSFetcher();
      await fetcher.getSeries('LNS14000000', 2010, 2015);

      expect(capturedBody).toBeDefined();
      const body = JSON.parse(capturedBody!);
      expect(body.startyear).toBe('2010');
      expect(body.endyear).toBe('2015');
    } finally {
      restoreFetch();
    }
  });

  it('should include footnotes', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Find point with footnotes (should be latest)
      const pointWithFootnotes = result.value.find(p => p.footnotes);
      expect(pointWithFootnotes).toBeDefined();
      expect(pointWithFootnotes!.footnotes!).toContain('Preliminary');
      expect(pointWithFootnotes!.footnotes!).toContain('Revised');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: BLSFetcher.getMultipleSeries
// =============================================================================

describe('BLSFetcher.getMultipleSeries', () => {
  it('should fetch multiple series', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.size).toBe(2);
      expect(result.value.has('LNS14000000')).toBe(true);
      expect(result.value.has('LNS11300000')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle API error', async () => {
    installMockFetch(async () => {
      return new Response('Server error', { status: 500 });
    });

    try {
      const fetcher = new BLSFetcher();
      const result = await fetcher.getMultipleSeries(['LNS14000000', 'LNS11300000']);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: BLSFetcher.fetchSeries
// =============================================================================

describe('BLSFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Check FetchResult structure
      expect(result.value.seriesId).toBe('LNS14000000');
      expect(result.value.seriesTitle).toBe('Unemployment Rate');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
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

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('source URL should include series ID', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.sourceUrl).toContain('LNS14000000');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: Period Parsing
// =============================================================================

describe('Period parsing', () => {
  it('M01-M12 monthly periods', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // All periods should start with M
      for (const point of result.value) {
        expect(point.period!.startsWith('M')).toBe(true);
        const monthNum = parseInt(point.period!.slice(1));
        expect(monthNum).toBeGreaterThanOrEqual(1);
        expect(monthNum).toBeLessThanOrEqual(12);
      }
    } finally {
      restoreFetch();
    }
  });

  it('Q01-Q04 quarterly periods', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // All periods should start with Q
      for (const point of result.value) {
        expect(point.period!.startsWith('Q')).toBe(true);
        const quarterNum = parseInt(point.period!.slice(1));
        expect(quarterNum).toBeGreaterThanOrEqual(1);
        expect(quarterNum).toBeLessThanOrEqual(4);
      }
    } finally {
      restoreFetch();
    }
  });

  it('A01 annual period', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // All periods should be A01
      for (const point of result.value) {
        expect(point.period).toBe('A01');
      }
    } finally {
      restoreFetch();
    }
  });

  it('should skip unknown period format', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoBLSData
// =============================================================================

describe('createDemoBLSData', () => {
  it('should generate unemployment rate data', () => {
    const data = createDemoBLSData('LNS14000000', 30);

    expect(data.length).toBe(31);

    // Verify structure
    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.period).toBeDefined();
    expect(point.periodName).toBeDefined();
  });

  it('unemployment rate should be in reasonable range', () => {
    const data = createDemoBLSData('LNS14000000', 120);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(1);
      expect(point.value).toBeLessThanOrEqual(15);
    }
  });

  it('labor force participation should be in reasonable range', () => {
    const data = createDemoBLSData('LNS11300000', 120);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(1);
      expect(point.value).toBeLessThanOrEqual(15);
    }
  });

  it('should generate CES employment data with different characteristics', () => {
    const unemploymentData = createDemoBLSData('LNS14000000', 10);
    const nonfarmData = createDemoBLSData('CES0000000001', 10);

    // Unemployment rate is small percentage, nonfarm is large count
    const unemploymentAvg = unemploymentData.reduce((sum, p) => sum + p.value, 0) / unemploymentData.length;
    const nonfarmAvg = nonfarmData.reduce((sum, p) => sum + p.value, 0) / nonfarmData.length;

    expect(nonfarmAvg).toBeGreaterThan(unemploymentAvg * 1000);
  });

  it('should generate manufacturing data', () => {
    const data = createDemoBLSData('CES3000000001', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate data for unknown series', () => {
    const data = createDemoBLSData('UNKNOWN_SERIES', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoBLSData('LNS14000000', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('should have monthly period format', () => {
    const data = createDemoBLSData('LNS14000000', 24);

    for (const point of data) {
      expect(point.period!.startsWith('M')).toBe(true);
      const monthNum = parseInt(point.period!.slice(1));
      expect(monthNum).toBeGreaterThanOrEqual(1);
      expect(monthNum).toBeLessThanOrEqual(12);
    }
  });

  it('should have period names', () => {
    const data = createDemoBLSData('LNS14000000', 5);

    for (const point of data) {
      expect(point.periodName).toBeDefined();
      expect(point.periodName!.length).toBeGreaterThan(0);
    }
  });

  it('should handle zero months', () => {
    const data = createDemoBLSData('LNS14000000', 0);

    // Should have 1 point (month 0)
    expect(data.length).toBe(1);
  });

  it('should handle large month counts', () => {
    const data = createDemoBLSData('LNS14000000', 500);

    expect(data.length).toBe(501);

    // Values should still be reasonable (clamped)
    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(1);
      expect(point.value).toBeLessThanOrEqual(15);
    }
  });
});

// =============================================================================
// Tests: BLSFetcher Constructor
// =============================================================================

describe('BLSFetcher constructor', () => {
  it('should accept no arguments', () => {
    const fetcher = new BLSFetcher();
    expect(fetcher).toBeDefined();
  });

  it('should accept API key', () => {
    const fetcher = new BLSFetcher('test-key');
    expect(fetcher).toBeDefined();
  });
});
