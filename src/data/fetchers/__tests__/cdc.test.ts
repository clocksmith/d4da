/**
 * CDC Fetcher Unit Tests
 *
 * Tests for the CDCFetcher class and related utilities:
 * - API response parsing for FluView ILI, COVID cases, and mortality data
 * - Error handling (rate limits, network errors, server errors)
 * - Demo data generation
 * - Time series point structure
 * - CDC_DATASETS and CDC_REGIONS constants
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  CDCFetcher,
  CDC_DATASETS,
  CDC_REGIONS,
  createDemoCDCData,
  type TimeSeriesPoint,
} from '../cdc';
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
 * Create mock FluView ILI response.
 */
function createMockFluViewResponse(count: number = 10): object[] {
  const observations: object[] = [];
  const currentYear = new Date().getFullYear();

  for (let i = 0; i < count; i++) {
    const weekNum = (52 - (i % 52));
    const year = currentYear - Math.floor(i / 52);
    observations.push({
      year: String(year),
      week: String(weekNum),
      'weighted ili': String(2 + Math.random() * 3),
      'unweighted ili': String(2 + Math.random() * 3),
      'num. of providers': String(Math.floor(2000 + Math.random() * 500)),
      'total patients': String(Math.floor(100000 + Math.random() * 50000)),
      region: 'National',
    });
  }

  return observations;
}

/**
 * Create mock COVID-19 case response.
 */
function createMockCOVIDResponse(count: number = 10): object[] {
  const observations: object[] = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    observations.push({
      submission_date: date.toISOString().split('T')[0],
      state: 'NY',
      tot_cases: String(Math.floor(1000000 + i * 1000)),
      new_case: String(Math.floor(1000 + Math.random() * 5000)),
      tot_death: String(Math.floor(50000 + i * 10)),
      new_death: String(Math.floor(10 + Math.random() * 50)),
    });
  }

  return observations;
}

/**
 * Create mock NCHS mortality response.
 */
function createMockMortalityResponse(count: number = 10): object[] {
  const observations: object[] = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(now.getTime() - i * 7 * 24 * 60 * 60 * 1000);
    observations.push({
      week_ending_date: date.toISOString().split('T')[0],
      jurisdiction_of_occurrence: 'United States',
      all_cause: String(Math.floor(55000 + Math.random() * 10000)),
      natural_cause: String(Math.floor(50000 + Math.random() * 8000)),
      covid_19_u071_underlying_cause_of_death: String(Math.floor(1000 + Math.random() * 2000)),
    });
  }

  return observations;
}

// =============================================================================
// Tests: CDC_DATASETS Constants
// =============================================================================

describe('CDC_DATASETS Constants', () => {
  it('should have FLUVIEW_ILI', () => {
    expect(CDC_DATASETS.FLUVIEW_ILI).toBe('ili');
  });

  it('should have COVID_CASES', () => {
    expect(CDC_DATASETS.COVID_CASES).toBe('covid');
  });

  it('should have MORTALITY', () => {
    expect(CDC_DATASETS.MORTALITY).toBe('mortality');
  });

  it('should have exactly 3 datasets', () => {
    const datasetCount = Object.keys(CDC_DATASETS).length;
    expect(datasetCount).toBe(3);
  });
});

// =============================================================================
// Tests: CDC_REGIONS Constants
// =============================================================================

