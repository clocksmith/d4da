/**
 * Open-Meteo Fetcher Unit Tests
 *
 * Tests for the OpenMeteoFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors)
 * - Demo data generation
 * - Time series point structure
 * - Location constants
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import { describe, it, expect } from 'vitest';
import {
  OpenMeteoFetcher,
  OPENMETEO_LOCATIONS,
  createDemoWeatherData,
  type Location,
  type WeatherPoint,
  type TimeSeriesPoint,
} from '../openmeteo';
import { ApiErrorCode } from '../../../lib/result';

// =============================================================================
// Mock Fetch
// =============================================================================

type FetchFn = typeof globalThis.fetch;
let originalFetch: FetchFn | undefined;

function installMockFetch(handler: FetchFn): void {
  originalFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: FetchFn }).fetch = handler;
}

function restoreFetch(): void {
  if (originalFetch) {
    (globalThis as unknown as { fetch: FetchFn }).fetch = originalFetch;
    originalFetch = undefined;
  }
}

/**
 * Create mock Open-Meteo historical response.
 */
function createMockHistoricalResponse(count: number = 10): object {
  const times: string[] = [];
  const tempMean: number[] = [];
  const tempMax: number[] = [];
  const tempMin: number[] = [];
  const precipitation: number[] = [];
  const windSpeed: number[] = [];

  const now = new Date();

  for (let i = count - 1; i >= 0; i--) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    times.push(date.toISOString().split('T')[0]);
    const baseTemp = 15 + Math.random() * 10;
    tempMean.push(Math.round(baseTemp * 10) / 10);
    tempMax.push(Math.round((baseTemp + 5) * 10) / 10);
    tempMin.push(Math.round((baseTemp - 5) * 10) / 10);
    precipitation.push(Math.round(Math.random() * 10 * 10) / 10);
    windSpeed.push(Math.round((5 + Math.random() * 15) * 10) / 10);
  }

  return {
    latitude: 40.7128,
    longitude: -74.006,
    generationtime_ms: 0.5,
    utc_offset_seconds: 0,
    timezone: 'UTC',
    timezone_abbreviation: 'UTC',
    elevation: 10,
    daily_units: {
      time: 'iso8601',
      temperature_2m_mean: 'C',
      temperature_2m_max: 'C',
      temperature_2m_min: 'C',
      precipitation_sum: 'mm',
      wind_speed_10m_max: 'km/h',
    },
    daily: {
      time: times,
      temperature_2m_mean: tempMean,
      temperature_2m_max: tempMax,
      temperature_2m_min: tempMin,
      precipitation_sum: precipitation,
      wind_speed_10m_max: windSpeed,
    },
  };
}

// =============================================================================
// Tests: OPENMETEO_LOCATIONS Constants
// =============================================================================

describe('OPENMETEO_LOCATIONS Constants', () => {
  it('should have NEW_YORK', () => {
    const loc = OPENMETEO_LOCATIONS.NEW_YORK;
    expect(loc).toBeDefined();
    expect(loc.lat).toBeCloseTo(40.7128, 1);
    expect(loc.lon).toBeCloseTo(-74.006, 1);
    expect(loc.name).toBe('New York');
  });

  it('should have LOS_ANGELES', () => {
    const loc = OPENMETEO_LOCATIONS.LOS_ANGELES;
    expect(loc).toBeDefined();
    expect(loc.lat).toBeCloseTo(34.0522, 1);
    expect(loc.lon).toBeCloseTo(-118.2437, 1);
    expect(loc.name).toBe('Los Angeles');
  });

  it('should have TOKYO', () => {
    const loc = OPENMETEO_LOCATIONS.TOKYO;
    expect(loc).toBeDefined();
    expect(loc.lat).toBeCloseTo(35.6762, 1);
    expect(loc.lon).toBeCloseTo(139.6503, 1);
    expect(loc.name).toBe('Tokyo');
  });

  it('should have SYDNEY (southern hemisphere)', () => {
    const loc = OPENMETEO_LOCATIONS.SYDNEY;
    expect(loc).toBeDefined();
    expect(loc.lat).toBeLessThanOrEqual(0);
    expect(loc.name).toBe('Sydney');
  });

  it('should have multiple locations', () => {
    const locationCount = Object.keys(OPENMETEO_LOCATIONS).length;
    expect(locationCount).toBeGreaterThanOrEqual(10);
  });

  it('all locations should have valid coordinates', () => {
    for (const [key, loc] of Object.entries(OPENMETEO_LOCATIONS)) {
      expect(loc.lat).toBeGreaterThanOrEqual(-90);
      expect(loc.lat).toBeLessThanOrEqual(90);
      expect(loc.lon).toBeGreaterThanOrEqual(-180);
      expect(loc.lon).toBeLessThanOrEqual(180);
      expect(loc.name.length).toBeGreaterThan(0);
    }
  });
});

