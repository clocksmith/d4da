/**
 * CoinGecko Fetcher Unit Tests
 *
 * Tests for the CoinGeckoFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  CoinGeckoFetcher,
  COINGECKO_COINS,
  createDemoCoinGeckoData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../coingecko';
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
 * Create mock CoinGecko market chart response.
 * CoinGecko returns { prices: [[ts, value], ...], market_caps: [...], total_volumes: [...] }
 */
function createMockMarketChartResponse(count: number = 10): {
  prices: [number, number][];
  market_caps: [number, number][];
  total_volumes: [number, number][];
} {
  const now = Date.now();
  const prices: [number, number][] = [];
  const market_caps: [number, number][] = [];
  const total_volumes: [number, number][] = [];

  let basePrice = 50000;

  for (let i = 0; i < count; i++) {
    const ts = now - (count - 1 - i) * 24 * 60 * 60 * 1000;
    basePrice = basePrice * (1 + (Math.random() - 0.5) * 0.02);

    prices.push([ts, basePrice]);
    market_caps.push([ts, basePrice * 19_000_000]); // ~19M BTC supply
    total_volumes.push([ts, basePrice * 50000 * Math.random()]);
  }

  return { prices, market_caps, total_volumes };
}

// =============================================================================
// Tests: COINGECKO_COINS Constants
// =============================================================================

describe('COINGECKO_COINS Constants', () => {
  it('should have BITCOIN', () => {
    expect(COINGECKO_COINS.BITCOIN).toBe('bitcoin');
  });

  it('should have ETHEREUM', () => {
    expect(COINGECKO_COINS.ETHEREUM).toBe('ethereum');
  });

  it('should have SOLANA', () => {
    expect(COINGECKO_COINS.SOLANA).toBe('solana');
  });

  it('should have CARDANO', () => {
    expect(COINGECKO_COINS.CARDANO).toBe('cardano');
  });

  it('should have DOGECOIN', () => {
    expect(COINGECKO_COINS.DOGECOIN).toBe('dogecoin');
  });

  it('should have multiple coins', () => {
    const coinCount = Object.keys(COINGECKO_COINS).length;
    expect(coinCount).toBeGreaterThanOrEqual(5);
  });
});

// =============================================================================
// Tests: CoinGeckoFetcher.getMarketChart
// =============================================================================

describe('CoinGeckoFetcher.getMarketChart', () => {
  it('should parse successful response', async () => {
    const mockChart = createMockMarketChartResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockChart), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getMarketChart('bitcoin');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.prices.length).toBe(5);
      expect(result.value.market_caps.length).toBe(5);
      expect(result.value.total_volumes.length).toBe(5);

      // Verify data point structure
      const pricePoint = result.value.prices[0];
      expect(pricePoint.length).toBe(2);
      expect(pricePoint[0]).toBeDefined();
      expect(pricePoint[1]).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getMarketChart('bitcoin');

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
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getMarketChart('invalid-coin-id');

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
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getMarketChart('bitcoin');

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
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getMarketChart('bitcoin');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include days and currency in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ prices: [], market_caps: [], total_volumes: [] }), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      await fetcher.getMarketChart('bitcoin', 30, 'eur');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('days=30');
      expect(capturedUrl!).toContain('vs_currency=eur');
      expect(capturedUrl!).toContain('/bitcoin/');
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({ prices: [], market_caps: [], total_volumes: [] }), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getMarketChart('bitcoin');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.prices.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should accept max days parameter', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ prices: [], market_caps: [], total_volumes: [] }), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      await fetcher.getMarketChart('bitcoin', 'max');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('days=max');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: CoinGeckoFetcher.getDailyPrices
// =============================================================================

