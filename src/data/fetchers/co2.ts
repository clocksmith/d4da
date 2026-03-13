/**
 * NOAA Mauna Loa CO2 Fetcher
 *
 * Fetches atmospheric CO2 concentration data from the NOAA Global Monitoring
 * Laboratory Mauna Loa Observatory. Completely free, no API key required.
 *
 * @see https://gml.noaa.gov/ccgg/trends/
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;  // CO2 in parts per million (ppm)
}

/** Fetch result with attestation data. */
export interface FetchResult {
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// CO2 Fetcher
// =============================================================================

/**
 * NOAA GML CO2 fetcher for Mauna Loa Observatory data.
 * Parses the publicly available daily CO2 CSV file.
 */
export class CO2Fetcher {
  private readonly csvUrl = 'https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_daily_mlo.csv';

  /**
   * Fetch and parse the Mauna Loa daily CO2 CSV.
   * @param days - Maximum number of recent days to return (default: 365, 0 = all)
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    days: number = 365
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = this.csvUrl;

    try {
      const response = await fetch(sourceUrl, {
        headers: {
          'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)',
        },
      });

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `NOAA GML API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const text = await response.text();
      const now = Date.now();
      const points: TimeSeriesPoint[] = [];

      // Parse CSV — skip comment lines starting with '#'
      // Columns: year, month, day, decimal_date, co2_ppm
      const lines = text.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;

        const parts = trimmed.split(/\s+/);
        if (parts.length < 5) continue;

        const year = parseInt(parts[0] ?? '', 10);
        const month = parseInt(parts[1] ?? '', 10);
        const day = parseInt(parts[2] ?? '', 10);
        const co2 = parseFloat(parts[4] ?? '');

        // Skip missing data (-999.99 or NaN)
        if (isNaN(year) || isNaN(month) || isNaN(day) || isNaN(co2) || co2 < 0) continue;

        const eventDate = new Date(Date.UTC(year, month - 1, day));
        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime: timestamp(now),
          value: co2,
        });
      }

      // Sort by time ascending
      points.sort((a, b) => a.eventTime - b.eventTime);

      // Optionally limit to recent N days
      const filtered = days > 0
        ? points.filter(p => p.eventTime >= now - days * 24 * 60 * 60 * 1000)
        : points;

      // Compute hash of the data for attestation
      const dataForHash = JSON.stringify({
        source: 'mauna_loa_co2',
        points: filtered.map(p => ({ t: p.eventTime, v: p.value })),
      });
      const dataHash = await sha256(dataForHash);

      return ok({
        points: filtered,
        dataHash,
        fetchedAt,
        sourceUrl,
      });
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(
        isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN,
        error instanceof Error ? error.message : 'Unknown error',
        { retryable: isNetworkError }
      ));
    }
  }
}

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo CO2 data for development.
 * Simulates realistic Mauna Loa atmospheric CO2 readings with:
 * - Long-term upward trend (~2.5 ppm/year)
 * - Seasonal oscillation (~6 ppm amplitude, peak in May, trough in September)
 * - Small daily noise (~0.1 ppm)
 */
export function createDemoCO2Data(
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Current CO2 ~425 ppm (2026), with trend of ~2.5 ppm/year
  const currentCO2 = 425.0;
  const trendPerDay = 2.5 / 365;

  for (let i = days; i >= 0; i--) {
    const eventDate = new Date(now - i * 24 * 60 * 60 * 1000);
    const eventTime = timestamp(eventDate.getTime());

    // Long-term trend (subtract because going back in time)
    const trendOffset = -i * trendPerDay;

    // Seasonal cycle: CO2 peaks in May (~day 130) and troughs in September (~day 260)
    // Using day of year for seasonal calculation
    const dayOfYear = Math.floor((eventDate.getTime() - new Date(eventDate.getUTCFullYear(), 0, 0).getTime()) / 86400000);
    const seasonalPhase = (dayOfYear - 130) / 365 * 2 * Math.PI;
    const seasonalOffset = -3 * Math.sin(seasonalPhase);  // amplitude ~6 ppm peak-to-trough

    // Small random daily noise
    const noise = (Math.random() - 0.5) * 0.2;

    const co2 = currentCO2 + trendOffset + seasonalOffset + noise;

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(co2 * 100) / 100,  // Round to 2 decimal places
    });
  }

  return points;
}
