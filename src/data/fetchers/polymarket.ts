/**
 * Polymarket API Fetcher
 *
 * Fetches prediction market data from Polymarket's public APIs:
 * - Gamma API: Market metadata, categories, volume
 * - CLOB API: Price history, order book data
 *
 * Free tier: 1000 requests/hour for non-trading queries
 *
 * @see https://docs.polymarket.com/
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Polymarket market outcome token. */
export interface PolymarketToken {
  token_id: string;
  outcome: string;
  price: number;
  winner?: boolean;
}

/** Polymarket market data from Gamma API. */
export interface PolymarketMarket {
  id: string;
  question: string;
  description?: string;
  slug: string;
  end_date_iso?: string;
  created_at: string;
  closed?: boolean;
  archived?: boolean;
  active: boolean;
  liquidity: number;
  volume: number;
  volume_24hr?: number;
  competitive?: number;
  tokens: PolymarketToken[];
  outcomes?: string[];
  outcome_prices?: string[];
  accepting_orders?: boolean;
  category?: string;
  tags?: string[];
  image?: string;
  icon?: string;
}

/** Price history point from CLOB API. */
export interface PolymarketPricePoint {
  t: number;  // Unix timestamp
  p: number;  // Price (0-1)
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  /** Current probability/price (0-1) */
  value: number;
  /** Volume in USD (if available) */
  volume?: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  marketId: string;
  tokenId: string;
  question: string;
  outcome: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
  closed: boolean;
  winner?: boolean;
}

/** Time interval for price history. */
export type PriceInterval = '1m' | '1h' | '6h' | '1d' | '1w' | 'max';

/** Market search/filter options. */
export interface MarketSearchOptions {
  /** Filter by category */
  category?: string;
  /** Filter by tag */
  tag?: string;
  /** Only active markets */
  activeOnly?: boolean;
  /** Only closed/resolved markets */
  closedOnly?: boolean;
  /** Maximum number of results */
  limit?: number;
  /** Offset for pagination */
  offset?: number;
}

// =============================================================================
// Polymarket Fetcher
// =============================================================================

/**
 * Polymarket API client for fetching prediction market data.
 * Uses public endpoints (no API key required for basic access).
 */
export class PolymarketFetcher {
  private readonly gammaUrl = 'https://gamma-api.polymarket.com';
  private readonly clobUrl = 'https://clob.polymarket.com';

