/**
 * Fear & Greed Index Fetcher Unit Tests
 *
 * Tests for the FearGreedFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors, invalid responses)
 * - Demo data generation
 * - Classification labels
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  FearGreedFetcher,
  FEAR_GREED_LABELS,
  createDemoFearGreedData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../feargreed';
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
 * Create mock Fear & Greed API response.
 * API returns timestamps in seconds and values as strings.
 */
function createMockFearGreedResponse(count: number = 10): {
  data: Array<{ value: string; value_classification: string; timestamp: string }>;
} {
  const now = Math.floor(Date.now() / 1000);
  const data: Array<{ value: string; value_classification: string; timestamp: string }> = [];

  for (let i = 0; i < count; i++) {
    const ts = now - (count - 1 - i) * 24 * 60 * 60;
    const value = Math.floor(Math.random() * 100);
    let classification: string;
    if (value <= 24) classification = 'Extreme Fear';
    else if (value <= 44) classification = 'Fear';
    else if (value <= 55) classification = 'Neutral';
    else if (value <= 74) classification = 'Greed';
    else classification = 'Extreme Greed';

    data.push({
      value: String(value),
      value_classification: classification,
      timestamp: String(ts),
    });
  }

  return { data };
}

// =============================================================================
// Tests: FEAR_GREED_LABELS Constants
// =============================================================================

describe('FEAR_GREED_LABELS Constants', () => {
  it('should have Extreme Fear label', () => {
    expect(FEAR_GREED_LABELS['0-24']).toBe('Extreme Fear');
  });

  it('should have Fear label', () => {
    expect(FEAR_GREED_LABELS['25-44']).toBe('Fear');
  });

  it('should have Neutral label', () => {
    expect(FEAR_GREED_LABELS['45-55']).toBe('Neutral');
  });

  it('should have Greed label', () => {
    expect(FEAR_GREED_LABELS['56-74']).toBe('Greed');
  });

  it('should have Extreme Greed label', () => {
    expect(FEAR_GREED_LABELS['75-100']).toBe('Extreme Greed');
  });

  it('should have 5 labels', () => {
    expect(Object.keys(FEAR_GREED_LABELS).length).toBe(5);
  });
});

// =============================================================================
// Tests: FearGreedFetcher.fetchSeries
// =============================================================================

describe('FearGreedFetcher.fetchSeries', () => {
  it('should parse successful response', async () => {
    const mockData = createMockFearGreedResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(10);
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('points should have classification', async () => {
    const mockData = createMockFearGreedResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value.points[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.classification).toBeDefined();
      expect(point.value).toBeGreaterThanOrEqual(0);
      expect(point.value).toBeLessThanOrEqual(100);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockData = createMockFearGreedResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.points.length; i++) {
        expect(result.value.points[i].eventTime).toBeGreaterThanOrEqual(result.value.points[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(10);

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
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(10);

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
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(10);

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
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(10);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle invalid response format', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({ invalid: true }), { status: 200 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(10);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.INVALID_RESPONSE);
      expect(result.error.retryable).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockData = createMockFearGreedResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockData = createMockFearGreedResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result1 = await fetcher.fetchSeries(5);
      const result2 = await fetcher.fetchSeries(5);

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('source URL should include limit', async () => {
    const mockData = createMockFearGreedResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(30);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.sourceUrl).toContain('limit=30');
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty data array', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should convert timestamp seconds to milliseconds', async () => {
    const tsSeconds = 1700000000; // Known timestamp in seconds
    installMockFetch(async () => {
      return new Response(JSON.stringify({
        data: [{
          value: '50',
          value_classification: 'Neutral',
          timestamp: String(tsSeconds),
        }],
      }), { status: 200 });
    });

    try {
      const fetcher = new FearGreedFetcher();
      const result = await fetcher.fetchSeries(1);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points.length).toBe(1);
      // eventTime should be in milliseconds (tsSeconds * 1000)
      expect(result.value.points[0].eventTime as number).toBe(tsSeconds * 1000);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoFearGreedData
// =============================================================================

describe('createDemoFearGreedData', () => {
  it('should generate data', () => {
    const data = createDemoFearGreedData(30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.classification).toBeDefined();
  });

  it('values should be in range [15, 85]', () => {
    const data = createDemoFearGreedData(100);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(15);
      expect(point.value).toBeLessThanOrEqual(85);
    }
  });

  it('values should be integers', () => {
    const data = createDemoFearGreedData(30);

    for (const point of data) {
      expect(point.value).toBe(Math.round(point.value));
    }
  });

  it('should have valid classifications', () => {
    const validClassifications = ['Extreme Fear', 'Fear', 'Neutral', 'Greed', 'Extreme Greed'];
    const data = createDemoFearGreedData(100);

    for (const point of data) {
      expect(validClassifications).toContain(point.classification);
    }
  });

  it('classification should match value', () => {
    const data = createDemoFearGreedData(100);

    for (const point of data) {
      if (point.value <= 24) {
        expect(point.classification).toBe('Extreme Fear');
      } else if (point.value <= 44) {
        expect(point.classification).toBe('Fear');
      } else if (point.value <= 55) {
        expect(point.classification).toBe('Neutral');
      } else if (point.value <= 74) {
        expect(point.classification).toBe('Greed');
      } else {
        expect(point.classification).toBe('Extreme Greed');
      }
    }
  });

  it('should have ascending timestamps', () => {
    const data = createDemoFearGreedData(30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoFearGreedData(0);
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoFearGreedData(1000);
    expect(data.length).toBe(1001);

    // Mean should be near 50 due to mean reversion
    const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
    expect(avg).toBeGreaterThan(30);
    expect(avg).toBeLessThanOrEqual(70);
  });
});
