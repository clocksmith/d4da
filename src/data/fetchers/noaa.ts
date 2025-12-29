/**
 * NOAA Climate Data Fetcher
 *
 * Fetches climate and weather data from NOAA's Climate Data Online API.
 * Includes heating/cooling degree days, climate normals, and historical observations.
 *
 * Available datasets:
 * - Heating Degree Days (HDD) - energy demand proxy
 * - Cooling Degree Days (CDD) - energy demand proxy
 * - Climate Normals - 30-year averages
 * - Daily/Monthly Summaries
 *
 * Use cases:
 * - Energy demand forecasting
 * - Agricultural yield predictions
 * - Insurance/risk assessment
 *
 * @see https://www.ncdc.noaa.gov/cdo-web/webservices/v2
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
  datatype?: string;
  station?: string;
  attributes?: string;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  datasetId: string;
  stationId?: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

/** NOAA CDO API data response. */
interface NOAADataResponse {
  metadata: {
    resultset: {
      offset: number;
      count: number;
      limit: number;
    };
  };
  results: {
    date: string;
    datatype: string;
    station: string;
    attributes: string;
    value: number;
  }[];
}

/** NOAA station information. */
interface NOAAStation {
  id: string;
  name: string;
  datacoverage: number;
  mindate: string;
  maxdate: string;
  latitude: number;
  longitude: number;
  elevation: number;
  elevationUnit: string;
}

// =============================================================================
// NOAA Fetcher
// =============================================================================

/**
 * NOAA Climate Data Online API client.
 * Requires free API token from https://www.ncdc.noaa.gov/cdo-web/token
 */
export class NOAAFetcher {
  private readonly baseUrl = 'https://www.ncdc.noaa.gov/cdo-web/api/v2';
  private readonly token: string;

  /**
   * Create a NOAA fetcher.
   * @param token - NOAA CDO API token (free registration required)
   */
  constructor(token: string = 'DEMO_TOKEN') {
    this.token = token;
  }

