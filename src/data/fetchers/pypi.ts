/**
 * PyPI Stats API Fetcher
 *
 * Fetches Python package download statistics from pypistats.org.
 * Completely free, no API key required.
 *
 * @see https://pypistats.org/api/
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** PyPI stats data point from the API. */
interface PyPIStatsDataPoint {
  category: string;
  date: string;       // YYYY-MM-DD
  downloads: number;
}

/** PyPI stats overall API response. */
interface PyPIStatsResponse {
  data: PyPIStatsDataPoint[];
  package: string;
  type: string;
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
// PyPI Fetcher
// =============================================================================

/**
 * PyPI Stats API client for fetching Python package download statistics.
 * Uses the public pypistats.org API (no API key required).
 */
export class PyPIFetcher {
  private readonly baseUrl = 'https://pypistats.org/api/packages';

  /**
   * Fetch download statistics for a Python package.
   * @param packageName - Package name (e.g., 'numpy', 'torch')
   * @returns Result with download data or API error
   */
  async getOverallStats(
    packageName: string
  ): Promise<Result<PyPIStatsResponse, ApiError>> {
    const url = `${this.baseUrl}/${encodeURIComponent(packageName)}/overall?mirrors=false`;

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)',
        },
      });

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `PyPI Stats API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as PyPIStatsResponse;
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
   * Fetch and hash a complete series for attestation.
   * Filters to 'without_mirrors' category for clean numbers.
   * @param packageName - Python package name (e.g., 'numpy', 'torch')
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    packageName: string
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `${this.baseUrl}/${encodeURIComponent(packageName)}/overall?mirrors=false`;

    const statsResult = await this.getOverallStats(packageName);

    if (!statsResult.ok) {
      return statsResult;
    }

    const now = Date.now();
    const points: TimeSeriesPoint[] = statsResult.value.data
      .filter(dp => dp.category === 'without_mirrors')
      .map(dp => ({
        eventTime: timestamp(new Date(dp.date).getTime()),
        ingestTime: timestamp(now),
        value: dp.downloads,
      }));

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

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

/** Popular Python packages for data feeds. */
export const PYPI_PACKAGES = {
  torch: 'torch',
  numpy: 'numpy',
  openai: 'openai',
  langchain: 'langchain',
  tensorflow: 'tensorflow',
  transformers: 'transformers',
  scikit_learn: 'scikit-learn',
  pandas: 'pandas',
  requests: 'requests',
  fastapi: 'fastapi',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo PyPI download data for development.
 * Simulates realistic daily download counts.
 */
export function createDemoPyPIData(
  packageName: string,
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Base daily downloads by package
  let baseDownloads: number;

  switch (packageName) {
    case 'numpy':
      baseDownloads = 5_000_000;
      break;
    case 'torch':
      baseDownloads = 1_500_000;
      break;
    case 'pandas':
      baseDownloads = 4_000_000;
      break;
    case 'openai':
      baseDownloads = 800_000;
      break;
    case 'transformers':
      baseDownloads = 1_200_000;
      break;
    case 'scikit-learn':
      baseDownloads = 2_000_000;
      break;
    case 'tensorflow':
      baseDownloads = 900_000;
      break;
    case 'langchain':
      baseDownloads = 600_000;
      break;
    case 'requests':
      baseDownloads = 6_000_000;
      break;
    case 'fastapi':
      baseDownloads = 1_800_000;
      break;
    default:
      baseDownloads = 300_000;
  }

  let currentDownloads = baseDownloads;

  for (let i = days; i >= 0; i--) {
    const eventDate = new Date(now - i * 24 * 60 * 60 * 1000);
    const eventTime = timestamp(eventDate.getTime());
    const dayOfWeek = eventDate.getUTCDay();

    // Weekend dip: CI/CD pipelines run less on weekends
    const weekendFactor = (dayOfWeek === 0 || dayOfWeek === 6) ? 0.55 : 1.0;

    // Random daily variation (+/- 20%)
    const randomVariation = 1 + (Math.random() - 0.5) * 0.4;

    // Gentle growth trend
    const growthFactor = 1 + (days - i) * 0.0007 / days;

    // Mean reversion
    const meanReversion = (baseDownloads - currentDownloads) / baseDownloads * 0.03;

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
