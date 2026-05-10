/**
 * CDC Health Data Fetcher
 *
 * Fetches public health data from the CDC's various open data APIs.
 * All endpoints are public domain (US Government data).
 *
 * Available datasets:
 * - FluView ILI (Influenza-Like Illness) rates
 * - COVID-19 case/death counts (historical)
 * - NCHS weekly mortality data
 * - NNDSS notifiable disease surveillance
 *
 * @see https://data.cdc.gov/
 * @see https://www.cdc.gov/flu/weekly/fluviewinteractive.htm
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
  /** Optional breakdown fields for health data. */
  region?: string;
  ageGroup?: string;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  datasetId: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

/** FluView ILI data point from CDC API. */
interface FluViewObservation {
  year: string;
  week: string;
  'weighted ili': string;
  'unweighted ili': string;
  'num. of providers': string;
  'total patients': string;
  region: string;
}

/** COVID-19 case data from CDC API. */
interface COVIDCaseObservation {
  submission_date: string;
  state: string;
  tot_cases: string;
  new_case: string;
  tot_death: string;
  new_death: string;
}

/** NCHS mortality data from CDC API. */
interface MortalityObservation {
  week_ending_date: string;
  jurisdiction_of_occurrence: string;
  all_cause: string;
  natural_cause: string;
  covid_19_u071_underlying_cause_of_death: string;
}

// =============================================================================
// CDC Fetcher
// =============================================================================

/**
 * CDC API client for fetching public health data.
 * Uses CDC's Socrata Open Data API (SODA) endpoints.
 * No API key required for public access.
 */
export class CDCFetcher {
  private readonly baseUrl = 'https://data.cdc.gov/resource';

