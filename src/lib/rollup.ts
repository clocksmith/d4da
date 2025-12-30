/**
 * Automatic Resolution Rollup (Phase 5)
 *
 * Handles automatic computation of resolution aggregates:
 * - Immediate rollup on data ingest
 * - Lazy computation on first request
 * - Background job for missing aggregates
 */

import type { FeedId, Timestamp } from '../catalog/types';
import type { ResolutionLevel, AggregatedPoint } from '../catalog/types';
import { Resolution, RESOLUTION_NAMES } from '../catalog/types';
import { timestamp as toTimestamp } from '../catalog/types';
import {
  computePyramid,
  shardByTime,
  createShardManifest,
  type TimeShard,
  type PyramidOptions,
} from './timeseries';

// =============================================================================
// Types
// =============================================================================

/**
 * Configuration for automatic rollup.
 */
export interface RollupConfig {
  /** Resolution levels to pre-compute on ingest. */
  immediateRollupLevels: ResolutionLevel[];
  /** Resolution levels to compute lazily on first request. */
  lazyRollupLevels: ResolutionLevel[];
  /** Enable background rollup job. */
  backgroundRollupEnabled: boolean;
  /** Interval for background rollup check (ms). */
  backgroundRollupInterval: number;
}

/**
 * Default rollup configuration.
 * Pre-computes daily and monthly, computes others lazily.
 */
export const DEFAULT_ROLLUP_CONFIG: RollupConfig = {
  immediateRollupLevels: [Resolution.DAILY, Resolution.MONTHLY],
  lazyRollupLevels: [Resolution.HOURLY, Resolution.WEEKLY, Resolution.YEARLY],
  backgroundRollupEnabled: true,
  backgroundRollupInterval: 60 * 60 * 1000, // 1 hour
};

/**
 * Status of a rollup operation.
 */
export interface RollupStatus {
  feedId: FeedId;
  resolution: ResolutionLevel;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  startedAt?: Timestamp;
  completedAt?: Timestamp;
  error?: string;
  shardCount?: number;
}

/**
 * Rollup job descriptor.
 */
interface RollupJob {
  feedId: string;
  resolution: ResolutionLevel;
  rawTimestamps: Float64Array;
  rawValues: Float64Array;
  priority: number;
}

/**
 * Callback for storing computed shards.
 */
export type StoreShardFn = (shard: TimeShard) => Promise<void>;

/**
 * Callback for retrieving stored shards.
 */
export type GetShardsFn = (
  feedId: string,
  resolution: ResolutionLevel
) => Promise<TimeShard[]>;

// =============================================================================
// RollupService Class
// =============================================================================

/**
 * Service for managing automatic resolution rollups.
 *
 * Responsibilities:
 * - Compute aggregates immediately on ingest
 * - Lazy compute missing aggregates on request
 * - Background job for filling gaps
 */
export class RollupService {
  private config: RollupConfig;
  private storeShard: StoreShardFn;
  private getShards: GetShardsFn;

  // Track rollup status per feed/resolution
  private rollupStatus: Map<string, RollupStatus> = new Map();

  // Background job queue
  private jobQueue: RollupJob[] = [];
  private isProcessing: boolean = false;
  private backgroundTimer?: ReturnType<typeof setInterval>;

  constructor(
    config: Partial<RollupConfig>,
    storeShard: StoreShardFn,
    getShards: GetShardsFn
  ) {
    this.config = { ...DEFAULT_ROLLUP_CONFIG, ...config };
    this.storeShard = storeShard;
    this.getShards = getShards;
  }

  /**
   * Start the background rollup job.
   */
  start(): void {
    if (this.config.backgroundRollupEnabled && !this.backgroundTimer) {
      this.backgroundTimer = setInterval(
        () => this.processQueue(),
        this.config.backgroundRollupInterval
      );
    }
  }

  /**
   * Stop the background rollup job.
   */
  stop(): void {
    if (this.backgroundTimer) {
      clearInterval(this.backgroundTimer);
      this.backgroundTimer = undefined;
    }
  }

