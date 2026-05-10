/**
 * EPA Air Quality Data Fetcher
 *
 * Fetches air quality data from EPA's AirNow API and AQS Data Mart.
 * Public domain data, API key required for AirNow but free.
 *
 * Available datasets:
 * - Real-time AQI (Air Quality Index) by location
 * - Historical AQI data
 * - Pollutant concentrations (PM2.5, PM10, O3, NO2, SO2, CO)
 *
 * Use cases:
 * - Health impact correlations
 * - Productivity/absenteeism signals
 * - Regional economic activity proxy
 *
 * @see https://docs.airnowapi.org/
 * @see https://aqs.epa.gov/aqsweb/documents/data_api.html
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
  value: number;  // AQI value (0-500 scale)
  /** Optional pollutant breakdown. */
  pollutant?: string;
  category?: string;
  location?: string;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  queryType: string;
  location: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

/** AirNow current observation response. */
interface AirNowObservation {
  DateObserved: string;
  HourObserved: number;
  LocalTimeZone: string;
  ReportingArea: string;
  StateCode: string;
  Latitude: number;
  Longitude: number;
  ParameterName: string;
  AQI: number;
  Category: {
    Number: number;
    Name: string;
  };
}

/** AirNow forecast response. */
interface AirNowForecast {
  DateIssue: string;
  DateForecast: string;
  ReportingArea: string;
  StateCode: string;
  Latitude: number;
  Longitude: number;
  ParameterName: string;
  AQI: number;
  Category: {
    Number: number;
    Name: string;
  };
  ActionDay: boolean;
  Discussion: string;
}

/** AirNow historical response. */
interface AirNowHistorical {
  ValidDate: string;
  ValidTime: string;
  ParameterName: string;
  ReportingArea: string;
  StateCode: string;
  AQI: number;
  CategoryNumber: number;
  CategoryName: string;
  Latitude: number;
  Longitude: number;
}

// =============================================================================
// EPA Fetcher
// =============================================================================

/**
 * EPA AirNow API client for air quality data.
 * Requires free API key from https://docs.airnowapi.org/account/request/
 */
export class EPAFetcher {
  private readonly baseUrl = 'https://www.airnowapi.org/aq';
  private readonly apiKey: string;

  /**
   * Create an EPA fetcher.
   * @param apiKey - AirNow API key (free registration required)
   */
  constructor(apiKey: string = 'DEMO_KEY') {
    this.apiKey = apiKey;
  }