  /**
   * Get markets from Gamma API with optional filtering.
   */
  async getMarkets(options: MarketSearchOptions = {}): Promise<Result<PolymarketMarket[], ApiError>> {
    const params = new URLSearchParams();

    if (options.activeOnly) params.set('active', 'true');
    if (options.closedOnly) params.set('closed', 'true');
    if (options.limit) params.set('limit', String(options.limit));
    if (options.offset) params.set('offset', String(options.offset));

    const url = `${this.gammaUrl}/markets?${params.toString()}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `Polymarket Gamma API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      let data = await response.json() as PolymarketMarket[];

      // Client-side filtering by category/tag
      if (options.category) {
        const cat = options.category.toLowerCase();
        data = data.filter(m => m.category?.toLowerCase() === cat);
      }
      if (options.tag) {
        const tag = options.tag.toLowerCase();
        data = data.filter(m => m.tags?.some(t => t.toLowerCase() === tag));
      }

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
   * Get a single market by slug or ID.
   */
  async getMarket(slugOrId: string): Promise<Result<PolymarketMarket, ApiError>> {
    const url = `${this.gammaUrl}/markets/${encodeURIComponent(slugOrId)}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `Polymarket Gamma API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as PolymarketMarket;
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
   * Get price history for a specific token (outcome) from CLOB API.
   *
   * @param tokenId - The CLOB token ID
   * @param interval - Time interval ('1m', '1h', '6h', '1d', '1w', 'max')
   * @param startTs - Optional start timestamp (Unix seconds)
   * @param endTs - Optional end timestamp (Unix seconds)
   * @param fidelity - Resolution in minutes (optional)
   */
  async getPriceHistory(
    tokenId: string,
    options: {
      interval?: PriceInterval;
      startTs?: number;
      endTs?: number;
      fidelity?: number;
    } = {}
  ): Promise<Result<PolymarketPricePoint[], ApiError>> {
    const params = new URLSearchParams();
    params.set('market', tokenId);

    // Use interval OR startTs/endTs (mutually exclusive per API docs)
    if (options.interval) {
      params.set('interval', options.interval);
    } else {
      if (options.startTs) params.set('startTs', String(options.startTs));
      if (options.endTs) params.set('endTs', String(options.endTs));
    }

    if (options.fidelity) params.set('fidelity', String(options.fidelity));

    const url = `${this.clobUrl}/prices-history?${params.toString()}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        const isBadRequest = response.status === 400;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED :
          isNotFound ? ApiErrorCode.NOT_FOUND :
          isBadRequest ? ApiErrorCode.INVALID_RESPONSE : ApiErrorCode.UNKNOWN,
          `Polymarket CLOB API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as { history: PolymarketPricePoint[] };
      return ok(data.history || []);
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
   * Fetch complete series for a market outcome with attestation data.
   *
   * @param marketSlug - Market slug or ID
   * @param outcome - Outcome to fetch (default: first 'YES' token)
   */
  async fetchSeries(
    marketSlug: string,
    outcome: string = 'Yes'
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());

    // Get market metadata
    const marketResult = await this.getMarket(marketSlug);
    if (!marketResult.ok) {
      return marketResult;
    }

    const market = marketResult.value;

    // Find the token for the requested outcome
    const token = market.tokens.find(
      t => t.outcome.toLowerCase() === outcome.toLowerCase()
    );

    if (!token) {
      return err(apiError(
        ApiErrorCode.NOT_FOUND,
        `Outcome "${outcome}" not found in market. Available: ${market.tokens.map(t => t.outcome).join(', ')}`,
        { retryable: false }
      ));
    }

    const sourceUrl = `https://polymarket.com/event/${market.slug}`;

    // Get price history (use 'max' to get full history)
    const historyResult = await this.getPriceHistory(token.token_id, {
      interval: 'max',
      fidelity: 1440, // Daily resolution (1440 minutes = 1 day)
    });

    if (!historyResult.ok) {
      return historyResult;
    }

    const history = historyResult.value;
    const now = Date.now();

    // Convert to time series points
    const points: TimeSeriesPoint[] = history.map(h => ({
      eventTime: timestamp(h.t * 1000), // Convert seconds to ms
      ingestTime: timestamp(now),
      value: h.p,
    }));

    // If no history, use current price as single point
    if (points.length === 0) {
      points.push({
        eventTime: timestamp(new Date(market.created_at).getTime()),
        ingestTime: fetchedAt,
        value: token.price,
        volume: market.volume,
      });
    }

    // Sort by time
    points.sort((a, b) => a.eventTime - b.eventTime);

    // Compute hash for attestation
    const dataForHash = JSON.stringify({
      marketId: market.id,
      tokenId: token.token_id,
      question: market.question,
      outcome: token.outcome,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      marketId: market.id,
      tokenId: token.token_id,
      question: market.question,
      outcome: token.outcome,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
      closed: market.closed ?? false,
      winner: token.winner,
    });
  }

  /**
   * Fetch multiple markets by category for bulk analysis.
   */
  async fetchMarketsByCategory(
    category: string,
    options: { limit?: number; activeOnly?: boolean } = {}
  ): Promise<Result<PolymarketMarket[], ApiError>> {
    return this.getMarkets({
      category,
      limit: options.limit ?? 100,
      activeOnly: options.activeOnly ?? true,
    });
  }

  /**
   * Get high-volume markets for liquidity analysis.
   */
  async getTopMarkets(limit: number = 50): Promise<Result<PolymarketMarket[], ApiError>> {
    const marketsResult = await this.getMarkets({
      activeOnly: true,
      limit: 500, // Fetch more to sort client-side
    });

    if (!marketsResult.ok) {
      return marketsResult;
    }

    // Sort by volume and take top N
    const sorted = marketsResult.value
      .sort((a, b) => (b.volume || 0) - (a.volume || 0))
      .slice(0, limit);

    return ok(sorted);
  }
}

// =============================================================================
// Well-Known Categories and Markets
// =============================================================================

/** Common Polymarket categories. */
export const POLYMARKET_CATEGORIES = {
  POLITICS: 'Politics',
  CRYPTO: 'Crypto',
  SPORTS: 'Sports',
  POP_CULTURE: 'Pop Culture',
  BUSINESS: 'Business',
  SCIENCE: 'Science',
} as const;

/** Well-known market slugs for interesting correlations. */
export const POLYMARKET_MARKETS = {
  // US Politics
  PRESIDENTIAL_2024: 'presidential-election-winner-2024',
  PRESIDENTIAL_2028: 'presidential-election-winner-2028',

  // Crypto
  BTC_PRICE: 'bitcoin-above-100000-on-december-31',
  ETH_PRICE: 'ethereum-above-5000-on-december-31',

  // Fed/Macro
  FED_RATE: 'fed-funds-rate-after-december-fomc',
  RECESSION: 'us-recession-in-2025',

  // Tech
  GPT5: 'openai-releases-gpt-5-in-2024',

  // Geopolitical
  UKRAINE: 'ceasefire-in-ukraine-before-2025',
  CHINA_TAIWAN: 'china-invades-taiwan-by-2025',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo Polymarket data for development.
 * Simulates price movements with realistic patterns.
 */
export function createDemoPolymarketData(
  marketId: string,
  days: number = 180,
  initialPrice: number = 0.5
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  let currentPrice = initialPrice;
  let trend = 0; // Drift component

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);

    // Price bounded random walk with occasional jumps
    const noise = (Math.random() - 0.5) * 0.04;
    const jump = Math.random() < 0.02 ? (Math.random() - 0.5) * 0.15 : 0;
    trend = trend * 0.95 + (Math.random() - 0.5) * 0.01; // Slow drift

    currentPrice = Math.max(0.01, Math.min(0.99, currentPrice + noise + jump + trend));

    // Volume inversely correlated with price stability
    const volatility = Math.abs(noise + jump);
    const volume = 1000 + volatility * 100000 * (0.5 + Math.random());

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(currentPrice * 1000) / 1000,
      volume: Math.round(volume),
    });
  }

  return points;
}
