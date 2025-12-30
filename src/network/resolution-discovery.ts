/**
 * Resolution-Aware Discovery (Phase 4)
 *
 * Extends the DHT with multi-resolution shard discovery:
 * - Structured DHT keys for resolution-based queries
 * - Resolution negotiation protocol
 * - Shard manifest discovery and caching
 */

import type { Hash, FeedId, Timestamp, PeerId } from '../catalog/types';
import type { ShardManifest, ShardInfo, ResolutionLevel } from '../catalog/types';
import { hash as toHash, timestamp as toTimestamp } from '../catalog/types';
import { Resolution, RESOLUTION_NAMES } from '../catalog/types';
import type { KademliaDHT } from './dht';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';
import {
  getShardDHTKey,
  getShardBoundary,
  getShardBoundaryEnd,
} from '../lib/timeseries';

// =============================================================================
// Types
// =============================================================================

/**
 * Request for data at a specific resolution.
 */
export interface ResolutionRequest {
  /** Feed to query. */
  feedId: FeedId;
  /** Desired resolution level. */
  resolution: ResolutionLevel;
  /** Time range start (Unix ms). */
  start: Timestamp;
  /** Time range end (Unix ms). */
  end: Timestamp;
  /** Acceptable fallback resolutions (optional). */
  fallback?: ResolutionLevel[];
}

/**
 * Response to a resolution request.
 */
export interface ResolutionResponse {
  /** Feed ID. */
  feedId: FeedId;
  /** Actual resolution served. */
  resolution: ResolutionLevel;
  /** Whether this was computed on-demand. */
  computed: boolean;
  /** Shards that cover the requested range. */
  shards: ShardInfo[];
  /** Peers that have these shards. */
  providers: Map<Hash, PeerId[]>;
}

/**
 * Cached shard manifest with expiry.
 */
interface CachedManifest {
  manifest: ShardManifest;
  fetchedAt: number;
  expiresAt: number;
}

// =============================================================================
// ResolutionDiscovery Class
// =============================================================================

/**
 * Resolution-aware discovery layer on top of KademliaDHT.
 *
 * Provides:
 * - Shard manifest discovery and caching
 * - Resolution-aware shard queries
 * - Automatic fallback to available resolutions
 */
export class ResolutionDiscovery {
  private dht: KademliaDHT;
  private nodeId: PeerId;
  private manifestCache: Map<FeedId, CachedManifest> = new Map();
  private manifestTTL: number = 5 * 60 * 1000; // 5 minutes

  constructor(dht: KademliaDHT, nodeId: PeerId) {
    this.dht = dht;
    this.nodeId = nodeId;
  }

  /**
   * Generate DHT key for a shard manifest.
   */
  getManifestKey(feedId: FeedId): string {
    return `d4da:manifest:${feedId}`;
  }

  /**
   * Announce a shard to the DHT.
   * Uses structured key format for resolution-based discovery.
   */
  async announceShard(
    feedId: string,
    resolution: ResolutionLevel,
    periodStart: number,
    shardHash: Hash,
    peerAddress: string
  ): Promise<Result<void, Error>> {
    const dhtKey = getShardDHTKey(feedId, resolution, periodStart);

    // Convert DHT key to hash for storage
    const keyHash = await this.hashString(dhtKey);

    // Use existing DHT announce mechanism
    return this.dht.announce(toHash(keyHash), this.nodeId, peerAddress);
  }

  /**
   * Announce all shards from a manifest.
   */
  async announceManifest(
    manifest: ShardManifest,
    peerAddress: string
  ): Promise<Result<void, Error>> {
    const errors: string[] = [];

    for (const shard of manifest.shards) {
      const result = await this.announceShard(
        manifest.feedId,
        shard.resolution,
        shard.periodStart as number,
        shard.hash,
        peerAddress
      );

      if (!result.ok) {
        errors.push(`Failed to announce shard ${shard.hash}: ${result.error.message}`);
      }
    }

    // Also announce the manifest itself
    const manifestKey = this.getManifestKey(manifest.feedId);
    const manifestHash = await this.hashString(manifestKey);
    await this.dht.announce(toHash(manifestHash), this.nodeId, peerAddress);

    if (errors.length > 0) {
      return err(new Error(`Partial announcement failure: ${errors.join('; ')}`));
    }

    return ok(undefined);
  }

  /**
   * Find shards for a specific time range and resolution.
   */
  async findShards(request: ResolutionRequest): Promise<Result<ResolutionResponse, Error>> {
    const { feedId, resolution, start, end, fallback } = request;

    // First, try to get the manifest
    const manifestResult = await this.getManifest(feedId);
    if (!manifestResult.ok) {
      return err(manifestResult.error);
    }

    const manifest = manifestResult.value;

    // Check if requested resolution is available
    const availableResolutions = manifest.resolutions;
    let targetResolution = resolution;

    if (!availableResolutions.includes(resolution)) {
      // Try fallback resolutions
      const validFallback = fallback?.find((r) => availableResolutions.includes(r));

      if (validFallback !== undefined) {
        targetResolution = validFallback;
      } else {
        // Find closest available resolution
        const closest = this.findClosestResolution(resolution, availableResolutions);
        if (closest === null) {
          return err(new Error(`No available resolution for feed ${feedId}`));
        }

        // Only allow higher (coarser) resolutions as fallback
        if (closest < resolution) {
          return err(new Error(
            `Requested resolution ${RESOLUTION_NAMES[resolution]} not available, ` +
            `and finer resolutions cannot be synthesized`
          ));
        }

        targetResolution = closest;
      }
    }

    // Find shards that overlap the time range
    const matchingShards = manifest.shards.filter((shard) => {
      if (shard.resolution !== targetResolution) return false;
      const shardStart = shard.periodStart as number;
      const shardEnd = shard.periodEnd as number;
      return shardStart < (end as number) && shardEnd > (start as number);
    });

    if (matchingShards.length === 0) {
      return err(new Error(
        `No shards found for feed ${feedId} at resolution ${RESOLUTION_NAMES[targetResolution]} ` +
        `in range ${new Date(start as number).toISOString()} - ${new Date(end as number).toISOString()}`
      ));
    }

    // Find providers for each shard
    const providers = new Map<Hash, PeerId[]>();

    for (const shard of matchingShards) {
      const providersResult = await this.dht.findProviders(shard.hash);
      if (providersResult.ok && providersResult.value.length > 0) {
        // findProviders returns PeerId[] directly
        providers.set(shard.hash, providersResult.value);
      }
    }

    return ok({
      feedId,
      resolution: targetResolution,
      computed: targetResolution !== resolution,
      shards: matchingShards,
      providers,
    });
  }

