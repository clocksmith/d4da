/**
 * World Bank Data Fetcher
 *
 * Fetches global economic and development indicators from the World Bank API.
 * Public domain data, no API key required.
 *
 * Available datasets:
 * - GDP (current, per capita, growth rate)
 * - Trade flows (imports, exports)
 * - Population demographics
 * - Inflation rates
 * - Commodity prices
 *
 * Use cases:
 * - Emerging market analysis
 * - Global macro correlations
 * - Development trend tracking
 *
 * @see https://datahelpdesk.worldbank.org/knowledgebase/articles/889392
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
  country?: string;
  countryCode?: string;
  indicator?: string;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  indicatorId: string;
  indicatorName: string;
  countryCode: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

/** World Bank API data point. */
interface WBDataPoint {
  indicator: { id: string; value: string };
  country: { id: string; value: string };
  countryiso3code: string;
  date: string;
  value: number | null;
  unit: string;
  obs_status: string;
  decimal: number;
}

/** World Bank API response. */
type WBResponse = [
  { page: number; pages: number; per_page: string; total: number },
  WBDataPoint[] | null
];

// =============================================================================
// World Bank Fetcher
// =============================================================================

/**
 * World Bank API client for global economic indicators.
 * No authentication required.
 */
export class WorldBankFetcher {
  private readonly baseUrl = 'https://api.worldbank.org/v2';

