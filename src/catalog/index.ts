/**
 * Data Catalog API (Layer 2)
 *
 * High-level interface for discovering, publishing, and managing data feeds.
 * Builds on CatalogStorage with search indexing and verification integration.
 */

import {
  catalogStorage,
  CatalogStorage,
} from './storage';

import { getBootstrapFeeds } from '../data/bootstrap';

import type {
  FeedId,
  FeedMetadata,
  Attestation,
  Address,
  CID,
  Hash,
  Timestamp,
  Category,
  VerificationLevel,
  CatalogSearchOptions,
  CatalogSearchResult,
  CatalogEvent,
  CatalogEventType,
  ValidationResult,
} from './types';

import {
  timestamp,
  validateFeedMetadata,
  createFeedMetadata,
  createAttestation,
  address,
  hash,
} from './types';

import { verifySignature } from './attestation';

// =============================================================================
// Types
// =============================================================================

type EventCallback = (event: CatalogEvent) => void;
type Unsubscribe = () => void;

/**
 * Options for publishing a new feed.
 */
export interface PublishOptions {
  /** Content identifier (IPFS CID). */
  cid: CID;
  /** Human-readable name. */
  name: string;
  /** Detailed description. */
  description: string;
  /** Primary category. */
  category: Category;
  /** Searchable tags. */
  tags?: string[];
  /** Unit of measurement. */
  unit?: string;
  /** Temporal coverage. */
  coverage: {
    start: number;
    end: number;
    frequency: 'tick' | 'second' | 'minute' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'irregular';
    timezone?: string;
  };
  /** Source information. */
  source: {
    url?: string;
    method?: string;
    provider?: string;
  };
  /** License metadata and redistribution rules. */
  license?: {
    type: 'public_domain' | 'cc0' | 'cc_by' | 'cc_by_sa' | 'api_tos' | 'unknown';
    url?: string;
    redistributionAllowed: boolean;
    notes?: string;
  };
  /** Pricing (defaults to free). Base L2 only. */
  pricing?: {
    type: 'free' | 'per_query' | 'subscription' | 'one_time';
    amount?: bigint;
    currency?: 'wei' | 'usd';  // Base L2 only - no sats
    period?: number;
  };
  /** Row count (for stats). */
  rowCount?: number;
  /** Size in bytes (for stats). */
  sizeBytes?: number;
}

/**
 * Result of feed publication.
 */
export interface PublishResult {
  /** Published feed metadata. */
  feed: FeedMetadata;
  /** Validation warnings (non-blocking). */
  warnings?: string[];
}

// =============================================================================
// Search Index (In-Memory)
// =============================================================================

/**
 * Simple in-memory search index for fast text search.
 * Will be replaced with more sophisticated indexing in future versions.
 */
class SearchIndex {
  private feedIndex: Map<FeedId, {
    tokens: Set<string>;
    feed: FeedMetadata;
  }> = new Map();

  /**
   * Tokenize text for indexing.
   */
  private tokenize(text: string): Set<string> {
    return new Set(
      text
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length > 1)
    );
  }

  /**
   * Add or update a feed in the index.
   */
  index(feed: FeedMetadata): void {
    const tokens = new Set<string>();

    // Index name
    this.tokenize(feed.name).forEach((t) => tokens.add(t));

    // Index description
    this.tokenize(feed.description).forEach((t) => tokens.add(t));

    // Index tags
    feed.tags.forEach((tag) => {
      this.tokenize(tag).forEach((t) => tokens.add(t));
    });

    // Index category
    tokens.add(feed.category.toLowerCase());

    // Index provider
    if (feed.source.provider) {
      this.tokenize(feed.source.provider).forEach((t) => tokens.add(t));
    }

    this.feedIndex.set(feed.id, { tokens, feed });
  }

  /**
   * Remove a feed from the index.
   */
  remove(id: FeedId): void {
    this.feedIndex.delete(id);
  }

  /**
   * Search for feeds matching a query.
   */
  search(query: string): FeedMetadata[] {
    const queryTokens = this.tokenize(query);
    if (queryTokens.size === 0) {
      return Array.from(this.feedIndex.values()).map((e) => e.feed);
    }

    const results: Array<{ feed: FeedMetadata; score: number }> = [];

    for (const { tokens, feed } of this.feedIndex.values()) {
      let matchCount = 0;
      for (const qt of queryTokens) {
        for (const t of tokens) {
          if (t.includes(qt) || qt.includes(t)) {
            matchCount++;
            break;
          }
        }
      }

      if (matchCount > 0) {
        results.push({
          feed,
          score: matchCount / queryTokens.size,
        });
      }
    }

    // Sort by relevance score
    results.sort((a, b) => b.score - a.score);

    return results.map((r) => r.feed);
  }

  /**
   * Get all indexed feeds.
   */
  getAll(): FeedMetadata[] {
    return Array.from(this.feedIndex.values()).map((e) => e.feed);
  }

  /**
   * Clear the index.
   */
  clear(): void {
    this.feedIndex.clear();
  }

  /**
   * Get index size.
   */
  get size(): number {
    return this.feedIndex.size;
  }
}

