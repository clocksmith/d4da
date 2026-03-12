/**
 * Frankfurter API Fetcher
 *
 * Fetches ECB exchange rate data from the Frankfurter API.
 * Completely free, no API key required.
 *
 * @see https://api.frankfurter.app
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Frankfurter time-series response. */
interface FrankfurterTimeSeries {
  amount: number;
  base: string;
  start_date: string;
  end_date: string;
  rates: Record<string, Record<string, number>>;
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  currency: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Frankfurter Fetcher
// =============================================================================

/**
 * Frankfurter API client for fetching ECB exchange rates.
 * Uses public endpoints (no API key required).
 */
export class FrankfurterFetcher {
  private readonly baseUrl = 'https://api.frankfurter.app';

  /**
   * Fetch time-series exchange rate data.
   * @param currency - Target currency (e.g., 'EUR', 'GBP')
   * @param startDate - Start date in YYYY-MM-DD format
   * @param endDate - End date in YYYY-MM-DD format
   * @returns Result with time-series data or API error
   */
  async getTimeSeries(
    currency: string,
    startDate: string,
    endDate: string
  ): Promise<Result<FrankfurterTimeSeries, ApiError>> {
    const url = `${this.baseUrl}/${startDate}..${endDate}?from=USD&to=${currency}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `Frankfurter API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as FrankfurterTimeSeries;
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
   * Fetch daily exchange rates for a currency pair.
   * @param currency - Target currency (e.g., 'EUR', 'GBP')
   * @param days - Number of days to fetch (default: 365)
   * @returns Result with time series points or API error
   */
  async getDailyRates(currency: string, days: number = 365): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = Date.now();
    const endDate = new Date(now);
    const startDate = new Date(now - days * 24 * 60 * 60 * 1000);

    const startStr = startDate.toISOString().slice(0, 10);
    const endStr = endDate.toISOString().slice(0, 10);

    const seriesResult = await this.getTimeSeries(currency, startStr, endStr);

    if (!seriesResult.ok) {
      return seriesResult;
    }

    const series = seriesResult.value;
    const points: TimeSeriesPoint[] = [];

    for (const [dateStr, rates] of Object.entries(series.rates)) {
      const rate = rates[currency];
      if (rate === undefined) continue;

      const eventTime = timestamp(new Date(dateStr).getTime());

      points.push({
        eventTime,
        ingestTime: timestamp(now),
        value: rate,
      });
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   * @param currency - Target currency (e.g., 'EUR', 'GBP')
   * @param days - Number of days to fetch (default: 365)
   * @returns Result with fetch result or API error
   */
  async fetchSeries(currency: string, days: number = 365): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const endDate = new Date(Date.now());
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const startStr = startDate.toISOString().slice(0, 10);
    const endStr = endDate.toISOString().slice(0, 10);
    const sourceUrl = `${this.baseUrl}/${startStr}..${endStr}?from=USD&to=${currency}`;

    const pointsResult = await this.getDailyRates(currency, days);

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      currency,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      currency,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Currencies
// =============================================================================

/** Common Frankfurter currency pairs (base: USD). */
export const FRANKFURTER_CURRENCIES = {
  EUR: 'EUR',
  GBP: 'GBP',
  JPY: 'JPY',
  CHF: 'CHF',
  CAD: 'CAD',
  AUD: 'AUD',
  CNY: 'CNY',
  INR: 'INR',
  BRL: 'BRL',
  MXN: 'MXN',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo FX rate data for development.
 * Simulates realistic exchange rate movements with volatility.
 */
export function createDemoFrankfurterData(
  currency: string,
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Starting rates and volatility by currency
  let baseRate: number;
  let dailyVolatility: number;

  switch (currency) {
    case 'EUR':
      baseRate = 0.92;
      dailyVolatility = 0.003;
      break;
    case 'GBP':
      baseRate = 0.79;
      dailyVolatility = 0.004;
      break;
    case 'JPY':
      baseRate = 149.5;
      dailyVolatility = 0.005;
      break;
    case 'CHF':
      baseRate = 0.88;
      dailyVolatility = 0.003;
      break;
    case 'CAD':
      baseRate = 1.36;
      dailyVolatility = 0.003;
      break;
    case 'AUD':
      baseRate = 1.53;
      dailyVolatility = 0.004;
      break;
    case 'CNY':
      baseRate = 7.24;
      dailyVolatility = 0.002;
      break;
    case 'INR':
      baseRate = 83.1;
      dailyVolatility = 0.002;
      break;
    case 'BRL':
      baseRate = 4.97;
      dailyVolatility = 0.006;
      break;
    case 'MXN':
      baseRate = 17.15;
      dailyVolatility = 0.005;
      break;
    default:
      baseRate = 1.0;
      dailyVolatility = 0.004;
  }

  let currentRate = baseRate;

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);

    // Random walk with mean reversion
    const randomReturn = (Math.random() - 0.5) * 2 * dailyVolatility;
    const meanReversion = (baseRate - currentRate) / baseRate * 0.01;
    currentRate = currentRate * (1 + randomReturn + meanReversion);

    // Round to appropriate decimal places based on currency magnitude
    const decimals = currentRate >= 10 ? 2 : currentRate >= 1 ? 4 : 4;
    const roundedRate = Math.round(currentRate * Math.pow(10, decimals)) / Math.pow(10, decimals);

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: roundedRate,
    });
  }

  return points;
}
