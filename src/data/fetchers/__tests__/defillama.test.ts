/**
 * DeFi Llama Fetcher Unit Tests
 *
 * Tests for the DefiLlamaFetcher class and related utilities:
 * - Global TVL parsing
 * - Chain-specific TVL parsing
 * - Error handling (rate limits, network errors, invalid responses)
 * - Demo data generation
 * - fetchSeries with chain/protocol fallback
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  DefiLlamaFetcher,
  DEFILLAMA_CHAINS,
  DEFILLAMA_PROTOCOLS,
  createDemoDefiLlamaData,
  type TimeSeriesPoint,
  type FetchResult,
} from '../defillama';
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
 * Create mock global/chain TVL response.
 * DeFi Llama returns an array of { date (seconds), tvl }.
 */
function createMockTvlResponse(count: number = 10): Array<{ date: number; tvl: number }> {
  const now = Math.floor(Date.now() / 1000);
  const data: Array<{ date: number; tvl: number }> = [];
  let tvl = 50_000_000_000;

  for (let i = 0; i < count; i++) {
    const date = now - (count - 1 - i) * 24 * 60 * 60;
    tvl = tvl * (1 + (Math.random() - 0.5) * 0.04);
    data.push({ date, tvl: Math.round(tvl) });
  }

  return data;
}

/**
 * Create mock protocol TVL response.
 */
function createMockProtocolResponse(count: number = 10): {
  tvl: Array<{ date: number; totalLiquidityUSD: number }>;
} {
  const now = Math.floor(Date.now() / 1000);
  const tvl: Array<{ date: number; totalLiquidityUSD: number }> = [];
  let liquidity = 5_000_000_000;

  for (let i = 0; i < count; i++) {
    const date = now - (count - 1 - i) * 24 * 60 * 60;
    liquidity = liquidity * (1 + (Math.random() - 0.5) * 0.06);
    tvl.push({ date, totalLiquidityUSD: Math.round(liquidity) });
  }

  return { tvl };
}

// =============================================================================
// Tests: DEFILLAMA_CHAINS Constants
// =============================================================================

await test('DEFILLAMA_CHAINS: should include Ethereum', () => {
  assert(DEFILLAMA_CHAINS.includes('Ethereum'), 'Should include Ethereum');
});

await test('DEFILLAMA_CHAINS: should include Solana', () => {
  assert(DEFILLAMA_CHAINS.includes('Solana'), 'Should include Solana');
});

await test('DEFILLAMA_CHAINS: should include Base', () => {
  assert(DEFILLAMA_CHAINS.includes('Base'), 'Should include Base');
});

await test('DEFILLAMA_CHAINS: should have multiple chains', () => {
  assertGreaterOrEqual(DEFILLAMA_CHAINS.length, 8, 'Should have at least 8 chains');
});

// =============================================================================
// Tests: DEFILLAMA_PROTOCOLS Constants
// =============================================================================

await test('DEFILLAMA_PROTOCOLS: should include aave', () => {
  assert(DEFILLAMA_PROTOCOLS.includes('aave'), 'Should include aave');
});

await test('DEFILLAMA_PROTOCOLS: should include lido', () => {
  assert(DEFILLAMA_PROTOCOLS.includes('lido'), 'Should include lido');
});

await test('DEFILLAMA_PROTOCOLS: should include uniswap', () => {
  assert(DEFILLAMA_PROTOCOLS.includes('uniswap'), 'Should include uniswap');
});

await test('DEFILLAMA_PROTOCOLS: should have multiple protocols', () => {
  assertGreaterOrEqual(DEFILLAMA_PROTOCOLS.length, 6, 'Should have at least 6 protocols');
});

// =============================================================================
// Tests: DefiLlamaFetcher.fetchGlobalTvl
// =============================================================================

