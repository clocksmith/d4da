/**
 * HackerNews Algolia API Fetcher
 *
 * Fetches story counts for keywords from HackerNews via the Algolia search API.
 * Uses hitsPerPage=0 to get only the count efficiently. No API key required.
 *
 * @see https://hn.algolia.com/api
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Algolia HN search response (minimal). */
interface AlgoliaSearchResponse {
  nbHits: number;
  hitsPerPage: number;
  nbPages: number;
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;  // Story count for the week
}

/** Fetch result with attestation data. */
export interface FetchResult {
  keyword: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// HackerNews Fetcher
// =============================================================================

/**
 * HackerNews Algolia API client for fetching story mention counts.
 * Makes weekly queries using numericFilters on the created_at_i timestamp.
 */
export class HackerNewsFetcher {
  private readonly baseUrl = 'https://hn.algolia.com/api/v1/search';

  /**
   * Fetch the story count for a keyword within a time window.
   * @param keyword - Search keyword (e.g., 'bitcoin', 'openai')
   * @param startUnix - Start of window as Unix timestamp (seconds)
   * @param endUnix - End of window as Unix timestamp (seconds)
   * @returns Result with story count or API error
   */
  async getWeekCount(
    keyword: string,
    startUnix: number,
    endUnix: number
  ): Promise<Result<number, ApiError>> {
    const url = `${this.baseUrl}?query=${encodeURIComponent(keyword)}&tags=story&numericFilters=created_at_i>${startUnix},created_at_i<${endUnix}&hitsPerPage=0`;

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'D4DA/1.0 (https://github.com/d4da; contact@d4da.io)',
        },
      });

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `HN Algolia API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as AlgoliaSearchResponse;
      return ok(data.nbHits);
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
   * Fetch weekly story counts for a keyword over the past N weeks.
   * Each data point = count of HN stories mentioning the keyword in that week.
   * @param keyword - Search keyword (e.g., 'bitcoin', 'openai', 'rust')
   * @param weeks - Number of weeks to fetch (default: 52)
   * @returns Result with time series points or API error
   */
  async fetchWeeklyCounts(
    keyword: string,
    weeks: number = 52
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `${this.baseUrl}?query=${encodeURIComponent(keyword)}&tags=story&hitsPerPage=0`;
    const now = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const points: TimeSeriesPoint[] = [];

    // Fetch from oldest to newest
    for (let i = weeks - 1; i >= 0; i--) {
      const weekStart = new Date(now - (i + 1) * weekMs);
      const weekEnd = new Date(now - i * weekMs);
      const startUnix = Math.floor(weekStart.getTime() / 1000);
      const endUnix = Math.floor(weekEnd.getTime() / 1000);

      const countResult = await this.getWeekCount(keyword, startUnix, endUnix);

      if (!countResult.ok) {
        // Return partial results if we have some, otherwise propagate the error
        if (points.length === 0) {
          return countResult;
        }
        break;
      }

      points.push({
        eventTime: timestamp(weekStart.getTime()),
        ingestTime: timestamp(now),
        value: countResult.value,
      });

      // Small delay to be respectful of Algolia rate limits
      if (i > 0) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      keyword,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      keyword,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Keywords
// =============================================================================

/** Popular HackerNews search keywords for data feeds. */
export const HN_KEYWORDS = {
  bitcoin: 'bitcoin',
  ethereum: 'ethereum',
  openai: 'openai',
  rust: 'rust',
  typescript: 'typescript',
  ai: 'artificial intelligence',
  llm: 'llm',
  webassembly: 'webassembly',
  kubernetes: 'kubernetes',
  react: 'react',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo HackerNews story count data for development.
 * Simulates weekly story mention counts with realistic patterns.
 */
export function createDemoHackerNewsData(
  keyword: string,
  weeks: number = 52
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];
  const weekMs = 7 * 24 * 60 * 60 * 1000;

  // Base weekly story counts by keyword
  let baseCount: number;
  let trend: number;  // linear trend per week
  let noiseLevel: number;

  switch (keyword.toLowerCase()) {
    case 'bitcoin':
      baseCount = 50;
      trend = 0.1;
      noiseLevel = 0.6;  // High variance for crypto
      break;
    case 'ethereum':
      baseCount = 35;
      trend = 0.05;
      noiseLevel = 0.55;
      break;
    case 'openai':
      baseCount = 80;
      trend = 0.5;  // Strong upward trend
      noiseLevel = 0.4;
      break;
    case 'rust':
      baseCount = 25;
      trend = 0.15;
      noiseLevel = 0.3;
      break;
    case 'typescript':
      baseCount = 20;
      trend = 0.1;
      noiseLevel = 0.3;
      break;
    case 'artificial intelligence':
    case 'ai':
      baseCount = 100;
      trend = 0.8;
      noiseLevel = 0.35;
      break;
    default:
      baseCount = 15;
      trend = 0.05;
      noiseLevel = 0.4;
  }

  for (let i = weeks - 1; i >= 0; i--) {
    const weekStart = new Date(now - (i + 1) * weekMs);
    const eventTime = timestamp(weekStart.getTime());
    const weekIndex = weeks - 1 - i;

    // Linear trend with noise
    const expectedCount = baseCount + trend * weekIndex;
    const noise = expectedCount * noiseLevel * (Math.random() - 0.5) * 2;
    const count = Math.max(0, Math.round(expectedCount + noise));

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: count,
    });
  }

  return points;
}