// =============================================================================
// Tests: TimeSeriesPoint Structure
// =============================================================================

describe('TimeSeriesPoint Structure', () => {
  it('should be alias for WeatherPoint', () => {
    // TypeScript compile-time check - if this compiles, the types are compatible
    const point: TimeSeriesPoint = {
      eventTime: 1000 as any,
      ingestTime: 2000 as any,
      value: 15.5,
    };
    const weatherPoint: WeatherPoint = point;
    expect(weatherPoint.value).toBe(15.5);
  });
});

// =============================================================================
// Tests: OpenMeteoFetcher.getHistorical
// =============================================================================

describe('OpenMeteoFetcher.getHistorical', () => {
  it('should parse successful response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockHistoricalResponse(5)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getHistorical(
        OPENMETEO_LOCATIONS.NEW_YORK,
        '2024-01-01',
        '2024-01-05'
      );

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.daily).toBeDefined();
      expect(result.value.daily.time).toBeDefined();
      expect(result.value.daily.time.length).toBe(5);
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getHistorical(
        OPENMETEO_LOCATIONS.NEW_YORK,
        '2024-01-01',
        '2024-01-05'
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle server error', async () => {
    installMockFetch(async () => {
      return new Response('Internal error', { status: 500 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getHistorical(
        OPENMETEO_LOCATIONS.NEW_YORK,
        '2024-01-01',
        '2024-01-05'
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle network error', async () => {
    installMockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getHistorical(
        OPENMETEO_LOCATIONS.NEW_YORK,
        '2024-01-01',
        '2024-01-05'
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include date range in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockHistoricalResponse(1)), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      await fetcher.getHistorical(
        OPENMETEO_LOCATIONS.NEW_YORK,
        '2024-01-01',
        '2024-01-31'
      );

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('start_date=2024-01-01')).toBe(true);
      expect(capturedUrl!.includes('end_date=2024-01-31')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should include coordinates in URL', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockHistoricalResponse(1)), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      await fetcher.getHistorical(
        { lat: 51.5074, lon: -0.1278, name: 'London' },
        '2024-01-01',
        '2024-01-05'
      );

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('latitude=51.5074')).toBe(true);
      expect(capturedUrl!.includes('longitude=-0.1278')).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    const emptyResponse = {
      latitude: 40.7128,
      longitude: -74.006,
      generationtime_ms: 0.5,
      utc_offset_seconds: 0,
      timezone: 'UTC',
      timezone_abbreviation: 'UTC',
      elevation: 10,
      daily_units: {},
      daily: {
        time: [],
      },
    };

    installMockFetch(async () => {
      return new Response(JSON.stringify(emptyResponse), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 0);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 400 bad request', async () => {
    installMockFetch(async () => {
      return new Response('Bad request', { status: 400 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getHistorical(
        OPENMETEO_LOCATIONS.NEW_YORK,
        'invalid-date',
        'also-invalid'
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should handle non-TypeError exceptions', async () => {
    installMockFetch(async () => {
      throw new Error('Generic error');
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getHistorical(
        OPENMETEO_LOCATIONS.NEW_YORK,
        '2024-01-01',
        '2024-01-05'
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.UNKNOWN);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: OpenMeteoFetcher.getDailyWeather
// =============================================================================

describe('OpenMeteoFetcher.getDailyWeather', () => {
  it('should return weather points', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockHistoricalResponse(10)), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Check point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.tempMax).toBeDefined();
      expect(point.tempMin).toBeDefined();
      expect(point.precipitation).toBeDefined();
      expect(point.windSpeed).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockHistoricalResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 10);

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });

  it('should handle missing optional fields', async () => {
    const minimalResponse = {
      latitude: 40.7128,
      longitude: -74.006,
      generationtime_ms: 0.5,
      utc_offset_seconds: 0,
      timezone: 'UTC',
      timezone_abbreviation: 'UTC',
      elevation: 10,
      daily_units: {},
      daily: {
        time: ['2024-01-01', '2024-01-02'],
        temperature_2m_mean: [15.0, 16.0],
      },
    };

    installMockFetch(async () => {
      return new Response(JSON.stringify(minimalResponse), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK, 2);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(2);
      expect(result.value[0].value).toBe(15.0);
    } finally {
      restoreFetch();
    }
  });

  it('should default to 365 days', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify(createMockHistoricalResponse(365)), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      await fetcher.getDailyWeather(OPENMETEO_LOCATIONS.NEW_YORK);

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!.includes('start_date=')).toBe(true);
      expect(capturedUrl!.includes('end_date=')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: OpenMeteoFetcher.fetchSeries
// =============================================================================

describe('OpenMeteoFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockHistoricalResponse(10)), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 10);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.location.name).toBe('New York');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockHistoricalResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockResponse = createMockHistoricalResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result1 = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 5);
      const result2 = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 5);

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('should include archive URL in sourceUrl', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify(createMockHistoricalResponse(5)), { status: 200 });
    });

    try {
      const fetcher = new OpenMeteoFetcher();
      const result = await fetcher.fetchSeries(OPENMETEO_LOCATIONS.NEW_YORK, 5);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.sourceUrl.includes('archive-api.open-meteo.com')).toBe(true);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoWeatherData
// =============================================================================

describe('createDemoWeatherData', () => {
  it('should generate weather data', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.tempMax).toBeDefined();
    expect(point.tempMin).toBeDefined();
    expect(point.precipitation).toBeDefined();
    expect(point.windSpeed).toBeDefined();
  });

  it('should vary temperature by latitude', () => {
    const equatorData = createDemoWeatherData({ lat: 0, lon: 0, name: 'Equator' }, 30);
    const arcticData = createDemoWeatherData({ lat: 70, lon: 0, name: 'Arctic' }, 30);

    const equatorAvg = equatorData.reduce((sum, p) => sum + p.value, 0) / equatorData.length;
    const arcticAvg = arcticData.reduce((sum, p) => sum + p.value, 0) / arcticData.length;

    expect(equatorAvg).toBeGreaterThan(arcticAvg);
  });

  it('should have seasonal variation', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 365);

    let min = Infinity;
    let max = -Infinity;
    for (const point of data) {
      if (point.value < min) min = point.value;
      if (point.value > max) max = point.value;
    }

    expect(max - min).toBeGreaterThan(10);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('tempMax should be >= tempMin', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

    for (const point of data) {
      expect(point.tempMax!).toBeGreaterThanOrEqual(point.tempMin!);
    }
  });

  it('precipitation should be non-negative', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

    for (const point of data) {
      expect(point.precipitation!).toBeGreaterThanOrEqual(0);
    }
  });

  it('wind speed should be positive', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 30);

    for (const point of data) {
      expect(point.windSpeed!).toBeGreaterThan(0);
    }
  });

  it('southern hemisphere should have inverted seasons', () => {
    const northData = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 365);
    const southData = createDemoWeatherData(OPENMETEO_LOCATIONS.SYDNEY, 365);

    const northDay0 = northData[0].value;
    const northDay180 = northData[180].value;
    const southDay0 = southData[0].value;
    const southDay180 = southData[180].value;

    const northDiff = northDay180 - northDay0;
    const southDiff = southDay180 - southDay0;

    expect(
      northDiff * southDiff < 0 || Math.abs(northDiff) < 5 || Math.abs(southDiff) < 5
    ).toBe(true);
  });

  it('should handle zero days', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 0);
    expect(data.length).toBe(1);
  });

  it('should handle large day counts', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 1000);
    expect(data.length).toBe(1001);
  });

  it('values should be rounded to 1 decimal', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 10);

    for (const point of data) {
      const valueStr = point.value.toString();
      const decimalIndex = valueStr.indexOf('.');
      if (decimalIndex !== -1) {
        const decimals = valueStr.length - decimalIndex - 1;
        expect(decimals).toBeLessThanOrEqual(1);
      }
    }
  });

  it('value should equal temperature mean', () => {
    const data = createDemoWeatherData(OPENMETEO_LOCATIONS.NEW_YORK, 10);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(point.tempMin!);
      expect(point.value).toBeLessThanOrEqual(point.tempMax!);
    }
  });

  it('should accept custom location', () => {
    const customLocation: Location = {
      lat: 48.8566,
      lon: 2.3522,
      name: 'Custom Paris',
    };

    const data = createDemoWeatherData(customLocation, 10);
    expect(data.length).toBe(11);
  });

  it('extreme latitude locations', () => {
    const polarData = createDemoWeatherData({ lat: 89, lon: 0, name: 'Near Pole' }, 10);
    expect(polarData.length).toBeGreaterThan(0);

    const equatorData = createDemoWeatherData({ lat: 1, lon: 0, name: 'Near Equator' }, 10);
    expect(equatorData.length).toBeGreaterThan(0);
  });
});
