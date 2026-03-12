/**
 * NPM Registry API Fetcher
 *
 * Fetches package download statistics from the NPM Registry API.
 * Completely free, no API key required.
 *
 * @see https://github.com/npm/registry/blob/main/docs/download-counts.md
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** NPM download data point from the API. */
interface NPMDownloadPoint {
  downloads: number;
  day: string;
}

/** NPM downloads API response. */
interface NPMDownloadsResponse {
  package: string;
  downloads: NPMDownloadPoint[];
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  packageName: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// NPM Fetcher
// =============================================================================

/**
 * NPM Registry API client for fetching package download statistics.
 * Uses the public downloads API (no API key required).
 */
export class NPMFetcher {
  private readonly baseUrl = 'https://api.npmjs.org/downloads/range';

  /**
   * Format a Date as YYYY-MM-DD for the NPM API.
   */
  private formatDate(date: Date): string {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Fetch download statistics for a date range.
   * Max range is 18 months per request.
   * @param packageName - Package name (e.g., 'react', '@angular/core')
   * @param startDate - Start date (YYYY-MM-DD)
   * @param endDate - End date (YYYY-MM-DD)
   * @returns Result with download data or API error
   */
  async getDownloads(
    packageName: string,
    startDate: string,
    endDate: string
  ): Promise<Result<NPMDownloadsResponse, ApiError>> {
    const url = `${this.baseUrl}/${startDate}:${endDate}/${packageName}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `NPM API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as NPMDownloadsResponse;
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
   * Fetch daily download counts for a package.
   * Automatically chunks requests if the range exceeds 18 months.
   * @param packageName - Package name (e.g., 'react', '@angular/core')
   * @param days - Number of days to fetch (default: 365)
   * @returns Result with time series points or API error
   */
  async getDailyDownloads(
    packageName: string,
    days: number = 365
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = Date.now();
    const endDate = new Date(now);
    const startDate = new Date(now - days * 24 * 60 * 60 * 1000);

    // NPM API has an 18-month (~545 day) max range per request.
    // Chunk into 540-day windows to stay safely under the limit.
    const maxChunkDays = 540;
    const points: TimeSeriesPoint[] = [];
    let chunkStart = new Date(startDate);

    while (chunkStart < endDate) {
      const chunkEnd = new Date(
        Math.min(chunkStart.getTime() + maxChunkDays * 24 * 60 * 60 * 1000, endDate.getTime())
      );

      const result = await this.getDownloads(
        packageName,
        this.formatDate(chunkStart),
        this.formatDate(chunkEnd)
      );

      if (!result.ok) {
        return result;
      }

      for (const dp of result.value.downloads) {
        const dayMs = new Date(dp.day).getTime();
        points.push({
          eventTime: timestamp(dayMs),
          ingestTime: timestamp(now),
          value: dp.downloads,
        });
      }

      // Advance to the next chunk (one day after chunkEnd to avoid overlap)
      chunkStart = new Date(chunkEnd.getTime() + 24 * 60 * 60 * 1000);
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   * @param packageName - Package name (e.g., 'react', '@angular/core')
   * @param days - Number of days to fetch (default: 365)
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    packageName: string,
    days: number = 365
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const endDate = new Date();
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const sourceUrl = `${this.baseUrl}/${this.formatDate(startDate)}:${this.formatDate(endDate)}/${packageName}`;

    const pointsResult = await this.getDailyDownloads(packageName, days);

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      packageName,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      packageName,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Packages
// =============================================================================

/** Popular NPM packages for data feeds. */
export const NPM_PACKAGES = {
  react: 'react',
  vue: 'vue',
  angular: '@angular/core',
  svelte: 'svelte',
  typescript: 'typescript',
  vite: 'vite',
  next: 'next',
  deno: 'deno',
  bun: 'bun-types',
  astro: 'astro',
  tailwindcss: 'tailwindcss',
  pytorch: 'torch',
  tensorflow: '@tensorflow/tfjs',
  langchain: 'langchain',
  openai: 'openai',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo NPM download data for development.
 * Simulates realistic daily download counts with weekly patterns.
 */
export function createDemoNPMData(
  packageName: string,
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Base daily downloads by package
  let baseDownloads: number;

  switch (packageName) {
    case 'react':
      baseDownloads = 15_000_000;
      break;
    case 'typescript':
      baseDownloads = 5_000_000;
      break;
    case 'vue':
      baseDownloads = 3_500_000;
      break;
    case 'next':
      baseDownloads = 4_000_000;
      break;
    case '@angular/core':
      baseDownloads = 2_800_000;
      break;
    case 'tailwindcss':
      baseDownloads = 3_000_000;
      break;
    case 'vite':
      baseDownloads = 2_500_000;
      break;
    case 'svelte':
      baseDownloads = 800_000;
      break;
    case 'astro':
      baseDownloads = 400_000;
      break;
    case 'openai':
      baseDownloads = 1_200_000;
      break;
    case 'langchain':
      baseDownloads = 600_000;
      break;
    default:
      baseDownloads = 500_000;
  }

  let currentDownloads = baseDownloads;

  for (let i = days; i >= 0; i--) {
    const eventDate = new Date(now - i * 24 * 60 * 60 * 1000);
    const eventTime = timestamp(eventDate.getTime());
    const dayOfWeek = eventDate.getUTCDay();

    // Weekend dip: downloads drop ~40% on weekends (CI/CD pipelines idle)
    const weekendFactor = (dayOfWeek === 0 || dayOfWeek === 6) ? 0.6 : 1.0;

    // Random daily variation (+/- 15%)
    const randomVariation = 1 + (Math.random() - 0.5) * 0.3;

    // Gentle growth trend (~0.05% per day)
    const growthFactor = 1 + (days - i) * 0.0005 / days;

    // Mean reversion
    const meanReversion = (baseDownloads - currentDownloads) / baseDownloads * 0.05;

    currentDownloads = currentDownloads * (1 + meanReversion) * growthFactor;
    const dailyDownloads = Math.round(currentDownloads * weekendFactor * randomVariation);

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: dailyDownloads,
    });
  }

  return points;
}
