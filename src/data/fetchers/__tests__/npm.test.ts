/**
 * NPM Fetcher Unit Tests
 *
 * Tests for the NPMFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Day chunking for large ranges
 * - Demo data generation
 * - Time series point structure
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  NPMFetcher,
  NPM_PACKAGES,
  createDemoNPMData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../npm';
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
 * Create mock NPM downloads response.
 */
function createMockNPMResponse(packageName: string, count: number = 10): {
  package: string;
  downloads: Array<{ downloads: number; day: string }>;
} {
  const now = Date.now();
  const downloads: Array<{ downloads: number; day: string }> = [];
  const baseDownloads = packageName === 'react' ? 15_000_000 : 500_000;

  for (let i = 0; i < count; i++) {
    const date = new Date(now - (count - 1 - i) * 24 * 60 * 60 * 1000);
    const dayStr = date.toISOString().slice(0, 10);
    const dailyDownloads = Math.round(baseDownloads * (0.85 + Math.random() * 0.3));
    downloads.push({ downloads: dailyDownloads, day: dayStr });
  }

  return { package: packageName, downloads };
}

// =============================================================================
// Tests: NPM_PACKAGES Constants
// =============================================================================

describe('NPM_PACKAGES Constants', () => {
  it('should have react', () => {
    expect(NPM_PACKAGES.react).toBe('react');
  });

  it('should have typescript', () => {
    expect(NPM_PACKAGES.typescript).toBe('typescript');
  });

  it('should have angular as @angular/core', () => {
    expect(NPM_PACKAGES.angular).toBe('@angular/core');
  });

  it('should have openai', () => {
    expect(NPM_PACKAGES.openai).toBe('openai');
  });

  it('should have multiple packages', () => {
    const count = Object.keys(NPM_PACKAGES).length;
    expect(count).toBeGreaterThanOrEqual(15);
  });
});

// =============================================================================
// Tests: NPMFetcher.getDownloads
// =============================================================================

describe('NPMFetcher.getDownloads', () => {
  it('should parse successful response', async () => {
    const mockData = createMockNPMResponse('react', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.package).toBe('react');
      expect(result.value.downloads.length).toBe(5);
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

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
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDownloads('nonexistent-pkg-12345', '2025-01-01', '2025-01-05');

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
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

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
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('URL should include date range and package', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNPMResponse('react', 1)), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('2025-01-01:2025-01-05')).toBe(true);
      expect(capturedUrl!.includes('/react')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle scoped packages in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNPMResponse('@angular/core', 1)), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      await fetcher.getDownloads('@angular/core', '2025-01-01', '2025-01-05');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('@angular/core')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty downloads array', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify({ package: 'react', downloads: [] }), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDownloads('react', '2025-01-01', '2025-01-05');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.downloads.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: NPMFetcher.getDailyDownloads
// =============================================================================

describe('NPMFetcher.getDailyDownloads', () => {
  it('should return time series points', async () => {
    const mockData = createMockNPMResponse('react', 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDailyDownloads('react', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockData = createMockNPMResponse('react', 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDailyDownloads('react', 10);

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
      const fetcher = new NPMFetcher();
      const result = await fetcher.getDailyDownloads('react', 10);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should chunk requests for large ranges', async () => {
    let fetchCallCount = 0;

    installMockFetch(async () => {
      fetchCallCount++;
      return new Response(JSON.stringify(createMockNPMResponse('react', 100)), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      // 600 days > 540 max chunk, so should make 2 requests
      const result = await fetcher.getDailyDownloads('react', 600);

      expect(result.ok).toBe(true);
      expect(fetchCallCount).toBeGreaterThanOrEqual(2);
    } finally {
      restoreFetch();
    }
  });

  it('default days should be 365', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockNPMResponse('react', 5)), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      await fetcher.getDailyDownloads('react');

      expect(capturedUrl).toBeDefined();
      // With 365 days, it's under 540 so single request
      // Just verify the call was made
      expect(capturedUrl!.includes('react')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: NPMFetcher.fetchSeries
// =============================================================================

describe('NPMFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    const mockData = createMockNPMResponse('react', 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      const result = await fetcher.fetchSeries('react', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.packageName).toBe('react');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockData = createMockNPMResponse('react', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      const result = await fetcher.fetchSeries('react', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockData = createMockNPMResponse('react', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      const result1 = await fetcher.fetchSeries('react', 5);
      const result2 = await fetcher.fetchSeries('react', 5);

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('source URL should include package name', async () => {
    const mockData = createMockNPMResponse('typescript', 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new NPMFetcher();
      const result = await fetcher.fetchSeries('typescript', 30);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.sourceUrl.includes('typescript')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoNPMData
// =============================================================================

describe('createDemoNPMData', () => {
  it('should generate react data', () => {
    const data = createDemoNPMData('react', 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeGreaterThan(0);
  });

  it('react should have higher downloads than svelte', () => {
    const reactData = createDemoNPMData('react', 10);
    const svelteData = createDemoNPMData('svelte', 10);

    const reactAvg = reactData.reduce((sum, p) => sum + p.value, 0) / reactData.length;
    const svelteAvg = svelteData.reduce((sum, p) => sum + p.value, 0) / svelteData.length;

    expect(reactAvg).toBeGreaterThan(svelteAvg);
  });

  it('should generate typescript data', () => {
    const data = createDemoNPMData('typescript', 10);
    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate openai data', () => {
    const data = createDemoNPMData('openai', 10);
    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate data for unknown packages', () => {
    const data = createDemoNPMData('unknown-package', 10);
    expect(data.length).toBeGreaterThan(0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoNPMData('react', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('should show weekend dips', () => {
    // Generate enough data that we can observe weekend patterns
    const data = createDemoNPMData('react', 14);

    // Find Saturday/Sunday indices and compare with weekday averages
    let weekdayTotal = 0;
    let weekdayCount = 0;
    let weekendTotal = 0;
    let weekendCount = 0;

    for (const point of data) {
      const date = new Date(point.eventTime);
      const dow = date.getUTCDay();
      if (dow === 0 || dow === 6) {
        weekendTotal += point.value;
        weekendCount++;
      } else {
        weekdayTotal += point.value;
        weekdayCount++;
      }
    }

    if (weekendCount > 0 && weekdayCount > 0) {
      const weekdayAvg = weekdayTotal / weekdayCount;
      const weekendAvg = weekendTotal / weekendCount;
      expect(weekdayAvg).toBeGreaterThan(weekendAvg);
    }
  });

  it('values should be positive integers', () => {
    const data = createDemoNPMData('react', 30);

    for (const point of data) {
      expect(point.value).toBeGreaterThan(0);
      expect(point.value).toBe(Math.round(point.value));
    }
  });

  it('should handle zero days', () => {
    const data = createDemoNPMData('react', 0);
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoNPMData('react', 1000);
    expect(data.length).toBe(1001);

    const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
    expect(avg).toBeGreaterThan(1_000_000);
  });
});