  /**
   * Get manifest for a feed, using cache if available.
   */
  async getManifest(feedId: FeedId): Promise<Result<ShardManifest, Error>> {
    // Check cache
    const cached = this.manifestCache.get(feedId);
    if (cached && cached.expiresAt > Date.now()) {
      return ok(cached.manifest);
    }

    // Find manifest providers
    const manifestKey = this.getManifestKey(feedId);
    const manifestHash = await this.hashString(manifestKey);
    const providersResult = await this.dht.findProviders(toHash(manifestHash));

    if (!providersResult.ok || providersResult.value.length === 0) {
      return err(new Error(`No manifest found for feed ${feedId}`));
    }

    // For now, return a placeholder - actual fetching would require P2P data transfer
    // In a real implementation, this would fetch from a provider
    return err(new Error(
      `Manifest fetch not yet implemented - found ${providersResult.value.length} providers`
    ));
  }

  /**
   * Store manifest in local cache.
   */
  cacheManifest(manifest: ShardManifest): void {
    this.manifestCache.set(manifest.feedId, {
      manifest,
      fetchedAt: Date.now(),
      expiresAt: Date.now() + this.manifestTTL,
    });
  }

  /**
   * Clear cached manifest for a feed.
   */
  invalidateManifest(feedId: FeedId): void {
    this.manifestCache.delete(feedId);
  }

  /**
   * List shards needed to cover a time range.
   * Useful for planning downloads.
   */
  calculateRequiredShards(
    resolution: ResolutionLevel,
    start: number,
    end: number
  ): Array<{ periodStart: number; periodEnd: number }> {
    const shards: Array<{ periodStart: number; periodEnd: number }> = [];

    let current = getShardBoundary(start, resolution);
    while (current < end) {
      const shardEnd = getShardBoundaryEnd(current, resolution);
      shards.push({ periodStart: current, periodEnd: shardEnd });
      current = shardEnd;
    }

    return shards;
  }

  /**
   * Find the closest available resolution to requested.
   */
  private findClosestResolution(
    requested: ResolutionLevel,
    available: ResolutionLevel[]
  ): ResolutionLevel | null {
    if (available.length === 0) return null;

    // Sort by distance from requested
    const sorted = [...available].sort(
      (a, b) => Math.abs(a - requested) - Math.abs(b - requested)
    );

    return sorted[0];
  }

  /**
   * Hash a string to create DHT key.
   */
  private async hashString(str: string): Promise<string> {
    const encoded = new TextEncoder().encode(str);
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
}

// =============================================================================
// Resolution Negotiation Protocol
// =============================================================================

/**
 * Protocol messages for resolution negotiation.
 */
export type ResolutionMessageType =
  | 'RESOLUTION_QUERY'    // Query available resolutions
  | 'RESOLUTION_RESPONSE' // Response with available resolutions
  | 'SHARD_REQUEST'       // Request specific shard data
  | 'SHARD_RESPONSE';     // Response with shard data

export interface ResolutionMessage {
  type: ResolutionMessageType;
  requestId: string;
  feedId: FeedId;
  resolution?: ResolutionLevel;
  periodStart?: number;
  periodEnd?: number;
  shardHash?: Hash;
  availableResolutions?: ResolutionLevel[];
  error?: string;
}

/**
 * Create a resolution query message.
 */
export function createResolutionQuery(
  requestId: string,
  feedId: FeedId
): ResolutionMessage {
  return {
    type: 'RESOLUTION_QUERY',
    requestId,
    feedId,
  };
}

/**
 * Create a resolution response message.
 */
export function createResolutionResponse(
  requestId: string,
  feedId: FeedId,
  availableResolutions: ResolutionLevel[]
): ResolutionMessage {
  return {
    type: 'RESOLUTION_RESPONSE',
    requestId,
    feedId,
    availableResolutions,
  };
}

/**
 * Create a shard request message.
 */
export function createShardRequest(
  requestId: string,
  feedId: FeedId,
  resolution: ResolutionLevel,
  periodStart: number,
  shardHash: Hash
): ResolutionMessage {
  return {
    type: 'SHARD_REQUEST',
    requestId,
    feedId,
    resolution,
    periodStart,
    shardHash,
  };
}

// =============================================================================
// Factory
// =============================================================================

/**
 * Create a ResolutionDiscovery instance.
 */
export function createResolutionDiscovery(dht: KademliaDHT, nodeId: PeerId): ResolutionDiscovery {
  return new ResolutionDiscovery(dht, nodeId);
}
