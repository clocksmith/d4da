/**
 * NOAA SWPC Solar Activity Fetcher
 *
 * Fetches solar cycle data including sunspot numbers from the
 * NOAA Space Weather Prediction Center. No API key required.
 *
 * @see https://www.swpc.noaa.gov/products/solar-cycle-progression
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** NOAA SWPC solar cycle data point. */
interface SWPCSolarDataPoint {
  'time-tag': string;   // YYYY-MM
  ssn: number;          // International Sunspot Number
  smoothed_ssn: number; // Smoothed Sunspot Number
  'f10.7': number;      // Solar flux at 10.7 cm (sfu)
  'smoothed_f10.7': number;
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;  // Sunspot number
}

/** Fetch result with attestation data. */
export interface FetchResult {
  metric: 'ssn' | 'smoothed_ssn' | 'f10.7' | 'smoothed_f10.7';
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Solar Fetcher
// =============================================================================

/**
 * NOAA SWPC Solar Activity API client.
 * Fetches the observed solar cycle indices time series.
 */
export class SolarFetcher {
  private readonly sourceUrl = 'https://services.swpc.noaa.gov/json/solar-cycle/observed-solar-cycle-indices.json';

  /**
   * Fetch solar cycle observations from NOAA SWPC.
   * @returns Result with raw solar data array or API error
   */
  async getRawData(): Promise<Result<SWPCSolarDataPoint[], ApiError>> {
    try {
      const response = await fetch(this.sourceUrl, {
        headers: {
          'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)',
        },
      });

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `NOAA SWPC API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as SWPCSolarDataPoint[];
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
   * Fetch and hash the complete solar activity series.
   * @param metric - Which solar metric to return (default: 'ssn' sunspot number)
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    metric: 'ssn' | 'smoothed_ssn' | 'f10.7' | 'smoothed_f10.7' = 'ssn'
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());

    const rawResult = await this.getRawData();
    if (!rawResult.ok) {
      return rawResult;
    }

    const now = Date.now();
    const points: TimeSeriesPoint[] = [];

    for (const dp of rawResult.value) {
      const timeTag = dp['time-tag'];
      if (!timeTag || !/^\d{4}-\d{2}$/.test(timeTag)) continue;

      const eventDate = new Date(`${timeTag}-01`);
      if (isNaN(eventDate.getTime())) continue;

      // Skip future months with no data (ssn = -1 or very negative)
      let value: number;
      if (metric === 'ssn') {
        value = dp.ssn;
      } else if (metric === 'smoothed_ssn') {
        value = dp.smoothed_ssn;
      } else if (metric === 'f10.7') {
        value = dp['f10.7'];
      } else {
        value = dp['smoothed_f10.7'];
      }

      if (value < 0) continue;  // Skip missing/predicted data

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
      metric,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      metric,
      points,
      dataHash,
      fetchedAt,
      sourceUrl: this.sourceUrl,
    });
  }
}

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo solar activity data for development.
 * Simulates Solar Cycle 25 (started Dec 2019) with an 11-year period.
 * Current cycle is expected to peak around 2024-2025 with ~180 SSN.
 */
export function createDemoSolarData(
  months: number = 60
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Solar Cycle 25 started December 2019
  const cycleStart = new Date('2019-12-01').getTime();
  const cyclePeriodMs = 11 * 365.25 * 24 * 60 * 60 * 1000;  // 11 years

  // Cycle 25 peak SSN ~180 (around mid-2024)
  const peakSSN = 180;
  const minSSN = 0;

  const today = new Date();
  const startMonth = new Date(today.getUTCFullYear(), today.getUTCMonth() - months, 1);

  for (let m = 0; m < months; m++) {
    const monthDate = new Date(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + m, 1);
    const eventTime = timestamp(monthDate.getTime());

    // Solar cycle modeled as half-sine (rises fast, falls slow)
    const cyclePhase = ((monthDate.getTime() - cycleStart) / cyclePeriodMs) % 1;
    const normalizedPhase = cyclePhase < 0 ? cyclePhase + 1 : cyclePhase;

    // Solar cycle shape: faster rise (0-0.4) then slower decline (0.4-1.0)
    let ssnBase: number;
    if (normalizedPhase < 0.4) {
      ssnBase = (minSSN + (peakSSN - minSSN)) * Math.sin((normalizedPhase / 0.4) * Math.PI / 2);
    } else {
      ssnBase = peakSSN * Math.sin(((1 - normalizedPhase) / 0.6) * Math.PI / 2);
    }

    // Add realistic noise (SSN has high month-to-month variability)
    const noise = (Math.random() - 0.5) * 40;
    const ssn = Math.max(0, Math.round(ssnBase + noise));

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: ssn,
    });
  }

  return points;
}
