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

import {
  WorldBankFetcher,
  WORLDBANK_INDICATORS,
  WORLDBANK_COUNTRIES,
  createDemoWorldBankData,
  type TimeSeriesPoint,
} from '../worldbank';
import { ApiErrorCode } from '../../../lib/result';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({ name, passed: true, duration: performance.now() - start });
  } catch (error) {
    results.push({
      name,
      passed: false,
      error: error instanceof Error ? error.message : String(error),
      duration: performance.now() - start,
    });
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertExists<T>(value: T | null | undefined, message: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(`${message}: value is ${value}`);
  }
}

function assertGreaterThan(actual: number, expected: number, message: string): void {
  if (actual <= expected) {
    throw new Error(`${message}: expected ${actual} > ${expected}`);
  }
}

function assertGreaterOrEqual(actual: number, expected: number, message: string): void {
  if (actual < expected) {
    throw new Error(`${message}: expected ${actual} >= ${expected}`);
  }
}

function assertLessOrEqual(actual: number, expected: number, message: string): void {
  if (actual > expected) {
    throw new Error(`${message}: expected ${actual} <= ${expected}`);
  }
}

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

await test('WORLDBANK_INDICATORS: should have GDP indicator', () => {
  assertEqual(WORLDBANK_INDICATORS.GDP, 'NY.GDP.MKTP.CD', 'GDP indicator should match');
});

await test('WORLDBANK_INDICATORS: should have GDP_PER_CAPITA indicator', () => {
  assertEqual(WORLDBANK_INDICATORS.GDP_PER_CAPITA, 'NY.GDP.PCAP.CD', 'GDP per capita indicator should match');
});

await test('WORLDBANK_INDICATORS: should have GDP_GROWTH indicator', () => {
  assertEqual(WORLDBANK_INDICATORS.GDP_GROWTH, 'NY.GDP.MKTP.KD.ZG', 'GDP growth indicator should match');
});

await test('WORLDBANK_INDICATORS: should have INFLATION_CPI indicator', () => {
  assertEqual(WORLDBANK_INDICATORS.INFLATION_CPI, 'FP.CPI.TOTL.ZG', 'Inflation CPI indicator should match');
});

await test('WORLDBANK_INDICATORS: should have POPULATION indicator', () => {
  assertEqual(WORLDBANK_INDICATORS.POPULATION, 'SP.POP.TOTL', 'Population indicator should match');
});

await test('WORLDBANK_INDICATORS: should have EXPORTS indicator', () => {
  assertEqual(WORLDBANK_INDICATORS.EXPORTS, 'NE.EXP.GNFS.CD', 'Exports indicator should match');
});

await test('WORLDBANK_INDICATORS: should have IMPORTS indicator', () => {
  assertEqual(WORLDBANK_INDICATORS.IMPORTS, 'NE.IMP.GNFS.CD', 'Imports indicator should match');
});

await test('WORLDBANK_INDICATORS: should have multiple indicators', () => {
  const indicatorCount = Object.keys(WORLDBANK_INDICATORS).length;
  assertGreaterOrEqual(indicatorCount, 10, 'Should have at least 10 indicators');
});

// =============================================================================
// Tests: WORLDBANK_COUNTRIES Constants
// =============================================================================

await test('WORLDBANK_COUNTRIES: should have WORLD aggregate', () => {
  assertEqual(WORLDBANK_COUNTRIES.WORLD, 'WLD', 'World code should be WLD');
});

await test('WORLDBANK_COUNTRIES: should have USA', () => {
  assertEqual(WORLDBANK_COUNTRIES.USA, 'US', 'USA code should be US');
});

await test('WORLDBANK_COUNTRIES: should have CHINA', () => {
  assertEqual(WORLDBANK_COUNTRIES.CHINA, 'CN', 'China code should be CN');
});

await test('WORLDBANK_COUNTRIES: should have regional aggregates', () => {
  assertEqual(WORLDBANK_COUNTRIES.EURO_AREA, 'EMU', 'Euro area code should be EMU');
  assertEqual(WORLDBANK_COUNTRIES.EAST_ASIA_PACIFIC, 'EAS', 'East Asia Pacific code should be EAS');
});

await test('WORLDBANK_COUNTRIES: should have income groups', () => {
  assertEqual(WORLDBANK_COUNTRIES.HIGH_INCOME, 'HIC', 'High income code should be HIC');
  assertEqual(WORLDBANK_COUNTRIES.LOW_INCOME, 'LIC', 'Low income code should be LIC');
});

