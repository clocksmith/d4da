/**
 * BLS Employment Data Fetcher
 *
 * Fetches employment and labor statistics from the Bureau of Labor Statistics.
 * Public domain data, API key optional but recommended for higher limits.
 *
 * Available datasets:
 * - Initial Unemployment Claims (weekly)
 * - Nonfarm Payrolls
 * - Employment by sector
 * - Average hourly earnings
 * - Labor force participation
 *
 * Use cases:
 * - Economic cycle indicators
 * - Sector rotation signals
 * - Consumer spending proxies
 *
 * @see https://www.bls.gov/developers/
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
  value: number;
  /** Optional metadata. */
  period?: string;
  periodName?: string;
  footnotes?: string;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  seriesId: string;
  seriesTitle?: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

/** BLS API series response. */
interface BLSSeriesData {
  seriesID: string;
  data: {
    year: string;
    period: string;
    periodName: string;
    latest: string;
    value: string;
    footnotes: { code: string; text: string }[];
  }[];
}

/** BLS API response envelope. */
interface BLSResponse {
  status: string;
  responseTime: number;
  message: string[];
  Results: {
    series: BLSSeriesData[];
  };
}

// =============================================================================
// BLS Fetcher
// =============================================================================

/**
 * BLS API client for employment data.
 * Free tier: 25 queries/day, 10 years of data.
 * Registered: 500 queries/day, 20 years of data.
 */
export class BLSFetcher {
  private readonly baseUrl = 'https://api.bls.gov/publicAPI/v2/timeseries/data/';
  private readonly apiKey?: string;

  /**
   * Create a BLS fetcher.
   * @param apiKey - Optional BLS API key for higher limits
   */
  constructor(apiKey?: string) {
    this.apiKey = apiKey;
  }

