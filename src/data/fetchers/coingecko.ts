/**
 * CoinGecko API Fetcher
 *
 * Fetches cryptocurrency price data from CoinGecko public API.
 * No API key required for basic tier (30 calls/min).
 *
 * @see https://www.coingecko.com/en/api/documentation
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** CoinGecko market chart data point [timestamp_ms, value]. */
type CoinGeckoDataPoint = [number, number];

/** CoinGecko market chart response. */
interface CoinGeckoMarketChart {
  prices: CoinGeckoDataPoint[];
  market_caps: CoinGeckoDataPoint[];
  total_volumes: CoinGeckoDataPoint[];
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
  marketCap?: number;
  volume?: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  coinId: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// CoinGecko Fetcher
// =============================================================================

/**
 * CoinGecko API client for fetching crypto price data.
 * Uses public endpoints (no API key required for basic tier).
 */
export class CoinGeckoFetcher {
  private readonly baseUrl = 'https://api.coingecko.com/api/v3';

  /**
   * Fetch market chart data for a coin.
   * @param coinId - Coin ID (e.g., 'bitcoin', 'ethereum')
   * @param days - Number of days to fetch (1, 7, 14, 30, 90, 180, 365, 'max')
   * @param currency - Target currency (default: 'usd')
   * @returns Result with price data or API error
   */
  async getMarketChart(
    coinId: string,
    days: number | 'max' = 365,
    currency: string = 'usd'
  ): Promise<Result<CoinGeckoMarketChart, ApiError>> {
    const url = `${this.baseUrl}/coins/${coinId}/market_chart?vs_currency=${currency}&days=${days}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `CoinGecko API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as CoinGeckoMarketChart;
      return ok(data);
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
   * Fetch daily prices for a coin.
   * @param coinId - Coin ID (e.g., 'bitcoin', 'ethereum')
   * @param days - Number of days to fetch (default: 365)
   * @returns Result with time series points or API error
   */
  async getDailyPrices(coinId: string, days: number = 365): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = Date.now();

    const chartResult = await this.getMarketChart(coinId, days);

    if (!chartResult.ok) {
      return chartResult;
    }

    const chart = chartResult.value;
    const points: TimeSeriesPoint[] = [];

    for (let i = 0; i < chart.prices.length; i++) {
      const [ts, price] = chart.prices[i];
      const marketCap = chart.market_caps[i]?.[1];
      const volume = chart.total_volumes[i]?.[1];

      points.push({
        eventTime: timestamp(ts),
        ingestTime: timestamp(now),
        value: price,
        marketCap,
        volume,
      });
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   * @returns Result with fetch result or API error
   */
  async fetchSeries(coinId: string, days: number = 365): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `https://api.coingecko.com/api/v3/coins/${coinId}/market_chart?vs_currency=usd&days=${days}`;

    const pointsResult = await this.getDailyPrices(coinId, days);

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      coinId,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      coinId,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Coins
// =============================================================================

/** Common CoinGecko coin IDs (data feeds - any chain). */
export const COINGECKO_COINS = {
  BITCOIN: 'bitcoin',
  ETHEREUM: 'ethereum',
  SOLANA: 'solana',
  CARDANO: 'cardano',
  DOGECOIN: 'dogecoin',
  CHAINLINK: 'chainlink',
  POLKADOT: 'polkadot',
  AVALANCHE: 'avalanche-2',
  POLYGON: 'matic-network',
  UNISWAP: 'uniswap',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo crypto price data for development.
 * Simulates realistic price movements with volatility.
 */
export function createDemoCoinGeckoData(
  coinId: string,
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Starting prices and volatility by coin
  let basePrice: number;
  let baseMarketCap: number;
  let dailyVolatility: number;

  switch (coinId) {
    case 'bitcoin':
      basePrice = 45000;
      baseMarketCap = 900_000_000_000;
      dailyVolatility = 0.03;
      break;
    case 'ethereum':
      basePrice = 2500;
      baseMarketCap = 300_000_000_000;
      dailyVolatility = 0.04;
      break;
    case 'solana':
      basePrice = 100;
      baseMarketCap = 40_000_000_000;
      dailyVolatility = 0.06;
      break;
    case 'cardano':
      basePrice = 0.5;
      baseMarketCap = 15_000_000_000;
      dailyVolatility = 0.05;
      break;
    case 'dogecoin':
      basePrice = 0.08;
      baseMarketCap = 10_000_000_000;
      dailyVolatility = 0.08;
      break;
    default:
      basePrice = 10;
      baseMarketCap = 1_000_000_000;
      dailyVolatility = 0.05;
  }

  let currentPrice = basePrice;
  let currentMarketCap = baseMarketCap;

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);

    // Random walk with mean reversion
    const randomReturn = (Math.random() - 0.5) * 2 * dailyVolatility;
    const meanReversion = (basePrice - currentPrice) / basePrice * 0.01;
    currentPrice = currentPrice * (1 + randomReturn + meanReversion);
    currentMarketCap = currentMarketCap * (1 + randomReturn + meanReversion);

    // Volume varies randomly
    const volume = baseMarketCap * 0.02 * (0.5 + Math.random());

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(currentPrice * 100) / 100,
      marketCap: Math.round(currentMarketCap),
      volume: Math.round(volume),
    });
  }

  return points;
}
