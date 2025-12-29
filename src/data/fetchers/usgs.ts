/**
 * USGS Earthquake Data Fetcher
 *
 * Fetches earthquake data from the USGS Earthquake Hazards Program API.
 * Public domain data, no API key required.
 *
 * Use cases:
 * - Commodity supply chain disruption signals
 * - Insurance/reinsurance risk indicators
 * - Regional infrastructure impact analysis
 *
 * @see https://earthquake.usgs.gov/fdsnws/event/1/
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
  value: number;  // Magnitude
  /** Additional earthquake data. */
  depth?: number;
  latitude?: number;
  longitude?: number;
  place?: string;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  queryType: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

/** USGS GeoJSON feature for earthquake. */
interface USGSFeature {
  type: 'Feature';
  properties: {
    mag: number;
    place: string;
    time: number;  // Unix timestamp in ms
    updated: number;
    tz: number | null;
    url: string;
    detail: string;
    felt: number | null;
    cdi: number | null;
    mmi: number | null;
    alert: string | null;
    status: string;
    tsunami: number;
    sig: number;
    net: string;
    code: string;
    ids: string;
    sources: string;
    types: string;
    nst: number | null;
    dmin: number | null;
    rms: number;
    gap: number | null;
    magType: string;
    type: string;
    title: string;
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number, number];  // [lon, lat, depth]
  };
  id: string;
}

/** USGS GeoJSON response. */
interface USGSResponse {
  type: 'FeatureCollection';
  metadata: {
    generated: number;
    url: string;
    title: string;
    status: number;
    api: string;
    count: number;
  };
  features: USGSFeature[];
}

// =============================================================================
// USGS Fetcher
// =============================================================================

/**
 * USGS Earthquake API client.
 * No authentication required.
 */
export class USGSFetcher {
  private readonly baseUrl = 'https://earthquake.usgs.gov/fdsnws/event/1';

