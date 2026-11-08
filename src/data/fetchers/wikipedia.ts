/**
 * Wikipedia Pageviews API Fetcher
 *
 * Fetches article page view data from Wikimedia REST API.
 * No API key required, CORS enabled.
 *
 * @see https://wikimedia.org/api/rest_v1/
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Wikipedia pageview data point. */
interface WikipediaPageviewItem {
  project: string;
  article: string;
  granularity: string;
  timestamp: string;  // YYYYMMDDHH format
  access: string;
  agent: string;
  views: number;
}

/** Wikipedia API response. */
interface WikipediaPageviewsResponse {
  items: WikipediaPageviewItem[];
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;  // Page views
}

/** Fetch result with attestation data. */
export interface FetchResult {
  article: string;
  project: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Wikipedia Fetcher
// =============================================================================

/**
 * Wikipedia Pageviews API client.
 * Fetches daily page view counts for any Wikipedia article.
 */
export class WikipediaFetcher {
  private readonly baseUrl = 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article';

  /**
   * Fetch page views for an article.
   * @param article - Article title (use underscores for spaces)
   * @param project - Wikipedia project (default: 'en.wikipedia')
   * @param startDate - Start date (YYYYMMDD)
   * @param endDate - End date (YYYYMMDD)
   * @param granularity - 'daily' or 'monthly' (default: 'daily')
   * @returns Result with pageview data or API error
   */
  async getPageviews(
    article: string,
    project: string = 'en.wikipedia',
    startDate: string,
    endDate: string,
    granularity: 'daily' | 'monthly' = 'daily',
    agent: 'all-agents' | 'user' = 'all-agents'
  ): Promise<Result<WikipediaPageviewsResponse, ApiError>> {
    // URL encode the article title
    const encodedArticle = encodeURIComponent(article);
    const url = `${this.baseUrl}/${project}/all-access/${agent}/${encodedArticle}/${granularity}/${startDate}/${endDate}`;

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
          `Wikipedia API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as WikipediaPageviewsResponse;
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
   * Fetch daily page views for an article.
   * @param article - Article title (spaces will be converted to underscores)
   * @param days - Number of days to fetch (default: 365)
   * @param project - Wikipedia project (default: 'en.wikipedia')
   * @returns Result with time series points or API error
   */
  async getDailyPageviews(
    article: string,
    days: number = 365,
    project: string = 'en.wikipedia',
    agent: 'all-agents' | 'user' = 'all-agents'
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = Date.now();
    const endDate = new Date(now - 24 * 60 * 60 * 1000); // Yesterday (today's data may be incomplete)
    const startDate = new Date(now - days * 24 * 60 * 60 * 1000);

    const formatDate = (d: Date) => d.toISOString().split('T')[0].replace(/-/g, '');

    // Convert spaces to underscores for Wikipedia URLs
    const normalizedArticle = article.replace(/ /g, '_');

    const result = await this.getPageviews(
      normalizedArticle,
      project,
      formatDate(startDate),
      formatDate(endDate), 'daily', agent
    );

    if (!result.ok) {
      return result;
    }

    const points: TimeSeriesPoint[] = result.value.items.map(item => {
      // Parse timestamp from YYYYMMDDHH format
      const year = parseInt(item.timestamp.slice(0, 4));
      const month = parseInt(item.timestamp.slice(4, 6)) - 1;
      const day = parseInt(item.timestamp.slice(6, 8));
      const dateTs = Date.UTC(year, month, day);

      return {
        eventTime: timestamp(dateTs),
        ingestTime: timestamp(now),
        value: item.views,
      };
    });

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    article: string,
    days: number = 365,
    project: string = 'en.wikipedia',
    agent: 'all-agents' | 'user' = 'all-agents'
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const normalizedArticle = article.replace(/ /g, '_');
    const endDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const formatDate = (d: Date) => d.toISOString().split('T')[0].replace(/-/g, '');

    const sourceUrl = `${this.baseUrl}/${project}/all-access/${agent}/${encodeURIComponent(normalizedArticle)}/daily/${formatDate(startDate)}/${formatDate(endDate)}`;

    const pointsResult = await this.getDailyPageviews(article, days, project, agent);

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      article: normalizedArticle,
      project,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      article: normalizedArticle,
      project,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Articles
// =============================================================================

/** Popular Wikipedia articles for tracking interest. */
export const WIKIPEDIA_ARTICLES = {
  // Crypto
  BITCOIN: 'Bitcoin',
  ETHEREUM: 'Ethereum',
  CRYPTOCURRENCY: 'Cryptocurrency',

  // Economics
  INFLATION: 'Inflation',
  RECESSION: 'Recession',
  STOCK_MARKET: 'Stock_market',
  FEDERAL_RESERVE: 'Federal_Reserve',

  // Technology
  ARTIFICIAL_INTELLIGENCE: 'Artificial_intelligence',
  CHATGPT: 'ChatGPT',
  OPENAI: 'OpenAI',
  MACHINE_LEARNING: 'Machine_learning',

  // Companies
  APPLE_INC: 'Apple_Inc.',
  TESLA_INC: 'Tesla,_Inc.',
  NVIDIA: 'Nvidia',
  MICROSOFT: 'Microsoft',

  // Events/Topics
  COVID_19: 'COVID-19',
  CLIMATE_CHANGE: 'Climate_change',
  WORLD_WAR_III: 'World_War_III',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo Wikipedia pageview data for development.
 * Simulates realistic patterns with weekly cycles and trend.
 */
export function createDemoWikipediaData(
  article: string,
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Base views vary by article popularity
  let baseViews: number;
  switch (article.toLowerCase()) {
    case 'bitcoin':
      baseViews = 50000;
      break;
    case 'artificial_intelligence':
      baseViews = 30000;
      break;
    case 'inflation':
      baseViews = 15000;
      break;
    case 'chatgpt':
      baseViews = 100000;
      break;
    default:
      baseViews = 10000;
  }

  let trend = 0;

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);
    const dayOfWeek = new Date(eventTime).getDay();

    // Weekly pattern: lower on weekends
    const weekendEffect = (dayOfWeek === 0 || dayOfWeek === 6) ? 0.7 : 1.0;

    // Gradual trend (can be up or down)
    trend += (Math.random() - 0.48) * 100; // Slight upward bias
    trend = Math.max(-baseViews * 0.3, Math.min(baseViews * 0.5, trend));

    // Random daily variation
    const dailyVariation = (Math.random() - 0.5) * baseViews * 0.4;

    // Occasional spikes (news events)
    const spike = Math.random() < 0.02 ? baseViews * (1 + Math.random() * 3) : 0;

    const views = Math.max(100, Math.round(
      (baseViews + trend + dailyVariation + spike) * weekendEffect
    ));

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: views,
    });
  }

  return points;
}