  /**
   * Fetch FluView ILI (Influenza-Like Illness) rates.
   * Weekly data showing percentage of outpatient visits for ILI.
   * @param region - CDC region (1-10) or 'National'
   * @param weeks - Number of weeks to fetch (max ~52 per year)
   */
  async getFluViewILI(
    region: string = 'National',
    weeks: number = 104
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    // FluView dataset ID on data.cdc.gov
    const datasetId = 'uqfn-ihza';
    const url = `${this.baseUrl}/${datasetId}.json?$limit=${weeks}&$order=year DESC,week DESC&region=${encodeURIComponent(region)}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `CDC API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as FluViewObservation[];
      const now = Date.now();
      const points: TimeSeriesPoint[] = [];

      for (const obs of data) {
        const ili = parseFloat(obs['weighted ili']);
        if (isNaN(ili)) continue;

        // Convert year/week to timestamp (approximate to Sunday of that week)
        const year = parseInt(obs.year);
        const week = parseInt(obs.week);
        const jan1 = new Date(year, 0, 1);
        const dayOffset = (week - 1) * 7;
        const eventDate = new Date(jan1.getTime() + dayOffset * 24 * 60 * 60 * 1000);

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime: timestamp(now),
          value: ili,
          region: obs.region,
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
   * Fetch COVID-19 case and death data (historical).
   * Daily data by state from CDC's COVID data tracker.
   * @param state - State abbreviation (e.g., 'NY', 'CA') or 'US' for national
   * @param days - Number of days to fetch
   */
  async getCOVIDCases(
    state: string = 'US',
    days: number = 365
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    // COVID-19 case surveillance dataset
    const datasetId = '9mfq-cb36';
    let url = `${this.baseUrl}/${datasetId}.json?$limit=${days}&$order=submission_date DESC`;

    if (state !== 'US') {
      url += `&state=${encodeURIComponent(state)}`;
    }

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `CDC API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as COVIDCaseObservation[];
      const now = Date.now();
      const points: TimeSeriesPoint[] = [];

      for (const obs of data) {
        const newCases = parseFloat(obs.new_case);
        if (isNaN(newCases)) continue;

        const eventDate = new Date(obs.submission_date);

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime: timestamp(now),
          value: newCases,
          region: obs.state,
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
   * Fetch NCHS weekly mortality data.
   * Tracks all-cause and COVID-specific mortality by jurisdiction.
   * @param jurisdiction - State/territory or 'United States' for national
   * @param weeks - Number of weeks to fetch
   */
  async getMortality(
    jurisdiction: string = 'United States',
    weeks: number = 104
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    // NCHS provisional death counts dataset
    const datasetId = 'muzy-jte6';
    const url = `${this.baseUrl}/${datasetId}.json?$limit=${weeks}&$order=week_ending_date DESC&jurisdiction_of_occurrence=${encodeURIComponent(jurisdiction)}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `CDC API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as MortalityObservation[];
      const now = Date.now();
      const points: TimeSeriesPoint[] = [];

      for (const obs of data) {
        const allCause = parseFloat(obs.all_cause);
        if (isNaN(allCause)) continue;

        const eventDate = new Date(obs.week_ending_date);

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime: timestamp(now),
          value: allCause,
          region: obs.jurisdiction_of_occurrence,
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
   * Fetch and hash a complete series for attestation.
   * @param datasetType - Type of dataset ('ili', 'covid', 'mortality')
   * @param params - Dataset-specific parameters
   */
  async fetchSeries(
    datasetType: 'ili' | 'covid' | 'mortality',
    params: { region?: string; state?: string; jurisdiction?: string; count?: number } = {}
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    let pointsResult: Result<TimeSeriesPoint[], ApiError>;
    let sourceUrl: string;
    let datasetId: string;

    switch (datasetType) {
      case 'ili':
        datasetId = 'fluview-ili';
        sourceUrl = 'https://data.cdc.gov/resource/uqfn-ihza.json';
        pointsResult = await this.getFluViewILI(params.region ?? 'National', params.count ?? 104);
        break;
      case 'covid':
        datasetId = 'covid-cases';
        sourceUrl = 'https://data.cdc.gov/resource/9mfq-cb36.json';
        pointsResult = await this.getCOVIDCases(params.state ?? 'US', params.count ?? 365);
        break;
      case 'mortality':
        datasetId = 'nchs-mortality';
        sourceUrl = 'https://data.cdc.gov/resource/muzy-jte6.json';
        pointsResult = await this.getMortality(params.jurisdiction ?? 'United States', params.count ?? 104);
        break;
      default:
        return err(apiError(
          ApiErrorCode.UNKNOWN,
          `Unknown CDC dataset type: ${datasetType}`,
          { retryable: false }
        ));
    }

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash for attestation
    const dataForHash = JSON.stringify({
      datasetId,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      datasetId,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Datasets
// =============================================================================

/** Well-known CDC dataset identifiers. */
export const CDC_DATASETS = {
  FLUVIEW_ILI: 'ili',
  COVID_CASES: 'covid',
  MORTALITY: 'mortality',
} as const;

/** CDC surveillance regions. */
export const CDC_REGIONS = {
  NATIONAL: 'National',
  REGION_1: 'Region 1',  // CT, ME, MA, NH, RI, VT
  REGION_2: 'Region 2',  // NJ, NY, PR, VI
  REGION_3: 'Region 3',  // DE, DC, MD, PA, VA, WV
  REGION_4: 'Region 4',  // AL, FL, GA, KY, MS, NC, SC, TN
  REGION_5: 'Region 5',  // IL, IN, MI, MN, OH, WI
  REGION_6: 'Region 6',  // AR, LA, NM, OK, TX
  REGION_7: 'Region 7',  // IA, KS, MO, NE
  REGION_8: 'Region 8',  // CO, MT, ND, SD, UT, WY
  REGION_9: 'Region 9',  // AZ, CA, HI, NV
  REGION_10: 'Region 10', // AK, ID, OR, WA
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo CDC health data for development.
 * Simulates realistic health surveillance patterns.
 */
export function createDemoCDCData(
  datasetType: 'ili' | 'covid' | 'mortality',
  count: number = 104
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  for (let i = count; i >= 0; i--) {
    // Weekly data
    const eventTime = timestamp(now - i * 7 * 24 * 60 * 60 * 1000);
    const weekOfYear = Math.floor(i % 52);

    let value: number;

    switch (datasetType) {
      case 'ili': {
        // ILI rates: 1-7% with seasonal pattern (peaks in winter)
        const seasonalFactor = Math.cos((weekOfYear - 4) * (2 * Math.PI / 52));
        value = 2.5 + 2 * seasonalFactor + (Math.random() - 0.5) * 0.5;
        value = Math.max(0.5, Math.min(8, value));
        break;
      }

      case 'covid': {
        // COVID cases: wave pattern with decay
        const wavePhase = (i / 52) * 2 * Math.PI;
        const decay = Math.exp(-i / 200);
        value = 50000 * (1 + Math.sin(wavePhase)) * decay + Math.random() * 5000;
        value = Math.max(0, Math.round(value));
        break;
      }

      case 'mortality': {
        // Mortality: baseline ~60K/week with seasonal variation
        const mortalitySeasonal = Math.cos((weekOfYear - 4) * (2 * Math.PI / 52));
        value = 60000 + 5000 * mortalitySeasonal + (Math.random() - 0.5) * 2000;
        value = Math.max(50000, Math.round(value));
        break;
      }

      default:
        value = Math.random() * 100;
    }

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(value * 100) / 100,
    });
  }

  return points;
}