  /**
   * Fetch current AQI observations by ZIP code.
   * @param zipCode - US ZIP code
   * @param distance - Search radius in miles (default 25)
   */
  async getCurrentByZip(
    zipCode: string,
    distance: number = 25
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const url = `${this.baseUrl}/observation/zipCode/current/?format=application/json&zipCode=${zipCode}&distance=${distance}&API_KEY=${this.apiKey}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isUnauthorized = response.status === 401 || response.status === 403;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isUnauthorized ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.UNKNOWN,
          `AirNow API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as AirNowObservation[];
      const ingestTime = timestamp(Date.now());
      const points: TimeSeriesPoint[] = [];

      for (const obs of data) {
        const eventDate = new Date(`${obs.DateObserved}T${String(obs.HourObserved).padStart(2, '0')}:00:00`);

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime,
          value: obs.AQI,
          pollutant: obs.ParameterName,
          category: obs.Category.Name,
          location: `${obs.ReportingArea}, ${obs.StateCode}`,
        });
      }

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
   * Fetch current AQI observations by coordinates.
   * @param latitude - Latitude
   * @param longitude - Longitude
   * @param distance - Search radius in miles (default 25)
   */
  async getCurrentByCoords(
    latitude: number,
    longitude: number,
    distance: number = 25
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const url = `${this.baseUrl}/observation/latLong/current/?format=application/json&latitude=${latitude}&longitude=${longitude}&distance=${distance}&API_KEY=${this.apiKey}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isUnauthorized = response.status === 401 || response.status === 403;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isUnauthorized ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.UNKNOWN,
          `AirNow API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as AirNowObservation[];
      const ingestTime = timestamp(Date.now());
      const points: TimeSeriesPoint[] = [];

      for (const obs of data) {
        const eventDate = new Date(`${obs.DateObserved}T${String(obs.HourObserved).padStart(2, '0')}:00:00`);

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime,
          value: obs.AQI,
          pollutant: obs.ParameterName,
          category: obs.Category.Name,
          location: `${obs.ReportingArea}, ${obs.StateCode}`,
        });
      }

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
   * Fetch historical AQI data by ZIP code.
   * @param zipCode - US ZIP code
   * @param startDate - Start date (YYYY-MM-DD)
   * @param endDate - End date (YYYY-MM-DD)
   */
  async getHistoricalByZip(
    zipCode: string,
    startDate: string,
    endDate: string
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const url = `${this.baseUrl}/observation/zipCode/historical/?format=application/json&zipCode=${zipCode}&date=${startDate}&distance=25&API_KEY=${this.apiKey}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isUnauthorized = response.status === 401 || response.status === 403;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isUnauthorized ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.UNKNOWN,
          `AirNow API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as AirNowHistorical[];
      const ingestTime = timestamp(Date.now());
      const points: TimeSeriesPoint[] = [];

      for (const obs of data) {
        const eventDate = new Date(`${obs.ValidDate}T${obs.ValidTime}`);

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime,
          value: obs.AQI,
          pollutant: obs.ParameterName,
          category: obs.CategoryName,
          location: `${obs.ReportingArea}, ${obs.StateCode}`,
        });
      }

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
   * Fetch AQI forecast by ZIP code.
   * @param zipCode - US ZIP code
   * @param distance - Search radius in miles
   */
  async getForecastByZip(
    zipCode: string,
    distance: number = 25
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const url = `${this.baseUrl}/forecast/zipCode/?format=application/json&zipCode=${zipCode}&distance=${distance}&API_KEY=${this.apiKey}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isUnauthorized = response.status === 401 || response.status === 403;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isUnauthorized ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.UNKNOWN,
          `AirNow API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as AirNowForecast[];
      const ingestTime = timestamp(Date.now());
      const points: TimeSeriesPoint[] = [];

      for (const forecast of data) {
        const eventDate = new Date(forecast.DateForecast);

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime,
          value: forecast.AQI,
          pollutant: forecast.ParameterName,
          category: forecast.Category.Name,
          location: `${forecast.ReportingArea}, ${forecast.StateCode}`,
        });
      }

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
   */
  async fetchSeries(
    queryType: 'current' | 'historical' | 'forecast',
    params: {
      zipCode?: string;
      latitude?: number;
      longitude?: number;
      startDate?: string;
      endDate?: string;
    } = {}
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const zipCode = params.zipCode ?? '10001';  // Default to NYC

    let pointsResult: Result<TimeSeriesPoint[], ApiError>;
    let sourceUrl: string;
    let location: string = zipCode;

    switch (queryType) {
      case 'current':
        if (params.latitude !== undefined && params.longitude !== undefined) {
          sourceUrl = `https://www.airnowapi.org/aq/observation/latLong/current/`;
          location = `${params.latitude},${params.longitude}`;
          pointsResult = await this.getCurrentByCoords(params.latitude, params.longitude);
        } else {
          sourceUrl = `https://www.airnowapi.org/aq/observation/zipCode/current/`;
          pointsResult = await this.getCurrentByZip(zipCode);
        }
        break;

      case 'historical': {
        sourceUrl = `https://www.airnowapi.org/aq/observation/zipCode/historical/`;
        const today = new Date();
        const startDate = params.startDate ?? new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        const endDate = params.endDate ?? today.toISOString().split('T')[0];
        pointsResult = await this.getHistoricalByZip(zipCode, startDate, endDate);
        break;
      }

      case 'forecast':
        sourceUrl = `https://www.airnowapi.org/aq/forecast/zipCode/`;
        pointsResult = await this.getForecastByZip(zipCode);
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

    // Compute hash for attestation
    const dataForHash = JSON.stringify({
      queryType,
      location,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      queryType,
      location,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Locations
// =============================================================================

/** Well-known US city ZIP codes for AQI monitoring. */
export const EPA_LOCATIONS = {
  NEW_YORK: { zipCode: '10001', name: 'New York, NY' },
  LOS_ANGELES: { zipCode: '90001', name: 'Los Angeles, CA' },
  CHICAGO: { zipCode: '60601', name: 'Chicago, IL' },
  HOUSTON: { zipCode: '77001', name: 'Houston, TX' },
  PHOENIX: { zipCode: '85001', name: 'Phoenix, AZ' },
  SAN_FRANCISCO: { zipCode: '94102', name: 'San Francisco, CA' },
  DENVER: { zipCode: '80201', name: 'Denver, CO' },
  SEATTLE: { zipCode: '98101', name: 'Seattle, WA' },
  ATLANTA: { zipCode: '30301', name: 'Atlanta, GA' },
  MIAMI: { zipCode: '33101', name: 'Miami, FL' },
} as const;

/** AQI category thresholds and meanings. */
export const AQI_CATEGORIES = {
  GOOD: { min: 0, max: 50, name: 'Good', color: '#00e400' },
  MODERATE: { min: 51, max: 100, name: 'Moderate', color: '#ffff00' },
  UNHEALTHY_SENSITIVE: { min: 101, max: 150, name: 'Unhealthy for Sensitive Groups', color: '#ff7e00' },
  UNHEALTHY: { min: 151, max: 200, name: 'Unhealthy', color: '#ff0000' },
  VERY_UNHEALTHY: { min: 201, max: 300, name: 'Very Unhealthy', color: '#8f3f97' },
  HAZARDOUS: { min: 301, max: 500, name: 'Hazardous', color: '#7e0023' },
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo AQI data for development.
 * Simulates realistic air quality patterns.
 */
export function createDemoEPAData(
  queryType: 'current' | 'historical',
  days: number = 30
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Generate hourly data for more granularity
  const hoursToGenerate = queryType === 'current' ? 24 : days * 24;

  for (let i = hoursToGenerate; i >= 0; i--) {
    const eventTime = timestamp(now - i * 60 * 60 * 1000);
    const hour = new Date(now - i * 60 * 60 * 1000).getHours();

    // AQI tends to be higher during rush hours and midday
    const rushHourFactor = (hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 18) ? 15 : 0;
    const middayFactor = hour >= 12 && hour <= 15 ? 10 : 0;
    const nightFactor = hour >= 22 || hour <= 5 ? -10 : 0;

    // Base AQI around 45 (Good) with variations
    const baseAQI = 45;
    const seasonalVariation = Math.sin((i / (24 * 7)) * Math.PI) * 10;
    const randomNoise = (Math.random() - 0.5) * 20;

    let value = baseAQI + rushHourFactor + middayFactor + nightFactor + seasonalVariation + randomNoise;
    value = Math.max(0, Math.min(200, value));  // Clamp to realistic range

    // Determine category
    let category: string;
    if (value <= 50) category = 'Good';
    else if (value <= 100) category = 'Moderate';
    else if (value <= 150) category = 'Unhealthy for Sensitive Groups';
    else category = 'Unhealthy';

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(value),
      pollutant: 'PM2.5',
      category,
      location: 'Demo City, US',
    });
  }

  return points;
}
