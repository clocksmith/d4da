/**
 * Open-Meteo API Fetcher
 *
 * Fetches weather data from Open-Meteo's free, no-auth API.
 * Supports historical data back to 1940 and forecasts.
 *
 * @see https://open-meteo.com/en/docs
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Location with coordinates. */
export interface Location {
  lat: number;
  lon: number;
  name: string;
}

/** Open-Meteo historical response. */
interface OpenMeteoHistoricalResponse {
  latitude: number;
  longitude: number;
  generationtime_ms: number;
  utc_offset_seconds: number;
  timezone: string;
  timezone_abbreviation: string;
  elevation: number;
  daily_units: Record<string, string>;
  daily: {
    time: string[];
    temperature_2m_mean?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_sum?: number[];
    wind_speed_10m_max?: number[];
  };
}

/** Weather data point. */
export interface WeatherPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;           // Primary value (temperature mean)
  tempMax?: number;
  tempMin?: number;
  precipitation?: number;
  windSpeed?: number;
}

/** Parsed time-series data point (alias for compatibility). */
export type TimeSeriesPoint = WeatherPoint;

/** Fetch result with attestation data. */
export interface FetchResult {
  location: Location;
  points: WeatherPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Open-Meteo Fetcher
// =============================================================================

/**
 * Open-Meteo API client for fetching weather data.
 * Completely free, no API key required, unlimited requests.
 */
export class OpenMeteoFetcher {
  private readonly archiveUrl = 'https://archive-api.open-meteo.com/v1/archive';
  private readonly forecastUrl = 'https://api.open-meteo.com/v1/forecast';

  /**
   * Fetch historical weather data for a location.
   * @param location - Location with lat/lon
   * @param startDate - Start date (YYYY-MM-DD)
   * @param endDate - End date (YYYY-MM-DD)
   * @returns Result with weather data or API error
   */
  async getHistorical(
    location: Location,
    startDate: string,
    endDate: string
  ): Promise<Result<OpenMeteoHistoricalResponse, ApiError>> {
    const params = new URLSearchParams({
      latitude: location.lat.toString(),
      longitude: location.lon.toString(),
      start_date: startDate,
      end_date: endDate,
      daily: 'temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max',
      timezone: 'UTC',
    });

    const url = `${this.archiveUrl}?${params}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `Open-Meteo API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as OpenMeteoHistoricalResponse;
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
   * Fetch daily weather data for a location.
   * @param location - Location with lat/lon
   * @param days - Number of days to fetch (default: 365)
   * @returns Result with weather points or API error
   */
  async getDailyWeather(location: Location, days: number = 365): Promise<Result<WeatherPoint[], ApiError>> {
    const now = Date.now();
    const endDate = new Date(now);
    const startDate = new Date(now - days * 24 * 60 * 60 * 1000);

    const formatDate = (d: Date) => d.toISOString().split('T')[0];

    const result = await this.getHistorical(
      location,
      formatDate(startDate),
      formatDate(endDate)
    );

    if (!result.ok) {
      return result;
    }

    const data = result.value;
    const points: WeatherPoint[] = [];

    const times = data.daily.time;
    const tempMean = data.daily.temperature_2m_mean ?? [];
    const tempMax = data.daily.temperature_2m_max ?? [];
    const tempMin = data.daily.temperature_2m_min ?? [];
    const precipitation = data.daily.precipitation_sum ?? [];
    const windSpeed = data.daily.wind_speed_10m_max ?? [];

    for (let i = 0; i < times.length; i++) {
      const dateTs = new Date(times[i]).getTime();

      points.push({
        eventTime: timestamp(dateTs),
        ingestTime: timestamp(now),
        value: tempMean[i] ?? 0,
        tempMax: tempMax[i],
        tempMin: tempMin[i],
        precipitation: precipitation[i],
        windSpeed: windSpeed[i],
      });
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   * @returns Result with fetch result or API error
   */
  async fetchSeries(location: Location, days: number = 365): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const endDate = new Date();
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const formatDate = (d: Date) => d.toISOString().split('T')[0];

    const sourceUrl = `${this.archiveUrl}?latitude=${location.lat}&longitude=${location.lon}&start_date=${formatDate(startDate)}&end_date=${formatDate(endDate)}&daily=temperature_2m_mean`;

    const pointsResult = await this.getDailyWeather(location, days);

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      location: { lat: location.lat, lon: location.lon },
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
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

/** Common locations with coordinates. */
export const OPENMETEO_LOCATIONS = {
  NEW_YORK: { lat: 40.7128, lon: -74.0060, name: 'New York' },
  LOS_ANGELES: { lat: 34.0522, lon: -118.2437, name: 'Los Angeles' },
  CHICAGO: { lat: 41.8781, lon: -87.6298, name: 'Chicago' },
  LONDON: { lat: 51.5074, lon: -0.1278, name: 'London' },
  TOKYO: { lat: 35.6762, lon: 139.6503, name: 'Tokyo' },
  SYDNEY: { lat: -33.8688, lon: 151.2093, name: 'Sydney' },
  SAO_PAULO: { lat: -23.5505, lon: -46.6333, name: 'Sao Paulo' },
  BERLIN: { lat: 52.5200, lon: 13.4050, name: 'Berlin' },
  PARIS: { lat: 48.8566, lon: 2.3522, name: 'Paris' },
  SINGAPORE: { lat: 1.3521, lon: 103.8198, name: 'Singapore' },
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo weather data for development.
 * Simulates realistic temperature patterns with seasonal variation.
 */
export function createDemoWeatherData(
  location: Location,
  days: number = 365
): WeatherPoint[] {
  const now = Date.now();
  const points: WeatherPoint[] = [];

  // Base temperature varies by latitude (rough approximation)
  const latitudeEffect = Math.abs(location.lat) / 90;
  const baseTemp = 25 - latitudeEffect * 30; // Equator ~25 deg C, poles ~-5 deg C
  const seasonalAmplitude = 10 + latitudeEffect * 15; // More seasonal variation at higher latitudes

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);
    const dayOfYear = Math.floor((days - i) % 365);

    // Seasonal variation (sine wave with peak in summer)
    // Flip for southern hemisphere
    const seasonPhase = location.lat >= 0 ? 0 : Math.PI;
    const seasonal = Math.sin((dayOfYear / 365) * 2 * Math.PI - Math.PI / 2 + seasonPhase) * seasonalAmplitude;

    // Daily random variation
    const dailyVariation = (Math.random() - 0.5) * 8;

    const tempMean = baseTemp + seasonal + dailyVariation;
    const tempMax = tempMean + 3 + Math.random() * 4;
    const tempMin = tempMean - 3 - Math.random() * 4;

    // Precipitation more likely in certain seasons
    const precipChance = 0.2 + 0.1 * Math.sin((dayOfYear / 365) * 2 * Math.PI);
    const precipitation = Math.random() < precipChance ? Math.random() * 20 : 0;

    // Wind speed varies randomly
    const windSpeed = 5 + Math.random() * 15;

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(tempMean * 10) / 10,
      tempMax: Math.round(tempMax * 10) / 10,
      tempMin: Math.round(tempMin * 10) / 10,
      precipitation: Math.round(precipitation * 10) / 10,
      windSpeed: Math.round(windSpeed * 10) / 10,
    });
  }

  return points;
}