  /**
   * Process raw data ingestion with automatic rollup.
   *
   * @param feedId - Feed identifier
   * @param timestamps - Raw timestamps (sorted ascending)
   * @param values - Raw values
   * @returns Array of computed shards (raw + aggregated)
   */
  async onIngest(
    feedId: string,
    timestamps: Float64Array,
    values: Float64Array
  ): Promise<TimeShard[]> {
    const allShards: TimeShard[] = [];

    // 1. Create raw shards
    const rawShards = await shardByTime(timestamps, values, {
      feedId,
      resolution: Resolution.RAW,
    });
    allShards.push(...rawShards);

    // 2. Compute immediate rollup levels
    for (const level of this.config.immediateRollupLevels) {
      const shards = await this.computeRollup(feedId, timestamps, values, level);
      allShards.push(...shards);
    }

    // 3. Queue lazy rollup levels for background processing
    for (const level of this.config.lazyRollupLevels) {
      this.queueRollup(feedId, timestamps, values, level, 0);
    }

    return allShards;
  }

  /**
   * Get aggregated data at a specific resolution.
   * Computes lazily if not available.
   *
   * @param feedId - Feed identifier
   * @param resolution - Desired resolution level
   * @param rawTimestamps - Raw timestamps (for lazy computation)
   * @param rawValues - Raw values (for lazy computation)
   * @returns Aggregated points
   */
  async getAtResolution(
    feedId: string,
    resolution: ResolutionLevel,
    rawTimestamps?: Float64Array,
    rawValues?: Float64Array
  ): Promise<AggregatedPoint[]> {
    // Check if already computed
    const existingShards = await this.getShards(feedId, resolution);

    if (existingShards.length > 0) {
      // Collect aggregated points from shards
      const points: AggregatedPoint[] = [];
      for (const shard of existingShards) {
        if (shard.aggregatedPoints) {
          points.push(...shard.aggregatedPoints);
        }
      }
      // Sort by period start
      points.sort((a, b) => a.periodStart - b.periodStart);
      return points;
    }

    // Need to compute - check if raw data available
    if (!rawTimestamps || !rawValues) {
      throw new Error(
        `No aggregated data at resolution ${RESOLUTION_NAMES[resolution]} ` +
        `and no raw data provided for lazy computation`
      );
    }

    // Compute lazily
    const shards = await this.computeRollup(feedId, rawTimestamps, rawValues, resolution);

    // Store for future use
    for (const shard of shards) {
      await this.storeShard(shard);
    }

    // Return aggregated points
    const points: AggregatedPoint[] = [];
    for (const shard of shards) {
      if (shard.aggregatedPoints) {
        points.push(...shard.aggregatedPoints);
      }
    }
    points.sort((a, b) => a.periodStart - b.periodStart);
    return points;
  }

  /**
   * Get rollup status for a feed/resolution.
   */
  getStatus(feedId: FeedId, resolution: ResolutionLevel): RollupStatus | undefined {
    return this.rollupStatus.get(`${feedId}:${resolution}`);
  }

  /**
   * Get all pending rollup jobs.
   */
  getPendingJobs(): Array<{ feedId: string; resolution: ResolutionLevel }> {
    return this.jobQueue.map((j) => ({
      feedId: j.feedId,
      resolution: j.resolution,
    }));
  }

  /**
   * Compute rollup at a specific resolution.
   */
  private async computeRollup(
    feedId: string,
    timestamps: Float64Array,
    values: Float64Array,
    resolution: ResolutionLevel
  ): Promise<TimeShard[]> {
    const statusKey = `${feedId}:${resolution}`;

    // Update status
    this.rollupStatus.set(statusKey, {
      feedId: feedId as FeedId,
      resolution,
      status: 'in_progress',
      startedAt: toTimestamp(Date.now()),
    });

    try {
      const shards = await shardByTime(timestamps, values, {
        feedId,
        resolution,
      });

      // Update status
      this.rollupStatus.set(statusKey, {
        feedId: feedId as FeedId,
        resolution,
        status: 'completed',
        completedAt: toTimestamp(Date.now()),
        shardCount: shards.length,
      });

      return shards;
    } catch (error) {
      // Update status with error
      this.rollupStatus.set(statusKey, {
        feedId: feedId as FeedId,
        resolution,
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });

      throw error;
    }
  }

