/**
 * Coinbase API Fetcher
 *
 * Fetches cryptocurrency price data from Coinbase Pro public API.
 * No API key required for public endpoints.
 *
 * @see https://docs.cloud.coinbase.com/exchange/reference/exchangerestapi_getproductcandles
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Coinbase candle data (OHLCV). */
export interface CoinbaseCandle {
  time: number;       // Unix timestamp (seconds)
  low: number;        // Lowest price
  high: number;       // Highest price
  open: number;       // Opening price
  close: number;      // Closing price
  volume: number;     // Volume in base currency
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
}

/** Granularity options (in seconds). */
export type Granularity = 60 | 300 | 900 | 3600 | 21600 | 86400;

/** Fetch result with attestation data. */
export interface FetchResult {
  productId: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Coinbase Fetcher
// =============================================================================

/**
 * Coinbase Pro API client for fetching crypto price data.
 * Uses public endpoints (no API key required).
 */
export class CoinbaseFetcher {
  private readonly baseUrl = 'https://api.exchange.coinbase.com';

  /**
   * Fetch candle data for a product.
   * @param productId - Trading pair (e.g., 'BTC-USD', 'ETH-USD')
   * @param granularity - Candle period in seconds (60, 300, 900, 3600, 21600, 86400)
   * @param start - Start time (ISO string or Date)
   * @param end - End time (ISO string or Date)
   * @returns Result with candle data or API error
   */
  async getCandles(
    productId: string,
    granularity: Granularity = 86400,
    start?: string | Date,
    end?: string | Date
  ): Promise<Result<CoinbaseCandle[], ApiError>> {
    let url = `${this.baseUrl}/products/${productId}/candles?granularity=${granularity}`;

    if (start) {
      const startTime = typeof start === 'string' ? start : start.toISOString();
      url += `&start=${startTime}`;
    }
    if (end) {
      const endTime = typeof end === 'string' ? end : end.toISOString();
      url += `&end=${endTime}`;
    }

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `Coinbase API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      // Coinbase returns array of arrays: [time, low, high, open, close, volume]
      const data = await response.json() as number[][];

      return ok(data.map(([time, low, high, open, close, volume]) => ({
        time,
        low,
        high,
        open,
        close,
        volume,
      })));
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
   * Fetch daily close prices for a product.
   * @param productId - Trading pair (e.g., 'BTC-USD')
   * @param days - Number of days to fetch (max 300 per request)
   * @returns Result with time series points or API error
   */
  async getDailyPrices(productId: string, days: number = 365): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = Date.now();
    const points: TimeSeriesPoint[] = [];

    // Coinbase API returns max 300 candles per request
    // Fetch in batches if needed
    const batchSize = 300;
    let remaining = days;
    let endTime = new Date();

    while (remaining > 0) {
      const batchDays = Math.min(remaining, batchSize);
      const startTime = new Date(endTime.getTime() - batchDays * 24 * 60 * 60 * 1000);

      const candlesResult = await this.getCandles(
        productId,
        86400,
        startTime.toISOString(),
        endTime.toISOString()
      );

      // Propagate errors
      if (!candlesResult.ok) {
        return candlesResult;
      }

      for (const candle of candlesResult.value) {
        points.push({
          eventTime: timestamp(candle.time * 1000),
          ingestTime: timestamp(now),
          value: candle.close,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          volume: candle.volume,
        });
      }

      remaining -= batchDays;
      endTime = startTime;

      // Rate limit: 10 requests per second
      if (remaining > 0) {
        await new Promise(r => setTimeout(r, 100));
      }
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   * @returns Result with fetch result or API error
   */
  async fetchSeries(productId: string, days: number = 365): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `https://api.exchange.coinbase.com/products/${productId}/candles?granularity=86400`;

    const pointsResult = await this.getDailyPrices(productId, days);

    // Propagate errors
    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      productId,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      productId,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Products
// =============================================================================

/** Common Coinbase trading pairs. */
export const COINBASE_PRODUCTS = {
  BTC_USD: 'BTC-USD',
  ETH_USD: 'ETH-USD',
  SOL_USD: 'SOL-USD',
  DOGE_USD: 'DOGE-USD',
  AVAX_USD: 'AVAX-USD',
  MATIC_USD: 'MATIC-USD',
  LINK_USD: 'LINK-USD',
  UNI_USD: 'UNI-USD',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo crypto price data for development.
 * Simulates realistic price movements with volatility.
 */
export function createDemoCryptoData(
  productId: string,
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Starting prices and volatility by product
  let basePrice: number;
  let dailyVolatility: number;

  switch (productId) {
    case 'BTC-USD':
      basePrice = 30000;
      dailyVolatility = 0.03;
      break;
    case 'ETH-USD':
      basePrice = 2000;
      dailyVolatility = 0.04;
      break;
    case 'SOL-USD':
      basePrice = 50;
      dailyVolatility = 0.06;
      break;
    default:
      basePrice = 100;
      dailyVolatility = 0.05;
  }

  let currentPrice = basePrice;

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);

    // Random walk with mean reversion
    const randomReturn = (Math.random() - 0.5) * 2 * dailyVolatility;
    const meanReversion = (basePrice - currentPrice) / basePrice * 0.01;
    currentPrice = currentPrice * (1 + randomReturn + meanReversion);

    // Generate OHLC
    const dailyRange = currentPrice * dailyVolatility * 0.5;
    const open = currentPrice + (Math.random() - 0.5) * dailyRange;
    const close = currentPrice;
    const high = Math.max(open, close) + Math.random() * dailyRange * 0.5;
    const low = Math.min(open, close) - Math.random() * dailyRange * 0.5;
    const volume = basePrice * 1000 * (0.5 + Math.random());

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(close * 100) / 100,
      open: Math.round(open * 100) / 100,
      high: Math.round(high * 100) / 100,
      low: Math.round(low * 100) / 100,
      volume: Math.round(volume),
    });
  }

  return points;
}
