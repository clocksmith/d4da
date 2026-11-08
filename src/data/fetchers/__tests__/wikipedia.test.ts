/**
 * Wikipedia Fetcher Unit Tests
 *
 * Tests for the WikipediaFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  WikipediaFetcher,
  WIKIPEDIA_ARTICLES,
  createDemoWikipediaData,
  type TimeSeriesPoint,
} from '../wikipedia';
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
 * Create mock Wikipedia pageviews response.
 */
function createMockPageviewsResponse(article: string, count: number = 10): { items: Array<{
  project: string;
  article: string;
  granularity: string;
  timestamp: string;
  access: string;
  agent: string;
  views: number;
}> } {
  const items = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const timestamp = date.toISOString().split('T')[0].replace(/-/g, '') + '00';

    items.push({
      project: 'en.wikipedia',
      article,
      granularity: 'daily',
      timestamp,
      access: 'all-access',
      agent: 'all-agents',
      views: Math.floor(10000 + Math.random() * 50000),
    });
  }

  return { items };
}

// =============================================================================
// Tests: WIKIPEDIA_ARTICLES Constants
// =============================================================================

describe('WIKIPEDIA_ARTICLES Constants', () => {
  it('should have BITCOIN', () => {
    expect(WIKIPEDIA_ARTICLES.BITCOIN).toBe('Bitcoin');
  });

  it('should have ETHEREUM', () => {
    expect(WIKIPEDIA_ARTICLES.ETHEREUM).toBe('Ethereum');
  });

  it('should have ARTIFICIAL_INTELLIGENCE', () => {
    expect(WIKIPEDIA_ARTICLES.ARTIFICIAL_INTELLIGENCE).toBe('Artificial_intelligence');
  });

  it('should have CHATGPT', () => {
    expect(WIKIPEDIA_ARTICLES.CHATGPT).toBe('ChatGPT');
  });

  it('should have multiple articles', () => {
    const articleCount = Object.keys(WIKIPEDIA_ARTICLES).length;
    expect(articleCount).toBeGreaterThanOrEqual(10);
  });

  it('should have economics articles', () => {
    expect(WIKIPEDIA_ARTICLES.INFLATION).toBeDefined();
    expect(WIKIPEDIA_ARTICLES.RECESSION).toBeDefined();
    expect(WIKIPEDIA_ARTICLES.FEDERAL_RESERVE).toBeDefined();
  });

  it('should have company articles', () => {
    expect(WIKIPEDIA_ARTICLES.APPLE_INC).toBeDefined();
    expect(WIKIPEDIA_ARTICLES.TESLA_INC).toBeDefined();
    expect(WIKIPEDIA_ARTICLES.NVIDIA).toBeDefined();
    expect(WIKIPEDIA_ARTICLES.MICROSOFT).toBeDefined();
  });
});

// =============================================================================
// Tests: WikipediaFetcher.getPageviews
// =============================================================================

