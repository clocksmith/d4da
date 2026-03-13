/**
 * Blockchain.info API Fetcher
 *
 * Fetches Bitcoin blockchain metrics from the blockchain.info public API.
 * Completely free, no API key required.
 *
 * @see https://www.blockchain.com/explorer/api/charts_api
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Blockchain.info chart data point. */
interface BlockchainChartPoint {
  x: number;  // Unix timestamp (seconds)
  y: number;  // Metric value
}

/** Blockchain.info chart API response. */
interface BlockchainChartResponse {
  status: string;
  name: string;
  unit: string;
  period: string;
  description: string;
  values: BlockchainChartPoint[];
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  metric: string;
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Blockchain Fetcher
// =============================================================================

/**
 * Blockchain.info API client for fetching Bitcoin blockchain metrics.
 * Uses the public charts API (no API key required).
 */
export class BlockchainFetcher {
  private readonly baseUrl = 'https://api.blockchain.info/charts';

  /**
   * Fetch a blockchain chart metric.
   * @param metric - Metric name (e.g., 'hash-rate', 'n-transactions')
   * @param timespan - Time span string (e.g., '2years', '1year', '6months')
   * @returns Result with chart data or API error
   */
  async getMetric(
    metric: string,
    timespan: string = '2years'
  ): Promise<Result<BlockchainChartResponse, ApiError>> {
    const url = `${this.baseUrl}/${metric}?timespan=${timespan}&format=json&cors=true`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `Blockchain.info API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as BlockchainChartResponse;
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
   * @param metric - Metric name (e.g., 'hash-rate', 'n-transactions', 'difficulty')
   * @param timespan - Time span (default: '2years')
   * @returns Result with fetch result or API error
   */
  async fetchSeries(
    metric: string,
    timespan: string = '2years'
  ): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `${this.baseUrl}/${metric}?timespan=${timespan}&format=json`;

    const chartResult = await this.getMetric(metric, timespan);

    if (!chartResult.ok) {
      return chartResult;
    }

    const now = Date.now();
    const points: TimeSeriesPoint[] = chartResult.value.values.map(dp => ({
      eventTime: timestamp(dp.x * 1000),  // Convert seconds to milliseconds
      ingestTime: timestamp(now),
      value: dp.y,
    }));

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      metric,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      metric,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Metrics
// =============================================================================

/** Popular Bitcoin blockchain metrics. */
export const BLOCKCHAIN_METRICS = {
  hash_rate: 'hash-rate',
  n_transactions: 'n-transactions',
  transaction_fees_usd: 'transaction-fees-usd',
  mempool_size: 'mempool-size',
  difficulty: 'difficulty',
  n_unique_addresses: 'n-unique-addresses',
  market_price_usd: 'market-price',
  total_bitcoins: 'total-bitcoins',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo blockchain metric data for development.
 * Simulates realistic Bitcoin blockchain metrics.
 */
export function createDemoBlockchainData(
  metric: string,
  days: number = 730
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Base values and patterns per metric
  let baseValue: number;
  let growthRate: number;  // daily growth fraction
  let noiseLevel: number;  // relative noise amplitude

  switch (metric) {
    case 'hash-rate':
      // ~600 EH/s with upward trend
      baseValue = 500_000_000_000_000_000_000;  // 500 EH/s in H/s
      growthRate = 0.001;
      noiseLevel = 0.08;
      break;
    case 'n-transactions':
      // ~300k/day
      baseValue = 300_000;
      growthRate = 0.0003;
      noiseLevel = 0.15;
      break;
    case 'transaction-fees-usd':
      // ~$5/tx average
      baseValue = 5;
      growthRate = 0.0005;
      noiseLevel = 0.4;
      break;
    case 'mempool-size':
      // bytes in mempool
      baseValue = 50_000_000;
      growthRate = 0.0001;
      noiseLevel = 0.5;
      break;
    case 'difficulty':
      // Bitcoin difficulty
      baseValue = 70_000_000_000_000;
      growthRate = 0.001;
      noiseLevel = 0.05;
      break;
    default:
      baseValue = 1000;
      growthRate = 0.0005;
      noiseLevel = 0.1;
  }

  let currentValue = baseValue;

  for (let i = days; i >= 0; i--) {
    const eventDate = new Date(now - i * 24 * 60 * 60 * 1000);
    const eventTime = timestamp(eventDate.getTime());
    const dayFraction = (days - i) / days;

    // Growth trend
    const growth = 1 + growthRate * (1 + dayFraction);

    // Random noise
    const noise = 1 + (Math.random() - 0.5) * 2 * noiseLevel;

    currentValue = currentValue * growth * noise;
    // Mean reversion to prevent runaway
    currentValue = currentValue * 0.999 + baseValue * Math.exp(growthRate * (days - i)) * 0.001;

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: Math.max(0, currentValue),
    });
  }

  return points;
}