  /**
   * Queue a rollup job for background processing.
   */
  private queueRollup(
    feedId: string,
    timestamps: Float64Array,
    values: Float64Array,
    resolution: ResolutionLevel,
    priority: number
  ): void {
    // Check if already queued
    const existing = this.jobQueue.find(
      (j) => j.feedId === feedId && j.resolution === resolution
    );

    if (existing) {
      // Update priority if higher
      if (priority > existing.priority) {
        existing.priority = priority;
      }
      return;
    }

    this.jobQueue.push({
      feedId,
      resolution,
      rawTimestamps: timestamps,
      rawValues: values,
      priority,
    });

    // Sort by priority (higher first)
    this.jobQueue.sort((a, b) => b.priority - a.priority);

    // Update status
    this.rollupStatus.set(`${feedId}:${resolution}`, {
      feedId: feedId as FeedId,
      resolution,
      status: 'pending',
    });
  }

  /**
   * Process the next job in the queue.
   */
  private async processQueue(): Promise<void> {
    if (this.isProcessing || this.jobQueue.length === 0) {
      return;
    }

    this.isProcessing = true;

    try {
      const job = this.jobQueue.shift();
      if (!job) return;

      const shards = await this.computeRollup(
        job.feedId,
        job.rawTimestamps,
        job.rawValues,
        job.resolution
      );

      // Store computed shards
      for (const shard of shards) {
        await this.storeShard(shard);
      }
    } catch (error) {
      // Log but don't throw - background job should be resilient
      console.error('Rollup job failed:', error);
    } finally {
      this.isProcessing = false;
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

/**
 * Create a RollupService instance.
 */
export function createRollupService(
  config: Partial<RollupConfig>,
  storeShard: StoreShardFn,
  getShards: GetShardsFn
): RollupService {
  return new RollupService(config, storeShard, getShards);
}

// =============================================================================
// Utilities
// =============================================================================

/**
 * Determine the native resolution for a feed based on data frequency.
 *
 * @param timestamps - Sample of timestamps from the feed
 * @returns Detected native resolution
 */
export function detectNativeResolution(timestamps: Float64Array): ResolutionLevel {
  if (timestamps.length < 2) {
    return Resolution.DAILY; // Default
  }

  // Calculate median interval
  const intervals: number[] = [];
  for (let i = 1; i < Math.min(timestamps.length, 100); i++) {
    intervals.push(timestamps[i] - timestamps[i - 1]);
  }
  intervals.sort((a, b) => a - b);
  const median = intervals[Math.floor(intervals.length / 2)];

  // Classify based on interval
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  const WEEK = 7 * DAY;
  const MONTH = 30 * DAY;

  if (median < HOUR) return Resolution.RAW;
  if (median < DAY) return Resolution.HOURLY;
  if (median < WEEK) return Resolution.DAILY;
  if (median < MONTH) return Resolution.WEEKLY;
  if (median < 365 * DAY) return Resolution.MONTHLY;
  return Resolution.YEARLY;
}

/**
 * Recommend rollup configuration based on feed characteristics.
 *
 * @param nativeResolution - Native resolution of the feed
 * @param dataSize - Approximate data size in points
 * @returns Recommended rollup config
 */
export function recommendRollupConfig(
  nativeResolution: ResolutionLevel,
  dataSize: number
): RollupConfig {
  const config = { ...DEFAULT_ROLLUP_CONFIG };

  // Only rollup to coarser resolutions than native
  config.immediateRollupLevels = config.immediateRollupLevels.filter(
    (level) => level > nativeResolution
  );
  config.lazyRollupLevels = config.lazyRollupLevels.filter(
    (level) => level > nativeResolution
  );

  // For small datasets, compute everything immediately
  if (dataSize < 10000) {
    config.immediateRollupLevels = [
      ...config.immediateRollupLevels,
      ...config.lazyRollupLevels,
    ].filter((level) => level > nativeResolution);
    config.lazyRollupLevels = [];
  }

  // For very large datasets, defer more to lazy/background
  if (dataSize > 1000000) {
    config.immediateRollupLevels = [Resolution.MONTHLY].filter(
      (level) => level > nativeResolution
    );
    config.lazyRollupLevels = [
      Resolution.HOURLY,
      Resolution.DAILY,
      Resolution.WEEKLY,
      Resolution.YEARLY,
    ].filter((level) => level > nativeResolution);
  }

  return config;
}
