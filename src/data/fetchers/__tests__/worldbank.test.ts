/**
 * World Bank Fetcher Unit Tests
 *
 * Tests for the WorldBankFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 * - Constants (WORLDBANK_INDICATORS, WORLDBANK_COUNTRIES)
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  WorldBankFetcher,
  WORLDBANK_INDICATORS,
  WORLDBANK_COUNTRIES,
  createDemoWorldBankData,
  type TimeSeriesPoint,
} from '../worldbank';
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
 * Create mock World Bank API response.
 * World Bank returns [metadata, data] tuple.
 */
function createMockWBResponse(count: number = 10, countryCode: string = 'WLD'): [object, object[]] {
  const currentYear = new Date().getFullYear();
  const metadata = {
    page: 1,
    pages: 1,
    per_page: '1000',
    total: count,
  };

  const data = [];
  for (let i = 0; i < count; i++) {
    const year = currentYear - i;
    data.push({
      indicator: { id: 'NY.GDP.MKTP.CD', value: 'GDP (current US$)' },
      country: { id: countryCode, value: 'World' },
      countryiso3code: countryCode,
      date: String(year),
      value: 80e12 + Math.random() * 5e12 - i * 2e12,  // GDP-like values
      unit: '',
      obs_status: '',
      decimal: 0,
    });
  }

  return [metadata, data];
}

/**
 * Create mock World Bank response with null values (common in real data).
 */
function createMockWBResponseWithNulls(count: number = 10): [object, object[]] {
  const [metadata, data] = createMockWBResponse(count);
  // Set some values to null
  (data as Array<{ value: number | null }>)[0].value = null;
  (data as Array<{ value: number | null }>)[2].value = null;
  return [metadata, data];
}

/**
 * Create mock multi-country World Bank response.
 */
function createMockMultiCountryResponse(countryCodes: string[], yearsPerCountry: number = 5): [object, object[]] {
  const currentYear = new Date().getFullYear();
  const metadata = {
    page: 1,
    pages: 1,
    per_page: '5000',
    total: countryCodes.length * yearsPerCountry,
  };

  const data = [];
  const countryNames: Record<string, string> = {
    US: 'United States',
    CN: 'China',
    JP: 'Japan',
    DE: 'Germany',
  };

  for (const code of countryCodes) {
    for (let i = 0; i < yearsPerCountry; i++) {
      const year = currentYear - i;
      data.push({
        indicator: { id: 'NY.GDP.MKTP.CD', value: 'GDP (current US$)' },
        country: { id: code, value: countryNames[code] || code },
        countryiso3code: code,
        date: String(year),
        value: 10e12 + Math.random() * 5e12,
        unit: '',
        obs_status: '',
        decimal: 0,
      });
    }
  }

  return [metadata, data];
}

// =============================================================================
// Tests: WORLDBANK_INDICATORS Constants
// =============================================================================

describe('WORLDBANK_INDICATORS Constants', () => {
  it('should have GDP indicator', () => {
    expect(WORLDBANK_INDICATORS.GDP).toBe('NY.GDP.MKTP.CD');
  });

  it('should have GDP_PER_CAPITA indicator', () => {
    expect(WORLDBANK_INDICATORS.GDP_PER_CAPITA).toBe('NY.GDP.PCAP.CD');
  });

  it('should have GDP_GROWTH indicator', () => {
    expect(WORLDBANK_INDICATORS.GDP_GROWTH).toBe('NY.GDP.MKTP.KD.ZG');
  });

  it('should have INFLATION_CPI indicator', () => {
    expect(WORLDBANK_INDICATORS.INFLATION_CPI).toBe('FP.CPI.TOTL.ZG');
  });

  it('should have POPULATION indicator', () => {
    expect(WORLDBANK_INDICATORS.POPULATION).toBe('SP.POP.TOTL');
  });

  it('should have EXPORTS indicator', () => {
    expect(WORLDBANK_INDICATORS.EXPORTS).toBe('NE.EXP.GNFS.CD');
  });

  it('should have IMPORTS indicator', () => {
    expect(WORLDBANK_INDICATORS.IMPORTS).toBe('NE.IMP.GNFS.CD');
  });

  it('should have multiple indicators', () => {
    const indicatorCount = Object.keys(WORLDBANK_INDICATORS).length;
    expect(indicatorCount).toBeGreaterThanOrEqual(10);
  });
});

// =============================================================================
// Tests: WORLDBANK_COUNTRIES Constants
// =============================================================================

describe('WORLDBANK_COUNTRIES Constants', () => {
  it('should have WORLD aggregate', () => {
    expect(WORLDBANK_COUNTRIES.WORLD).toBe('WLD');
  });

  it('should have USA', () => {
    expect(WORLDBANK_COUNTRIES.USA).toBe('US');
  });

  it('should have CHINA', () => {
    expect(WORLDBANK_COUNTRIES.CHINA).toBe('CN');
  });

  it('should have regional aggregates', () => {
    expect(WORLDBANK_COUNTRIES.EURO_AREA).toBe('EMU');
    expect(WORLDBANK_COUNTRIES.EAST_ASIA_PACIFIC).toBe('EAS');
  });

  it('should have income groups', () => {
    expect(WORLDBANK_COUNTRIES.HIGH_INCOME).toBe('HIC');
    expect(WORLDBANK_COUNTRIES.LOW_INCOME).toBe('LIC');
  });

  it('should have multiple entries', () => {
    const countryCount = Object.keys(WORLDBANK_COUNTRIES).length;
    expect(countryCount).toBeGreaterThanOrEqual(15);
  });
});