await test('DefiLlamaFetcher.fetchGlobalTvl: should parse successful response', async () => {
  const mockData = createMockTvlResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchGlobalTvl();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 10, 'Should have 10 points');

    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertGreaterThan(point.value, 0, 'TVL should be positive');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchGlobalTvl: should sort by time ascending', async () => {
  const mockData = createMockTvlResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchGlobalTvl();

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

await test('DefiLlamaFetcher.fetchGlobalTvl: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchGlobalTvl();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assert(result.error.retryable === true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchGlobalTvl: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchGlobalTvl();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assert(result.error.retryable === true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchGlobalTvl: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchGlobalTvl();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assert(result.error.retryable === true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchGlobalTvl: should handle invalid response format', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify({ invalid: true }), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchGlobalTvl();

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.INVALID_RESPONSE, 'Should be invalid response error');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: DefiLlamaFetcher.fetchChainTvl
// =============================================================================

await test('DefiLlamaFetcher.fetchChainTvl: should parse Ethereum TVL', async () => {
  const mockData = createMockTvlResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchChainTvl('Ethereum');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 points');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchChainTvl: should handle 404 for unknown chain', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchChainTvl('NonExistentChain');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: DefiLlamaFetcher.fetchSeries
// =============================================================================

await test('DefiLlamaFetcher.fetchSeries: should fetch global TVL when no target', async () => {
  const mockData = createMockTvlResponse(10);

  installMockFetch(async (url) => {
    assert(url.toString().includes('historicalChainTvl'), 'Should use global endpoint');
    assert(!url.toString().includes('historicalChainTvl/'), 'Should not include chain suffix for global');
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchSeries();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.target, 'global', 'Target should be "global"');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchSeries: should fetch chain TVL with target', async () => {
  const mockData = createMockTvlResponse(5);

  installMockFetch(async (url) => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchSeries('Ethereum');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.target, 'Ethereum', 'Target should be Ethereum');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchSeries: should fallback to protocol when chain 404s', async () => {
  let callCount = 0;

  installMockFetch(async (url) => {
    callCount++;
    const urlStr = url.toString();

    if (urlStr.includes('historicalChainTvl/aave')) {
      // Chain lookup fails with 404
      return new Response('Not found', { status: 404 });
    }
    if (urlStr.includes('protocol/aave')) {
      // Protocol lookup succeeds
      return new Response(JSON.stringify(createMockProtocolResponse(5)), { status: 200 });
    }

    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchSeries('aave');

    assert(result.ok, 'Should succeed after fallback');
    if (!result.ok) return;
    assertEqual(result.value.target, 'aave', 'Target should be aave');
    assertGreaterOrEqual(callCount, 2, 'Should have made at least 2 fetch calls');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchSeries: should compute data hash', async () => {
  const mockData = createMockTvlResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchSeries();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockData = createMockTvlResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockData), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result1 = await fetcher.fetchSeries();
    const result2 = await fetcher.fetchSeries();

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoDefiLlamaData
// =============================================================================

await test('createDemoDefiLlamaData: should generate global data', () => {
  const data = createDemoDefiLlamaData('global', 30);

  assertEqual(data.length, 31, 'Should generate days + 1 points');

  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertGreaterThan(point.value, 0, 'TVL should be positive');
});

await test('createDemoDefiLlamaData: global should have higher TVL than chain', () => {
  const globalData = createDemoDefiLlamaData('global', 10);
  const ethData = createDemoDefiLlamaData('Ethereum', 10);

  const globalAvg = globalData.reduce((sum, p) => sum + p.value, 0) / globalData.length;
  const ethAvg = ethData.reduce((sum, p) => sum + p.value, 0) / ethData.length;

  assertGreaterThan(globalAvg, ethAvg, 'Global TVL should be higher than Ethereum');
});

await test('createDemoDefiLlamaData: should generate Ethereum data', () => {
  const data = createDemoDefiLlamaData('Ethereum', 10);
  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'TVL should be positive');
});

await test('createDemoDefiLlamaData: should generate Solana data', () => {
  const data = createDemoDefiLlamaData('Solana', 10);
  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'TVL should be positive');
});

await test('createDemoDefiLlamaData: should generate protocol data (aave)', () => {
  const data = createDemoDefiLlamaData('aave', 10);
  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'TVL should be positive');
});

await test('createDemoDefiLlamaData: should generate data for unknown targets', () => {
  const data = createDemoDefiLlamaData('unknown-chain', 10);
  assertGreaterThan(data.length, 0, 'Should generate data even for unknown targets');
});

await test('createDemoDefiLlamaData: should have ascending timestamps', () => {
  const data = createDemoDefiLlamaData('global', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoDefiLlamaData: values should be positive', () => {
  const data = createDemoDefiLlamaData('global', 30);

  for (const point of data) {
    assertGreaterThan(point.value, 0, 'Value should be positive');
  }
});

await test('createDemoDefiLlamaData: should handle zero days', () => {
  const data = createDemoDefiLlamaData('global', 0);
  assertEqual(data.length, 1, 'Should have one point for zero days');
});

await test('createDemoDefiLlamaData: should handle large day counts', () => {
  const data = createDemoDefiLlamaData('global', 1000);
  assertEqual(data.length, 1001, 'Should handle large day counts');

  const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
  assertGreaterThan(avg, 1_000_000_000, 'Average should be in the billions');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('DefiLlamaFetcher.fetchGlobalTvl: should handle empty array', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchGlobalTvl();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('DefiLlamaFetcher.fetchGlobalTvl: should convert timestamps from seconds to milliseconds', async () => {
  const tsSeconds = 1700000000;
  installMockFetch(async () => {
    return new Response(JSON.stringify([{ date: tsSeconds, tvl: 50_000_000_000 }]), { status: 200 });
  });

  try {
    const fetcher = new DefiLlamaFetcher();
    const result = await fetcher.fetchGlobalTvl();

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 1, 'Should have 1 point');
    assertEqual(
      result.value[0].eventTime as number,
      tsSeconds * 1000,
      'Should convert seconds to milliseconds'
    );
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('DeFi Llama Fetcher Tests Summary');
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
