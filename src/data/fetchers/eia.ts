/**
 * EIA (U.S. Energy Information Administration) Fetcher
 * Electricity generation by fuel type, monthly, back to 2001.
 * Requires a free API key: https://www.eia.gov/opendata/register.php
 *
 * Fuel type codes: SUN, WND, NG, COW, NUC, HYC, AOR (total)
 */
import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number; // thousand megawatthours
}

export interface FetchResult {
  fuelType: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

interface EIADataPoint {
  period: string; // "2023-10"
  generation: number | null;
  'generation-units': string;
}

interface EIAResponse {
  response: {
    data: EIADataPoint[];
    total: number;
  };
}

export const EIA_FUEL_TYPES: Record<string, string> = {
  'SUN': 'Solar',
  'WND': 'Wind',
  'NG': 'Natural Gas',
  'COW': 'Coal',
  'NUC': 'Nuclear',
  'HYC': 'Hydro',
  'AOR': 'All Renewables',
};

export class EIAFetcher {
  async fetchSeries(fuelType: string, apiKey: string, startYear: number = 2001): Promise<Result<FetchResult, ApiError>> {
    const start = `${startYear}-01`;
    const url = new URL('https://api.eia.gov/v2/electricity/electric-power-operational-data/data/');
    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('frequency', 'monthly');
    url.searchParams.append('data[]', 'generation');
    url.searchParams.append('facets[fueltypeid][]', fuelType);
    url.searchParams.set('start', start);
    url.searchParams.append('sort[0][column]', 'period');
    url.searchParams.append('sort[0][direction]', 'asc');
    url.searchParams.set('offset', '0');
    url.searchParams.set('length', '5000');

    const sourceUrl = url.toString();
    const fetchedAt = timestamp(Date.now());

    try {
      const response = await fetch(sourceUrl, {
        headers: { 'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)' },
      });

      if (!response.ok) {
        return err(apiError(
          response.status === 429 ? ApiErrorCode.RATE_LIMITED : response.status === 403 ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.UNKNOWN,
          `EIA API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: response.status === 429 || response.status >= 500 }
        ));
      }

      const data = await response.json() as EIAResponse;
      const now = Date.now();
      const ingestTime = timestamp(now);

      // Aggregate by period (sum across all sectors/locations)
      const byPeriod = new Map<string, number>();
      for (const row of data.response.data) {
        if (row.generation == null || isNaN(row.generation)) continue;
        const existing = byPeriod.get(row.period) ?? 0;
        byPeriod.set(row.period, existing + row.generation);
      }

      const points: TimeSeriesPoint[] = [];
      for (const [period, value] of byPeriod) {
        // period = "YYYY-MM"
        const [year, month] = period.split('-').map(Number);
        if (!year || !month) continue;
        const eventDate = new Date(Date.UTC(year, month - 1, 1));
        points.push({ eventTime: timestamp(eventDate.getTime()), ingestTime, value });
      }

      points.sort((a, b) => a.eventTime - b.eventTime);

      const dataHash = await sha256(JSON.stringify({ source: 'eia', fuelType, points: points.map(p => ({ t: p.eventTime, v: p.value })) }));
      return ok({ fuelType, points, dataHash, fetchedAt, sourceUrl: `https://api.eia.gov/v2/electricity/electric-power-operational-data/data/` });
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN, error instanceof Error ? error.message : 'Unknown error', { retryable: isNetworkError }));
    }
  }
}

export function createDemoEIAData(fuelType: string): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];
  // Approximate 2024 monthly US generation values (thousand MWh) per fuel type
  const baselines: Record<string, number> = {
    'NG': 115000, 'COW': 60000, 'NUC': 70000, 'WND': 35000, 'SUN': 15000, 'HYC': 25000, 'AOR': 55000,
  };
  const base = baselines[fuelType] ?? 50000;
  // Generate ~24 years of monthly data starting 2001
  const startDate = new Date('2001-01-01');
  const monthCount = Math.floor((now - startDate.getTime()) / (30 * 24 * 60 * 60 * 1000));

  for (let i = 0; i < monthCount; i++) {
    const d = new Date(startDate.getTime());
    d.setMonth(d.getMonth() + i);
    const yearProgress = i / 12;
    // Growth trends differ by fuel type
    const trendMultiplier = fuelType === 'SUN' ? 1 + yearProgress * 0.35 : fuelType === 'WND' ? 1 + yearProgress * 0.15 : fuelType === 'COW' ? 1 - yearProgress * 0.02 : 1 + yearProgress * 0.005;
    const seasonal = fuelType === 'SUN' ? Math.sin((d.getUTCMonth() / 12) * 2 * Math.PI + Math.PI / 2) * 0.3 : Math.sin((d.getUTCMonth() / 12) * 2 * Math.PI) * 0.1;
    const noise = (Math.random() - 0.5) * 0.05;
    const value = base * trendMultiplier * (1 + seasonal + noise);
    points.push({ eventTime: timestamp(d.getTime()), ingestTime: timestamp(now), value: Math.round(value) });
  }
  return points;
}
