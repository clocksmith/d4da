/**
 * Coinbase Fetcher Unit Tests
 *
 * Tests for the CoinbaseFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  CoinbaseFetcher,
  COINBASE_PRODUCTS,
  createDemoCryptoData,
  type CoinbaseCandle,
  type TimeSeriesPoint,
} from '../coinbase';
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
 * Create mock Coinbase candle response.
 * Coinbase returns arrays: [time, low, high, open, close, volume]
 */
function createMockCandleResponse(count: number = 10): number[][] {
  const candles: number[][] = [];
  const now = Math.floor(Date.now() / 1000);

  for (let i = 0; i < count; i++) {
    const time = now - i * 86400;
    const basePrice = 50000 + Math.random() * 1000;
    candles.push([
      time,                         // time
      basePrice - 100,              // low
      basePrice + 100,              // high
      basePrice - 50,               // open
      basePrice + 50,               // close
      Math.random() * 1000000,      // volume
    ]);
  }

  return candles;
}

// =============================================================================
// Tests: COINBASE_PRODUCTS Constants
// =============================================================================

describe('COINBASE_PRODUCTS Constants', () => {
  it('should have BTC_USD', () => {
    expect(COINBASE_PRODUCTS.BTC_USD).toBe('BTC-USD');
  });

  it('should have ETH_USD', () => {
    expect(COINBASE_PRODUCTS.ETH_USD).toBe('ETH-USD');
  });

  it('should have SOL_USD', () => {
    expect(COINBASE_PRODUCTS.SOL_USD).toBe('SOL-USD');
  });

  it('should have multiple products', () => {
    const productCount = Object.keys(COINBASE_PRODUCTS).length;
    expect(productCount).toBeGreaterThanOrEqual(5);
  });
});

// =============================================================================
// Tests: CoinbaseFetcher.getCandles
// =============================================================================

describe('CoinbaseFetcher.getCandles', () => {
  it('should parse successful response', async () => {
    const mockCandles = createMockCandleResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockCandles), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getCandles('BTC-USD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      // Verify candle structure
      const candle = result.value[0];
      expect(candle.time).toBeDefined();
      expect(candle.low).toBeDefined();
      expect(candle.high).toBeDefined();
      expect(candle.open).toBeDefined();
      expect(candle.close).toBeDefined();
      expect(candle.volume).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getCandles('BTC-USD');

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
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getCandles('INVALID-PRODUCT');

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
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getCandles('BTC-USD');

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
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getCandles('BTC-USD');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include date range in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      await fetcher.getCandles('BTC-USD', 86400, '2024-01-01', '2024-01-31');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('start=');
      expect(capturedUrl!).toContain('end=');
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getCandles('BTC-USD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should use different granularities', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CoinbaseFetcher();

      // Test hourly granularity (3600 seconds)
      await fetcher.getCandles('BTC-USD', 3600);
      expect(capturedUrl!).toContain('granularity=3600');

      // Test 5-minute granularity (300 seconds)
      await fetcher.getCandles('BTC-USD', 300);
      expect(capturedUrl!).toContain('granularity=300');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: CoinbaseFetcher.getDailyPrices
// =============================================================================

describe('CoinbaseFetcher.getDailyPrices', () => {
  it('should return time series points', async () => {
    const mockCandles = createMockCandleResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockCandles), { status: 200 });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getDailyPrices('BTC-USD', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Check point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.open).toBeDefined();
      expect(point.high).toBeDefined();
      expect(point.low).toBeDefined();
      expect(point.volume).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockCandles = createMockCandleResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockCandles), { status: 200 });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getDailyPrices('BTC-USD', 5);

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
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.getDailyPrices('BTC-USD', 10);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: CoinbaseFetcher.fetchSeries
// =============================================================================

describe('CoinbaseFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    const mockCandles = createMockCandleResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockCandles), { status: 200 });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.fetchSeries('BTC-USD', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Check FetchResult structure
      expect(result.value.productId).toBe('BTC-USD');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockCandles = createMockCandleResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockCandles), { status: 200 });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      const result = await fetcher.fetchSeries('BTC-USD', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockCandles = createMockCandleResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockCandles), { status: 200 });
    });

    try {
      const fetcher = new CoinbaseFetcher();
      const result1 = await fetcher.fetchSeries('BTC-USD', 5);
      const result2 = await fetcher.fetchSeries('BTC-USD', 5);

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoCryptoData
// =============================================================================

describe('createDemoCryptoData', () => {
  it('should generate BTC data', () => {
    const data = createDemoCryptoData('BTC-USD', 30);

    expect(data.length).toBe(31);

    // Verify structure
    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.open).toBeDefined();
    expect(point.high).toBeDefined();
    expect(point.low).toBeDefined();
    expect(point.volume).toBeDefined();
  });

  it('should generate ETH data with different base price', () => {
    const btcData = createDemoCryptoData('BTC-USD', 10);
    const ethData = createDemoCryptoData('ETH-USD', 10);

    // BTC should have higher values than ETH
    const btcAvg = btcData.reduce((sum, p) => sum + p.value, 0) / btcData.length;
    const ethAvg = ethData.reduce((sum, p) => sum + p.value, 0) / ethData.length;

    expect(btcAvg).toBeGreaterThan(ethAvg);
  });

  it('should generate SOL data', () => {
    const data = createDemoCryptoData('SOL-USD', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate data for unknown products', () => {
    const data = createDemoCryptoData('UNKNOWN-USD', 10);

    expect(data.length).toBeGreaterThan(0);
  });

  it('OHLC should be consistent', () => {
    const data = createDemoCryptoData('BTC-USD', 30);

    for (const point of data) {
      expect(point.low!).toBeLessThanOrEqual(point.open!);
      expect(point.low!).toBeLessThanOrEqual(point.value);
      expect(point.low!).toBeLessThanOrEqual(point.high!);
      expect(point.high!).toBeGreaterThanOrEqual(point.open!);
      expect(point.high!).toBeGreaterThanOrEqual(point.value);
    }
  });

  it('should have ascending timestamps', () => {
    const data = createDemoCryptoData('BTC-USD', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('volume should be positive', () => {
    const data = createDemoCryptoData('BTC-USD', 30);

    for (const point of data) {
      expect(point.volume!).toBeGreaterThan(0);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoCryptoData('BTC-USD', 0);

    // Should have 1 point (day 0)
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoCryptoData('BTC-USD', 1000);

    expect(data.length).toBe(1001);

    // Values should still be reasonable (mean reversion)
    const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
    expect(avg).toBeGreaterThan(10000);
    expect(avg).toBeLessThanOrEqual(100000);
  });
});