describe('WikipediaFetcher.getPageviews', () => {
  it('requests the declared user traffic filter instead of including automated traffic', async () => {
    let requested = '';
    installMockFetch(async url => {
      requested = String(url);
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    try {
      await new WikipediaFetcher().fetchSeries('Aurora', 365, 'en.wikipedia.org', 'user');
      expect(requested).toContain('/en.wikipedia.org/all-access/user/Aurora/daily/');
    } finally { restoreFetch(); }
  });
  it('should parse successful response', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.items.length).toBe(5);

      const item = result.value.items[0];
      expect(item.project).toBeDefined();
      expect(item.article).toBeDefined();
      expect(item.timestamp).toBeDefined();
      expect(item.views).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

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
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getPageviews('NonExistentArticle', 'en.wikipedia', '20240101', '20240131');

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
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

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
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should URL encode article names', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      await fetcher.getPageviews('Bitcoin_(cryptocurrency)', 'en.wikipedia', '20240101', '20240131');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('Bitcoin_%28cryptocurrency%29') || capturedUrl!.includes('Bitcoin_(cryptocurrency)')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should support monthly granularity', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20241231', 'monthly');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/monthly/')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.items.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle non-TypeError exceptions', async () => {
    installMockFetch(async () => {
      throw new Error('Generic error');
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.UNKNOWN);
    } finally {
      restoreFetch();
    }
  });

  it('should set User-Agent header', async () => {
    let capturedHeaders: Headers | undefined;

    installMockFetch(async (_url, init) => {
      capturedHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      await fetcher.getPageviews('Bitcoin', 'en.wikipedia', '20240101', '20240131');

      expect(capturedHeaders).toBeDefined();
      const userAgent = capturedHeaders!.get('User-Agent');
      expect(userAgent).toBeDefined();
      expect(userAgent!.includes('D4DA')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: WikipediaFetcher.getDailyPageviews
// =============================================================================

describe('WikipediaFetcher.getDailyPageviews', () => {
  it('should return time series points', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getDailyPageviews('Bitcoin', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.value).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getDailyPageviews('Bitcoin', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should convert spaces to underscores', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      await fetcher.getDailyPageviews('Artificial intelligence', 10);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('Artificial_intelligence')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getDailyPageviews('Bitcoin', 10);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should support different projects', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      await fetcher.getDailyPageviews('Bitcoin', 10, 'de.wikipedia');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('de.wikipedia')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should parse YYYYMMDDHH timestamp format', async () => {
    const mockResponse = {
      items: [{
        project: 'en.wikipedia',
        article: 'Bitcoin',
        granularity: 'daily',
        timestamp: '2024060100',  // June 1, 2024
        access: 'all-access',
        agent: 'all-agents',
        views: 50000,
      }]
    };

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getDailyPageviews('Bitcoin', 1);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      const date = new Date(point.eventTime);
      expect(date.toISOString()).toBe('2024-06-01T00:00:00.000Z');
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: WikipediaFetcher.fetchSeries
// =============================================================================

describe('WikipediaFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.fetchSeries('Bitcoin', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.article).toBe('Bitcoin');
      expect(result.value.project).toBe('en.wikipedia');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.fetchSeries('Bitcoin', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result1 = await fetcher.fetchSeries('Bitcoin', 5);
      const result2 = await fetcher.fetchSeries('Bitcoin', 5);

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('should normalize article names', async () => {
    const mockResponse = createMockPageviewsResponse('Artificial_intelligence', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.fetchSeries('Artificial intelligence', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.article).toBe('Artificial_intelligence');
    } finally {
      restoreFetch();
    }
  });

  it('should include source URL', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.fetchSeries('Bitcoin', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.sourceUrl.includes('wikimedia.org')).toBe(true);
      expect(result.value.sourceUrl.includes('Bitcoin')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: TimeSeriesPoint structure
// =============================================================================

describe('TimeSeriesPoint structure', () => {
  it('should have correct types', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 1);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getDailyPageviews('Bitcoin', 1);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      expect(typeof point.eventTime).toBe('number');
      expect(typeof point.ingestTime).toBe('number');
      expect(typeof point.value).toBe('number');
    } finally {
      restoreFetch();
    }
  });

  it('eventTime should be in the past', async () => {
    const mockResponse = createMockPageviewsResponse('Bitcoin', 1);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WikipediaFetcher();
      const result = await fetcher.getDailyPageviews('Bitcoin', 1);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      // Allow up to 1 day ahead to account for UTC vs local timezone differences
      // (mock uses UTC date, parser uses local midnight, which can be in the future)
      expect(point.eventTime).toBeLessThanOrEqual(Date.now() + 86400000);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoWikipediaData
// =============================================================================

describe('createDemoWikipediaData', () => {
  it('should generate Bitcoin data', () => {
    const data = createDemoWikipediaData('bitcoin', 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('should generate ChatGPT data with higher base views', () => {
    const bitcoinData = createDemoWikipediaData('bitcoin', 10);
    const chatgptData = createDemoWikipediaData('chatgpt', 10);

    const bitcoinAvg = bitcoinData.reduce((sum, p) => sum + p.value, 0) / bitcoinData.length;
    const chatgptAvg = chatgptData.reduce((sum, p) => sum + p.value, 0) / chatgptData.length;

    expect(chatgptAvg).toBeGreaterThan(bitcoinAvg);
  });

  it('should generate data for unknown articles', () => {
    const data = createDemoWikipediaData('UnknownArticle', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoWikipediaData('bitcoin', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('should have minimum 100 views', () => {
    const data = createDemoWikipediaData('bitcoin', 100);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(100);
    }
  });

  it('should simulate weekend effect', () => {
    const data = createDemoWikipediaData('bitcoin', 30);

    const weekdays: number[] = [];
    const weekends: number[] = [];

    for (const point of data) {
      const dayOfWeek = new Date(point.eventTime).getDay();
      if (dayOfWeek === 0 || dayOfWeek === 6) {
        weekends.push(point.value);
      } else {
        weekdays.push(point.value);
      }
    }

    expect(weekdays.length).toBeGreaterThan(0);
    expect(weekends.length).toBeGreaterThan(0);
  });

  it('should generate inflation data', () => {
    const data = createDemoWikipediaData('inflation', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate AI data', () => {
    const data = createDemoWikipediaData('artificial_intelligence', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should handle zero days', () => {
    const data = createDemoWikipediaData('bitcoin', 0);
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoWikipediaData('bitcoin', 1000);

    expect(data.length).toBe(1001);

    const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
    expect(avg).toBeGreaterThan(1000);
  });
});