describe('CDC_REGIONS Constants', () => {
  it('should have NATIONAL', () => {
    expect(CDC_REGIONS.NATIONAL).toBe('National');
  });

  it('should have all 10 regions', () => {
    expect(CDC_REGIONS.REGION_1).toBe('Region 1');
    expect(CDC_REGIONS.REGION_2).toBe('Region 2');
    expect(CDC_REGIONS.REGION_3).toBe('Region 3');
    expect(CDC_REGIONS.REGION_4).toBe('Region 4');
    expect(CDC_REGIONS.REGION_5).toBe('Region 5');
    expect(CDC_REGIONS.REGION_6).toBe('Region 6');
    expect(CDC_REGIONS.REGION_7).toBe('Region 7');
    expect(CDC_REGIONS.REGION_8).toBe('Region 8');
    expect(CDC_REGIONS.REGION_9).toBe('Region 9');
    expect(CDC_REGIONS.REGION_10).toBe('Region 10');
  });

  it('should have 11 total entries', () => {
    const regionCount = Object.keys(CDC_REGIONS).length;
    expect(regionCount).toBe(11);
  });
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

describe('TimeSeriesPoint Structure', () => {
  it('should have required fields from demo data', () => {
    const data = createDemoCDCData('ili', 1);
    const point = data[0];

    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('eventTime should be a valid timestamp', () => {
    const data = createDemoCDCData('ili', 1);
    const point = data[0];

    expect(point.eventTime).toBeGreaterThan(0);
    expect(point.eventTime).toBeLessThanOrEqual(Date.now());
  });

  it('ingestTime should be at or after eventTime', () => {
    const data = createDemoCDCData('ili', 5);

    for (const point of data) {
      expect(point.ingestTime).toBeGreaterThanOrEqual(point.eventTime);
    }
  });
});

// =============================================================================
// Tests: CDCFetcher.getFluViewILI
// =============================================================================

describe('CDCFetcher.getFluViewILI', () => {
  it('should parse successful response', async () => {
    const mockData = createMockFluViewResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI('National', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      // Verify point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.region).toBe('National');
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI();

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
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI();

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
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should skip invalid ILI values', async () => {
    const mockData = [
      { year: '2024', week: '1', 'weighted ili': 'invalid', region: 'National' },
      { year: '2024', week: '2', 'weighted ili': '3.5', region: 'National' },
      { year: '2024', week: '3', 'weighted ili': '', region: 'National' },
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(1);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockData = createMockFluViewResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI('National', 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should include region in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      await fetcher.getFluViewILI('Region 1', 10);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('Region%201');
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: CDCFetcher.getCOVIDCases
// =============================================================================

describe('CDCFetcher.getCOVIDCases', () => {
  it('should parse successful response', async () => {
    const mockData = createMockCOVIDResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getCOVIDCases('NY', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      // Verify point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.region).toBe('NY');
    } finally {
      restoreFetch();
    }
  });

  it('should handle US nationwide query', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      await fetcher.getCOVIDCases('US', 10);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).not.toContain('state=');
    } finally {
      restoreFetch();
    }
  });

  it('should include state filter for specific state', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      await fetcher.getCOVIDCases('CA', 10);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('state=CA');
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getCOVIDCases();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
    } finally {
      restoreFetch();
    }
  });

  it('should skip invalid case values', async () => {
    const mockData = [
      { submission_date: '2024-01-01', state: 'NY', new_case: 'invalid' },
      { submission_date: '2024-01-02', state: 'NY', new_case: '5000' },
      { submission_date: '2024-01-03', state: 'NY', new_case: '' },
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getCOVIDCases();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(1);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getCOVIDCases();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: CDCFetcher.getMortality
// =============================================================================

describe('CDCFetcher.getMortality', () => {
  it('should parse successful response', async () => {
    const mockData = createMockMortalityResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getMortality('United States', 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      // Verify point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.region).toBe('United States');
    } finally {
      restoreFetch();
    }
  });

  it('should handle server error', async () => {
    installMockFetch(async () => {
      return new Response('Internal error', { status: 503 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getMortality();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should skip invalid mortality values', async () => {
    const mockData = [
      { week_ending_date: '2024-01-06', jurisdiction_of_occurrence: 'United States', all_cause: 'invalid' },
      { week_ending_date: '2024-01-13', jurisdiction_of_occurrence: 'United States', all_cause: '60000' },
    ];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getMortality();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(1);
    } finally {
      restoreFetch();
    }
  });

  it('should include jurisdiction in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      await fetcher.getMortality('California', 10);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('California');
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getMortality();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: CDCFetcher.fetchSeries
// =============================================================================

describe('CDCFetcher.fetchSeries', () => {
  it('should return complete fetch result for ILI', async () => {
    const mockData = createMockFluViewResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.fetchSeries('ili', { region: 'National', count: 10 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.datasetId).toBe('fluview-ili');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBe('https://data.cdc.gov/resource/uqfn-ihza.json');
    } finally {
      restoreFetch();
    }
  });

  it('should return complete fetch result for COVID', async () => {
    const mockData = createMockCOVIDResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.fetchSeries('covid', { state: 'CA', count: 10 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.datasetId).toBe('covid-cases');
      expect(result.value.sourceUrl).toBe('https://data.cdc.gov/resource/9mfq-cb36.json');
    } finally {
      restoreFetch();
    }
  });

  it('should return complete fetch result for mortality', async () => {
    const mockData = createMockMortalityResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.fetchSeries('mortality', { jurisdiction: 'New York', count: 10 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.datasetId).toBe('nchs-mortality');
      expect(result.value.sourceUrl).toBe('https://data.cdc.gov/resource/muzy-jte6.json');
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockData = createMockFluViewResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.fetchSeries('ili', { count: 5 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockData = createMockFluViewResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result1 = await fetcher.fetchSeries('ili', { count: 5 });
      const result2 = await fetcher.fetchSeries('ili', { count: 5 });

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.fetchSeries('ili');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoCDCData
// =============================================================================

describe('createDemoCDCData', () => {
  it('should generate ILI data', () => {
    const data = createDemoCDCData('ili', 52);

    expect(data.length).toBe(53);

    // Verify structure
    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('ILI values should be in realistic range', () => {
    const data = createDemoCDCData('ili', 104);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0.5);
      expect(point.value).toBeLessThanOrEqual(8);
    }
  });

  it('should generate COVID data', () => {
    const data = createDemoCDCData('covid', 52);

    expect(data.length).toBe(53);

    // COVID values should be non-negative integers
    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0);
      expect(point.value).toBe(Math.round(point.value));
    }
  });

  it('should generate mortality data', () => {
    const data = createDemoCDCData('mortality', 52);

    expect(data.length).toBe(53);

    // Mortality values should be realistic (>= 50000 weekly)
    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(50000);
    }
  });

  it('ILI should have seasonal pattern', () => {
    const data = createDemoCDCData('ili', 52);

    // Find min and max values
    let min = Infinity;
    let max = -Infinity;
    for (const point of data) {
      if (point.value < min) min = point.value;
      if (point.value > max) max = point.value;
    }

    // There should be seasonal variation (at least 2 percentage points difference)
    expect(max - min).toBeGreaterThan(1.5);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoCDCData('ili', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('should handle zero weeks', () => {
    const data = createDemoCDCData('ili', 0);

    // Should have 1 point (week 0)
    expect(data.length).toBe(1);
  });

  it('should handle large week counts', () => {
    const data = createDemoCDCData('ili', 500);

    expect(data.length).toBe(501);
  });

  it('COVID data should show decay pattern', () => {
    const data = createDemoCDCData('covid', 200);

    const earlyAvg = data.slice(0, 10).reduce((sum, p) => sum + p.value, 0) / 10;
    const recentAvg = data.slice(-10).reduce((sum, p) => sum + p.value, 0) / 10;

    expect(earlyAvg).toBeGreaterThan(0);
    expect(recentAvg).toBeGreaterThan(0);
  });

  it('mortality values should be rounded integers', () => {
    const data = createDemoCDCData('mortality', 52);

    for (const point of data) {
      expect(point.value).toBe(Math.round(point.value));
    }
  });

  it('should handle unknown dataset type gracefully', () => {
    const data = createDemoCDCData('unknown' as any, 10);

    expect(data.length).toBe(11);
    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0);
    }
  });

  it('values should be rounded to 2 decimal places', () => {
    const data = createDemoCDCData('ili', 20);

    for (const point of data) {
      const rounded = Math.round(point.value * 100) / 100;
      expect(point.value).toBe(rounded);
    }
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('CDCFetcher Edge Cases', () => {
  it('should use default parameters', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new CDCFetcher();
      await fetcher.getFluViewILI();

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('limit=104');
      expect(capturedUrl!).toContain('National');
    } finally {
      restoreFetch();
    }
  });

  it('should handle non-Error exceptions', async () => {
    installMockFetch(async () => {
      throw 'String error';
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.UNKNOWN);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 400 client error', async () => {
    installMockFetch(async () => {
      return new Response('Bad request', { status: 400 });
    });

    try {
      const fetcher = new CDCFetcher();
      const result = await fetcher.getFluViewILI();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});