  /**
   * Make authenticated request to NOAA API.
   */
  private async makeRequest<T>(endpoint: string): Promise<Result<T, ApiError>> {
    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        headers: {
          token: this.token,
        },
      });

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isUnauthorized = response.status === 401;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isUnauthorized ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.UNKNOWN,
          `NOAA API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as T;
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
   * Fetch climate data for a station.
   * @param stationId - NOAA station ID (e.g., 'GHCND:USW00094728')
   * @param datatypes - Data types to fetch (e.g., ['TMAX', 'TMIN', 'PRCP'])
   * @param startDate - Start date (YYYY-MM-DD)
   * @param endDate - End date (YYYY-MM-DD)
   */
  async getStationData(
    stationId: string,
    datatypes: string[],
    startDate: string,
    endDate: string
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const datatypeParam = datatypes.join(',');
    const endpoint = `/data?datasetid=GHCND&stationid=${stationId}&datatypeid=${datatypeParam}&startdate=${startDate}&enddate=${endDate}&limit=1000&units=standard`;

    const result = await this.makeRequest<NOAADataResponse>(endpoint);

    if (!result.ok) {
      return result;
    }

    const ingestTime = timestamp(Date.now());
    const points: TimeSeriesPoint[] = [];

    for (const obs of result.value.results || []) {
      points.push({
        eventTime: timestamp(new Date(obs.date).getTime()),
        ingestTime,
        value: obs.value,
        datatype: obs.datatype,
        station: obs.station,
        attributes: obs.attributes,
      });
    }

    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch Heating Degree Days (HDD) for energy demand analysis.
   * HDD = max(0, 65 - avg_daily_temp)
   * @param stationId - NOAA station ID
   * @param startDate - Start date
   * @param endDate - End date
   */
  async getHeatingDegreeDays(
    stationId: string,
    startDate: string,
    endDate: string
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    // HTDD is the datatype for heating degree days
    return this.getStationData(stationId, ['HTDD'], startDate, endDate);
  }

  /**
   * Fetch Cooling Degree Days (CDD) for energy demand analysis.
   * CDD = max(0, avg_daily_temp - 65)
   * @param stationId - NOAA station ID
   * @param startDate - Start date
   * @param endDate - End date
   */
  async getCoolingDegreeDays(
    stationId: string,
    startDate: string,
    endDate: string
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    // CLDD is the datatype for cooling degree days
    return this.getStationData(stationId, ['CLDD'], startDate, endDate);
  }

  /**
   * Fetch temperature data (max, min, average).
   * @param stationId - NOAA station ID
   * @param startDate - Start date
   * @param endDate - End date
   */
  async getTemperature(
    stationId: string,
    startDate: string,
    endDate: string
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    return this.getStationData(stationId, ['TMAX', 'TMIN', 'TAVG'], startDate, endDate);
  }

  /**
   * Fetch precipitation data.
   * @param stationId - NOAA station ID
   * @param startDate - Start date
   * @param endDate - End date
   */
  async getPrecipitation(
    stationId: string,
    startDate: string,
    endDate: string
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    return this.getStationData(stationId, ['PRCP', 'SNOW', 'SNWD'], startDate, endDate);
  }

  /**
   * Fetch monthly climate normals (30-year averages).
   * @param stationId - NOAA station ID
   */
  async getClimateNormals(
    stationId: string
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    // Climate normals use a different dataset
    const endpoint = `/data?datasetid=NORMAL_MLY&stationid=${stationId}&datatypeid=MLY-TAVG-NORMAL,MLY-PRCP-NORMAL&startdate=2010-01-01&enddate=2010-12-31&limit=1000`;

    const result = await this.makeRequest<NOAADataResponse>(endpoint);

    if (!result.ok) {
      return result;
    }

    const ingestTime = timestamp(Date.now());
    const points: TimeSeriesPoint[] = [];

    for (const obs of result.value.results || []) {
      points.push({
        eventTime: timestamp(new Date(obs.date).getTime()),
        ingestTime,
        value: obs.value,
        datatype: obs.datatype,
        station: obs.station,
      });
    }

    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   */
  async fetchSeries(
    queryType: 'hdd' | 'cdd' | 'temperature' | 'precipitation' | 'normals',
    params: {
      stationId?: string;
      startDate?: string;
      endDate?: string;
    } = {}
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const stationId = params.stationId ?? 'GHCND:USW00094728';  // Central Park, NYC

    const today = new Date();
    const startDate = params.startDate ?? new Date(today.getTime() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const endDate = params.endDate ?? today.toISOString().split('T')[0];

    let pointsResult: Result<TimeSeriesPoint[], ApiError>;
    let datasetId: string;

    switch (queryType) {
      case 'hdd':
        datasetId = 'heating-degree-days';
        pointsResult = await this.getHeatingDegreeDays(stationId, startDate, endDate);
        break;

      case 'cdd':
        datasetId = 'cooling-degree-days';
        pointsResult = await this.getCoolingDegreeDays(stationId, startDate, endDate);
        break;

      case 'temperature':
        datasetId = 'temperature';
        pointsResult = await this.getTemperature(stationId, startDate, endDate);
        break;

      case 'precipitation':
        datasetId = 'precipitation';
        pointsResult = await this.getPrecipitation(stationId, startDate, endDate);
        break;

      case 'normals':
        datasetId = 'climate-normals';
        pointsResult = await this.getClimateNormals(stationId);
        break;

      default:
        return err(apiError(
          ApiErrorCode.UNKNOWN,
          `Unknown query type: ${queryType}`,
          { retryable: false }
        ));
    }

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;
    const sourceUrl = `https://www.ncdc.noaa.gov/cdo-web/api/v2/data?stationid=${stationId}`;

    // Compute hash for attestation
    const dataForHash = JSON.stringify({
      datasetId,
      stationId,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      datasetId,
      stationId,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Stations
// =============================================================================

/** Well-known NOAA weather stations. */
export const NOAA_STATIONS = {
  NYC_CENTRAL_PARK: { id: 'GHCND:USW00094728', name: 'Central Park, NY' },
  LA_DOWNTOWN: { id: 'GHCND:USW00023174', name: 'Los Angeles Intl Airport, CA' },
  CHICAGO_OHARE: { id: 'GHCND:USW00094846', name: 'Chicago O\'Hare, IL' },
  HOUSTON_HOBBY: { id: 'GHCND:USW00012918', name: 'Houston Hobby, TX' },
  PHOENIX_SKY_HARBOR: { id: 'GHCND:USW00023183', name: 'Phoenix Sky Harbor, AZ' },
  DENVER_INTL: { id: 'GHCND:USW00003017', name: 'Denver Intl, CO' },
  SEATTLE_TACOMA: { id: 'GHCND:USW00024233', name: 'Seattle-Tacoma, WA' },
  MIAMI_INTL: { id: 'GHCND:USW00012839', name: 'Miami Intl, FL' },
  BOSTON_LOGAN: { id: 'GHCND:USW00014739', name: 'Boston Logan, MA' },
  ATLANTA_HARTSFIELD: { id: 'GHCND:USW00013874', name: 'Atlanta Hartsfield, GA' },
} as const;

/** NOAA data types. */
export const NOAA_DATATYPES = {
  // Temperature
  TMAX: 'Maximum temperature',
  TMIN: 'Minimum temperature',
  TAVG: 'Average temperature',

  // Degree Days
  HTDD: 'Heating Degree Days',
  CLDD: 'Cooling Degree Days',

  // Precipitation
  PRCP: 'Precipitation',
  SNOW: 'Snowfall',
  SNWD: 'Snow depth',

  // Wind
  AWND: 'Average wind speed',
  WSF2: 'Fastest 2-minute wind speed',
  WSF5: 'Fastest 5-second wind speed',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo NOAA climate data for development.
 */
export function createDemoNOAAData(
  queryType: 'hdd' | 'cdd' | 'temperature',
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);
    const dayOfYear = Math.floor(i % 365);

    // Seasonal temperature pattern (Northern Hemisphere)
    const seasonalTemp = 55 + 25 * Math.cos((dayOfYear - 172) * (2 * Math.PI / 365));
    const dailyVariation = (Math.random() - 0.5) * 15;
    const avgTemp = seasonalTemp + dailyVariation;

    let value: number;

    switch (queryType) {
      case 'hdd':
        // Heating Degree Days: base 65F
        value = Math.max(0, 65 - avgTemp);
        break;

      case 'cdd':
        // Cooling Degree Days: base 65F
        value = Math.max(0, avgTemp - 65);
        break;

      case 'temperature':
        value = avgTemp;
        break;

      default:
        value = avgTemp;
    }

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(value * 10) / 10,
      datatype: queryType === 'hdd' ? 'HTDD' : queryType === 'cdd' ? 'CLDD' : 'TAVG',
    });
  }

  return points;
}