  /**
   * Fetch a single BLS series.
   * @param seriesId - BLS series ID (e.g., 'LNS14000000' for unemployment rate)
   * @param startYear - Start year
   * @param endYear - End year
   */
  async getSeries(
    seriesId: string,
    startYear?: number,
    endYear?: number
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const currentYear = new Date().getFullYear();
    const start = startYear ?? currentYear - 10;
    const end = endYear ?? currentYear;

    const body: Record<string, unknown> = {
      seriesid: [seriesId],
      startyear: String(start),
      endyear: String(end),
    };

    if (this.apiKey) {
      body.registrationkey = this.apiKey;
    }

    try {
      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `BLS API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as BLSResponse;

      if (data.status !== 'REQUEST_SUCCEEDED') {
        return err(apiError(
          ApiErrorCode.INVALID_RESPONSE,
          `BLS API error: ${data.message.join(', ')}`,
          { retryable: false }
        ));
      }

      const series = data.Results.series[0];
      if (!series) {
        return err(apiError(
          ApiErrorCode.NOT_FOUND,
          `Series ${seriesId} not found`,
          { retryable: false }
        ));
      }

      const ingestTime = timestamp(Date.now());
      const points: TimeSeriesPoint[] = [];

      for (const obs of series.data) {
        const value = parseFloat(obs.value);
        if (isNaN(value)) continue;

        // Parse period (M01-M12 for monthly, Q01-Q04 for quarterly)
        const year = parseInt(obs.year);
        let eventDate: Date;

        if (obs.period.startsWith('M')) {
          const month = parseInt(obs.period.slice(1)) - 1;
          eventDate = new Date(year, month, 1);
        } else if (obs.period.startsWith('Q')) {
          const quarter = parseInt(obs.period.slice(1));
          eventDate = new Date(year, (quarter - 1) * 3, 1);
        } else if (obs.period === 'A01') {
          // Annual
          eventDate = new Date(year, 0, 1);
        } else {
          // Unknown period format, skip
          continue;
        }

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime,
          value,
          period: obs.period,
          periodName: obs.periodName,
          footnotes: obs.footnotes.map(f => f.text).join('; ') || undefined,
        });
      }

      // Sort by time ascending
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
   * Fetch multiple BLS series at once.
   * More efficient than individual calls.
   */
  async getMultipleSeries(
    seriesIds: string[],
    startYear?: number,
    endYear?: number
  ): Promise<Result<Map<string, TimeSeriesPoint[]>, ApiError>> {
    const currentYear = new Date().getFullYear();
    const start = startYear ?? currentYear - 10;
    const end = endYear ?? currentYear;

    // BLS allows up to 50 series per request
    const batchSize = 50;
    const results = new Map<string, TimeSeriesPoint[]>();

    for (let i = 0; i < seriesIds.length; i += batchSize) {
      const batch = seriesIds.slice(i, i + batchSize);

      const body: Record<string, unknown> = {
        seriesid: batch,
        startyear: String(start),
        endyear: String(end),
      };

      if (this.apiKey) {
        body.registrationkey = this.apiKey;
      }

      try {
        const response = await fetch(this.baseUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          const isRateLimit = response.status === 429;
          return err(apiError(
            isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
            `BLS API error: ${response.status} ${response.statusText}`,
            { status: response.status, retryable: isRateLimit || response.status >= 500 }
          ));
        }

        const data = (await response.json()) as BLSResponse;

        if (data.status !== 'REQUEST_SUCCEEDED') {
          return err(apiError(
            ApiErrorCode.INVALID_RESPONSE,
            `BLS API error: ${data.message.join(', ')}`,
            { retryable: false }
          ));
        }

        const ingestTime = timestamp(Date.now());

        for (const series of data.Results.series) {
          const points: TimeSeriesPoint[] = [];

          for (const obs of series.data) {
            const value = parseFloat(obs.value);
            if (isNaN(value)) continue;

            const year = parseInt(obs.year);
            let eventDate: Date;

            if (obs.period.startsWith('M')) {
              const month = parseInt(obs.period.slice(1)) - 1;
              eventDate = new Date(year, month, 1);
            } else if (obs.period.startsWith('Q')) {
              const quarter = parseInt(obs.period.slice(1));
              eventDate = new Date(year, (quarter - 1) * 3, 1);
            } else if (obs.period === 'A01') {
              eventDate = new Date(year, 0, 1);
            } else {
              continue;
            }

            points.push({
              eventTime: timestamp(eventDate.getTime()),
              ingestTime,
              value,
              period: obs.period,
              periodName: obs.periodName,
            });
          }

          points.sort((a, b) => a.eventTime - b.eventTime);
          results.set(series.seriesID, points);
        }

        // Rate limit between batches
        if (i + batchSize < seriesIds.length) {
          await new Promise(r => setTimeout(r, 500));
        }
      } catch (error) {
        const isNetworkError = error instanceof TypeError;
        return err(apiError(
          isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN,
          error instanceof Error ? error.message : 'Unknown error',
          { retryable: isNetworkError }
        ));
      }
    }

    return ok(results);
  }

  /**
   * Fetch and hash a complete series for attestation.
   */
  async fetchSeries(
    seriesId: string,
    startYear?: number,
    endYear?: number
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `https://www.bls.gov/data/#${seriesId}`;

    const pointsResult = await this.getSeries(seriesId, startYear, endYear);

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash for attestation
    const dataForHash = JSON.stringify({
      seriesId,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      seriesId,
      seriesTitle: BLS_SERIES_TITLES[seriesId as keyof typeof BLS_SERIES_TITLES],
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

/** Well-known BLS series IDs. */
export const BLS_SERIES = {
  // Labor Force Statistics
  UNEMPLOYMENT_RATE: 'LNS14000000',           // Unemployment rate (seasonally adjusted)
  LABOR_FORCE_PARTICIPATION: 'LNS11300000',   // Labor force participation rate
  EMPLOYMENT_POPULATION_RATIO: 'LNS12300000', // Employment-population ratio

  // Current Employment Statistics
  TOTAL_NONFARM: 'CES0000000001',              // Total nonfarm employment
  PRIVATE_EMPLOYMENT: 'CES0500000001',         // Total private employment
  MANUFACTURING: 'CES3000000001',              // Manufacturing employment
  CONSTRUCTION: 'CES2000000001',               // Construction employment
  RETAIL_TRADE: 'CES4200000001',               // Retail trade employment
  PROFESSIONAL_SERVICES: 'CES6000000001',      // Professional and business services
  HEALTHCARE: 'CES6562000001',                 // Healthcare employment
  LEISURE_HOSPITALITY: 'CES7000000001',        // Leisure and hospitality
  GOVERNMENT: 'CES9000000001',                 // Government employment

  // Earnings
  AVG_HOURLY_EARNINGS: 'CES0500000003',        // Average hourly earnings, private
  AVG_WEEKLY_HOURS: 'CES0500000002',           // Average weekly hours, private

  // Initial Claims (from FRED, but BLS-related concept)
  // Note: Weekly initial claims are from Department of Labor, available via FRED
} as const;

/** Human-readable titles for BLS series. */
export const BLS_SERIES_TITLES: Record<string, string> = {
  LNS14000000: 'Unemployment Rate',
  LNS11300000: 'Labor Force Participation Rate',
  LNS12300000: 'Employment-Population Ratio',
  CES0000000001: 'Total Nonfarm Employment',
  CES0500000001: 'Total Private Employment',
  CES3000000001: 'Manufacturing Employment',
  CES2000000001: 'Construction Employment',
  CES4200000001: 'Retail Trade Employment',
  CES6000000001: 'Professional and Business Services',
  CES6562000001: 'Healthcare Employment',
  CES7000000001: 'Leisure and Hospitality',
  CES9000000001: 'Government Employment',
  CES0500000003: 'Average Hourly Earnings (Private)',
  CES0500000002: 'Average Weekly Hours (Private)',
};

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo BLS employment data for development.
 */
export function createDemoBLSData(
  seriesId: string,
  months: number = 120
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Determine base value and characteristics based on series type
  let baseValue: number;
  let volatility: number;
  let trend: number;
  let isRate = false;

  if (seriesId.startsWith('LNS14')) {
    // Unemployment rate: typically 3-10%
    baseValue = 4.5;
    volatility = 0.2;
    trend = -0.01;
    isRate = true;
  } else if (seriesId.startsWith('LNS11')) {
    // Labor force participation: typically 60-67%
    baseValue = 62.5;
    volatility = 0.1;
    trend = -0.01;
    isRate = true;
  } else if (seriesId.startsWith('CES')) {
    // Employment counts (thousands)
    if (seriesId === 'CES0000000001') {
      baseValue = 155000;  // Total nonfarm ~155M
      volatility = 100;
      trend = 15;
    } else if (seriesId === 'CES3000000001') {
      baseValue = 12500;  // Manufacturing ~12.5M
      volatility = 20;
      trend = -2;
    } else {
      baseValue = 20000;
      volatility = 50;
      trend = 5;
    }
  } else {
    baseValue = 100;
    volatility = 1;
    trend = 0.1;
  }

  for (let i = months; i >= 0; i--) {
    const eventTime = timestamp(now - i * 30 * 24 * 60 * 60 * 1000);
    const monthIndex = months - i;

    // Calculate value with trend, seasonality, and noise
    const trendComponent = trend * monthIndex;
    const seasonalComponent = Math.sin((monthIndex / 12) * 2 * Math.PI) * volatility;
    const noiseComponent = (Math.random() - 0.5) * volatility * 2;

    let value = baseValue + trendComponent + seasonalComponent + noiseComponent;

    // Clamp rates to reasonable ranges
    if (isRate) {
      value = Math.max(1, Math.min(15, value));
    } else {
      value = Math.max(0, value);
    }

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(value * 10) / 10,
      period: `M${String((monthIndex % 12) + 1).padStart(2, '0')}`,
      periodName: new Date(now - i * 30 * 24 * 60 * 60 * 1000).toLocaleString('en-US', { month: 'long' }),
    });
  }

  return points;
}
