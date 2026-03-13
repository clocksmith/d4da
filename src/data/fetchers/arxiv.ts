/**
 * arXiv API Fetcher
 *
 * Fetches paper submission counts by category from the arXiv Atom API.
 * Free, no API key required. NOTE: This fetcher makes multiple HTTP requests
 * (one per month) and is best suited for seed generation rather than
 * real-time browser use.
 *
 * @see https://arxiv.org/help/api/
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
  value: number;  // Paper count for the period
}

/** Fetch result with attestation data. */
export interface FetchResult {
  category: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// arXiv Fetcher
// =============================================================================

/**
 * arXiv API client for fetching paper submission counts by category.
 * Makes monthly queries and reads opensearch:totalResults from Atom XML.
 *
 * Note: arXiv rate limits requests. This fetcher is intended for seed data
 * generation, not real-time browser use.
 */
export class ArXivFetcher {
  private readonly baseUrl = 'https://export.arxiv.org/api/query';

  /**
   * Format a Date as YYYYMMDD for arXiv date range queries.
   */
  private formatDate(date: Date): string {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    return `${year}${month}${day}`;
  }

  /**
   * Fetch paper count for a category within a date range.
   * Reads opensearch:totalResults from the Atom XML response.
   * @param category - arXiv category (e.g., 'cs.AI', 'cs.LG')
   * @param startDate - Start date
   * @param endDate - End date
   * @returns Result with paper count or API error
   */
  async getPaperCount(
    category: string,
    startDate: Date,
    endDate: Date
  ): Promise<Result<number, ApiError>> {
    const start = this.formatDate(startDate);
    const end = this.formatDate(endDate);
    const url = `${this.baseUrl}?search_query=cat:${encodeURIComponent(category)}&submittedDate=[${start}+TO+${end}]&max_results=1&sortBy=submittedDate`;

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
          `arXiv API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const text = await response.text();

      // Parse opensearch:totalResults from Atom XML
      const match = text.match(/<opensearch:totalResults[^>]*>(\d+)<\/opensearch:totalResults>/);
      if (!match || match[1] === undefined) {
        return err(apiError(
          ApiErrorCode.UNKNOWN,
          'Could not parse totalResults from arXiv response',
          { retryable: false }
        ));
      }

      return ok(parseInt(match[1], 10));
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
   * Fetch monthly paper counts for a category over the past N months.
   * Makes one API request per month — use sparingly in browser context.
   * @param category - arXiv category (e.g., 'cs.AI', 'q-fin')
   * @param months - Number of months to fetch (default: 24)
   * @returns Result with time series points or API error
   */
  async fetchMonthlyCounts(
    category: string,
    months: number = 24
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `${this.baseUrl}?search_query=cat:${encodeURIComponent(category)}&max_results=1`;
    const now = Date.now();
    const points: TimeSeriesPoint[] = [];

    const today = new Date();
    // Start from N months ago
    const startMonth = new Date(today.getUTCFullYear(), today.getUTCMonth() - months, 1);

    for (let m = 0; m < months; m++) {
      const monthStart = new Date(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + m, 1);
      const monthEnd = new Date(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0);

      const countResult = await this.getPaperCount(category, monthStart, monthEnd);

      if (!countResult.ok) {
        // Return partial results if we have some, otherwise propagate the error
        if (points.length === 0) {
          return countResult;
        }
        break;
      }

      points.push({
        eventTime: timestamp(monthStart.getTime()),
        ingestTime: timestamp(now),
        value: countResult.value,
      });

      // Small delay to be respectful of arXiv rate limits
      if (m < months - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      category,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      category,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Categories
// =============================================================================

/** Popular arXiv categories for data feeds. */
export const ARXIV_CATEGORIES = {
  cs_ai: 'cs.AI',
  cs_lg: 'cs.LG',
  cs_cv: 'cs.CV',
  cs_cl: 'cs.CL',
  q_fin: 'q-fin',
  astro_ph: 'astro-ph',
  math: 'math',
  physics: 'physics',
  quant_ph: 'quant-ph',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo arXiv paper count data for development.
 * Simulates realistic monthly submission counts with growth trends.
 */
export function createDemoArXivData(
  category: string,
  months: number = 24
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Base monthly submissions by category
  let basePapers: number;
  let growthRate: number;  // monthly growth

  switch (category) {
    case 'cs.AI':
      basePapers = 2000;
      growthRate = 0.03;  // ~3% monthly growth — rapid AI expansion
      break;
    case 'cs.LG':
      basePapers = 3500;
      growthRate = 0.025;
      break;
    case 'cs.CV':
      basePapers = 2800;
      growthRate = 0.02;
      break;
    case 'cs.CL':
      basePapers = 1800;
      growthRate = 0.035;
      break;
    case 'q-fin':
      basePapers = 400;
      growthRate = 0.008;
      break;
    case 'astro-ph':
      basePapers = 2200;
      growthRate = 0.005;
      break;
    default:
      basePapers = 1000;
      growthRate = 0.01;
  }

  const today = new Date();
  const startMonth = new Date(today.getUTCFullYear(), today.getUTCMonth() - months, 1);

  for (let m = 0; m < months; m++) {
    const monthDate = new Date(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + m, 1);
    const eventTime = timestamp(monthDate.getTime());

    // Exponential growth with noise
    const growthFactor = Math.exp(growthRate * m);
    const noise = 1 + (Math.random() - 0.5) * 0.15;
    const count = Math.round(basePapers * growthFactor * noise);

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.max(1, count),
    });
  }

  return points;
}
