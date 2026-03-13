/**
 * NYC MTA Daily Ridership Fetcher
 * Data from data.ny.gov Socrata API. No API key required.
 * Covers subway, bus, LIRR, Metro-North ridership since 2020.
 * @see https://data.ny.gov/Transportation/MTA-Daily-Ridership-Data-Beginning-2020/vxuj-8kew
 */
import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

export type MTASeries = 'subway' | 'bus' | 'lirr' | 'metro_north' | 'bridges_tunnels';

export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number; // ridership count
}

export interface FetchResult {
  series: MTASeries;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// Socrata field names (lowercased, spaces replaced with underscores)
const FIELD_MAP: Record<MTASeries, string> = {
  subway: 'subways_total_estimated_ridership',
  bus: 'buses_total_estimated_ridership',
  lirr: 'lirr_total_estimated_ridership',
  metro_north: 'metro_north_total_estimated_ridership',
  bridges_tunnels: 'bridges_and_tunnels_total_traffic',
};

interface MTARecord {
  date: string; // "2020-03-01T00:00:00.000"
  [key: string]: string | number | null;
}

export class MTAFetcher {
  private readonly baseUrl = 'https://data.ny.gov/resource/vxuj-8kew.json';

  async fetchSeries(series: MTASeries = 'subway', limit: number = 2000): Promise<Result<FetchResult, ApiError>> {
    const field = FIELD_MAP[series];
    const url = `${this.baseUrl}?$select=date,${field}&$limit=${limit}&$order=date+ASC&$where=${field}+IS+NOT+NULL`;
    const fetchedAt = timestamp(Date.now());

    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)' },
      });

      if (!response.ok) {
        return err(apiError(
          response.status === 429 ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `MTA Socrata API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: response.status === 429 || response.status >= 500 }
        ));
      }

      const data = await response.json() as MTARecord[];
      const now = Date.now();
      const ingestTime = timestamp(now);

      const points: TimeSeriesPoint[] = [];
      for (const row of data) {
        const rawDate = row['date'] as string;
        const rawValue = row[field];
        if (!rawDate || rawValue == null) continue;
        const val = typeof rawValue === 'string' ? parseFloat(rawValue) : rawValue;
        if (isNaN(val as number)) continue;
        const d = new Date(rawDate);
        if (isNaN(d.getTime())) continue;
        points.push({ eventTime: timestamp(d.getTime()), ingestTime, value: val as number });
      }

      points.sort((a, b) => a.eventTime - b.eventTime);
      const dataHash = await sha256(JSON.stringify({ source: 'nyc_mta', series, points: points.map(p => ({ t: p.eventTime, v: p.value })) }));
      return ok({ series, points, dataHash, fetchedAt, sourceUrl: url });
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN, error instanceof Error ? error.message : 'Unknown error', { retryable: isNetworkError }));
    }
  }
}

export function createDemoMTAData(series: MTASeries = 'subway'): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];
  const start = new Date('2020-03-01').getTime();
  const bases: Record<MTASeries, number> = {
    subway: 3_500_000, bus: 1_800_000, lirr: 280_000, metro_north: 250_000, bridges_tunnels: 700_000,
  };
  const base = bases[series] ?? 1_000_000;
  const days = Math.floor((now - start) / (24 * 60 * 60 * 1000));
  let ridership = base * 0.1; // COVID crash starting point

  for (let i = 0; i <= days; i++) {
    const d = new Date(start + i * 24 * 60 * 60 * 1000);
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    // Recovery curve: from 10% to ~70% pre-pandemic over ~2 years
    const recoveryFrac = Math.min(1, i / 730);
    const target = base * (0.1 + 0.6 * recoveryFrac);
    ridership = ridership * 0.95 + target * 0.05 + (Math.random() - 0.5) * base * 0.02;
    points.push({ eventTime: timestamp(d.getTime()), ingestTime: timestamp(now), value: Math.round(ridership) });
  }
  return points;
}