// =============================================================================
// DataCatalog Class
// =============================================================================

/**
 * Main catalog API for discovering and managing data feeds.
 */
export class DataCatalog {
  private storage: CatalogStorage;
  private searchIndex: SearchIndex;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  constructor(storage: CatalogStorage = catalogStorage) {
    this.storage = storage;
    this.searchIndex = new SearchIndex();
  }

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  /**
   * Initialize the catalog (loads index from storage).
   * Automatically seeds bootstrap feeds if storage is empty.
   */
  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      // Initialize storage
      await this.storage.init();

      // Load all feeds into search index
      let feeds = await this.storage.getAllFeeds();

      // Seed bootstrap feeds if storage is empty
      if (feeds.length === 0) {
        console.log('[Catalog] Seeding bootstrap feeds...');
        const bootstrapFeeds = getBootstrapFeeds();
        for (const feed of bootstrapFeeds) {
          await this.storage.putFeed(feed);
          this.searchIndex.index(feed);
        }
        console.log(`[Catalog] Seeded ${bootstrapFeeds.length} bootstrap feeds`);
        feeds = bootstrapFeeds;
      } else {
        // Index existing feeds
        for (const feed of feeds) {
          this.searchIndex.index(feed);
        }
      }

      // Subscribe to storage events to keep index in sync
      this.storage.on('feed:created', (event) => {
        if (event.payload) {
          this.searchIndex.index(event.payload as FeedMetadata);
        }
      });

      this.storage.on('feed:updated', (event) => {
        if (event.payload) {
          this.searchIndex.index(event.payload as FeedMetadata);
        }
      });

      this.storage.on('feed:deleted', (event) => {
        if (event.feedId) {
          this.searchIndex.remove(event.feedId);
        }
      });

