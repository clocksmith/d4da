/**
 * Manifold Markets API Fetcher
 *
 * Fetches prediction market data from Manifold Markets public API.
 * No API key required for public endpoints.
 *
 * Rate limit: 500 requests/minute per IP
 *
 * @see https://docs.manifold.markets/api
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Manifold market outcome type. */
export type ManifoldOutcomeType = 'BINARY' | 'MULTIPLE_CHOICE' | 'PSEUDO_NUMERIC' | 'STONK' | 'BOUNTIED_QUESTION' | 'POLL' | 'NUMBER';

/** Manifold market data from API. */
export interface ManifoldMarket {
  id: string;
  creatorId: string;
  creatorUsername: string;
  creatorName: string;
  createdTime: number;
  closeTime?: number;
  question: string;
  slug: string;
  url: string;
  pool?: Record<string, number>;
  probability?: number;
  p?: number;
  totalLiquidity?: number;
  outcomeType: ManifoldOutcomeType;
  mechanism: string;
  volume: number;
  volume24Hours: number;
  isResolved: boolean;
  resolution?: string;
  resolutionTime?: number;
  resolutionProbability?: number;
  uniqueBettorCount: number;
  lastUpdatedTime: number;
  lastBetTime?: number;
  textDescription?: string;
  coverImageUrl?: string;
  groupSlugs?: string[];
}

/** Manifold bet data from API. */
export interface ManifoldBet {
  id: string;
  contractId: string;
  userId: string;
  createdTime: number;
  amount: number;
  outcome: string;
  shares: number;
  probBefore: number;
  probAfter: number;
  isApi?: boolean;
  isRedemption?: boolean;
}

/** Parsed time-series data point for market probability. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  /** Current probability (0-1) */
  value: number;
  /** Trading volume in that period */
  volume?: number;
  /** Number of unique traders */
  traderCount?: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  marketId: string;
  question: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
  resolution?: string;
  isResolved: boolean;
}

/** Market search/filter options. */
export interface MarketSearchOptions {
  /** Filter by topic/group slug */
  groupSlug?: string;
  /** Filter by creator username */
  creatorUsername?: string;
  /** Only resolved markets */
  resolvedOnly?: boolean;
  /** Only open (unresolved) markets */
  openOnly?: boolean;
  /** Sort by (default: created-time) */
  sort?: 'created-time' | 'updated-time' | 'last-bet-time' | 'close-time' | 'resolve-time' | 'score' | 'liquidity';
  /** Maximum number of results (default: 100, max: 1000) */
  limit?: number;
}

// =============================================================================
// Manifold Fetcher
// =============================================================================

/**
 * Manifold Markets API client for fetching prediction market data.
 * Uses public endpoints (no API key required).
 */
export class ManifoldFetcher {
  private readonly baseUrl = 'https://api.manifold.markets';