describe('CoinGeckoFetcher.getDailyPrices', () => {
  it('should return time series points', async () => {
    const mockChart = createMockMarketChartResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockChart), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getDailyPrices('bitcoin', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Check point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.marketCap).toBeDefined();
      expect(point.volume).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockChart = createMockMarketChartResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockChart), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getDailyPrices('bitcoin', 5);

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

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.getDailyPrices('bitcoin', 10);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: CoinGeckoFetcher.fetchSeries
// =============================================================================

describe('CoinGeckoFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    const mockChart = createMockMarketChartResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockChart), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.fetchSeries('bitcoin', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Check FetchResult structure
      expect(result.value.coinId).toBe('bitcoin');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockChart = createMockMarketChartResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockChart), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.fetchSeries('bitcoin', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockChart = createMockMarketChartResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockChart), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result1 = await fetcher.fetchSeries('bitcoin', 5);
      const result2 = await fetcher.fetchSeries('bitcoin', 5);

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('source URL should include coin and days', async () => {
    const mockChart = createMockMarketChartResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockChart), { status: 200 });
    });

    try {
      const fetcher = new CoinGeckoFetcher();
      const result = await fetcher.fetchSeries('ethereum', 30);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.sourceUrl).toContain('ethereum');
      expect(result.value.sourceUrl).toContain('days=30');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoCoinGeckoData
// =============================================================================

describe('createDemoCoinGeckoData', () => {
  it('should generate bitcoin data', () => {
    const data = createDemoCoinGeckoData('bitcoin', 30);

    expect(data.length).toBe(31);

    // Verify structure
    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.marketCap).toBeDefined();
    expect(point.volume).toBeDefined();
  });

  it('should generate ethereum data with different base price', () => {
    const btcData = createDemoCoinGeckoData('bitcoin', 10);
    const ethData = createDemoCoinGeckoData('ethereum', 10);

    // BTC should have higher values than ETH
    const btcAvg = btcData.reduce((sum, p) => sum + p.value, 0) / btcData.length;
    const ethAvg = ethData.reduce((sum, p) => sum + p.value, 0) / ethData.length;

    expect(btcAvg).toBeGreaterThan(ethAvg);
  });

  it('should generate solana data', () => {
    const data = createDemoCoinGeckoData('solana', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate cardano data', () => {
    const data = createDemoCoinGeckoData('cardano', 10);

    expect(data.length).toBeGreaterThan(0);
    // Cardano should be much cheaper than BTC
    const btcData = createDemoCoinGeckoData('bitcoin', 10);
    expect(btcData[0].value).toBeGreaterThan(data[0].value * 1000);
  });

  it('should generate dogecoin data', () => {
    const data = createDemoCoinGeckoData('dogecoin', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate data for unknown coins', () => {
    const data = createDemoCoinGeckoData('unknown-coin', 10);

    expect(data.length).toBeGreaterThan(0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoCoinGeckoData('bitcoin', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('volume should be positive', () => {
    const data = createDemoCoinGeckoData('bitcoin', 30);

    for (const point of data) {
      expect(point.volume!).toBeGreaterThan(0);
    }
  });

  it('market cap should be positive', () => {
    const data = createDemoCoinGeckoData('bitcoin', 30);

    for (const point of data) {
      expect(point.marketCap!).toBeGreaterThan(0);
    }
  });

  it('values should be reasonable for bitcoin', () => {
    const data = createDemoCoinGeckoData('bitcoin', 30);

    for (const point of data) {
      expect(point.value).toBeGreaterThan(1000);
      expect(point.value).toBeLessThanOrEqual(200000);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoCoinGeckoData('bitcoin', 0);

    // Should have 1 point (day 0)
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoCoinGeckoData('bitcoin', 1000);

    expect(data.length).toBe(1001);

    // Values should still be reasonable (mean reversion)
    const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
    expect(avg).toBeGreaterThan(10000);
    expect(avg).toBeLessThanOrEqual(100000);
  });
});

// =============================================================================
// Tests: Type Interfaces
// =============================================================================

describe('Type Interfaces', () => {
  it('TimeSeriesPoint should have correct structure', () => {
    const data = createDemoCoinGeckoData('bitcoin', 1);
    const point = data[0];

    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.marketCap).toBeDefined();
    expect(point.volume).toBeDefined();
  });

  it('TimeSeriesPoint marketCap and volume should be optional', () => {
    const minimalPoint: TimeSeriesPoint = {
      eventTime: Date.now() as unknown as TimeSeriesPoint['eventTime'],
      ingestTime: Date.now() as unknown as TimeSeriesPoint['ingestTime'],
      value: 45000,
    };

    expect(minimalPoint.eventTime).toBeDefined();
    expect(minimalPoint.value).toBeDefined();
    expect(minimalPoint.marketCap).toBe(undefined);
    expect(minimalPoint.volume).toBe(undefined);
  });
});