  /**
   * Fetch earthquakes by time range and minimum magnitude.
   * @param minMagnitude - Minimum magnitude (0-10 scale)
   * @param startTime - Start date (ISO string or Date)
   * @param endTime - End date (ISO string or Date)
   * @param limit - Maximum number of earthquakes to return
   */
  async getEarthquakes(
    minMagnitude: number = 4.5,
    startTime?: string | Date,
    endTime?: string | Date,
    limit: number = 1000
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = new Date();
    const start = startTime
      ? (typeof startTime === 'string' ? startTime : startTime.toISOString())
      : new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const end = endTime
      ? (typeof endTime === 'string' ? endTime : endTime.toISOString())
      : now.toISOString();

    const url = `${this.baseUrl}/query?format=geojson&starttime=${start}&endtime=${end}&minmagnitude=${minMagnitude}&limit=${limit}&orderby=time`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `USGS API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as USGSResponse;
      const ingestTime = timestamp(Date.now());
      const points: TimeSeriesPoint[] = [];

      for (const feature of data.features) {
        const { mag, place, time } = feature.properties;
        const [lon, lat, depth] = feature.geometry.coordinates;

        if (typeof mag !== 'number' || isNaN(mag)) continue;

        points.push({
          eventTime: timestamp(time),
          ingestTime,
          value: mag,
          depth,
          latitude: lat,
          longitude: lon,
          place,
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
   * Fetch earthquakes near a specific location.
   * @param latitude - Center latitude
   * @param longitude - Center longitude
   * @param maxRadiusKm - Search radius in kilometers
   * @param minMagnitude - Minimum magnitude
   * @param days - Number of days to look back
   */
  async getEarthquakesNearLocation(
    latitude: number,
    longitude: number,
    maxRadiusKm: number = 500,
    minMagnitude: number = 2.5,
    days: number = 30
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = new Date();
    const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const url = `${this.baseUrl}/query?format=geojson&starttime=${start.toISOString()}&endtime=${now.toISOString()}&latitude=${latitude}&longitude=${longitude}&maxradiuskm=${maxRadiusKm}&minmagnitude=${minMagnitude}&orderby=time`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `USGS API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as USGSResponse;
      const ingestTime = timestamp(Date.now());
      const points: TimeSeriesPoint[] = [];

      for (const feature of data.features) {
        const { mag, place, time } = feature.properties;
        const [lon, lat, depth] = feature.geometry.coordinates;

        if (typeof mag !== 'number' || isNaN(mag)) continue;

        points.push({
          eventTime: timestamp(time),
          ingestTime,
          value: mag,
          depth,
          latitude: lat,
          longitude: lon,
          place,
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
   * Get daily earthquake count aggregation.
   * Aggregates earthquake counts by day for trend analysis.
   * @param minMagnitude - Minimum magnitude
   * @param days - Number of days to aggregate
   */
  async getDailyCount(
    minMagnitude: number = 4.5,
    days: number = 365
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const earthquakesResult = await this.getEarthquakes(
      minMagnitude,
      new Date(Date.now() - days * 24 * 60 * 60 * 1000),
      new Date(),
      20000  // High limit for aggregation
    );

    if (!earthquakesResult.ok) {
      return earthquakesResult;
    }

    // Aggregate by day
    const dailyCounts = new Map<string, number>();

    for (const eq of earthquakesResult.value) {
      const date = new Date(eq.eventTime);
      const dayKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      dailyCounts.set(dayKey, (dailyCounts.get(dayKey) ?? 0) + 1);
    }

    const ingestTime = timestamp(Date.now());
    const points: TimeSeriesPoint[] = [];

    for (const [dayKey, count] of dailyCounts) {
      points.push({
        eventTime: timestamp(new Date(dayKey).getTime()),
        ingestTime,
        value: count,
      });
    }

    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   */
  async fetchSeries(
    queryType: 'global' | 'daily_count' | 'regional',
    params: {
      minMagnitude?: number;
      days?: number;
      latitude?: number;
      longitude?: number;
      radiusKm?: number;
    } = {}
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const minMag = params.minMagnitude ?? 4.5;
    const days = params.days ?? 30;

    let pointsResult: Result<TimeSeriesPoint[], ApiError>;
    let sourceUrl: string;

    switch (queryType) {
      case 'global':
        sourceUrl = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=${minMag}`;
        pointsResult = await this.getEarthquakes(minMag, new Date(Date.now() - days * 24 * 60 * 60 * 1000), new Date());
        break;

      case 'daily_count':
        sourceUrl = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=${minMag}`;
        pointsResult = await this.getDailyCount(minMag, days);
        break;

      case 'regional':
        if (params.latitude === undefined || params.longitude === undefined) {
          return err(apiError(
            ApiErrorCode.UNKNOWN,
            'Regional query requires latitude and longitude',
            { retryable: false }
          ));
        }
        sourceUrl = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=${params.latitude}&longitude=${params.longitude}`;
        pointsResult = await this.getEarthquakesNearLocation(
          params.latitude,
          params.longitude,
          params.radiusKm ?? 500,
          minMag,
          days
        );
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
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      queryType,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Queries
// =============================================================================

/** Well-known USGS query types. */
export const USGS_QUERIES = {
  GLOBAL_SIGNIFICANT: 'global',
  DAILY_COUNT: 'daily_count',
  REGIONAL: 'regional',
} as const;

/** Notable earthquake-prone regions. */
export const USGS_REGIONS = {
  SAN_FRANCISCO: { lat: 37.7749, lon: -122.4194, name: 'San Francisco' },
  LOS_ANGELES: { lat: 34.0522, lon: -118.2437, name: 'Los Angeles' },
  TOKYO: { lat: 35.6762, lon: 139.6503, name: 'Tokyo' },
  CHILE: { lat: -33.4489, lon: -70.6693, name: 'Santiago' },
  INDONESIA: { lat: -6.2088, lon: 106.8456, name: 'Jakarta' },
  ALASKA: { lat: 61.2181, lon: -149.9003, name: 'Anchorage' },
  MEXICO_CITY: { lat: 19.4326, lon: -99.1332, name: 'Mexico City' },
  TAIWAN: { lat: 25.0330, lon: 121.5654, name: 'Taipei' },
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo earthquake data for development.
 */
export function createDemoUSGSData(
  queryType: 'global' | 'daily_count',
  days: number = 30
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  if (queryType === 'daily_count') {
    // Daily earthquake counts
    for (let i = days; i >= 0; i--) {
      const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);
      // Average 15-25 significant earthquakes per day globally
      const value = 15 + Math.floor(Math.random() * 15);

      points.push({
        eventTime,
        ingestTime: timestamp(now),
        value,
      });
    }
  } else {
    // Individual earthquakes with realistic distribution
    const numQuakes = days * 20;  // ~20 M4.5+ quakes per day globally

    for (let i = 0; i < numQuakes; i++) {
      const eventTime = timestamp(now - Math.random() * days * 24 * 60 * 60 * 1000);
      // Gutenberg-Richter distribution: more small quakes than large
      const u = Math.random();
      const magnitude = 4.5 - Math.log10(u) * 0.5;

      points.push({
        eventTime,
        ingestTime: timestamp(now),
        value: Math.round(magnitude * 10) / 10,
        depth: 10 + Math.random() * 100,
        latitude: -60 + Math.random() * 120,
        longitude: -180 + Math.random() * 360,
        place: 'Demo location',
      });
    }

    points.sort((a, b) => a.eventTime - b.eventTime);
  }

  return points;
}
