/**
 * NOAA GML Global Methane (CH4) Fetcher
 *
 * Fetches global atmospheric methane concentration data from the NOAA Global
 * Monitoring Laboratory. Completely free, no API key required.
 * Monthly data going back to 1983.
 *
 * @see https://gml.noaa.gov/ccgg/trends/ch4/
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
  value: number;  // CH4 in parts per billion (ppb)
}

/** Fetch result with attestation data. */
export interface FetchResult {
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Methane Fetcher
// =============================================================================

/**
 * NOAA GML CH4 fetcher for global monthly methane data.
 * Parses the publicly available text file from NOAA GML.
 *
 * File format (whitespace-separated, # comments):
 * year month decimal-year CH4 trend uncertainty days
 * Column index (0-based): 0=year, 1=month, 2=decimal, 3=CH4, 4=trend, ...
 * Skip lines where CH4 < 0 (missing data flag: -999.99)
 */
export class MethaneFetcher {
  private readonly dataUrl = 'https://gml.noaa.gov/webdata/ccgg/trends/ch4/ch4_mm_gl.txt';

  /**
   * Fetch and parse the NOAA GML global monthly CH4 data.
   * @param months - Maximum number of recent months to return (default: 0 = all)
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    months: number = 0
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = this.dataUrl;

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

      // Parse text file — skip comment lines starting with '#'
      // Columns (whitespace-separated): year month decimal-year CH4 trend unc days
      // 0-indexed: parts[0]=year, parts[1]=month, parts[2]=decimal, parts[3]=CH4
      const lines = text.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;

        const parts = trimmed.split(/\s+/);
        if (parts.length < 4) continue;

        const year = parseInt(parts[0] ?? '', 10);
        const month = parseInt(parts[1] ?? '', 10);
        const ch4 = parseFloat(parts[3] ?? '');

        // Skip missing data (-999.99 or NaN) and invalid values
        if (isNaN(year) || isNaN(month) || isNaN(ch4) || ch4 < 0) continue;

        // Use 1st of the year+month as event date
        const eventDate = new Date(Date.UTC(year, month - 1, 1));
        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime: timestamp(now),
          value: ch4,
        });
      }

      // Sort by time ascending
      points.sort((a, b) => a.eventTime - b.eventTime);

      // Optionally limit to recent N months
      const filtered = months > 0
        ? points.filter(p => p.eventTime >= now - months * 30 * 24 * 60 * 60 * 1000)
        : points;

      // Compute hash of the data for attestation
      const dataForHash = JSON.stringify({
        source: 'noaa_ch4_global',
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
 * Generate demo CH4 data for development.
 * Simulates realistic global atmospheric methane readings with:
 * - Long-term upward trend (~10 ppb/year)
 * - Seasonal cycle (~20 ppb amplitude)
 * - Current CH4 ~1920 ppb (2026)
 */
export function createDemoCH4Data(
  months: number = 60
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Current CH4 ~1920 ppb (2026), trend ~10 ppb/year
  const currentCH4 = 1920.0;
  const trendPerMonth = 10.0 / 12.0;

  for (let i = months; i >= 0; i--) {
    const eventDate = new Date(now - i * 30 * 24 * 60 * 60 * 1000);
    // Normalize to 1st of month
    eventDate.setUTCDate(1);
    eventDate.setUTCHours(0, 0, 0, 0);
    const eventTime = timestamp(eventDate.getTime());

    // Long-term trend (subtract because going back in time)
    const trendOffset = -i * trendPerMonth;

    // Seasonal cycle: CH4 has ~20 ppb amplitude
    const monthOfYear = eventDate.getUTCMonth(); // 0-11
    const seasonalPhase = (monthOfYear / 12) * 2 * Math.PI;
    const seasonalOffset = 10 * Math.sin(seasonalPhase);

    // Small random noise
    const noise = (Math.random() - 0.5) * 2.0;

    const ch4 = currentCH4 + trendOffset + seasonalOffset + noise;

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(ch4 * 10) / 10,  // Round to 1 decimal place
    });
  }

  return points;
}