  /**
   * Fetch indicator data for a country.
   * @param countryCode - ISO 3166-1 alpha-2 country code (e.g., 'US', 'CN', 'WLD' for world)
   * @param indicatorId - World Bank indicator ID (e.g., 'NY.GDP.MKTP.CD')
   * @param startYear - Start year
   * @param endYear - End year
   */
  async getIndicator(
    countryCode: string,
    indicatorId: string,
    startYear?: number,
    endYear?: number
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const currentYear = new Date().getFullYear();
    const start = startYear ?? currentYear - 30;
    const end = endYear ?? currentYear;

    const url = `${this.baseUrl}/country/${countryCode}/indicator/${indicatorId}?format=json&date=${start}:${end}&per_page=1000`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `World Bank API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as WBResponse;
      const [metadata, results] = data;

      if (!results || results.length === 0) {
        return ok([]);
      }

      const ingestTime = timestamp(Date.now());
      const points: TimeSeriesPoint[] = [];

      for (const obs of results) {
        if (obs.value === null) continue;

        // World Bank dates are just years
        const year = parseInt(obs.date);
        const eventDate = new Date(year, 0, 1);

        points.push({
          eventTime: timestamp(eventDate.getTime()),
          ingestTime,
          value: obs.value,
          country: obs.country.value,
          countryCode: obs.countryiso3code,
          indicator: obs.indicator.id,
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
   * Fetch indicator data for multiple countries.
   * @param countryCodes - Array of country codes
   * @param indicatorId - World Bank indicator ID
   * @param startYear - Start year
   * @param endYear - End year
   */
  async getIndicatorMultiCountry(
    countryCodes: string[],
    indicatorId: string,
    startYear?: number,
    endYear?: number
  ): Promise<Result<Map<string, TimeSeriesPoint[]>, ApiError>> {
    const results = new Map<string, TimeSeriesPoint[]>();

    // World Bank API supports semicolon-separated countries
    const countryParam = countryCodes.join(';');
    const currentYear = new Date().getFullYear();
    const start = startYear ?? currentYear - 30;
    const end = endYear ?? currentYear;

    const url = `${this.baseUrl}/country/${countryParam}/indicator/${indicatorId}?format=json&date=${start}:${end}&per_page=5000`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `World Bank API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = (await response.json()) as WBResponse;
      const [metadata, observations] = data;

      if (!observations || observations.length === 0) {
        return ok(results);
      }

      const ingestTime = timestamp(Date.now());

      // Group by country
      for (const obs of observations) {
        if (obs.value === null) continue;

        const year = parseInt(obs.date);
        const eventDate = new Date(year, 0, 1);

        const point: TimeSeriesPoint = {
          eventTime: timestamp(eventDate.getTime()),
          ingestTime,
          value: obs.value,
          country: obs.country.value,
          countryCode: obs.countryiso3code,
          indicator: obs.indicator.id,
        };

        const countryCode = obs.country.id;
        if (!results.has(countryCode)) {
          results.set(countryCode, []);
        }
        results.get(countryCode)!.push(point);
      }

      // Sort each country's data
      for (const points of results.values()) {
        points.sort((a, b) => a.eventTime - b.eventTime);
      }

      return ok(results);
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
   * Fetch GDP data for a country.
   */
  async getGDP(
    countryCode: string = 'WLD',
    startYear?: number,
    endYear?: number
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    return this.getIndicator(countryCode, 'NY.GDP.MKTP.CD', startYear, endYear);
  }

  /**
   * Fetch GDP per capita for a country.
   */
  async getGDPPerCapita(
    countryCode: string = 'WLD',
    startYear?: number,
    endYear?: number
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    return this.getIndicator(countryCode, 'NY.GDP.PCAP.CD', startYear, endYear);
  }

  /**
   * Fetch GDP growth rate for a country.
   */
  async getGDPGrowth(
    countryCode: string = 'WLD',
    startYear?: number,
    endYear?: number
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    return this.getIndicator(countryCode, 'NY.GDP.MKTP.KD.ZG', startYear, endYear);
  }

  /**
   * Fetch inflation rate (consumer prices) for a country.
   */
  async getInflation(
    countryCode: string = 'WLD',
    startYear?: number,
    endYear?: number
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    return this.getIndicator(countryCode, 'FP.CPI.TOTL.ZG', startYear, endYear);
  }

  /**
   * Fetch population for a country.
   */
  async getPopulation(
    countryCode: string = 'WLD',
    startYear?: number,
    endYear?: number
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    return this.getIndicator(countryCode, 'SP.POP.TOTL', startYear, endYear);
  }

  /**
   * Fetch trade balance (exports - imports) for a country.
   */
  async getTradeBalance(
    countryCode: string,
    startYear?: number,
    endYear?: number
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    // Fetch exports and imports, calculate balance
    const [exportsResult, importsResult] = await Promise.all([
      this.getIndicator(countryCode, 'NE.EXP.GNFS.CD', startYear, endYear),
      this.getIndicator(countryCode, 'NE.IMP.GNFS.CD', startYear, endYear),
    ]);

    if (!exportsResult.ok) return exportsResult;
    if (!importsResult.ok) return importsResult;

    const exports = exportsResult.value;
    const imports = importsResult.value;

    // Create a map of imports by timestamp for quick lookup
    const importsByTime = new Map<number, number>();
    for (const imp of imports) {
      importsByTime.set(imp.eventTime, imp.value);
    }

    // Calculate balance
    const points: TimeSeriesPoint[] = [];
    for (const exp of exports) {
      const impValue = importsByTime.get(exp.eventTime);
      if (impValue !== undefined) {
        points.push({
          ...exp,
          value: exp.value - impValue,
          indicator: 'TRADE_BALANCE',
        });
      }
    }

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   */
  async fetchSeries(
    indicatorType: 'gdp' | 'gdp_per_capita' | 'gdp_growth' | 'inflation' | 'population' | 'trade_balance',
    params: {
      countryCode?: string;
      startYear?: number;
      endYear?: number;
    } = {}
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const countryCode = params.countryCode ?? 'WLD';

    let pointsResult: Result<TimeSeriesPoint[], ApiError>;
    let indicatorId: string;
    let indicatorName: string;

    switch (indicatorType) {
      case 'gdp':
        indicatorId = 'NY.GDP.MKTP.CD';
        indicatorName = 'GDP (current US$)';
        pointsResult = await this.getGDP(countryCode, params.startYear, params.endYear);
        break;

      case 'gdp_per_capita':
        indicatorId = 'NY.GDP.PCAP.CD';
        indicatorName = 'GDP per capita (current US$)';
        pointsResult = await this.getGDPPerCapita(countryCode, params.startYear, params.endYear);
        break;

      case 'gdp_growth':
        indicatorId = 'NY.GDP.MKTP.KD.ZG';
        indicatorName = 'GDP growth (annual %)';
        pointsResult = await this.getGDPGrowth(countryCode, params.startYear, params.endYear);
        break;

      case 'inflation':
        indicatorId = 'FP.CPI.TOTL.ZG';
        indicatorName = 'Inflation, consumer prices (annual %)';
        pointsResult = await this.getInflation(countryCode, params.startYear, params.endYear);
        break;

      case 'population':
        indicatorId = 'SP.POP.TOTL';
        indicatorName = 'Population, total';
        pointsResult = await this.getPopulation(countryCode, params.startYear, params.endYear);
        break;

      case 'trade_balance':
        indicatorId = 'TRADE_BALANCE';
        indicatorName = 'Trade Balance (Exports - Imports)';
        pointsResult = await this.getTradeBalance(countryCode, params.startYear, params.endYear);
        break;

      default:
        return err(apiError(
          ApiErrorCode.UNKNOWN,
          `Unknown indicator type: ${indicatorType}`,
          { retryable: false }
        ));
    }

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;
    const sourceUrl = `https://data.worldbank.org/indicator/${indicatorId}?locations=${countryCode}`;

    // Compute hash for attestation
    const dataForHash = JSON.stringify({
      indicatorId,
      countryCode,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      indicatorId,
      indicatorName,
      countryCode,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Indicators
// =============================================================================

/** Well-known World Bank indicator IDs. */
export const WORLDBANK_INDICATORS = {
  // GDP
  GDP: 'NY.GDP.MKTP.CD',                    // GDP (current US$)
  GDP_PER_CAPITA: 'NY.GDP.PCAP.CD',         // GDP per capita (current US$)
  GDP_GROWTH: 'NY.GDP.MKTP.KD.ZG',          // GDP growth (annual %)
  GDP_PPP: 'NY.GDP.MKTP.PP.CD',             // GDP, PPP (current international $)

  // Trade
  EXPORTS: 'NE.EXP.GNFS.CD',                // Exports of goods and services (current US$)
  IMPORTS: 'NE.IMP.GNFS.CD',                // Imports of goods and services (current US$)
  TRADE_PERCENT_GDP: 'NE.TRD.GNFS.ZS',      // Trade (% of GDP)

  // Inflation & Prices
  INFLATION_CPI: 'FP.CPI.TOTL.ZG',          // Inflation, consumer prices (annual %)
  INFLATION_GDP_DEFLATOR: 'NY.GDP.DEFL.KD.ZG', // Inflation, GDP deflator (annual %)

  // Population & Demographics
  POPULATION: 'SP.POP.TOTL',                // Population, total
  POPULATION_GROWTH: 'SP.POP.GROW',         // Population growth (annual %)
  URBAN_POPULATION: 'SP.URB.TOTL.IN.ZS',    // Urban population (% of total)

  // Employment
  UNEMPLOYMENT: 'SL.UEM.TOTL.ZS',           // Unemployment, total (% of total labor force)
  LABOR_FORCE: 'SL.TLF.TOTL.IN',            // Labor force, total

  // Finance
  FDI_INFLOWS: 'BX.KLT.DINV.CD.WD',         // Foreign direct investment, net inflows (BoP, current US$)
  EXTERNAL_DEBT: 'DT.DOD.DECT.CD',          // External debt stocks, total (DOD, current US$)
} as const;

/** Major economies and regions for World Bank data. */
export const WORLDBANK_COUNTRIES = {
  // Major economies
  WORLD: 'WLD',
  USA: 'US',
  CHINA: 'CN',
  JAPAN: 'JP',
  GERMANY: 'DE',
  UK: 'GB',
  FRANCE: 'FR',
  INDIA: 'IN',
  BRAZIL: 'BR',
  CANADA: 'CA',
  RUSSIA: 'RU',

  // Regional aggregates
  EURO_AREA: 'EMU',
  EAST_ASIA_PACIFIC: 'EAS',
  EUROPE_CENTRAL_ASIA: 'ECS',
  LATIN_AMERICA: 'LCN',
  MIDDLE_EAST_NORTH_AFRICA: 'MEA',
  NORTH_AMERICA: 'NAC',
  SOUTH_ASIA: 'SAS',
  SUB_SAHARAN_AFRICA: 'SSF',

  // Income groups
  HIGH_INCOME: 'HIC',
  UPPER_MIDDLE_INCOME: 'UMC',
  LOWER_MIDDLE_INCOME: 'LMC',
  LOW_INCOME: 'LIC',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo World Bank data for development.
 */
export function createDemoWorldBankData(
  indicatorType: 'gdp' | 'gdp_growth' | 'inflation' | 'population',
  years: number = 30
): TimeSeriesPoint[] {
  const now = Date.now();
  const currentYear = new Date().getFullYear();
  const points: TimeSeriesPoint[] = [];

  for (let i = years; i >= 0; i--) {
    const year = currentYear - i;
    const eventTime = timestamp(new Date(year, 0, 1).getTime());

    let value: number;

    switch (indicatorType) {
      case 'gdp': {
        // Global GDP growing from ~$50T to ~$100T over 30 years
        const gdpBase = 50e12;
        const gdpGrowth = Math.pow(1.035, years - i);
        value = gdpBase * gdpGrowth * (1 + (Math.random() - 0.5) * 0.05);
        break;
      }

      case 'gdp_growth': {
        // GDP growth typically 2-5% with occasional recessions
        const isRecession = (years - i) % 10 === 8;  // Recession every ~10 years
        value = isRecession ? -2 + Math.random() * 2 : 2.5 + Math.random() * 3;
        break;
      }

      case 'inflation':
        // Inflation typically 1-4% with occasional spikes
        value = 2 + Math.sin((years - i) * 0.3) * 1.5 + Math.random() * 1;
        break;

      case 'population': {
        // World population growing from ~6B to ~8B
        const popBase = 6e9;
        const popGrowth = Math.pow(1.012, years - i);
        value = popBase * popGrowth;
        break;
      }

      default:
        value = Math.random() * 100;
    }

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: indicatorType === 'gdp' || indicatorType === 'population'
        ? Math.round(value)
        : Math.round(value * 100) / 100,
      country: 'World',
      countryCode: 'WLD',
    });
  }

  return points;
}
