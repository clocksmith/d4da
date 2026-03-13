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

import { describe, it, expect } from 'vitest';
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

describe('DEFILLAMA_CHAINS Constants', () => {
  it('should include Ethereum', () => {
    expect(DEFILLAMA_CHAINS).toContain('Ethereum');
  });

  it('should include Solana', () => {
    expect(DEFILLAMA_CHAINS).toContain('Solana');
  });

  it('should include Base', () => {
    expect(DEFILLAMA_CHAINS).toContain('Base');
  });

  it('should have multiple chains', () => {
    expect(DEFILLAMA_CHAINS.length).toBeGreaterThanOrEqual(8);
  });
});

// =============================================================================
// Tests: DEFILLAMA_PROTOCOLS Constants
// =============================================================================

describe('DEFILLAMA_PROTOCOLS Constants', () => {
  it('should include aave', () => {
    expect(DEFILLAMA_PROTOCOLS).toContain('aave');
  });

  it('should include lido', () => {
    expect(DEFILLAMA_PROTOCOLS).toContain('lido');
  });

  it('should include uniswap', () => {
    expect(DEFILLAMA_PROTOCOLS).toContain('uniswap');
  });

  it('should have multiple protocols', () => {
    expect(DEFILLAMA_PROTOCOLS.length).toBeGreaterThanOrEqual(6);
  });
});

// =============================================================================
// Tests: DefiLlamaFetcher.fetchGlobalTvl
// =============================================================================

describe('DefiLlamaFetcher.fetchGlobalTvl', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(10);

      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockData = createMockTvlResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchGlobalTvl();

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
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchGlobalTvl();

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
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchGlobalTvl();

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
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchGlobalTvl();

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
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchGlobalTvl();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.INVALID_RESPONSE);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty array', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchGlobalTvl();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should convert timestamps from seconds to milliseconds', async () => {
    const tsSeconds = 1700000000;
    installMockFetch(async () => {
      return new Response(JSON.stringify([{ date: tsSeconds, tvl: 50_000_000_000 }]), { status: 200 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchGlobalTvl();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(1);
      expect(result.value[0].eventTime as number).toBe(tsSeconds * 1000);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: DefiLlamaFetcher.fetchChainTvl
// =============================================================================

describe('DefiLlamaFetcher.fetchChainTvl', () => {
  it('should parse Ethereum TVL', async () => {
    const mockData = createMockTvlResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchChainTvl('Ethereum');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 404 for unknown chain', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchChainTvl('NonExistentChain');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: DefiLlamaFetcher.fetchSeries
// =============================================================================

describe('DefiLlamaFetcher.fetchSeries', () => {
  it('should fetch global TVL when no target', async () => {
    const mockData = createMockTvlResponse(10);

    installMockFetch(async (url) => {
      expect(url.toString()).toContain('historicalChainTvl');
      expect(url.toString()).not.toContain('historicalChainTvl/');
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchSeries();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.target).toBe('global');
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should fetch chain TVL with target', async () => {
    const mockData = createMockTvlResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchSeries('Ethereum');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.target).toBe('Ethereum');
    } finally {
      restoreFetch();
    }
  });

  it('should fallback to protocol when chain 404s', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.target).toBe('aave');
      expect(callCount).toBeGreaterThanOrEqual(2);
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockData = createMockTvlResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result = await fetcher.fetchSeries();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockData = createMockTvlResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockData), { status: 200 });
    });

    try {
      const fetcher = new DefiLlamaFetcher();
      const result1 = await fetcher.fetchSeries();
      const result2 = await fetcher.fetchSeries();

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoDefiLlamaData
// =============================================================================

describe('createDemoDefiLlamaData', () => {
  it('should generate global data', () => {
    const data = createDemoDefiLlamaData('global', 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeGreaterThan(0);
  });

  it('global should have higher TVL than chain', () => {
    const globalData = createDemoDefiLlamaData('global', 10);
    const ethData = createDemoDefiLlamaData('Ethereum', 10);

    const globalAvg = globalData.reduce((sum, p) => sum + p.value, 0) / globalData.length;
    const ethAvg = ethData.reduce((sum, p) => sum + p.value, 0) / ethData.length;

    expect(globalAvg).toBeGreaterThan(ethAvg);
  });

  it('should generate Ethereum data', () => {
    const data = createDemoDefiLlamaData('Ethereum', 10);
    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate Solana data', () => {
    const data = createDemoDefiLlamaData('Solana', 10);
    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate protocol data (aave)', () => {
    const data = createDemoDefiLlamaData('aave', 10);
    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate data for unknown targets', () => {
    const data = createDemoDefiLlamaData('unknown-chain', 10);
    expect(data.length).toBeGreaterThan(0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoDefiLlamaData('global', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('values should be positive', () => {
    const data = createDemoDefiLlamaData('global', 30);

    for (const point of data) {
      expect(point.value).toBeGreaterThan(0);
    }
  });

  it('should handle zero days', () => {
    const data = createDemoDefiLlamaData('global', 0);
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoDefiLlamaData('global', 1000);
    expect(data.length).toBe(1001);

    const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
    expect(avg).toBeGreaterThan(1_000_000_000);
  });
});
