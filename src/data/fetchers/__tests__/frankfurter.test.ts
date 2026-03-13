/**
 * Frankfurter Fetcher Unit Tests
 *
 * Tests for the FrankfurterFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  FrankfurterFetcher,
  FRANKFURTER_CURRENCIES,
  createDemoFrankfurterData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../frankfurter';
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
 * Create mock Frankfurter time-series response.
 */
function createMockTimeSeriesResponse(currency: string, days: number = 5): {
  amount: number;
  base: string;
  start_date: string;
  end_date: string;
  rates: Record<string, Record<string, number>>;
} {
  const now = Date.now();
  const rates: Record<string, Record<string, number>> = {};
  let rate = currency === 'JPY' ? 149.5 : currency === 'GBP' ? 0.79 : 0.92;

  for (let i = days; i >= 0; i--) {
    const date = new Date(now - i * 24 * 60 * 60 * 1000);
    const dateStr = date.toISOString().slice(0, 10);
    rate = rate * (1 + (Math.random() - 0.5) * 0.006);
    rates[dateStr] = { [currency]: Math.round(rate * 10000) / 10000 };
  }

  const dates = Object.keys(rates).sort();
  return {
    amount: 1,
    base: 'USD',
    start_date: dates[0],
    end_date: dates[dates.length - 1],
    rates,
  };
}

// =============================================================================
// Tests: FRANKFURTER_CURRENCIES Constants
// =============================================================================

describe('FRANKFURTER_CURRENCIES Constants', () => {
  it('should have EUR', () => {
    expect(FRANKFURTER_CURRENCIES.EUR).toBe('EUR');
  });

  it('should have GBP', () => {
    expect(FRANKFURTER_CURRENCIES.GBP).toBe('GBP');
  });

  it('should have JPY', () => {
    expect(FRANKFURTER_CURRENCIES.JPY).toBe('JPY');
  });

  it('should have multiple currencies', () => {
    const count = Object.keys(FRANKFURTER_CURRENCIES).length;
    expect(count).toBeGreaterThanOrEqual(10);
  });
});

// =============================================================================
// Tests: FrankfurterFetcher.getTimeSeries
// =============================================================================

describe('FrankfurterFetcher.getTimeSeries', () => {
  it('should parse successful response', async () => {
    const mockData = createMockTimeSeriesResponse('EUR', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.base).toBe('USD');
      expect(Object.keys(result.value.rates).length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 404 error', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getTimeSeries('INVALID', '2025-01-01', '2025-01-06');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });

  it('should handle server error', async () => {
    installMockFetch(async () => {
      return new Response('Internal error', { status: 500 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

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
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include currency in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      const mockData = createMockTimeSeriesResponse('GBP', 0);
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      await fetcher.getTimeSeries('GBP', '2025-01-01', '2025-01-06');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('to=GBP');
      expect(capturedUrl!).toContain('from=USD');
      expect(capturedUrl!).toContain('2025-01-01');
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty rates', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({
        amount: 1,
        base: 'USD',
        start_date: '2025-01-01',
        end_date: '2025-01-06',
        rates: {},
      }), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getTimeSeries('EUR', '2025-01-01', '2025-01-06');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(Object.keys(result.value.rates).length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: FrankfurterFetcher.getDailyRates
// =============================================================================

describe('FrankfurterFetcher.getDailyRates', () => {
  it('should return time series points', async () => {
    const mockData = createMockTimeSeriesResponse('EUR', 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getDailyRates('EUR', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockData = createMockTimeSeriesResponse('EUR', 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getDailyRates('EUR', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getDailyRates('EUR', 10);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should skip dates without target currency', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({
        amount: 1,
        base: 'USD',
        start_date: '2025-01-01',
        end_date: '2025-01-03',
        rates: {
          '2025-01-01': { EUR: 0.92 },
          '2025-01-02': { GBP: 0.79 },  // No EUR entry
          '2025-01-03': { EUR: 0.93 },
        },
      }), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.getDailyRates('EUR', 3);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: FrankfurterFetcher.fetchSeries
// =============================================================================

describe('FrankfurterFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    const mockData = createMockTimeSeriesResponse('EUR', 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.fetchSeries('EUR', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.currency).toBe('EUR');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockData = createMockTimeSeriesResponse('EUR', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.fetchSeries('EUR', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockData = createMockTimeSeriesResponse('EUR', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result1 = await fetcher.fetchSeries('EUR', 5);
      const result2 = await fetcher.fetchSeries('EUR', 5);

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('source URL should include currency', async () => {
    const mockData = createMockTimeSeriesResponse('GBP', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FrankfurterFetcher();
      const result = await fetcher.fetchSeries('GBP', 30);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.sourceUrl).toContain('GBP');
      expect(result.value.sourceUrl).toContain('USD');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoFrankfurterData
// =============================================================================

describe('createDemoFrankfurterData', () => {
  it('should generate EUR data', () => {
    const data = createDemoFrankfurterData('EUR', 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('EUR and JPY should have different magnitudes', () => {
    const eurData = createDemoFrankfurterData('EUR', 10);
    const jpyData = createDemoFrankfurterData('JPY', 10);

    const eurAvg = eurData.reduce((sum, p) => sum + p.value, 0) / eurData.length;
    const jpyAvg = jpyData.reduce((sum, p) => sum + p.value, 0) / jpyData.length;

    expect(jpyAvg).toBeGreaterThan(eurAvg * 10);
  });

  it('should generate GBP data', () => {
    const data = createDemoFrankfurterData('GBP', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate data for unknown currencies', () => {
    const data = createDemoFrankfurterData('XYZ', 10);

    expect(data.length).toBeGreaterThan(0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoFrankfurterData('EUR', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('values should be positive', () => {
    const data = createDemoFrankfurterData('EUR', 30);

    for (const point of data) {
      expect(point.value).toBeGreaterThan(0);
    }
  });

  it('EUR values should be reasonable', () => {
    const data = createDemoFrankfurterData('EUR', 30);

    for (const point of data) {
      expect(point.value).toBeGreaterThan(0.5);
      expect(point.value).toBeLessThanOrEqual(2.0);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoFrankfurterData('EUR', 0);
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoFrankfurterData('EUR', 1000);
    expect(data.length).toBe(1001);

    const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
    expect(avg).toBeGreaterThan(0.3);
    expect(avg).toBeLessThanOrEqual(3.0);
  });
});
