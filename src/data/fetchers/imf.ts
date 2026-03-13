/**
 * IMF DataMapper API Fetcher
 *
 * Fetches macroeconomic indicator data from the IMF DataMapper public API.
 * Completely free, no API key required.
 *
 * @see https://www.imf.org/external/datamapper/api/help
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** IMF DataMapper API response structure. */
interface IMFDataMapperResponse {
  values: Record<string, Record<string, Record<string, number | null>>>;
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  indicator: string;
  countryCode: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// IMF Fetcher
// =============================================================================

/**
 * IMF DataMapper API client for macroeconomic data.
 * Returns annual time series for GDP growth, inflation, unemployment, etc.
 */
export class IMFFetcher {
  private readonly baseUrl = 'https://www.imf.org/external/datamapper/api/v1';

  /**
   * Fetch an IMF DataMapper series for a specific indicator and country.
   * @param indicator - IMF indicator code (e.g., 'NGDP_RPCH', 'PCPIPCH')
   * @param countryCode - ISO country code (e.g., 'USA', 'CHN', 'DEU')
   * @returns Result with raw API data or API error
   */
  async getIndicator(
    indicator: string,
    countryCode: string
  ): Promise<Result<IMFDataMapperResponse, ApiError>> {
    // Resolve shorthand aliases
    const resolvedIndicator = IMF_INDICATORS[indicator as keyof typeof IMF_INDICATORS] ?? indicator;
    const url = `${this.baseUrl}/${encodeURIComponent(resolvedIndicator)}/${encodeURIComponent(countryCode)}`;

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)',
          'Accept': 'application/json',
        },
      });

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `IMF DataMapper API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as IMFDataMapperResponse;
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
   * Fetch and hash a complete annual series for attestation.
   * Annual data — each point is Jan 1 of the respective year.
   * @param indicator - IMF indicator code or shorthand (e.g., 'gdp_growth', 'NGDP_RPCH')
   * @param countryCode - ISO country code (e.g., 'USA', 'CHN')
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    indicator: string,
    countryCode: string
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const resolvedIndicator = IMF_INDICATORS[indicator as keyof typeof IMF_INDICATORS] ?? indicator;
    const sourceUrl = `${this.baseUrl}/${encodeURIComponent(resolvedIndicator)}/${encodeURIComponent(countryCode)}`;

    const rawResult = await this.getIndicator(indicator, countryCode);

    if (!rawResult.ok) {
      return rawResult;
    }

    const now = Date.now();
    const points: TimeSeriesPoint[] = [];

    // Navigate: values[indicator][countryCode][year] = value
    const indicatorData = rawResult.value.values[resolvedIndicator];
    if (!indicatorData) {
      return err(apiError(
        ApiErrorCode.UNKNOWN,
        `IMF DataMapper returned no data for indicator ${resolvedIndicator}`,
        { retryable: false }
      ));
    }

    const countryData = indicatorData[countryCode];
    if (!countryData) {
      return err(apiError(
        ApiErrorCode.NOT_FOUND,
        `IMF DataMapper returned no data for country ${countryCode}`,
        { retryable: false }
      ));
    }

    for (const [year, value] of Object.entries(countryData)) {
      if (value === null || value === undefined) continue;
      const yearNum = parseInt(year, 10);
      if (isNaN(yearNum)) continue;

      // Annual data: use January 1 of the year as the timestamp
      const eventDate = new Date(Date.UTC(yearNum, 0, 1));
      points.push({
        eventTime: timestamp(eventDate.getTime()),
        ingestTime: timestamp(now),
        value,
      });
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      indicator: resolvedIndicator,
      countryCode,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      indicator: resolvedIndicator,
      countryCode,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Indicators
// =============================================================================

/** Well-known IMF DataMapper indicator codes. */
export const IMF_INDICATORS = {
  gdp_growth: 'NGDP_RPCH',   // Real GDP growth rate (%)
  inflation: 'PCPIPCH',       // CPI inflation rate (%)
  unemployment: 'LUR',         // Unemployment rate (%)
  gdp_per_capita: 'NGDPDPC',  // GDP per capita (USD)
  current_account: 'BCA_NGDPD', // Current account balance (% of GDP)
} as const;

/** Common country codes for IMF data. */
export const IMF_COUNTRIES = {
  usa: 'USA',
  china: 'CHN',
  germany: 'DEU',
  japan: 'JPN',
  uk: 'GBR',
  france: 'FRA',
  india: 'IND',
  brazil: 'BRA',
  world: 'WORLD',
  emerging: 'OEMDC',
  advanced: 'ADVEC',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo IMF macroeconomic data for development.
 * Simulates realistic annual GDP growth, inflation, or unemployment data.
 */
export function createDemoIMFData(
  indicator: string,
  countryCode: string,
  years: number = 25
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];
  const resolvedIndicator = IMF_INDICATORS[indicator as keyof typeof IMF_INDICATORS] ?? indicator;

  const currentYear = new Date().getUTCFullYear();
  const startYear = currentYear - years;

  // Define realistic ranges per indicator and country
  let baseValue: number;
  let volatility: number;
  let trend: number;

  if (resolvedIndicator === 'NGDP_RPCH') {
    // Real GDP growth
    switch (countryCode) {
      case 'USA': baseValue = 2.5; volatility = 1.5; trend = 0; break;
      case 'CHN': baseValue = 7.0; volatility = 1.5; trend = -0.1; break; // Slowing growth
      case 'DEU': baseValue = 1.5; volatility = 1.5; trend = 0; break;
      default: baseValue = 3.0; volatility = 2.0; trend = 0;
    }
  } else if (resolvedIndicator === 'PCPIPCH') {
    // Inflation
    switch (countryCode) {
      case 'USA': baseValue = 2.0; volatility = 1.5; trend = 0; break;
      case 'CHN': baseValue = 2.5; volatility = 1.0; trend = 0; break;
      default: baseValue = 3.0; volatility = 2.0; trend = 0;
    }
  } else if (resolvedIndicator === 'LUR') {
    // Unemployment
    switch (countryCode) {
      case 'USA': baseValue = 5.0; volatility = 1.5; trend = -0.02; break;
      case 'DEU': baseValue = 5.5; volatility = 1.0; trend = -0.03; break;
      default: baseValue = 6.0; volatility = 2.0; trend = 0;
    }
  } else {
    baseValue = 3.0;
    volatility = 1.0;
    trend = 0;
  }

  let currentValue = baseValue;

  for (let y = 0; y < years; y++) {
    const year = startYear + y;
    const eventDate = new Date(Date.UTC(year, 0, 1));
    const eventTime = timestamp(eventDate.getTime());

    // Simulate recession events
    const recessionYears = [2009, 2020];  // GFC and COVID
    const isRecessionYear = recessionYears.includes(year);

    const shock = isRecessionYear ? -5 : 0;
    const noise = (Math.random() - 0.5) * volatility * 2;
    currentValue = baseValue + trend * y + noise + shock;

    // Clamp unemployment to positive values
    if (resolvedIndicator === 'LUR') {
      currentValue = Math.max(2, currentValue);
    }

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(currentValue * 10) / 10,
    });
  }

  return points;
}
