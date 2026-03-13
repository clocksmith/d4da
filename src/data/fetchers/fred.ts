/**
 * FRED API Fetcher
 *
 * Fetches economic data from the Federal Reserve Economic Data (FRED) API.
 * Supports daily, weekly, and monthly time series.
 *
 * Note: Requires FRED API key for production use. Free tier allows 120 requests/min.
 * @see https://fred.stlouisfed.org/docs/api/fred/
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** FRED API observation (single data point). */
export interface FREDObservation {
  date: string;        // YYYY-MM-DD
  value: string;       // Numeric value as string (FRED convention)
  realtime_start: string;
  realtime_end: string;
}

/** FRED series metadata. */
export interface FREDSeries {
  id: string;
  title: string;
  observation_start: string;
  observation_end: string;
  frequency: string;
  units: string;
  seasonal_adjustment: string;
  last_updated: string;
}

/** FRED API response for observations. */
interface FREDObservationsResponse {
  realtime_start: string;
  realtime_end: string;
  observation_start: string;
  observation_end: string;
  units: string;
  output_type: number;
  file_type: string;
  order_by: string;
  sort_order: string;
  count: number;
  offset: number;
  limit: number;
  observations: FREDObservation[];
}

/** FRED API response for series info. */
interface FREDSeriesResponse {
  realtime_start: string;
  realtime_end: string;
  seriess: FREDSeries[];
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  seriesId: string;
  series: FREDSeries | null;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// FRED Fetcher
// =============================================================================

// FRED's demo API key (rate limited but works for testing)
// For production use, get a free key at https://fred.stlouisfed.org/docs/api/api_key.html
const FRED_DEMO_API_KEY = 'DEMO_KEY';

/**
 * FRED API client for fetching economic data.
 */
export class FREDFetcher {
  private readonly apiKey: string;
  private readonly baseUrl = 'https://api.stlouisfed.org/fred';

  /**
   * Create a FRED fetcher.
   * @param apiKey - FRED API key (defaults to DEMO_KEY which is rate-limited)
   */
  constructor(apiKey: string = FRED_DEMO_API_KEY) {
    this.apiKey = apiKey;
  }

  /**
   * Fetch series metadata.
   * @returns Result with series info or API error
   */
  async getSeriesInfo(seriesId: string): Promise<Result<FREDSeries | null, ApiError>> {
    const url = `${this.baseUrl}/series?series_id=${seriesId}&api_key=${this.apiKey}&file_type=json`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `FRED API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as FREDSeriesResponse;
      return ok(data.seriess[0] ?? null);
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
   * Fetch observations for a series.
   * @param seriesId - FRED series ID (e.g., 'DFF', 'CPIAUCSL')
   * @param startDate - Start date (YYYY-MM-DD)
   * @param endDate - End date (YYYY-MM-DD), defaults to today
   * @returns Result with observations or API error
   */
  async getObservations(
    seriesId: string,
    startDate?: string,
    endDate?: string
  ): Promise<Result<FREDObservation[], ApiError>> {
    let url = `${this.baseUrl}/series/observations?series_id=${seriesId}&api_key=${this.apiKey}&file_type=json`;

    if (startDate) url += `&observation_start=${startDate}`;
    if (endDate) url += `&observation_end=${endDate}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `FRED API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as FREDObservationsResponse;
      return ok(data.observations);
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
   * Fetch and parse a complete series.
   * Returns data points and hash for attestation.
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    seriesId: string,
    startDate?: string,
    endDate?: string
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `https://fred.stlouisfed.org/series/${seriesId}`;

    // Fetch in parallel
    const [seriesResult, observationsResult] = await Promise.all([
      this.getSeriesInfo(seriesId),
      this.getObservations(seriesId, startDate, endDate),
    ]);

    // Check for errors
    if (!seriesResult.ok) {
      return seriesResult;
    }
    if (!observationsResult.ok) {
      return observationsResult;
    }

    const series = seriesResult.value;
    const observations = observationsResult.value;

    // Parse observations to time-series points
    const points: TimeSeriesPoint[] = [];
    for (const obs of observations) {
      // Skip missing values (FRED uses '.' for missing)
      if (obs.value === '.') continue;

      const value = parseFloat(obs.value);
      if (isNaN(value)) continue;

      const eventTime = timestamp(new Date(obs.date).getTime());
      points.push({
        eventTime,
        ingestTime: fetchedAt,
        value,
      });
    }

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      seriesId,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      seriesId,
      series,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Convenience Functions
// =============================================================================

/** Well-known FRED series IDs. */
export const FRED_SERIES = {
  FED_FUNDS_RATE: 'DFF',      // Federal Funds Effective Rate (daily)
  CPI: 'CPIAUCSL',            // Consumer Price Index (monthly)
  UNEMPLOYMENT: 'UNRATE',      // Unemployment Rate (monthly)
  GDP: 'GDP',                  // Gross Domestic Product (quarterly)
  M2: 'M2SL',                  // M2 Money Supply (monthly)
  TREASURY_10Y: 'DGS10',      // 10-Year Treasury Rate (daily)
  TREASURY_2Y: 'DGS2',        // 2-Year Treasury Rate (daily)
  INITIAL_CLAIMS: 'ICSA',     // Initial Unemployment Claims (weekly)
  INDUSTRIAL_PROD: 'INDPRO',  // Industrial Production Index (monthly)
  RETAIL_SALES: 'RSXFS',      // Retail Sales (monthly)
  GOLD_PRICE: 'GOLDAMGBD228NLBM',  // Gold Fixing Price London (monthly)
  SP500: 'SP500',                    // S&P 500 Index (daily)
  WTI_OIL: 'DCOILWTICO',           // WTI Crude Oil Price (daily)
  DOLLAR_INDEX: 'DTWEXBGS',        // Broad US Dollar Index (daily)
} as const;

/**
 * Create a demo FRED fetcher with placeholder data.
 * Use this for development without an API key.
 */
export function createDemoFREDData(seriesId: string, days: number = 365): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Generate synthetic data based on series type
  let baseValue: number;
  let volatility: number;
  let trend: number;

  switch (seriesId) {
    case 'DFF':
      baseValue = 5.0; volatility = 0.25; trend = 0.001;
      break;
    case 'CPIAUCSL':
      baseValue = 300; volatility = 0.5; trend = 0.05;
      break;
    case 'UNRATE':
      baseValue = 4.0; volatility = 0.1; trend = -0.001;
      break;
    default:
      baseValue = 100; volatility = 2; trend = 0.01;
  }

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);
    const daysSinceStart = days - i;
    const value = baseValue +
      trend * daysSinceStart +
      Math.sin(daysSinceStart * 0.05) * volatility +
      (Math.random() - 0.5) * volatility;

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(value * 100) / 100,
    });
  }

  return points;
}
