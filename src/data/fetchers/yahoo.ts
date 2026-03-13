/**
 * Yahoo Finance Fetcher
 * Uses the v8 chart JSON API (no crumb/cookie required).
 * Supports symbols: GC=F, SI=F, CL=F, BZ=F, ^GSPC, ^TNX, DX-Y.NYB, ^VIX
 */
import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
}

export interface FetchResult {
  symbol: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

interface YahooChartResult {
  timestamp: number[];
  indicators: {
    quote: Array<{ close: (number | null)[] }>;
  };
}

interface YahooChartResponse {
  chart: {
    result: YahooChartResult[] | null;
    error: { code: string; description: string } | null;
  };
}

export class YahooFinanceFetcher {
  async fetchSeries(symbol: string, days: number = 365): Promise<Result<FetchResult, ApiError>> {
    const range = days <= 30 ? '1mo' : days <= 90 ? '3mo' : days <= 180 ? '6mo' : days <= 365 ? '1y' : days <= 730 ? '2y' : '5y';
    const sourceUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;
    const fetchedAt = timestamp(Date.now());

    try {
      const response = await fetch(sourceUrl, {
        headers: { 'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)' },
      });

      if (!response.ok) {
        return err(apiError(
          response.status === 429 ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `Yahoo Finance API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: response.status === 429 || response.status >= 500 }
        ));
      }

      const data = await response.json() as YahooChartResponse;
      if (data.chart.error) {
        return err(apiError(ApiErrorCode.UNKNOWN, data.chart.error.description, { retryable: false }));
      }

      const result = data.chart.result?.[0];
      if (!result) return err(apiError(ApiErrorCode.UNKNOWN, 'No data returned', { retryable: false }));

      const { timestamp: timestamps, indicators } = result;
      const closes = indicators.quote[0]?.close ?? [];
      const now = Date.now();
      const ingestTime = timestamp(now);

      const points: TimeSeriesPoint[] = [];
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        const val = closes[i];
        if (ts == null || val == null || isNaN(val)) continue;
        points.push({ eventTime: timestamp(ts * 1000), ingestTime, value: val });
      }

      points.sort((a, b) => a.eventTime - b.eventTime);

      const dataHash = await sha256(JSON.stringify({ source: 'yahoo_finance', symbol, points: points.map(p => ({ t: p.eventTime, v: p.value })) }));
      return ok({ symbol, points, dataHash, fetchedAt, sourceUrl });
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN, error instanceof Error ? error.message : 'Unknown error', { retryable: isNetworkError }));
    }
  }
}

export function createDemoYahooData(symbol: string, days: number = 365): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];
  // Base prices for different symbols
  const bases: Record<string, number> = {
    'GC=F': 2000, 'SI=F': 25, 'CL=F': 80, 'BZ=F': 82,
    '^GSPC': 4500, '^TNX': 4.3, 'DX-Y.NYB': 103, '^VIX': 18,
  };
  const base = bases[symbol] ?? 100;
  const vol = base * 0.015;
  let price = base;

  for (let i = days; i >= 0; i--) {
    const eventDate = new Date(now - i * 24 * 60 * 60 * 1000);
    // Skip weekends
    const dow = eventDate.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    price = price + (Math.random() - 0.48) * vol;
    if (price < base * 0.5) price = base * 0.5;
    points.push({ eventTime: timestamp(eventDate.getTime()), ingestTime: timestamp(now), value: Math.round(price * 100) / 100 });
  }
  return points;
}