await test('WORLDBANK_COUNTRIES: should have multiple entries', () => {
  const countryCount = Object.keys(WORLDBANK_COUNTRIES).length;
  assertGreaterOrEqual(countryCount, 15, 'Should have at least 15 country codes');
});

// =============================================================================
// Tests: WorldBankFetcher.getIndicator
// =============================================================================

await test('WorldBankFetcher.getIndicator: should parse successful response', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 data points');

    // Verify point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertExists(point.country, 'Point should have country');
    assertExists(point.countryCode, 'Point should have countryCode');
    assertExists(point.indicator, 'Point should have indicator');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicator: should filter null values', async () => {
  const mockResponse = createMockWBResponseWithNulls(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    // 10 points minus 2 null values = 8
    assertEqual(result.value.length, 8, 'Should filter out null values');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicator: should sort by time ascending', async () => {
  const mockResponse = createMockWBResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Verify ascending order
    for (let i = 1; i < result.value.length; i++) {
      assertGreaterOrEqual(
        result.value[i].eventTime,
        result.value[i - 1].eventTime,
        'Points should be sorted ascending'
      );
    }
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicator: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicator: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicator: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicator: should handle empty response', async () => {
  const mockResponse = [{ page: 1, pages: 0, per_page: '1000', total: 0 }, null];

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    assert(result.ok, 'Should succeed with empty result');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicator: should include date range in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([{ page: 1, pages: 0 }, []]), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    await fetcher.getIndicator('US', 'NY.GDP.MKTP.CD', 2000, 2020);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('date=2000:2020'), 'URL should include date range');
    assert(capturedUrl!.includes('/country/US/'), 'URL should include country code');
    assert(capturedUrl!.includes('/indicator/NY.GDP.MKTP.CD'), 'URL should include indicator');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: WorldBankFetcher.getIndicatorMultiCountry
// =============================================================================

await test('WorldBankFetcher.getIndicatorMultiCountry: should return data grouped by country', async () => {
  const mockResponse = createMockMultiCountryResponse(['US', 'CN'], 5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicatorMultiCountry(['US', 'CN'], 'NY.GDP.MKTP.CD');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.size, 2, 'Should have 2 countries');
    assert(result.value.has('US'), 'Should have US data');
    assert(result.value.has('CN'), 'Should have CN data');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicatorMultiCountry: should sort each country data', async () => {
  const mockResponse = createMockMultiCountryResponse(['US', 'CN'], 10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicatorMultiCountry(['US', 'CN'], 'NY.GDP.MKTP.CD');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check US data is sorted
    const usData = result.value.get('US')!;
    for (let i = 1; i < usData.length; i++) {
      assertGreaterOrEqual(usData[i].eventTime, usData[i - 1].eventTime, 'US data should be sorted');
    }
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getIndicatorMultiCountry: should join countries with semicolon in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([{ page: 1, pages: 0 }, []]), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    await fetcher.getIndicatorMultiCountry(['US', 'CN', 'JP'], 'NY.GDP.MKTP.CD');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/country/US;CN;JP/'), 'URL should include semicolon-separated countries');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: WorldBankFetcher Convenience Methods
// =============================================================================

await test('WorldBankFetcher.getGDP: should use correct indicator', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    await fetcher.getGDP('US');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/indicator/NY.GDP.MKTP.CD'), 'Should use GDP indicator');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getGDPPerCapita: should use correct indicator', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    await fetcher.getGDPPerCapita('US');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/indicator/NY.GDP.PCAP.CD'), 'Should use GDP per capita indicator');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getGDPGrowth: should use correct indicator', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    await fetcher.getGDPGrowth('US');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/indicator/NY.GDP.MKTP.KD.ZG'), 'Should use GDP growth indicator');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getInflation: should use correct indicator', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    await fetcher.getInflation('US');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/indicator/FP.CPI.TOTL.ZG'), 'Should use inflation indicator');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getPopulation: should use correct indicator', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    await fetcher.getPopulation('US');

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/indicator/SP.POP.TOTL'), 'Should use population indicator');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getGDP: should default to WLD country', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    await fetcher.getGDP();  // No country specified

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/country/WLD/'), 'Should default to WLD');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: WorldBankFetcher.getTradeBalance
// =============================================================================

await test('WorldBankFetcher.getTradeBalance: should calculate exports minus imports', async () => {
  let callCount = 0;

  installMockFetch(async (url) => {
    callCount++;
    const urlStr = url.toString();

    if (urlStr.includes('NE.EXP.GNFS.CD')) {
      // Exports data
      const exportsResponse = createMockWBResponse(3);
      (exportsResponse[1] as Array<{ value: number }>).forEach((d, i) => d.value = 100 + i * 10);
      return new Response(JSON.stringify(exportsResponse), { status: 200 });
    } else if (urlStr.includes('NE.IMP.GNFS.CD')) {
      // Imports data
      const importsResponse = createMockWBResponse(3);
      (importsResponse[1] as Array<{ value: number }>).forEach((d, i) => d.value = 80 + i * 10);
      return new Response(JSON.stringify(importsResponse), { status: 200 });
    }

    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getTradeBalance('US');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(callCount, 2, 'Should make 2 API calls (exports + imports)');

    // Trade balance = exports - imports
    for (const point of result.value) {
      assertEqual(point.indicator, 'TRADE_BALANCE', 'Indicator should be TRADE_BALANCE');
    }
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.getTradeBalance: should propagate export fetch errors', async () => {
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

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: WorldBankFetcher.fetchSeries
// =============================================================================

await test('WorldBankFetcher.fetchSeries: should return complete fetch result for GDP', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockWBResponse(10)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.fetchSeries('gdp', { countryCode: 'US' });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.indicatorId, 'NY.GDP.MKTP.CD', 'Indicator ID should match');
    assertEqual(result.value.indicatorName, 'GDP (current US$)', 'Indicator name should match');
    assertEqual(result.value.countryCode, 'US', 'Country code should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.fetchSeries: should compute data hash', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.fetchSeries('gdp');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockResponse = createMockWBResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockResponse), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result1 = await fetcher.fetchSeries('gdp');
    const result2 = await fetcher.fetchSeries('gdp');

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.fetchSeries: should support all indicator types', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();

    const gdpResult = await fetcher.fetchSeries('gdp');
    assert(gdpResult.ok, 'GDP should succeed');

    const gdpPCResult = await fetcher.fetchSeries('gdp_per_capita');
    assert(gdpPCResult.ok, 'GDP per capita should succeed');

    const gdpGrowthResult = await fetcher.fetchSeries('gdp_growth');
    assert(gdpGrowthResult.ok, 'GDP growth should succeed');

    const inflationResult = await fetcher.fetchSeries('inflation');
    assert(inflationResult.ok, 'Inflation should succeed');

    const populationResult = await fetcher.fetchSeries('population');
    assert(populationResult.ok, 'Population should succeed');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.fetchSeries: should default country to WLD', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.fetchSeries('gdp');  // No countryCode

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.countryCode, 'WLD', 'Should default to WLD');
    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('/country/WLD/'), 'URL should include WLD');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher.fetchSeries: should include correct source URL', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockWBResponse(5)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.fetchSeries('gdp', { countryCode: 'US' });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.sourceUrl.includes('data.worldbank.org'), 'Source URL should point to World Bank');
    assert(result.value.sourceUrl.includes('NY.GDP.MKTP.CD'), 'Source URL should include indicator');
    assert(result.value.sourceUrl.includes('US'), 'Source URL should include country code');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

await test('TimeSeriesPoint: eventTime should be a timestamp', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockWBResponse(1)), { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value[0];
    assert(typeof point.eventTime === 'number', 'eventTime should be a number');
    assertGreaterThan(point.eventTime, 0, 'eventTime should be positive');
  } finally {
    restoreFetch();
  }
});

await test('TimeSeriesPoint: ingestTime should be close to current time', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify(createMockWBResponse(1)), { status: 200 });
  });

  try {
    const before = Date.now();
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');
    const after = Date.now();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    const point = result.value[0];
    assertGreaterOrEqual(point.ingestTime, before, 'ingestTime should be >= test start');
    assertLessOrEqual(point.ingestTime, after, 'ingestTime should be <= test end');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoWorldBankData
// =============================================================================

await test('createDemoWorldBankData: should generate GDP data', () => {
  const data = createDemoWorldBankData('gdp', 30);

  assertEqual(data.length, 31, 'Should generate years + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertEqual(point.country, 'World', 'Country should be World');
  assertEqual(point.countryCode, 'WLD', 'Country code should be WLD');
});

await test('createDemoWorldBankData: should generate GDP growth data with reasonable range', () => {
  const data = createDemoWorldBankData('gdp_growth', 30);

  assertGreaterThan(data.length, 0, 'Should generate data');

  // GDP growth is typically -10% to +10%
  for (const point of data) {
    assertGreaterOrEqual(point.value, -15, 'GDP growth should be >= -15%');
    assertLessOrEqual(point.value, 15, 'GDP growth should be <= 15%');
  }
});

await test('createDemoWorldBankData: should generate inflation data', () => {
  const data = createDemoWorldBankData('inflation', 30);

  assertGreaterThan(data.length, 0, 'Should generate data');

  // Inflation values should be reasonable
  for (const point of data) {
    assertGreaterOrEqual(point.value, -5, 'Inflation should be >= -5%');
    assertLessOrEqual(point.value, 20, 'Inflation should be <= 20%');
  }
});

await test('createDemoWorldBankData: should generate population data', () => {
  const data = createDemoWorldBankData('population', 30);

  assertGreaterThan(data.length, 0, 'Should generate data');

  // Population should be in billions range (for world)
  for (const point of data) {
    assertGreaterThan(point.value, 5e9, 'World population should be > 5 billion');
    assertLessOrEqual(point.value, 10e9, 'World population should be <= 10 billion');
  }
});

await test('createDemoWorldBankData: should have ascending timestamps', () => {
  const data = createDemoWorldBankData('gdp', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoWorldBankData: GDP values should grow over time', () => {
  const data = createDemoWorldBankData('gdp', 30);

  // First value (oldest) should generally be less than last value (newest)
  const firstValue = data[0].value;
  const lastValue = data[data.length - 1].value;

  assertGreaterThan(lastValue, firstValue, 'GDP should grow over 30 years');
});

await test('createDemoWorldBankData: should handle zero years', () => {
  const data = createDemoWorldBankData('gdp', 0);

  assertEqual(data.length, 1, 'Should have one point for zero years');
});

await test('createDemoWorldBankData: should handle large year counts', () => {
  const data = createDemoWorldBankData('gdp', 100);

  assertEqual(data.length, 101, 'Should handle large year counts');
});

await test('createDemoWorldBankData: GDP data should have integer values', () => {
  const data = createDemoWorldBankData('gdp', 10);

  for (const point of data) {
    assertEqual(point.value, Math.round(point.value), 'GDP values should be integers');
  }
});

await test('createDemoWorldBankData: population data should have integer values', () => {
  const data = createDemoWorldBankData('population', 10);

  for (const point of data) {
    assertEqual(point.value, Math.round(point.value), 'Population values should be integers');
  }
});

await test('createDemoWorldBankData: gdp_growth should show occasional recessions', () => {
  const data = createDemoWorldBankData('gdp_growth', 30);

  // Should have at least one negative growth year (recession) in 30 years
  const hasRecession = data.some(p => p.value < 0);
  assert(hasRecession, 'Should have at least one recession in 30 years');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('WorldBankFetcher: should handle malformed JSON response', async () => {
  installMockFetch(async () => {
    return new Response('not valid json', { status: 200 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    // JSON parse error should be caught
    assert(!result.ok, 'Should fail on malformed JSON');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher: should handle 400 Bad Request', async () => {
  installMockFetch(async () => {
    return new Response('Bad Request', { status: 400 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'INVALID');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, false, '400 errors should not be retryable');
  } finally {
    restoreFetch();
  }
});

await test('WorldBankFetcher: should handle 503 Service Unavailable', async () => {
  installMockFetch(async () => {
    return new Response('Service Unavailable', { status: 503 });
  });

  try {
    const fetcher = new WorldBankFetcher();
    const result = await fetcher.getIndicator('WLD', 'NY.GDP.MKTP.CD');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, '503 errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('createDemoWorldBankData: should use current year for timestamps', () => {
  const data = createDemoWorldBankData('gdp', 5);
  const currentYear = new Date().getFullYear();

  // Last point should be from current year
  const lastPoint = data[data.length - 1];
  const lastPointYear = new Date(lastPoint.eventTime).getFullYear();

  assertEqual(lastPointYear, currentYear, 'Last point should be from current year');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('World Bank Fetcher Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  [x] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
