/**
 * ECB Statistical Data Warehouse Fetcher
 *
 * Fetches interest rate and monetary policy data from the European Central Bank
 * Statistical Data Warehouse REST API. No API key required.
 *
 * @see https://data-api.ecb.europa.eu/
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** SDMX-JSON dataset structure (simplified). */
interface SDMXDataset {
  series: Record<string, {
    observations: Record<string, number[]>;
  }>;
}

/** SDMX-JSON structure block. */
interface SDMXStructure {
  dimensions: {
    observation: Array<{
      id: string;
      values: Array<{ id: string; name: string }>;
    }>;
  };
}

/** SDMX-JSON response from ECB API. */
interface ECBSDMXResponse {
  dataSets: SDMXDataset[];
  structure: SDMXStructure;
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  seriesKey: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// ECB Fetcher
// =============================================================================

/**
 * ECB Statistical Data Warehouse API client.
 * Fetches SDMX-JSON formatted financial and monetary data.
 */
export class ECBFetcher {
  private readonly baseUrl = 'https://data-api.ecb.europa.eu/service/data';

  /**
   * Fetch a time series from the ECB SDW REST API.
   * @param flowRef - Data flow reference (e.g., 'FM')
   * @param key - Series key (e.g., 'B.U2.EUR.1M_RATE.MR.A')
   * @returns Result with SDMX-JSON data or API error
   */
  async getSDMXSeries(
    flowRef: string,
    key: string
  ): Promise<Result<ECBSDMXResponse, ApiError>> {
    const url = `${this.baseUrl}/${flowRef}/${key}?format=jsondata&detail=dataonly`;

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
          `ECB API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as ECBSDMXResponse;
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
   * Fetch and parse a complete time series for a well-known ECB series key.
   * The seriesKey can be a shorthand (e.g., 'deposit_rate') or full key
   * (e.g., 'FM/B.U2.EUR.1M_RATE.MR.A').
   * @param seriesKey - Series key or shorthand alias
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    seriesKey: string
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());

    // Resolve shorthand aliases
    let flowRef: string;
    let key: string;
    const resolved = ECB_SERIES[seriesKey as keyof typeof ECB_SERIES];

    if (resolved) {
      const parts = resolved.split('/');
      flowRef = parts[0] ?? 'FM';
      key = parts[1] ?? resolved;
    } else if (seriesKey.includes('/')) {
      const parts = seriesKey.split('/');
      flowRef = parts[0] ?? 'FM';
      key = parts[1] ?? seriesKey;
    } else {
      flowRef = 'FM';
      key = seriesKey;
    }

    const sourceUrl = `${this.baseUrl}/${flowRef}/${key}?format=jsondata`;

    const sdmxResult = await this.getSDMXSeries(flowRef, key);

    if (!sdmxResult.ok) {
      return sdmxResult;
    }

    const now = Date.now();
    const dataset = sdmxResult.value.dataSets[0];
    const structure = sdmxResult.value.structure;

    if (!dataset || !structure) {
      return err(apiError(
        ApiErrorCode.UNKNOWN,
        'ECB API returned empty dataset',
        { retryable: false }
      ));
    }

    // Get the time dimension values for mapping observation index -> date
    const timeDimension = structure.dimensions.observation.find(d => d.id === 'TIME_PERIOD');
    const timePeriods = timeDimension?.values ?? [];

    // Find the first series in the dataset
    const firstSeriesKey = Object.keys(dataset.series)[0];
    if (!firstSeriesKey) {
      return err(apiError(
        ApiErrorCode.UNKNOWN,
        'ECB API returned no series data',
        { retryable: false }
      ));
    }

    const seriesData = dataset.series[firstSeriesKey];
    const observations = seriesData?.observations ?? {};
    const points: TimeSeriesPoint[] = [];

    for (const [obsIndex, obsValues] of Object.entries(observations)) {
      const idx = parseInt(obsIndex, 10);
      const timePeriod = timePeriods[idx];
      const value = obsValues[0];

      if (!timePeriod || value === undefined || value === null) continue;

      // Parse ECB date formats: YYYY-MM (monthly), YYYY (annual), YYYY-MM-DD (daily)
      let eventDate: Date;
      const periodId = timePeriod.id ?? timePeriod.name ?? '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(periodId)) {
        eventDate = new Date(periodId);
      } else if (/^\d{4}-\d{2}$/.test(periodId)) {
        eventDate = new Date(`${periodId}-01`);
      } else if (/^\d{4}$/.test(periodId)) {
        eventDate = new Date(`${periodId}-01-01`);
      } else {
        continue;
      }

      if (isNaN(eventDate.getTime())) continue;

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
      seriesKey,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      seriesKey,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Series
// =============================================================================

/** Well-known ECB series keys (shorthand -> full flow/key). */
export const ECB_SERIES = {
  deposit_rate: 'FM/B.U2.EUR.1M_RATE.MR.A',
  euribor_3m: 'FM/B.U2.EUR.3M_EURIBOR3MD_.R.A',
  euribor_6m: 'FM/B.U2.EUR.6M_EURIBOR6MD_.R.A',
  estr: 'FM/B.U2.EUR.ESTREFF.MR.A',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo ECB interest rate data for development.
 * Simulates realistic ECB deposit facility rate history:
 * -0.5% (2020-2022) -> rising to 4% (2023) -> gradual decrease
 */
export function createDemoECBData(
  seriesKey: string,
  months: number = 60
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Define rate path based on series
  let baseRate: number;
  let peakRate: number;
  let currentRate: number;

  switch (seriesKey) {
    case 'deposit_rate':
    case 'FM/B.U2.EUR.1M_RATE.MR.A':
      baseRate = -0.5;   // Pre-hike era
      peakRate = 4.0;    // Peak 2023
      currentRate = 3.0; // Current (declining)
      break;
    case 'euribor_3m':
    case 'FM/B.U2.EUR.3M_EURIBOR3MD_.R.A':
      baseRate = -0.55;
      peakRate = 4.0;
      currentRate = 3.15;
      break;
    default:
      baseRate = 0.0;
      peakRate = 4.0;
      currentRate = 3.0;
  }

  const today = new Date();
  const startMonth = new Date(today.getUTCFullYear(), today.getUTCMonth() - months, 1);

  for (let m = 0; m < months; m++) {
    const monthDate = new Date(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + m, 1);
    const eventTime = timestamp(monthDate.getTime());
    const fraction = m / months;

    // Rate path: flat low -> steep hike (~month 24 in a 60-month window) -> gradual cut
    let rate: number;
    const hikeStart = 0.4;  // 40% into the window
    const hikePeak = 0.65;  // Peak at 65%

    if (fraction < hikeStart) {
      rate = baseRate + (Math.random() - 0.5) * 0.05;
    } else if (fraction < hikePeak) {
      const hikeFraction = (fraction - hikeStart) / (hikePeak - hikeStart);
      rate = baseRate + (peakRate - baseRate) * hikeFraction + (Math.random() - 0.5) * 0.05;
    } else {
      const cutFraction = (fraction - hikePeak) / (1 - hikePeak);
      rate = peakRate - (peakRate - currentRate) * cutFraction + (Math.random() - 0.5) * 0.05;
    }

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(rate * 100) / 100,
    });
  }

  return points;
}
