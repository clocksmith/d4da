/**
 * DeFi Llama API Fetcher
 *
 * Fetches DeFi Total Value Locked (TVL) data from DeFi Llama.
 * Completely free, no API key required.
 *
 * @see https://defillama.com/docs/api
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** DeFi Llama global/chain TVL data point. */
interface DefiLlamaTvlPoint {
  date: number;
  tvl: number;
}

/** DeFi Llama protocol TVL response. */
interface DefiLlamaProtocolResponse {
  tvl: Array<{
    date: number;
    totalLiquidityUSD: number;
  }>;
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  target: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// DeFi Llama Fetcher
// =============================================================================

/**
 * DeFi Llama API client for fetching TVL data.
 * Uses public endpoints (no API key required).
 */
export class DefiLlamaFetcher {
  private readonly baseUrl = 'https://api.llama.fi';

  /**
   * Fetch global DeFi TVL history.
   * @returns Result with TVL time series or API error
   */
  async fetchGlobalTvl(): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const url = `${this.baseUrl}/v2/historicalChainTvl`;
    return this.fetchTvlPoints(url);
  }

  /**
   * Fetch TVL history for a specific chain.
   * @param chain - Chain name (e.g., 'Ethereum', 'BSC', 'Solana')
   * @returns Result with TVL time series or API error
   */
  async fetchChainTvl(chain: string): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const url = `${this.baseUrl}/v2/historicalChainTvl/${chain}`;
    return this.fetchTvlPoints(url);
  }

  /**
   * Fetch TVL history for a specific protocol.
   * @param protocol - Protocol slug (e.g., 'aave', 'lido', 'uniswap')
   * @returns Result with TVL time series or API error
   */
  private async fetchProtocolTvl(protocol: string): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const url = `${this.baseUrl}/protocol/${protocol}`;
    const now = Date.now();

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `DeFi Llama API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as DefiLlamaProtocolResponse;

      if (!data.tvl || !Array.isArray(data.tvl)) {
        return err(apiError(
          ApiErrorCode.INVALID_RESPONSE,
          'Invalid protocol response: missing tvl array',
          { retryable: false }
        ));
      }

      const points: TimeSeriesPoint[] = data.tvl.map(p => ({
        eventTime: timestamp(p.date * 1000),
        ingestTime: timestamp(now),
        value: p.totalLiquidityUSD,
      }));

      points.sort((a, b) => a.eventTime - b.eventTime);

      return ok(points);
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(
        isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN,
        error instanceof Error ? error.message : 'Unknown error',
        { retryable: isNetworkError }
      ));
    }
  }

  /**
   * Fetch TVL data points from a global/chain endpoint.
   * @param url - Full API URL
   * @returns Result with TVL time series or API error
   */
  private async fetchTvlPoints(url: string): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = Date.now();

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `DeFi Llama API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as DefiLlamaTvlPoint[];

      if (!Array.isArray(data)) {
        return err(apiError(
          ApiErrorCode.INVALID_RESPONSE,
          'Invalid response: expected array of TVL data points',
          { retryable: false }
        ));
      }

      const points: TimeSeriesPoint[] = data.map(p => ({
        eventTime: timestamp(p.date * 1000),
        ingestTime: timestamp(now),
        value: p.tvl,
      }));

      points.sort((a, b) => a.eventTime - b.eventTime);

      return ok(points);
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(
        isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN,
        error instanceof Error ? error.message : 'Unknown error',
        { retryable: isNetworkError }
      ));
    }
  }

  /**
   * Fetch and hash a complete TVL series for attestation.
   * If target is provided, tries chain first, then protocol. If not, fetches global TVL.
   * @param target - Optional chain name or protocol slug
   * @returns Result with fetch result or API error
   */
  async fetchSeries(target?: string): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    let sourceUrl: string;
    let pointsResult: Result<TimeSeriesPoint[], ApiError>;
    const resolvedTarget = target ?? 'global';

    if (!target) {
      sourceUrl = `${this.baseUrl}/v2/historicalChainTvl`;
      pointsResult = await this.fetchGlobalTvl();
    } else {
      // Try chain first
      sourceUrl = `${this.baseUrl}/v2/historicalChainTvl/${target}`;
      pointsResult = await this.fetchChainTvl(target);

      // If chain not found, try protocol
      if (!pointsResult.ok && pointsResult.error.code === ApiErrorCode.NOT_FOUND) {
        sourceUrl = `${this.baseUrl}/protocol/${target}`;
        pointsResult = await this.fetchProtocolTvl(target);
      }
    }

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      target: resolvedTarget,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      target: resolvedTarget,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Chains and Protocols
// =============================================================================

/** Common DeFi Llama chain names. */
export const DEFILLAMA_CHAINS: string[] = [
  'Ethereum',
  'BSC',
  'Solana',
  'Arbitrum',
  'Polygon',
  'Avalanche',
  'Base',
  'Optimism',
];

/** Common DeFi Llama protocol slugs. */
export const DEFILLAMA_PROTOCOLS: string[] = [
  'aave',
  'lido',
  'makerdao',
  'uniswap',
  'compound',
  'curve-dex',
];

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo DeFi TVL data for development.
 * Simulates realistic TVL growth from ~20B to ~100B USD.
 */
export function createDemoDefiLlamaData(
  target: string,
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Starting TVL and growth parameters by target type
  let baseTvl: number;
  let dailyVolatility: number;
  let growthRate: number;

  switch (target) {
    case 'global':
      baseTvl = 20_000_000_000;
      dailyVolatility = 0.02;
      growthRate = 0.004;
      break;
    case 'Ethereum':
      baseTvl = 12_000_000_000;
      dailyVolatility = 0.025;
      growthRate = 0.003;
      break;
    case 'BSC':
      baseTvl = 3_000_000_000;
      dailyVolatility = 0.04;
      growthRate = 0.002;
      break;
    case 'Solana':
      baseTvl = 1_500_000_000;
      dailyVolatility = 0.05;
      growthRate = 0.006;
      break;
    case 'Arbitrum':
      baseTvl = 1_000_000_000;
      dailyVolatility = 0.04;
      growthRate = 0.005;
      break;
    case 'aave':
      baseTvl = 8_000_000_000;
      dailyVolatility = 0.03;
      growthRate = 0.003;
      break;
    case 'lido':
      baseTvl = 10_000_000_000;
      dailyVolatility = 0.025;
      growthRate = 0.004;
      break;
    case 'uniswap':
      baseTvl = 4_000_000_000;
      dailyVolatility = 0.035;
      growthRate = 0.002;
      break;
    default:
      baseTvl = 2_000_000_000;
      dailyVolatility = 0.04;
      growthRate = 0.003;
  }

  let currentTvl = baseTvl;

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);

    // Random walk with upward drift and mean reversion
    const randomReturn = (Math.random() - 0.5) * 2 * dailyVolatility;
    const targetTvl = baseTvl * Math.exp(growthRate * (days - i));
    const meanReversion = (targetTvl - currentTvl) / currentTvl * 0.02;
    currentTvl = currentTvl * (1 + randomReturn + growthRate + meanReversion);

    // Ensure TVL stays positive
    currentTvl = Math.max(currentTvl, baseTvl * 0.1);

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(currentTvl),
    });
  }

  return points;
}
