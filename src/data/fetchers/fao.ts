/**
 * FAO FAOSTAT Fetcher
 * Annual agricultural commodity producer prices from the UN Food and Agriculture Organization.
 * No API key required. Annual data going back to ~1990.
 * @see https://fenix.fao.org/faostat/api/v1/
 */
import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number; // USD per tonne
}

export interface FetchResult {
  commodity: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// FAO commodity item codes for producer prices (element 5532)
export const FAO_COMMODITIES: Record<string, { code: number; label: string }> = {
  wheat:   { code: 15,   label: 'Wheat' },
  maize:   { code: 56,   label: 'Maize (Corn)' },
  rice:    { code: 27,   label: 'Rice, paddy' },
  coffee:  { code: 667,  label: 'Coffee, green' },
  cocoa:   { code: 661,  label: 'Cocoa beans' },
  sugar:   { code: 161,  label: 'Sugar cane' },
  soybean: { code: 236,  label: 'Soybeans' },
};

interface FAORecord {
  Year: string;
  Value: string | number | null;
  Item: string;
  Element: string;
}

interface FAOResponse {
  data: FAORecord[];
}

export class FAOFetcher {
  private readonly baseUrl = 'https://fenix.fao.org/faostat/api/v1/en/data/PP';

  async fetchSeries(commodity: keyof typeof FAO_COMMODITIES = 'wheat', startYear: number = 1991): Promise<Result<FetchResult, ApiError>> {
    const def = FAO_COMMODITIES[commodity];
    if (!def) return err(apiError(ApiErrorCode.UNKNOWN, `Unknown commodity: ${String(commodity)}`, { retryable: false }));

    const currentYear = new Date().getFullYear();
    const url = `${this.baseUrl}?area=5000&element=5532&item=${def.code}&year=${startYear}%3A${currentYear}&output_type=objects&limit=2000`;
    const fetchedAt = timestamp(Date.now());

    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)' },
      });

      if (!response.ok) {
        return err(apiError(
          response.status === 429 ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `FAO FAOSTAT API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: response.status === 429 || response.status >= 500 }
        ));
      }

      const data = await response.json() as FAOResponse;
      const now = Date.now();
      const ingestTime = timestamp(now);
      const points: TimeSeriesPoint[] = [];

      for (const row of data.data) {
        if (!row.Year || row.Value == null) continue;
        const year = parseInt(row.Year, 10);
        if (isNaN(year)) continue;
        const val = typeof row.Value === 'string' ? parseFloat(row.Value) : row.Value;
        if (val == null || isNaN(val) || val <= 0) continue;
        const eventDate = new Date(Date.UTC(year, 0, 1));
        points.push({ eventTime: timestamp(eventDate.getTime()), ingestTime, value: val });
      }

      points.sort((a, b) => a.eventTime - b.eventTime);
      const dataHash = await sha256(JSON.stringify({ source: 'fao_faostat', commodity, points: points.map(p => ({ t: p.eventTime, v: p.value })) }));
      return ok({ commodity: commodity as string, points, dataHash, fetchedAt, sourceUrl: url });
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN, error instanceof Error ? error.message : 'Unknown error', { retryable: isNetworkError }));
    }
  }
}

// Demo data: realistic commodity price trajectories
export function createDemoFAOData(commodity: string): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];
  const start = new Date('1991-01-01');
  const years = Math.floor((now - start.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
  const bases: Record<string, number> = {
    wheat: 180, maize: 150, rice: 300, coffee: 1800, cocoa: 1400, sugar: 30, soybean: 350,
  };
  const base = bases[commodity] ?? 200;
  let price = base;

  for (let i = 0; i < years; i++) {
    const d = new Date(start.getTime());
    d.setFullYear(d.getFullYear() + i);
    const trend = 1 + i * 0.02; // ~2% annual price inflation trend
    const cycle = 1 + 0.15 * Math.sin((i / 7) * 2 * Math.PI); // ~7-year commodity cycle
    const shock = Math.random() < 0.1 ? 1 + (Math.random() - 0.3) * 0.5 : 1; // occasional price shocks
    price = base * trend * cycle * shock;
    points.push({ eventTime: timestamp(d.getTime()), ingestTime: timestamp(now), value: Math.round(price) });
  }
  return points;
}
