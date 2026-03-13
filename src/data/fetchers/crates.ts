/**
 * Crates.io API Fetcher
 *
 * Fetches Rust package download statistics from the crates.io API.
 * No API key required, but a valid User-Agent header is required.
 *
 * @see https://crates.io/data-access
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Crates.io version download data point. */
interface CratesVersionDownload {
  version: string;
  downloads: number;
  date: string;  // YYYY-MM-DD
}

/** Crates.io downloads API response. */
interface CratesDownloadsResponse {
  version_downloads: CratesVersionDownload[];
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;  // Downloads per day (aggregated across all versions)
}

/** Fetch result with attestation data. */
export interface FetchResult {
  crateName: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Crates Fetcher
// =============================================================================

/**
 * Crates.io API client for fetching Rust package download statistics.
 * Aggregates per-version daily download counts into a single time series.
 *
 * Note: Crates.io requires a valid User-Agent header identifying the application.
 * The API returns ~90 days of per-version daily download data.
 */
export class CratesFetcher {
  private readonly baseUrl = 'https://crates.io/api/v1/crates';
  private readonly userAgent = 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)';

  /**
   * Fetch download data for a crate.
   * @param crateName - Crate name (e.g., 'tokio', 'serde')
   * @returns Result with raw downloads data or API error
   */
  async getDownloads(
    crateName: string
  ): Promise<Result<CratesDownloadsResponse, ApiError>> {
    const url = `${this.baseUrl}/${encodeURIComponent(crateName)}/downloads`;

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': this.userAgent,
          'Accept': 'application/json',
        },
      });

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `Crates.io API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as CratesDownloadsResponse;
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
   * Fetch and hash a complete daily download series for attestation.
   * Aggregates all version downloads into a single per-day total.
   * @param crateName - Rust crate name (e.g., 'tokio', 'serde', 'axum')
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    crateName: string
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `${this.baseUrl}/${encodeURIComponent(crateName)}/downloads`;

    const downloadsResult = await this.getDownloads(crateName);

    if (!downloadsResult.ok) {
      return downloadsResult;
    }

    const now = Date.now();
    const dailyTotals = new Map<string, number>();

    // Aggregate downloads by date across all versions
    for (const vd of downloadsResult.value.version_downloads) {
      const date = vd.date;
      const current = dailyTotals.get(date) ?? 0;
      dailyTotals.set(date, current + vd.downloads);
    }

    // Convert to time series points
    const points: TimeSeriesPoint[] = [];
    for (const [date, downloads] of dailyTotals.entries()) {
      const eventDate = new Date(date);
      if (isNaN(eventDate.getTime())) continue;
      points.push({
        eventTime: timestamp(eventDate.getTime()),
        ingestTime: timestamp(now),
        value: downloads,
      });
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      crateName,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      crateName,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Crates
// =============================================================================

/** Popular Rust crates for data feeds. */
export const RUST_CRATES = {
  tokio: 'tokio',
  serde: 'serde',
  axum: 'axum',
  clap: 'clap',
  rayon: 'rayon',
  rand: 'rand',
  reqwest: 'reqwest',
  hyper: 'hyper',
  anyhow: 'anyhow',
  tracing: 'tracing',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo Crates.io download data for development.
 * Simulates realistic daily Rust package downloads with weekly patterns.
 */
export function createDemoCratesData(
  crateName: string,
  days: number = 90
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Base daily downloads by crate
  let baseDownloads: number;

  switch (crateName) {
    case 'serde':
      baseDownloads = 3_000_000;
      break;
    case 'tokio':
      baseDownloads = 2_000_000;
      break;
    case 'rand':
      baseDownloads = 2_500_000;
      break;
    case 'clap':
      baseDownloads = 1_800_000;
      break;
    case 'rayon':
      baseDownloads = 1_200_000;
      break;
    case 'reqwest':
      baseDownloads = 1_500_000;
      break;
    case 'axum':
      baseDownloads = 600_000;
      break;
    case 'hyper':
      baseDownloads = 1_800_000;
      break;
    case 'anyhow':
      baseDownloads = 1_600_000;
      break;
    case 'tracing':
      baseDownloads = 1_400_000;
      break;
    default:
      baseDownloads = 500_000;
  }

  let currentDownloads = baseDownloads;

  for (let i = days; i >= 0; i--) {
    const eventDate = new Date(now - i * 24 * 60 * 60 * 1000);
    const eventTime = timestamp(eventDate.getTime());
    const dayOfWeek = eventDate.getUTCDay();

    // Weekend dip: Rust developers also take weekends off
    const weekendFactor = (dayOfWeek === 0 || dayOfWeek === 6) ? 0.5 : 1.0;

    // Random daily variation (+/- 15%)
    const randomVariation = 1 + (Math.random() - 0.5) * 0.3;

    // Gentle growth trend (~0.05% per day, Rust ecosystem growing)
    const growthFactor = 1 + (days - i) * 0.0005 / days;

    // Mean reversion
    const meanReversion = (baseDownloads - currentDownloads) / baseDownloads * 0.02;

    currentDownloads = currentDownloads * (1 + meanReversion) * growthFactor;
    const dailyDownloads = Math.round(currentDownloads * weekendFactor * randomVariation);

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.max(0, dailyDownloads),
    });
  }

  return points;
}
