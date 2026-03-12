/**
 * Crypto Fear & Greed Index Fetcher
 *
 * Fetches the Crypto Fear & Greed Index from alternative.me API.
 * Completely free, no API key required.
 *
 * @see https://alternative.me/crypto/fear-and-greed-index/
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** Alternative.me Fear & Greed API data point. */
interface FearGreedDataPoint {
  value: string;
  value_classification: string;
  timestamp: string;
}

/** Alternative.me Fear & Greed API response. */
interface FearGreedApiResponse {
  data: FearGreedDataPoint[];
}

/** Parsed time-series data point. */
export interface TimeSeriesPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;
  classification: string;
}

/** Fetch result with attestation data. */
export interface FetchResult {
  points: TimeSeriesPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// Labels
// =============================================================================

/** Human-readable labels for Fear & Greed value ranges. */
export const FEAR_GREED_LABELS: Record<string, string> = {
  '0-24': 'Extreme Fear',
  '25-44': 'Fear',
  '45-55': 'Neutral',
  '56-74': 'Greed',
  '75-100': 'Extreme Greed',
};

// =============================================================================
// Fear & Greed Fetcher
// =============================================================================

/**
 * Alternative.me Fear & Greed Index client.
 * Uses public endpoints (no API key required).
 */
export class FearGreedFetcher {
  private readonly baseUrl = 'https://api.alternative.me/fng';

  /**
   * Fetch Fear & Greed Index time series.
   * @param days - Number of days to fetch (default: 365)
   * @returns Result with time series points or API error
   */
  async fetchSeries(days: number = 365): Promise<Result<FetchResult, ApiError>> {
    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `${this.baseUrl}/?limit=${days}&format=json`;

    try {
      const response = await fetch(sourceUrl);

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `Fear & Greed API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as FearGreedApiResponse;

      if (!data.data || !Array.isArray(data.data)) {
        return err(apiError(
          ApiErrorCode.INVALID_RESPONSE,
          'Fear & Greed API returned unexpected response format',
          { retryable: false }
        ));
      }

      const now = Date.now();
      const points: TimeSeriesPoint[] = [];

      for (const point of data.data) {
        // API timestamp is in seconds, convert to milliseconds
        const eventTimeMs = parseInt(point.timestamp, 10) * 1000;
        const value = parseInt(point.value, 10);

        points.push({
          eventTime: timestamp(eventTimeMs),
          ingestTime: timestamp(now),
          value,
          classification: point.value_classification,
        });
      }

      // Sort by time ascending
      points.sort((a, b) => a.eventTime - b.eventTime);

      // Compute hash of the data for attestation
      const dataForHash = JSON.stringify({
        source: 'fear-greed',
        points: points.map(p => ({ t: p.eventTime, v: p.value })),
      });
      const dataHash = await sha256(dataForHash);

      return ok({
        points,
        dataHash,
        fetchedAt,
        sourceUrl,
      });
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(
        isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN,
        error instanceof Error ? error.message : 'Unknown error',
        { retryable: isNetworkError }
      ));
    }
  }
}

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Get the classification label for a Fear & Greed value.
 */
function classifyValue(value: number): string {
  if (value <= 24) return 'Extreme Fear';
  if (value <= 44) return 'Fear';
  if (value <= 55) return 'Neutral';
  if (value <= 74) return 'Greed';
  return 'Extreme Greed';
}

/**
 * Generate demo Fear & Greed Index data for development.
 * Simulates realistic sentiment oscillation between 15 and 85.
 */
export function createDemoFearGreedData(
  days: number = 365
): TimeSeriesPoint[] {
  const now = Date.now();
  const points: TimeSeriesPoint[] = [];

  // Start near neutral
  let currentValue = 50;

  for (let i = days; i >= 0; i--) {
    const eventTime = timestamp(now - i * 24 * 60 * 60 * 1000);

    // Oscillate with some randomness and mean reversion toward 50
    const randomShift = (Math.random() - 0.5) * 12;
    const meanReversion = (50 - currentValue) * 0.03;
    currentValue = currentValue + randomShift + meanReversion;

    // Clamp to realistic range [15, 85]
    currentValue = Math.max(15, Math.min(85, currentValue));

    const value = Math.round(currentValue);

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value,
      classification: classifyValue(value),
    });
  }

  return points;
}