      this.initialized = true;
    })();

    return this.initPromise;
  }

  /**
   * Force re-seed bootstrap feeds (adds any missing feeds).
   * Useful when new bootstrap feeds are added.
   */
  async seedBootstrapFeeds(): Promise<number> {
    await this.ensureInit();

    const bootstrapFeeds = getBootstrapFeeds();
    const existingFeeds = await this.storage.getAllFeeds();
    const existingNames = new Set(existingFeeds.map(f => f.name));

    let seeded = 0;
    for (const feed of bootstrapFeeds) {
      if (!existingNames.has(feed.name)) {
        await this.storage.putFeed(feed);
        this.searchIndex.index(feed);
        seeded++;
      }
    }

    if (seeded > 0) {
      console.log(`[Catalog] Seeded ${seeded} new bootstrap feeds`);
    }

    return seeded;
  }

  /**
   * Ensure catalog is initialized.
   */
  private async ensureInit(): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }
  }

  // ---------------------------------------------------------------------------
  // Feed Discovery
  // ---------------------------------------------------------------------------

  /**
   * Search for feeds matching criteria.
   */
  async search(options: CatalogSearchOptions = {}): Promise<CatalogSearchResult> {
    await this.ensureInit();
    const startTime = performance.now();

    // Start with text search if query provided
    let feeds = options.query
      ? this.searchIndex.search(options.query)
      : this.searchIndex.getAll();

    // Apply filters
    feeds = feeds.filter((feed) => {
      // Category filter
      if (options.category && feed.category !== options.category) {
        return false;
      }

      // Tags filter (OR logic)
      if (options.tags && options.tags.length > 0) {
        const hasMatchingTag = options.tags.some((tag) =>
          feed.tags.some((ft) => ft.toLowerCase().includes(tag.toLowerCase()))
        );
        if (!hasMatchingTag) return false;
      }

      // Contributor filter
      if (options.contributor && feed.contributor.address !== options.contributor) {
        return false;
      }

      // Reputation filter
      if (options.minReputation !== undefined && feed.contributor.reputation < options.minReputation) {
        return false;
      }

      // Verification filter
      if (options.minVerification) {
        const levels: VerificationLevel[] = ['unverified', 'source_verified', 'community_confirmed', 'stake_backed'];
        const minIndex = levels.indexOf(options.minVerification);
        const feedIndex = levels.indexOf(feed.verification.level);
        if (feedIndex < minIndex) return false;
      }

      // Price type filter
      if (options.priceType && options.priceType !== 'all') {
        if (options.priceType === 'free' && feed.pricing.type !== 'free') {
          return false;
        }
        if (options.priceType === 'paid' && feed.pricing.type === 'free') {
          return false;
        }
      }

      // Redistribution filter
      if (options.redistributionOnly && feed.license?.redistributionAllowed !== true) {
        return false;
      }

      // Price filter
      if (options.maxPrice !== undefined) {
        if (feed.pricing.type !== 'free') {
          const price = feed.pricing.amount ?? 0n;
          if (price > options.maxPrice) return false;
        }
      }

      // Currency filter
      if (options.currency && feed.pricing.type !== 'free') {
        if (feed.pricing.currency !== options.currency) return false;
      }

      // Temporal range filter
      if (options.temporalRange) {
        const feedStart = feed.coverage.start as number;
        const feedEnd = feed.coverage.end as number;
        const rangeStart = options.temporalRange.start as number;
        const rangeEnd = options.temporalRange.end as number;

        // Check for overlap
        if (feedEnd < rangeStart || feedStart > rangeEnd) {
          return false;
        }
      }

      return true;
    });

    const total = feeds.length;

    // Apply sorting
    const sortBy = options.sortBy ?? 'relevance';
    const sortOrder = options.sortOrder ?? 'desc';
    const multiplier = sortOrder === 'asc' ? 1 : -1;

    feeds.sort((a, b) => {
      switch (sortBy) {
        case 'created':
          return multiplier * ((a.createdAt as number) - (b.createdAt as number));
        case 'updated':
          return multiplier * ((a.updatedAt as number) - (b.updatedAt as number));
        case 'popularity':
          return multiplier * (a.stats.accessCount - b.stats.accessCount);
        case 'reputation':
          return multiplier * (a.contributor.reputation - b.contributor.reputation);
        case 'relevance':
        default:
          // Relevance is already handled by search index ordering
          return 0;
      }
    });

    // Apply pagination
    const offset = options.offset ?? 0;
    const limit = options.limit ?? 50;
    feeds = feeds.slice(offset, offset + limit);

    return {
      feeds,
      total,
      executionTimeMs: performance.now() - startTime,
    };
  }

  /**
   * Get a single feed by ID.
   */
  async getFeed(id: FeedId): Promise<FeedMetadata | null> {
    await this.ensureInit();
    return this.storage.getFeed(id);
  }

  /**
   * Get feeds by contributor.
   */
  async getFeedsByContributor(contributorAddress: Address): Promise<FeedMetadata[]> {
    await this.ensureInit();
    return this.storage.getFeedsByContributor(contributorAddress);
  }

  /**
   * Get trending feeds (most accessed recently).
   */
  async getTrending(limit = 10): Promise<FeedMetadata[]> {
    await this.ensureInit();

    const result = await this.search({
      sortBy: 'popularity',
      sortOrder: 'desc',
      limit,
    });

    return result.feeds;
  }

  /**
   * Get recently updated feeds.
   */
  async getRecent(limit = 10): Promise<FeedMetadata[]> {
    await this.ensureInit();

    const result = await this.search({
      sortBy: 'updated',
      sortOrder: 'desc',
      limit,
    });

    return result.feeds;
  }

  // ---------------------------------------------------------------------------
  // Feed Publication
  // ---------------------------------------------------------------------------

  /**
   * Publish a new feed to the catalog.
   */
  async publish(
    contributorAddress: Address,
    options: PublishOptions
  ): Promise<PublishResult> {
    await this.ensureInit();

    // Create feed metadata
    const feed = createFeedMetadata({
      cid: options.cid,
      contributorAddress,
      name: options.name,
      description: options.description,
      category: options.category,
      tags: options.tags,
      unit: options.unit,
      coverage: {
        start: options.coverage.start,
        end: options.coverage.end,
        frequency: options.coverage.frequency,
        timezone: options.coverage.timezone,
      },
      source: options.source,
      license: options.license,
      pricing: options.pricing,
    });

    if (!feed.license.redistributionAllowed) {
      throw new CatalogError(
        'LICENSE_BLOCKED',
        'Redistribution is not allowed for this license. Update license or permissions before publishing.',
      );
    }

    // Update stats if provided
    if (options.rowCount !== undefined) {
      feed.stats.rowCount = options.rowCount;
    }
    if (options.sizeBytes !== undefined) {
      feed.stats.sizeBytes = options.sizeBytes;
    }

    // Validate
    const validation = validateFeedMetadata(feed);
    if (!validation.valid) {
      throw new CatalogError(
        'VALIDATION_FAILED',
        `Feed validation failed: ${validation.errors.map((e) => e.message).join(', ')}`,
        validation.errors
      );
    }

    // Store
    await this.storage.putFeed(feed);

    return { feed };
  }

  /**
   * Update an existing feed.
   */
  async updateFeed(
    id: FeedId,
    contributorAddress: Address,
    updates: Partial<Pick<FeedMetadata, 'name' | 'description' | 'tags' | 'pricing' | 'coverage'>>
  ): Promise<FeedMetadata> {
    await this.ensureInit();

    // Verify ownership
    const existing = await this.storage.getFeed(id);
    if (!existing) {
      throw new CatalogError('NOT_FOUND', `Feed not found: ${id}`);
    }

    if (existing.contributor.address !== contributorAddress) {
      throw new CatalogError('UNAUTHORIZED', 'Only the contributor can update this feed');
    }

    // Update
    const updated = await this.storage.updateFeed(id, updates);
    if (!updated) {
      throw new CatalogError('UPDATE_FAILED', 'Failed to update feed');
    }

    return updated;
  }

  /**
   * Delete a feed.
   */
  async deleteFeed(id: FeedId, contributorAddress: Address): Promise<void> {
    await this.ensureInit();

    // Verify ownership
    const existing = await this.storage.getFeed(id);
    if (!existing) {
      throw new CatalogError('NOT_FOUND', `Feed not found: ${id}`);
    }

    if (existing.contributor.address !== contributorAddress) {
      throw new CatalogError('UNAUTHORIZED', 'Only the contributor can delete this feed');
    }

    const deleted = await this.storage.deleteFeed(id);
    if (!deleted) {
      throw new CatalogError('DELETE_FAILED', 'Failed to delete feed');
    }
  }

  // ---------------------------------------------------------------------------
  // Verification & Attestation
  // ---------------------------------------------------------------------------

  /**
   * Add an attestation to a feed.
   */
  async addAttestation(
    feedId: FeedId,
    attesterAddress: Address,
    params: {
      dataHash: Hash;
      signature: string;
      type: 'source' | 'community' | 'stake';
      sourceUrl?: string;
    }
  ): Promise<Attestation> {
    await this.ensureInit();

    // Verify feed exists
    const feed = await this.storage.getFeed(feedId);
    if (!feed) {
      throw new CatalogError('NOT_FOUND', `Feed not found: ${feedId}`);
    }

    // Verify signature before accepting attestation
    const sigValid = await verifySignature(
      `attest:${feedId}:${params.dataHash}`,
      params.signature as any,
      attesterAddress,
    );
    if (!sigValid) {
      throw new CatalogError('VALIDATION', 'Invalid attestation signature');
    }

    // Create attestation
    const attestation = createAttestation({
      subject: {
        type: 'feed',
        id: feedId,
        cid: feed.cid,
      },
      attester: attesterAddress,
      dataHash: params.dataHash,
      signature: params.signature as any,
      type: params.type,
      sourceUrl: params.sourceUrl,
    });

    // Store attestation
    await this.storage.putAttestation(attestation);

    // Update feed verification status
    await this.updateVerificationStatus(feedId);

    return attestation;
  }

  /**
   * Get attestations for a feed.
   */
  async getAttestations(feedId: FeedId): Promise<Attestation[]> {
    await this.ensureInit();
    return this.storage.getAttestationsForFeed(feedId);
  }

  /**
   * Revoke an attestation.
   */
  async revokeAttestation(
    attestationId: string,
    attesterAddress: Address,
    reason: string
  ): Promise<void> {
    await this.ensureInit();

    const attestation = await this.storage.getAttestation(attestationId);
    if (!attestation) {
      throw new CatalogError('NOT_FOUND', `Attestation not found: ${attestationId}`);
    }

    if (attestation.attester !== attesterAddress) {
      throw new CatalogError('UNAUTHORIZED', 'Only the attester can revoke this attestation');
    }

    await this.storage.revokeAttestation(attestationId, reason);

    // Update feed verification status
    await this.updateVerificationStatus(attestation.subject.id as FeedId);
  }

  /**
   * Update a feed's verification status based on attestations.
   */
  private async updateVerificationStatus(feedId: FeedId): Promise<void> {
    const feed = await this.storage.getFeed(feedId);
    if (!feed) return;

    const attestations = await this.storage.getAttestationsForFeed(feedId);
    const validAttestations = attestations.filter((a) => a.valid);

    // Calculate verification level
    const sourceAttestations = validAttestations.filter((a) => a.type === 'source');
    const communityAttestations = validAttestations.filter((a) => a.type === 'community');
    const stakeAttestations = validAttestations.filter((a) => a.type === 'stake');

    let level: VerificationLevel = 'unverified';

    if (sourceAttestations.length > 0 && sourceAttestations.some((a) => a.sourceVerification?.matches)) {
      level = 'source_verified';
    }

    if (communityAttestations.length >= 3) {
      level = 'community_confirmed';
    }

    if (stakeAttestations.length > 0) {
      level = 'stake_backed';
    }

    // Update feed
    await this.storage.updateFeed(feedId, {
      verification: {
        level,
        sourceVerified: sourceAttestations.some((a) => a.sourceVerification?.matches),
        communityAttestations: communityAttestations.length,
        stakeAmount: stakeAttestations.length > 0 ? 1000n : undefined, // Placeholder
        lastVerifiedAt: timestamp(Date.now()),
        attesters: validAttestations.map((a) => a.attester),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Statistics
  // ---------------------------------------------------------------------------

  /**
   * Record an access to a feed (for popularity tracking).
   */
  async recordAccess(feedId: FeedId, userAddress?: Address): Promise<void> {
    await this.ensureInit();

    const feed = await this.storage.getFeed(feedId);
    if (!feed) return;

    await this.storage.updateFeed(feedId, {
      stats: {
        ...feed.stats,
        accessCount: feed.stats.accessCount + 1,
        uniqueUsers: userAddress ? feed.stats.uniqueUsers + 1 : feed.stats.uniqueUsers,
        lastAccessedAt: timestamp(Date.now()),
      },
    });
  }

  /**
   * Get catalog statistics.
   */
  async getStats(): Promise<{
    totalFeeds: number;
    totalAttestations: number;
    feedsByCategory: Record<Category, number>;
    verificationBreakdown: Record<VerificationLevel, number>;
  }> {
    await this.ensureInit();

    const feeds = this.searchIndex.getAll();

    const feedsByCategory: Record<string, number> = {};
    const verificationBreakdown: Record<string, number> = {};

    for (const feed of feeds) {
      feedsByCategory[feed.category] = (feedsByCategory[feed.category] ?? 0) + 1;
      verificationBreakdown[feed.verification.level] = (verificationBreakdown[feed.verification.level] ?? 0) + 1;
    }

    return {
      totalFeeds: feeds.length,
      totalAttestations: 0, // Would need to count from storage
      feedsByCategory: feedsByCategory as Record<Category, number>,
      verificationBreakdown: verificationBreakdown as Record<VerificationLevel, number>,
    };
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  /**
   * Subscribe to catalog events.
   */
  on(type: CatalogEventType | '*', callback: EventCallback): Unsubscribe {
    return this.storage.on(type, callback);
  }

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  /**
   * Clear all catalog data (use with caution).
   */
  async clear(): Promise<void> {
    await this.ensureInit();
    await this.storage.clearAll();
    this.searchIndex.clear();
  }

  /**
   * Export all catalog data.
   */
  async export(): Promise<{
    feeds: FeedMetadata[];
    attestations: Attestation[];
  }> {
    await this.ensureInit();
    const data = await this.storage.exportAll();
    return {
      feeds: data.feeds,
      attestations: data.attestations,
    };
  }

  /**
   * Import catalog data.
   */
  async import(data: {
    feeds?: FeedMetadata[];
    attestations?: Attestation[];
  }): Promise<{ feedsImported: number; attestationsImported: number }> {
    await this.ensureInit();
    const result = await this.storage.importAll(data);

    // Rebuild search index
    if (data.feeds) {
      for (const feed of data.feeds) {
        this.searchIndex.index(feed);
      }
    }

    return result;
  }
}

// =============================================================================
// Error Class
// =============================================================================

/**
 * Catalog-specific error with code for programmatic handling.
 */
export class CatalogError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'CatalogError';
  }
}

// =============================================================================
// Singleton Export
// =============================================================================

/** Shared catalog instance. */
export const catalog = new DataCatalog();

// Re-export types
export * from './types';
export { catalogStorage, CatalogStorage } from './storage';
