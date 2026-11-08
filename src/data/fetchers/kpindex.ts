/**
 * Kp Geomagnetic Index Fetcher
 * Data from GFZ Potsdam (kp.gfz-potsdam.de). No API key required.
 * Kp index measures geomagnetic disturbances (0-9 scale).
 * Goes back to 1932, 3-hourly resolution.
 * @see https://kp.gfz-potsdam.de/
 */
import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number; // Kp index (0-9)
}

export interface FetchResult {
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

interface KpRecord {
  datetime: string; // ISO string
  Kp: number;
}

export class KpIndexFetcher {
  private readonly baseUrl = 'https://kp.gfz.de/app/json/';

  async fetchSeries(years: number = 5): Promise<Result<FetchResult, ApiError>> {
    const end = new Date();
    const start = new Date(end.getTime() - years * 365.25 * 24 * 60 * 60 * 1000);
    const fmt = (d: Date) => d.toISOString().replace('.000Z', 'Z');
    const url = `${this.baseUrl}?start=${fmt(start)}&end=${fmt(end)}&index=Kp`;
    const fetchedAt = timestamp(Date.now());

    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)' },
      });

      if (!response.ok) {
        return err(apiError(
          response.status === 429 ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `Kp Index API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: response.status === 429 || response.status >= 500 }
        ));
      }

      const data = await response.json() as KpRecord[] | { kp: KpRecord[] } | { Kp: number[]; datetime: string[] };
      const now = Date.now();
      const ingestTime = timestamp(now);
      const points: TimeSeriesPoint[] = [];

      // Handle different possible response shapes
      let records: KpRecord[] = [];
      if (Array.isArray(data)) {
        records = data as KpRecord[];
      } else if ('kp' in data && Array.isArray((data as { kp: KpRecord[] }).kp)) {
        records = (data as { kp: KpRecord[] }).kp;
      } else if ('datetime' in data && 'Kp' in data) {
        const d = data as { datetime: string[]; Kp: number[] };
        records = d.datetime.map((dt, i) => ({ datetime: dt, Kp: d.Kp[i]! }));
      }

      for (const rec of records) {
        if (!rec.datetime || rec.Kp == null || isNaN(rec.Kp)) continue;
        const d = new Date(rec.datetime);
        if (isNaN(d.getTime())) continue;
        points.push({ eventTime: timestamp(d.getTime()), ingestTime, value: rec.Kp });
      }

      // Downsample: daily max (to keep data manageable)
      const byDay = new Map<string, number>();
      for (const p of points) {
        const d = new Date(p.eventTime);
        const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
        const prev = byDay.get(key) ?? 0;
        if (!byDay.has(key) || p.value > prev) byDay.set(key, p.value);
      }

      const daily: TimeSeriesPoint[] = [];
      for (const [key, val] of byDay) {
        const [y, m, d] = key.split('-').map(Number);
        const dt = new Date(Date.UTC(y!, m!, d!));
        daily.push({ eventTime: timestamp(dt.getTime()), ingestTime, value: val });
      }
      daily.sort((a, b) => a.eventTime - b.eventTime);

      const dataHash = await sha256(JSON.stringify({ source: 'kp_index', points: daily.map(p => ({ t: p.eventTime, v: p.value })) }));
      return ok({ points: daily, dataHash, fetchedAt, sourceUrl: url });
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN, error instanceof Error ? error.message : 'Unknown error', { retryable: isNetworkError }));
    }
  }
}

export function createDemoKpData(years: number = 5): TimeSeriesPoint[] {
  const now = Date.now();
  const start = now - years * 365 * 24 * 60 * 60 * 1000;
  const days = years * 365;
  const points: TimeSeriesPoint[] = [];
  // Kp has an 11-year solar cycle. Values 0-9, typically quiet (0-2), storms (5+)
  for (let i = 0; i <= days; i++) {
    const t = start + i * 24 * 60 * 60 * 1000;
    // Base quiet level + solar cycle modulation + random storms
    const solarCyclePhase = (i / (365 * 11)) * 2 * Math.PI;
    const solarActivity = 1.5 + 1.5 * Math.sin(solarCyclePhase);
    const isStorm = Math.random() < 0.03; // 3% chance of geomagnetic storm
    const stormLevel = isStorm ? Math.random() * 4 + 3 : 0;
    const quiet = Math.random() * solarActivity;
    const kp = Math.min(9, Math.max(0, Math.round((quiet + stormLevel) * 10) / 10));
    points.push({ eventTime: timestamp(t), ingestTime: timestamp(now), value: kp });
  }
  return points;
}