  /**
   * Get a single market by ID or slug.
   */
  async getMarket(idOrSlug: string): Promise<Result<ManifoldMarket, ApiError>> {
    const url = `${this.baseUrl}/v0/market/${encodeURIComponent(idOrSlug)}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `Manifold API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as ManifoldMarket;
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
   * Search markets with filters.
   */
  async searchMarkets(options: MarketSearchOptions = {}): Promise<Result<ManifoldMarket[], ApiError>> {
    const params = new URLSearchParams();

    if (options.groupSlug) params.set('groupSlug', options.groupSlug);
    if (options.creatorUsername) params.set('creatorId', options.creatorUsername);
    if (options.sort) params.set('sort', options.sort);
    if (options.limit) params.set('limit', String(Math.min(options.limit, 1000)));

    const url = `${this.baseUrl}/v0/search-markets?${params.toString()}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `Manifold API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      let data = await response.json() as ManifoldMarket[];

      // Client-side filtering for resolved/open
      if (options.resolvedOnly) {
        data = data.filter(m => m.isResolved);
      }
      if (options.openOnly) {
        data = data.filter(m => !m.isResolved);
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
   * Get bets/trades for a specific market.
   * Used to reconstruct probability history.
   */
  async getMarketBets(
    marketId: string,
    options: { limit?: number; before?: string } = {}
  ): Promise<Result<ManifoldBet[], ApiError>> {
    const params = new URLSearchParams();
    params.set('contractId', marketId);
    if (options.limit) params.set('limit', String(Math.min(options.limit, 1000)));
    if (options.before) params.set('before', options.before);

    const url = `${this.baseUrl}/v0/bets?${params.toString()}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : ApiErrorCode.UNKNOWN,
          `Manifold API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as ManifoldBet[];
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
   * Reconstruct probability time series from bet history.
   * Aggregates to daily resolution for manageable data size.
   */
  async getProbabilityHistory(
    marketId: string,
    maxBets: number = 10000
  ): Promise<Result<TimeSeriesPoint[], ApiError>> {
    const now = Date.now();
    const allBets: ManifoldBet[] = [];
    let lastBetId: string | undefined;

    // Paginate through all bets
    while (allBets.length < maxBets) {
      const betsResult = await this.getMarketBets(marketId, {
        limit: 1000,
        before: lastBetId,
      });

      if (!betsResult.ok) {
        return betsResult;
      }

      const bets = betsResult.value;
      if (bets.length === 0) break;

      allBets.push(...bets);
      lastBetId = bets[bets.length - 1].id;

      // Rate limit: don't hammer the API
      if (bets.length === 1000) {
        await new Promise(r => setTimeout(r, 100));
      }
    }

    // Sort bets by time ascending
    allBets.sort((a, b) => a.createdTime - b.createdTime);

    // Aggregate to daily probability snapshots
    const dailyPoints = new Map<string, { prob: number; volume: number; traders: Set<string> }>();

    for (const bet of allBets) {
      const date = new Date(bet.createdTime).toISOString().slice(0, 10);

      if (!dailyPoints.has(date)) {
        dailyPoints.set(date, { prob: bet.probAfter, volume: 0, traders: new Set() });
      }

      const day = dailyPoints.get(date)!;
      day.prob = bet.probAfter; // Last probability of the day
      day.volume += Math.abs(bet.amount);
      day.traders.add(bet.userId);
    }

    // Convert to time series points
    const points: TimeSeriesPoint[] = [];
    for (const [dateStr, data] of dailyPoints.entries()) {
      points.push({
        eventTime: timestamp(new Date(dateStr).getTime()),
        ingestTime: timestamp(now),
        value: data.prob,
        volume: data.volume,
        traderCount: data.traders.size,
      });
    }

    // Sort by time
    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch complete market series for attestation.
   */
  async fetchSeries(marketId: string): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `https://manifold.markets/api/v0/market/${marketId}`;

    // Get market metadata
    const marketResult = await this.getMarket(marketId);
    if (!marketResult.ok) {
      return marketResult;
    }

    const market = marketResult.value;

    // Get probability history
    const historyResult = await this.getProbabilityHistory(marketId);
    if (!historyResult.ok) {
      return historyResult;
    }

    const points = historyResult.value;

    // If no historical bets, use current probability as single point
    if (points.length === 0 && market.probability !== undefined) {
      points.push({
        eventTime: timestamp(market.createdTime),
        ingestTime: fetchedAt,
        value: market.probability,
        volume: market.volume,
        traderCount: market.uniqueBettorCount,
      });
    }

    // Compute hash for attestation
    const dataForHash = JSON.stringify({
      marketId,
      question: market.question,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      marketId,
      question: market.question,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
      resolution: market.resolution,
      isResolved: market.isResolved,
    });
  }

  /**
   * Fetch markets by topic (e.g., 'us-politics', 'ai', 'crypto').
   */
  async fetchMarketsByTopic(
    topicSlug: string,
    options: { limit?: number; resolvedOnly?: boolean } = {}
  ): Promise<Result<ManifoldMarket[], ApiError>> {
    return this.searchMarkets({
      groupSlug: topicSlug,
      limit: options.limit ?? 100,
      resolvedOnly: options.resolvedOnly,
      sort: 'liquidity',
    });
  }
}

// =============================================================================
// Well-Known Topics
// =============================================================================

/** Common Manifold topic slugs for discovery. */
export const MANIFOLD_TOPICS = {
  US_POLITICS: 'us-politics',
  WORLD_POLITICS: 'world-politics',
  AI: 'ai',
  TECHNOLOGY: 'technology',
  CRYPTO: 'crypto-prices',
  ECONOMICS: 'economics',
  SCIENCE: 'science',
  SPORTS: 'sports',
  ENTERTAINMENT: 'entertainment',
  ELECTIONS_2024: '2024-us-presidential-election',
  ELECTIONS_2028: '2028-us-presidential-election',
  UKRAINE: 'ukraine',
  CHINA: 'china',
  CLIMATE: 'climate',
} as const;

/** Well-known market IDs for interesting correlations. */
export const MANIFOLD_MARKETS = {
  // Fed/Macro markets
  FED_RATE_CUT_2025: 'will-the-federal-reserve-cut-interest',

  // AI capability markets
  AGI_BY_2030: 'will-we-have-agi-by-2030',
  GPT5_RELEASE: 'when-will-openai-release-gpt5',

  // Crypto markets
  BTC_100K: 'will-bitcoin-reach-100000-in-2024',
  ETH_FLIPPENING: 'will-ethereum-flip-bitcoin-by-market',

  // Political markets
  TRUMP_2024: 'will-donald-trump-win-the-2024-us-pre',

  // Geopolitical
  UKRAINE_CEASEFIRE: 'will-there-be-a-ceasefire-in-ukraine',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo prediction market data for development.
 * Simulates probability movements with realistic patterns.
 */
export function createDemoManifoldData(
  marketId: string,
  days: number = 180,
  initialProb: number = 0.5
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  let currentProb = initialProb;
  let volatility = 0.02; // Daily probability volatility

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);

    // Random walk with bounds [0.01, 0.99]
    const change = (Math.random() - 0.5) * 2 * volatility;
    currentProb = Math.max(0.01, Math.min(0.99, currentProb + change));

    // Occasionally increase volatility (news events)
    if (Math.random() < 0.05) {
      volatility = Math.min(0.08, volatility * 1.5);
    } else {
      volatility = Math.max(0.01, volatility * 0.95);
    }

    // Volume scales with volatility
    const volume = Math.abs(change) * 10000 * (0.5 + Math.random());
    const traderCount = Math.floor(1 + Math.random() * 20 * (volatility / 0.02));

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.round(currentProb * 1000) / 1000,
      volume: Math.round(volume),
      traderCount,
    });
  }

  return points;
}