// =============================================================================
// Tests: WorldBankFetcher.getIndicator
// =============================================================================

describe('WorldBankFetcher.getIndicator', () => {
  it('should parse successful response', async () => {
    const mockResponse = createMockWBResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.country).toBeDefined();
      expect(point.countryCode).toBeDefined();
      expect(point.indicator).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should filter null values', async () => {
    const mockResponse = createMockWBResponseWithNulls(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // 10 points minus 2 null values = 8
      expect(result.value.length).toBe(8);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockResponse = createMockWBResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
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
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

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
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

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
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    const mockResponse = [{ page: 1, pages: 0, per_page: '1000', total: 0 }, null];

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should include date range in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([{ page: 1, pages: 0 }, []]), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      await fetcher.getIndicator('US', 'NY.GDP.MKTP.CD', 2000, 2020);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('date=2000:2020')).toBe(true);
      expect(capturedUrl!.includes('/country/US/')).toBe(true);
      expect(capturedUrl!.includes('/indicator/NY.GDP.MKTP.CD')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: WorldBankFetcher.getIndicatorMultiCountry
// =============================================================================

describe('WorldBankFetcher.getIndicatorMultiCountry', () => {
  it('should return data grouped by country', async () => {
    const mockResponse = createMockMultiCountryResponse(['US', 'CN'], 5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicatorMultiCountry(['US', 'CN'], 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.size).toBe(2);
      expect(result.value.has('US')).toBe(true);
      expect(result.value.has('CN')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should sort each country data', async () => {
    const mockResponse = createMockMultiCountryResponse(['US', 'CN'], 10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicatorMultiCountry(['US', 'CN'], 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const usData = result.value.get('US')!;
      for (let i = 1; i < usData.length; i++) {
        expect(usData[i].eventTime).toBeGreaterThanOrEqual(usData[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should join countries with semicolon in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([{ page: 1, pages: 0 }, []]), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      await fetcher.getIndicatorMultiCountry(['US', 'CN', 'JP'], 'NY.GDP.MKTP.CD');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/country/US;CN;JP/')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: WorldBankFetcher Convenience Methods
// =============================================================================

describe('WorldBankFetcher Convenience Methods', () => {
  it('getGDP should use correct indicator', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      await fetcher.getGDP('US');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/indicator/NY.GDP.MKTP.CD')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getGDPPerCapita should use correct indicator', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      await fetcher.getGDPPerCapita('US');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/indicator/NY.GDP.PCAP.CD')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getGDPGrowth should use correct indicator', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      await fetcher.getGDPGrowth('US');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/indicator/NY.GDP.MKTP.KD.ZG')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getInflation should use correct indicator', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      await fetcher.getInflation('US');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/indicator/FP.CPI.TOTL.ZG')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getPopulation should use correct indicator', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      await fetcher.getPopulation('US');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/indicator/SP.POP.TOTL')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('getGDP should default to WLD country', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      await fetcher.getGDP();

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/country/WLD/')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: WorldBankFetcher.getTradeBalance
// =============================================================================

describe('WorldBankFetcher.getTradeBalance', () => {
  it('should calculate exports minus imports', async () => {
    let callCount = 0;

    installMockFetch(async (url) => {
      callCount++;
      const urlStr = url.toString();

      if (urlStr.includes('NE.EXP.GNFS.CD')) {
        const exportsResponse = createMockWBResponse(3);
        (exportsResponse[1] as Array<{ value: number }>).forEach((d, i) => d.value = 100 + i * 10);
        return new Response(JSON.stringify(exportsResponse), { status: 200 });
      } else if (urlStr.includes('NE.IMP.GNFS.CD')) {
        const importsResponse = createMockWBResponse(3);
        (importsResponse[1] as Array<{ value: number }>).forEach((d, i) => d.value = 80 + i * 10);
        return new Response(JSON.stringify(importsResponse), { status: 200 });
      }

      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getTradeBalance('US');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(callCount).toBe(2);

      for (const point of result.value) {
        expect(point.indicator).toBe('TRADE_BALANCE');
      }
    } finally {
      restoreFetch();
    }
  });

  it('should propagate export fetch errors', async () => {
    installMockFetch(async (url) => {
      const urlStr = url.toString();
      if (urlStr.includes('NE.EXP.GNFS.CD')) {
        return new Response('Error', { status: 500 });
      }
      return new Response(JSON.stringify(createMockWBResponse(3)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getTradeBalance('US');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: WorldBankFetcher.fetchSeries
// =============================================================================

describe('WorldBankFetcher.fetchSeries', () => {
  it('should return complete fetch result for GDP', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockWBResponse(10)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.fetchSeries('gdp', { countryCode: 'US' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.indicatorId).toBe('NY.GDP.MKTP.CD');
      expect(result.value.indicatorName).toBe('GDP (current US$)');
      expect(result.value.countryCode).toBe('US');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.fetchSeries('gdp');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockResponse = createMockWBResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result1 = await fetcher.fetchSeries('gdp');
      const result2 = await fetcher.fetchSeries('gdp');

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('should support all indicator types', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();

      const gdpResult = await fetcher.fetchSeries('gdp');
      expect(gdpResult.ok).toBe(true);

      const gdpPCResult = await fetcher.fetchSeries('gdp_per_capita');
      expect(gdpPCResult.ok).toBe(true);

      const gdpGrowthResult = await fetcher.fetchSeries('gdp_growth');
      expect(gdpGrowthResult.ok).toBe(true);

      const inflationResult = await fetcher.fetchSeries('inflation');
      expect(inflationResult.ok).toBe(true);

      const populationResult = await fetcher.fetchSeries('population');
      expect(populationResult.ok).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should default country to WLD', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.fetchSeries('gdp');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.countryCode).toBe('WLD');
      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('/country/WLD/')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include correct source URL', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.fetchSeries('gdp', { countryCode: 'US' });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.sourceUrl.includes('data.worldbank.org')).toBe(true);
      expect(result.value.sourceUrl.includes('NY.GDP.MKTP.CD')).toBe(true);
      expect(result.value.sourceUrl.includes('US')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

describe('TimeSeriesPoint Structure', () => {
  it('eventTime should be a timestamp', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockWBResponse(1)), { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      expect(typeof point.eventTime).toBe('number');
      expect(point.eventTime).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('ingestTime should be close to current time', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockWBResponse(1)), { status: 200 });
    });

    try {
      const before = Date.now();
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');
      const after = Date.now();

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const point = result.value[0];
      expect(point.ingestTime).toBeGreaterThanOrEqual(before);
      expect(point.ingestTime).toBeLessThanOrEqual(after);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoWorldBankData
// =============================================================================

describe('createDemoWorldBankData', () => {
  it('should generate GDP data', () => {
    const data = createDemoWorldBankData('gdp', 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.country).toBe('World');
    expect(point.countryCode).toBe('WLD');
  });

  it('should generate GDP growth data with reasonable range', () => {
    const data = createDemoWorldBankData('gdp_growth', 30);

    expect(data.length).toBeGreaterThan(0);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(-15);
      expect(point.value).toBeLessThanOrEqual(15);
    }
  });

  it('should generate inflation data', () => {
    const data = createDemoWorldBankData('inflation', 30);

    expect(data.length).toBeGreaterThan(0);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(-5);
      expect(point.value).toBeLessThanOrEqual(20);
    }
  });

  it('should generate population data', () => {
    const data = createDemoWorldBankData('population', 30);

    expect(data.length).toBeGreaterThan(0);

    for (const point of data) {
      expect(point.value).toBeGreaterThan(5e9);
      expect(point.value).toBeLessThanOrEqual(10e9);
    }
  });

  it('should have ascending timestamps', () => {
    const data = createDemoWorldBankData('gdp', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('GDP values should grow over time', () => {
    const data = createDemoWorldBankData('gdp', 30);

    const firstValue = data[0].value;
    const lastValue = data[data.length - 1].value;

    expect(lastValue).toBeGreaterThan(firstValue);
  });

  it('should handle zero years', () => {
    const data = createDemoWorldBankData('gdp', 0);
    expect(data.length).toBe(1);
  });

  it('should handle large year counts', () => {
    const data = createDemoWorldBankData('gdp', 100);
    expect(data.length).toBe(101);
  });

  it('GDP data should have integer values', () => {
    const data = createDemoWorldBankData('gdp', 10);

    for (const point of data) {
      expect(point.value).toBe(Math.round(point.value));
    }
  });

  it('population data should have integer values', () => {
    const data = createDemoWorldBankData('population', 10);

    for (const point of data) {
      expect(point.value).toBe(Math.round(point.value));
    }
  });

  it('gdp_growth should show occasional recessions', () => {
    const data = createDemoWorldBankData('gdp_growth', 30);

    const hasRecession = data.some(p => p.value < 0);
    expect(hasRecession).toBe(true);
  });

  it('should use current year for timestamps', () => {
    const data = createDemoWorldBankData('gdp', 5);
    const currentYear = new Date().getFullYear();

    const lastPoint = data[data.length - 1];
    const lastPointYear = new Date(lastPoint.eventTime).getFullYear();

    expect(lastPointYear).toBe(currentYear);
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('should handle malformed JSON response', async () => {
    installMockFetch(async () => {
      return new Response('not valid json', { status: 200 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 400 Bad Request', async () => {
    installMockFetch(async () => {
      return new Response('Bad Request', { status: 400 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'INVALID');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 503 Service Unavailable', async () => {
    installMockFetch(async () => {
      return new Response('Service Unavailable', { status: 503 });
    });

    try {
      const fetcher = new WorldBankFetcher();
      const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});
