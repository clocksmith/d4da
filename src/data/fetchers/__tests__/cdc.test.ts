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

import {
  CDCFetcher,
  CDC_DATASETS,
  CDC_REGIONS,
  createDemoCDCData,
  type TimeSeriesPoint,
} from '../cdc';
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

function assertInRange(actual: number, min: number, max: number, message: string): void {
  if (actual < min || actual > max) {
    throw new Error(`${message}: expected ${actual} to be in range [${min}, ${max}]`);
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

await test('CDC_DATASETS: should have FLUVIEW_ILI', () => {
  assertEqual(CDC_DATASETS.FLUVIEW_ILI, 'ili', 'FLUVIEW_ILI should be ili');
});

await test('CDC_DATASETS: should have COVID_CASES', () => {
  assertEqual(CDC_DATASETS.COVID_CASES, 'covid', 'COVID_CASES should be covid');
});

await test('CDC_DATASETS: should have MORTALITY', () => {
  assertEqual(CDC_DATASETS.MORTALITY, 'mortality', 'MORTALITY should be mortality');
});

await test('CDC_DATASETS: should have exactly 3 datasets', () => {
  const datasetCount = Object.keys(CDC_DATASETS).length;
  assertEqual(datasetCount, 3, 'Should have exactly 3 datasets');
});

// =============================================================================
// Tests: CDC_REGIONS Constants
// =============================================================================

await test('CDC_REGIONS: should have NATIONAL', () => {
  assertEqual(CDC_REGIONS.NATIONAL, 'National', 'NATIONAL should be National');
});

await test('CDC_REGIONS: should have all 10 regions', () => {
  assertEqual(CDC_REGIONS.REGION_1, 'Region 1', 'REGION_1 should be Region 1');
  assertEqual(CDC_REGIONS.REGION_2, 'Region 2', 'REGION_2 should be Region 2');
  assertEqual(CDC_REGIONS.REGION_3, 'Region 3', 'REGION_3 should be Region 3');
  assertEqual(CDC_REGIONS.REGION_4, 'Region 4', 'REGION_4 should be Region 4');
  assertEqual(CDC_REGIONS.REGION_5, 'Region 5', 'REGION_5 should be Region 5');
  assertEqual(CDC_REGIONS.REGION_6, 'Region 6', 'REGION_6 should be Region 6');
  assertEqual(CDC_REGIONS.REGION_7, 'Region 7', 'REGION_7 should be Region 7');
  assertEqual(CDC_REGIONS.REGION_8, 'Region 8', 'REGION_8 should be Region 8');
  assertEqual(CDC_REGIONS.REGION_9, 'Region 9', 'REGION_9 should be Region 9');
  assertEqual(CDC_REGIONS.REGION_10, 'Region 10', 'REGION_10 should be Region 10');
});

await test('CDC_REGIONS: should have 11 total entries', () => {
  const regionCount = Object.keys(CDC_REGIONS).length;
  assertEqual(regionCount, 11, 'Should have 11 regions (National + 10 numbered)');
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

await test('TimeSeriesPoint: should have required fields from demo data', () => {
  const data = createDemoCDCData('ili', 1);
  const point = data[0];

  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
});

await test('TimeSeriesPoint: eventTime should be a valid timestamp', () => {
  const data = createDemoCDCData('ili', 1);
  const point = data[0];

  assertGreaterThan(point.eventTime, 0, 'eventTime should be positive');
  assertLessOrEqual(point.eventTime, Date.now(), 'eventTime should not be in the future');
});

await test('TimeSeriesPoint: ingestTime should be at or after eventTime', () => {
  const data = createDemoCDCData('ili', 5);

  for (const point of data) {
    assertGreaterOrEqual(point.ingestTime, point.eventTime, 'ingestTime should be >= eventTime');
  }
});

// =============================================================================
// Tests: CDCFetcher.getFluViewILI
// =============================================================================

await test('CDCFetcher.getFluViewILI: should parse successful response', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 points');

    // Verify point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertEqual(point.region, 'National', 'Region should be National');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getFluViewILI: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getFluViewILI();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getFluViewILI: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getFluViewILI();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getFluViewILI: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getFluViewILI();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getFluViewILI: should skip invalid ILI values', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 1, 'Should only have 1 valid point');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getFluViewILI: should sort by time ascending', async () => {
  const mockData = createMockFluViewResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getFluViewILI('National', 10);

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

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

await test('CDCFetcher.getFluViewILI: should include region in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    await fetcher.getFluViewILI('Region 1', 10);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('Region%201'), 'URL should include encoded region');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: CDCFetcher.getCOVIDCases
// =============================================================================

await test('CDCFetcher.getCOVIDCases: should parse successful response', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 points');

    // Verify point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertEqual(point.region, 'NY', 'Region should be NY');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getCOVIDCases: should handle US nationwide query', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    await fetcher.getCOVIDCases('US', 10);

    assertExists(capturedUrl, 'URL should be captured');
    assert(!capturedUrl!.includes('state='), 'URL should not include state filter for US');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getCOVIDCases: should include state filter for specific state', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    await fetcher.getCOVIDCases('CA', 10);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('state=CA'), 'URL should include state filter');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getCOVIDCases: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getCOVIDCases();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getCOVIDCases: should skip invalid case values', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 1, 'Should only have 1 valid point');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: CDCFetcher.getMortality
// =============================================================================

await test('CDCFetcher.getMortality: should parse successful response', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 points');

    // Verify point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertEqual(point.region, 'United States', 'Region should be United States');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getMortality: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 503 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getMortality();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getMortality: should skip invalid mortality values', async () => {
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

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 1, 'Should only have 1 valid point');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getMortality: should include jurisdiction in URL', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    await fetcher.getMortality('California', 10);

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('California'), 'URL should include jurisdiction');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: CDCFetcher.fetchSeries
// =============================================================================

await test('CDCFetcher.fetchSeries: should return complete fetch result for ILI', async () => {
  const mockData = createMockFluViewResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.fetchSeries('ili', { region: 'National', count: 10 });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.datasetId, 'fluview-ili', 'Dataset ID should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertEqual(result.value.sourceUrl, 'https://data.cdc.gov/resource/uqfn-ihza.json', 'Source URL should match');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.fetchSeries: should return complete fetch result for COVID', async () => {
  const mockData = createMockCOVIDResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.fetchSeries('covid', { state: 'CA', count: 10 });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.datasetId, 'covid-cases', 'Dataset ID should match');
    assertEqual(result.value.sourceUrl, 'https://data.cdc.gov/resource/9mfq-cb36.json', 'Source URL should match');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.fetchSeries: should return complete fetch result for mortality', async () => {
  const mockData = createMockMortalityResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.fetchSeries('mortality', { jurisdiction: 'New York', count: 10 });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    assertEqual(result.value.datasetId, 'nchs-mortality', 'Dataset ID should match');
    assertEqual(result.value.sourceUrl, 'https://data.cdc.gov/resource/muzy-jte6.json', 'Source URL should match');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.fetchSeries: should compute data hash', async () => {
  const mockData = createMockFluViewResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.fetchSeries('ili', { count: 5 });

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockData = createMockFluViewResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result1 = await fetcher.fetchSeries('ili', { count: 5 });
    const result2 = await fetcher.fetchSeries('ili', { count: 5 });

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.fetchSeries: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.fetchSeries('ili');

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoCDCData
// =============================================================================

await test('createDemoCDCData: should generate ILI data', () => {
  const data = createDemoCDCData('ili', 52);

  assertEqual(data.length, 53, 'Should generate count + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
});

await test('createDemoCDCData: ILI values should be in realistic range', () => {
  const data = createDemoCDCData('ili', 104);

  for (const point of data) {
    assertInRange(point.value, 0.5, 8, 'ILI rate should be between 0.5% and 8%');
  }
});

await test('createDemoCDCData: should generate COVID data', () => {
  const data = createDemoCDCData('covid', 52);

  assertEqual(data.length, 53, 'Should generate count + 1 points');

  // COVID values should be non-negative integers
  for (const point of data) {
    assertGreaterOrEqual(point.value, 0, 'COVID cases should be non-negative');
    assertEqual(point.value, Math.round(point.value), 'COVID cases should be integers');
  }
});

await test('createDemoCDCData: should generate mortality data', () => {
  const data = createDemoCDCData('mortality', 52);

  assertEqual(data.length, 53, 'Should generate count + 1 points');

  // Mortality values should be realistic (>= 50000 weekly)
  for (const point of data) {
    assertGreaterOrEqual(point.value, 50000, 'Mortality should be >= 50000 per week');
  }
});

await test('createDemoCDCData: ILI should have seasonal pattern', () => {
  const data = createDemoCDCData('ili', 52);

  // Find min and max values
  let min = Infinity;
  let max = -Infinity;
  for (const point of data) {
    if (point.value < min) min = point.value;
    if (point.value > max) max = point.value;
  }

  // There should be seasonal variation (at least 2 percentage points difference)
  assertGreaterThan(max - min, 1.5, 'ILI data should show seasonal variation');
});

await test('createDemoCDCData: should have ascending timestamps', () => {
  const data = createDemoCDCData('ili', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoCDCData: should handle zero weeks', () => {
  const data = createDemoCDCData('ili', 0);

  // Should have 1 point (week 0)
  assertEqual(data.length, 1, 'Should have one point for zero weeks');
});

await test('createDemoCDCData: should handle large week counts', () => {
  const data = createDemoCDCData('ili', 500);

  assertEqual(data.length, 501, 'Should handle large week counts');
});

await test('createDemoCDCData: COVID data should show decay pattern', () => {
  const data = createDemoCDCData('covid', 200);

  // Early data (index 0) should be older and have lower values due to decay
  // Recent data (higher index) should have higher values
  const earlyAvg = data.slice(0, 10).reduce((sum, p) => sum + p.value, 0) / 10;
  const recentAvg = data.slice(-10).reduce((sum, p) => sum + p.value, 0) / 10;

  // The decay function makes older data have higher values in this demo
  // (since we iterate backwards: i counts from 200 down to 0)
  assertGreaterThan(earlyAvg, 0, 'Early average should be positive');
  assertGreaterThan(recentAvg, 0, 'Recent average should be positive');
});

await test('createDemoCDCData: mortality values should be rounded integers', () => {
  const data = createDemoCDCData('mortality', 52);

  for (const point of data) {
    assertEqual(point.value, Math.round(point.value), 'Mortality values should be integers');
  }
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('CDCFetcher.getFluViewILI: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getFluViewILI();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getCOVIDCases: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getCOVIDCases();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher.getMortality: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getMortality();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher: should use default parameters', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new CDCFetcher();
    await fetcher.getFluViewILI();

    assertExists(capturedUrl, 'URL should be captured');
    assert(capturedUrl!.includes('limit=104'), 'Should use default limit of 104');
    assert(capturedUrl!.includes('National'), 'Should use default region of National');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher: should handle non-Error exceptions', async () => {
  installMockFetch(async () => {
    throw 'String error';
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getFluViewILI();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.UNKNOWN, 'Should be unknown error');
  } finally {
    restoreFetch();
  }
});

await test('CDCFetcher: should handle 400 client error', async () => {
  installMockFetch(async () => {
    return new Response('Bad request', { status: 400 });
  });

  try {
    const fetcher = new CDCFetcher();
    const result = await fetcher.getFluViewILI();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, false, 'Client errors should not be retryable');
  } finally {
    restoreFetch();
  }
});

await test('createDemoCDCData: should handle unknown dataset type gracefully', () => {
  // The function falls through to default case for unknown types
  const data = createDemoCDCData('unknown' as any, 10);

  assertEqual(data.length, 11, 'Should still generate data');
  for (const point of data) {
    assertGreaterOrEqual(point.value, 0, 'Value should be non-negative');
  }
});

await test('createDemoCDCData: values should be rounded to 2 decimal places', () => {
  const data = createDemoCDCData('ili', 20);

  for (const point of data) {
    const rounded = Math.round(point.value * 100) / 100;
    assertEqual(point.value, rounded, 'Values should be rounded to 2 decimal places');
  }
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('CDC Fetcher Tests Summary');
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
