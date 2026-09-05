/**
 * Catalog Layer Types (Layer 2)
 *
 * This file defines the core data structures for the D4DA data catalog:
 * - FeedMetadata: Discovery and access information for data streams
 * - Attestation: Cryptographic proofs of data provenance
 * - Verification: Trust signals and quality indicators
 * - Pricing: Monetization models for data access
 *
 * These types are the contract between the catalog, network, and UI layers.
 * This file intentionally contains zero runtime logic.
 */

// =============================================================================
// Branded Types (Type-safe identifiers)
// =============================================================================

/** Unique identifier for a data feed (UUID v4). */
export type FeedId = string & { readonly __brand: 'FeedId' };

/** Content identifier (IPFS CID). */
export type CID = string & { readonly __brand: 'CID' };

/** Ethereum-compatible address (0x prefixed, 40 hex chars). */
export type Address = string & { readonly __brand: 'Address' };

/** SHA-256 hash (64 hex chars). */
export type Hash = string & { readonly __brand: 'Hash' };

/** Cryptographic signature. */
export type Signature = string & { readonly __brand: 'Signature' };

/** Transaction hash (blockchain). */
export type TxHash = string & { readonly __brand: 'TxHash' };

/** Unix timestamp in milliseconds. */
export type Timestamp = number & { readonly __brand: 'Timestamp' };

/** Duration in milliseconds. */
export type Duration = number & { readonly __brand: 'Duration' };

// =============================================================================
// Type Guards and Constructors
// =============================================================================

/** Create a FeedId from a string (validates UUID format, normalizes to lowercase). */
export function feedId(id: string): FeedId {
  // Normalize to lowercase for consistent comparisons
  const normalized = id.toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalized)) {
    throw new Error(`Invalid FeedId: ${id}`);
  }
  return normalized as FeedId;
}

/** Create a CID from a string (validates CIDv1 format). */
export function cid(value: string): CID {
  // CIDv1 starts with 'b' (base32) or 'z' (base58btc) or 'Qm' (CIDv0)
  if (!/^(b[a-z2-7]{58,}|z[1-9A-HJ-NP-Za-km-z]{46,}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/.test(value)) {
    throw new Error(`Invalid CID: ${value}`);
  }
  return value as CID;
}

/** Create an Address from a string (validates Ethereum format). */
export function address(value: string): Address {
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new Error(`Invalid Address: ${value}`);
  }
  return value.toLowerCase() as Address;
}

/** Create a Hash from a string (validates SHA-256 format). */
export function hash(value: string): Hash {
  if (!/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`Invalid Hash: ${value}`);
  }
  return value.toLowerCase() as Hash;
}

/** Create a Timestamp from a number or Date. */
export function timestamp(value: number | Date): Timestamp {
  const ts = typeof value === 'number' ? value : value.getTime();
  // Allow negative timestamps for historical data (pre-1970)
  // D4DA is a historical archive - we need to support dates back to at least 1800
  if (!Number.isFinite(ts)) {
    throw new Error(`Invalid Timestamp: ${value}`);
  }
  return ts as Timestamp;
}

/** Create a Duration from a number. */
export function duration(ms: number): Duration {
  if (!Number.isFinite(ms) || ms < 0) {
    throw new Error(`Invalid Duration: ${ms}`);
  }
  return ms as Duration;
}

/** Generate a new random FeedId (UUID v4). */
export function generateFeedId(): FeedId {
  const hex = (n: number) => Math.floor(Math.random() * 16).toString(16);
  const s = (n: number) => Array.from({ length: n }, hex).join('');
  return feedId(`${s(8)}-${s(4)}-4${s(3)}-${['8', '9', 'a', 'b'][Math.floor(Math.random() * 4)]}${s(3)}-${s(12)}`);
}

// =============================================================================
// Enums and Constants
// =============================================================================

/** Data update frequency categories. */
export type Frequency =
  | 'tick'        // Sub-second (trades, quotes)
  | 'second'      // Per-second
  | 'minute'      // Per-minute
  | 'hourly'      // Per-hour
  | 'daily'       // Per-day
  | 'weekly'      // Per-week
  | 'monthly'     // Per-month
  | 'irregular';  // No fixed schedule

/**
 * Resolution level for multi-resolution storage.
 * Higher levels are coarser aggregations.
 */
export type ResolutionLevel = 0 | 1 | 2 | 3 | 4 | 5;

/** Resolution level constants with semantic names. */
export const Resolution = {
  /** Raw data (tick/second/minute) - full fidelity */
  RAW: 0 as ResolutionLevel,
  /** Hourly aggregates - intraday analysis */
  HOURLY: 1 as ResolutionLevel,
  /** Daily aggregates - multi-month charts */
  DAILY: 2 as ResolutionLevel,
  /** Weekly aggregates - multi-year trends */
  WEEKLY: 3 as ResolutionLevel,
  /** Monthly aggregates - decade-scale analysis */
  MONTHLY: 4 as ResolutionLevel,
  /** Yearly aggregates - century-scale data */
  YEARLY: 5 as ResolutionLevel,
} as const;

/** Map resolution level to shard period duration in milliseconds. */
export const RESOLUTION_SHARD_PERIODS: Record<ResolutionLevel, number> = {
  0: 24 * 60 * 60 * 1000,           // Raw: 1 day shards
  1: 7 * 24 * 60 * 60 * 1000,       // Hourly: 1 week shards
  2: 30 * 24 * 60 * 60 * 1000,      // Daily: ~1 month shards
  3: 91 * 24 * 60 * 60 * 1000,      // Weekly: ~1 quarter shards
  4: 365 * 24 * 60 * 60 * 1000,     // Monthly: 1 year shards
  5: 10 * 365 * 24 * 60 * 60 * 1000, // Yearly: 1 decade shards
};

/** Human-readable names for resolution levels. */
export const RESOLUTION_NAMES: Record<ResolutionLevel, string> = {
  0: 'raw',
  1: 'hourly',
  2: 'daily',
  3: 'weekly',
  4: 'monthly',
  5: 'yearly',
};

/** Pricing model for data access. */
export type PricingType =
  | 'free'         // No payment required
  | 'per_query'    // Pay per query/download
  | 'subscription' // Recurring payment
  | 'one_time';    // Single purchase for lifetime access

/** Currency for payments (Base L2 only). */
export type Currency = 'wei' | 'usd';

/** Verification level (cumulative trust signals). */
export type VerificationLevel =
  | 'unverified'           // No verification
  | 'source_verified'      // Hash matches source re-fetch
  | 'community_confirmed'  // 3+ independent attestations
  | 'stake_backed';        // Economic collateral at risk

/** License/redistribution classification. */
export type LicenseType =
  | 'public_domain'  // Explicitly public domain
  | 'cc0'            // Creative Commons Zero
  | 'cc_by'          // Creative Commons Attribution
  | 'cc_by_sa'       // Creative Commons Attribution-ShareAlike
  | 'api_tos'        // Subject to API Terms of Service
  | 'unknown';       // License not declared

/** License metadata for a feed. */
export interface LicenseInfo {
  /** License classification. */
  type: LicenseType;
  /** Source or license URL for reference. */
  url?: string;
  /** Whether redistribution is allowed under this license. */
  redistributionAllowed: boolean;
  /** Optional notes for human context. */
  notes?: string;
}

/** Data category for discovery. */
export type Category =
  | 'crypto'
  | 'equities'
  | 'forex'
  | 'commodities'
  | 'macro'
  | 'weather'
  | 'health'
  | 'social'
  | 'environment'
  | 'energy'
  | 'mobility'
  | 'custom';

// =============================================================================
// Core Data Structures
// =============================================================================

/**
 * Temporal coverage of a data feed.
 */
export interface TemporalCoverage {
  /** Earliest data point (Unix ms). */
  start: Timestamp;
  /** Latest data point (Unix ms). */
  end: Timestamp;
  /** Typical update frequency. */
  frequency: Frequency;
  /** Timezone of the source (IANA format, e.g., "America/New_York"). */
  timezone?: string;
}

/**
 * Source provenance information.
 */
export interface SourceInfo {
  /** Original source URL (for re-verification). */
  url?: string;
  /** Collection method description. */
  method?: string;
  /** API name or provider. */
  provider?: string;
  /** When the attestation was created. */
  attestedAt: Timestamp;
  /** Additional source metadata. */
  metadata?: Record<string, unknown>;
}

/**
 * Verification status and trust signals.
 */
export interface VerificationStatus {
  /** Current verification level. */
  level: VerificationLevel;
  /** Whether hash matches source re-fetch. */
  sourceVerified: boolean;
  /** Number of independent community attestations. */
  communityAttestations: number;
  /** Amount of tokens staked (in smallest unit). */
  stakeAmount?: bigint;
  /** Last verification timestamp. */
  lastVerifiedAt?: Timestamp;
  /** List of attester addresses. */
  attesters?: Address[];
}

/**
 * Pricing configuration for data access.
 */
export interface Pricing {
  /** Pricing model type. */
  type: PricingType;
  /** Price amount (in smallest currency unit). */
  amount?: bigint;
  /** Currency for payment. */
  currency?: Currency;
  /** Subscription period (for subscription type). */
  period?: Duration;
  /** Custom pricing metadata. */
  metadata?: Record<string, unknown>;
}

/**
 * Contributor information.
 */
export interface Contributor {
  /** Wallet address. */
  address: Address;
  /** Display name (optional). */
  name?: string;
  /** Reputation score (0-100). */
  reputation: number;
  /** Total feeds contributed. */
  feedCount: number;
  /** Account creation timestamp. */
  createdAt: Timestamp;
}

/**
 * Feed usage statistics.
 */
export interface FeedStats {
  /** Total number of data rows. */
  rowCount: number;
  /** Size in bytes. */
  sizeBytes: number;
  /** Total download/query count. */
  accessCount: number;
  /** Unique users who accessed. */
  uniqueUsers: number;
  /** Last access timestamp. */
  lastAccessedAt?: Timestamp;
  /** Last update timestamp. */
  lastUpdatedAt: Timestamp;
}

/**
 * Complete feed metadata for catalog discovery.
 * This is the primary data structure for the catalog layer.
 */
export interface FeedMetadata {
  // === Identity ===
  /** Unique feed identifier. */
  id: FeedId;
  /** Content identifier (IPFS CID). */
  cid: CID;

  // === Contributor ===
  /** Feed contributor/owner. */
  contributor: Contributor;

  // === Description ===
  /** Human-readable name. */
  name: string;
  /** Detailed description (markdown supported). */
  description: string;
  /** Searchable tags. */
  tags: string[];
  /** Primary category. */
  category: Category;
  /** Unit of measurement (e.g., "USD", "celsius"). */
  unit?: string;

  // === Temporal ===
  /** Temporal coverage information. */
  coverage: TemporalCoverage;

  // === Provenance ===
  /** Source information. */
  source: SourceInfo;
  /** License metadata and redistribution rules. */
  license: LicenseInfo;

  // === Trust ===
  /** Verification status. */
  verification: VerificationStatus;

  // === P2P Distribution ===
  /** P2P distribution status (content hash, peer count). */
  distribution?: DistributionStatus;

  // === Multi-Resolution ===
  /** Resolution levels available for this feed. */
  resolution?: ResolutionInfo;
  /** CID of shard manifest (for multi-resolution discovery). */
  shardManifestCid?: CID;

  // === Access ===
  /** Pricing configuration. */
  pricing: Pricing;

  // === Statistics ===
  /** Usage statistics. */
  stats: FeedStats;

  // === Metadata ===
  /** Feed creation timestamp. */
  createdAt: Timestamp;
  /** Last metadata update timestamp. */
  updatedAt: Timestamp;
  /** Schema version for migrations. */
  schemaVersion: number;
}

// =============================================================================
// Attestation Types
// =============================================================================

/**
 * Subject of an attestation.
 */
export interface AttestationSubject {
  /** Type of subject being attested. */
  type: 'feed' | 'claim' | 'plugin';
  /** Subject identifier. */
  id: FeedId | string;
  /** Content identifier. */
  cid: CID;
}

/**
 * Cryptographic proof for attestation.
 */
export interface AttestationProof {
  /** SHA-256 hash of the attested content. */
  dataHash: Hash;
  /** Attester's cryptographic signature. */
  signature: Signature;
  /** Optional L2 anchor transaction hash. */
  anchorTx?: TxHash;
  /** Signature algorithm used. */
  algorithm: 'secp256k1' | 'ed25519';
}

/**
 * Source verification result (for re-fetch comparison).
 */
export interface SourceVerification {
  /** Original source URL. */
  url: string;
  /** When source was fetched. */
  fetchedAt: Timestamp;
  /** Hash of the fetched response. */
  responseHash: Hash;
  /** Whether hash matches the attestation. */
  matches: boolean;
}

/**
 * Complete attestation record.
 */
export interface Attestation {
  /** Unique attestation identifier. */
  id: string;
  /** What is being attested. */
  subject: AttestationSubject;
  /** Who is attesting. */
  attester: Address;
  /** When attestation was created. */
  timestamp: Timestamp;
  /** Cryptographic proof. */
  proof: AttestationProof;
  /** Optional source verification. */
  sourceVerification?: SourceVerification;
  /** Attestation type. */
  type: 'source' | 'community' | 'stake';
  /** Whether attestation is still valid. */
  valid: boolean;
  /** Optional revocation reason. */
  revocationReason?: string;
}

// =============================================================================
// P2P Distribution Types
// =============================================================================

/** Peer identifier in the P2P network. */
export type PeerId = string & { readonly __brand: 'PeerId' };

/**
 * P2P distribution status for a feed.
 */
export interface DistributionStatus {
  /** SHA-256 hash of the data (content address). */
  contentHash: Hash;
  /** Number of peers hosting this data. */
  peerCount: number;
  /** Last DHT announcement timestamp. */
  lastAnnounce?: Timestamp;
  /** Known peer IDs with this data. */
  knownPeers?: PeerId[];
}

// =============================================================================
// Multi-Resolution Storage Types
// =============================================================================

/**
 * Resolution metadata for a feed.
 * Describes what resolution levels are available.
 */
export interface ResolutionInfo {
  /** Available resolution levels (sorted ascending). */
  available: ResolutionLevel[];
  /** Native resolution of source data (finest available). */
  native: ResolutionLevel;
  /** Highest resolution currently stored (may differ from native if pruned). */
  stored: ResolutionLevel;
}

/**
 * Aggregated data point for a time period.
 * Contains OHLC + statistics for flexible querying.
 */
export interface AggregatedPoint {
  /** Period start timestamp (Unix ms). */
  periodStart: number;
  /** Period end timestamp (Unix ms). */
  periodEnd: number;
  /** First value in period (open). */
  open: number;
  /** Highest value in period. */
  high: number;
  /** Lowest value in period. */
  low: number;
  /** Last value in period (close). */
  close: number;
  /** Sum of all values in period. */
  sum: number;
  /** Count of raw points in period. */
  count: number;
  /** Pre-computed mean (sum/count). */
  mean: number;
  /** Standard deviation (optional, expensive to compute). */
  std?: number;
}

/**
 * Metadata for a single time-based shard.
 */
export interface ShardInfo {
  /** Content hash (DHT address). */
  hash: Hash;
  /** Resolution level of this shard. */
  resolution: ResolutionLevel;
  /** Period start timestamp (Unix ms). */
  periodStart: Timestamp;
  /** Period end timestamp (Unix ms). */
  periodEnd: Timestamp;
  /** Size in bytes. */
  sizeBytes: number;
  /** Number of points in shard. */
  pointCount: number;
}

/**
 * Manifest listing all shards for a feed.
 * Published to DHT for discovery.
 */
export interface ShardManifest {
  /** Feed this manifest belongs to. */
  feedId: FeedId;
  /** Available resolution levels. */
  resolutions: ResolutionLevel[];
  /** Temporal coverage per resolution level. */
  coverage: Partial<Record<ResolutionLevel, {
    start: Timestamp;
    end: Timestamp;
    shardCount: number;
  }>>;
  /** Individual shard metadata. */
  shards: ShardInfo[];
  /** When manifest was last updated. */
  updatedAt: Timestamp;
  /** Manifest schema version. */
  version: number;
}

/**
 * Proof-of-transfer receipt for P2P data transfer.
 * Generated when data is served from one peer to another.
 */
export interface TransferReceipt {
  /** Wallet settlement authorization is distinct from wallet-free custody. */
  signatureKind?: 'wallet-v2' | 'peer-p256' | 'local-cache';
  custodyProof?: import('../lib/signed-record').SignedRecord<{
    id: string; dataHash: Hash; feedId: FeedId; from: Address; to: Address; sizeBytes: number; timestamp: Timestamp;
  }>;
  /** Unique receipt identifier. */
  id: string;
  /** SHA-256 hash of transferred data. */
  dataHash: Hash;
  /** Associated feed ID. */
  feedId: FeedId;
  /** Peer who served the data. */
  from: Address;
  /** Peer who received the data. */
  to: Address;
  /** Size of transferred data in bytes. */
  sizeBytes: number;
  /** When transfer occurred. */
  timestamp: Timestamp;
  /** Receiver's signature acknowledging receipt. */
  signature: Signature;
  /** Whether receipt has been settled on Base L2. */
  settled: boolean;
  /** Settlement transaction hash (if settled). */
  settlementTx?: TxHash;
}

// =============================================================================
// Reward Types (Base L2)
// =============================================================================

/**
 * Contributor reward tracking.
 * Contributors earn 70% of data access fees.
 */
export interface ContributorRewards {
  /** Contributor wallet address. */
  address: Address;
  /** Total wei earned (all time). */
  totalEarned: bigint;
  /** Wei pending next settlement. */
  pendingSettlement: bigint;
  /** Last settlement transaction hash. */
  lastSettlementTx?: TxHash;
  /** Last settlement timestamp. */
  lastSettlementAt?: Timestamp;
  /** Number of feeds contributing to rewards. */
  feedCount: number;
}

/**
 * Relay node reward tracking.
 * Relay nodes earn 5% of remaining per hop for serving cached data.
 */
export interface RelayRewards {
  /** Relay node wallet address. */
  address: Address;
  /** Total transfers served. */
  transfersServed: number;
  /** Total bytes served. */
  bytesServed: bigint;
  /** Total wei earned (all time). */
  totalEarned: bigint;
  /** Wei pending next settlement. */
  pendingSettlement: bigint;
  /** Last settlement transaction hash. */
  lastSettlementTx?: TxHash;
  /** Last settlement timestamp. */
  lastSettlementAt?: Timestamp;
}

/**
 * Batch settlement recipient type.
 * - contributor: Data provider (50%)
 * - validator: Verifies data integrity (20%)
 * - protocol: Development treasury (20%)
 * - data_fund: Public goods subsidy (10%)
 * - relay: Legacy relay rewards (deprecated)
 */
export type BatchRecipientType = 'contributor' | 'validator' | 'protocol' | 'data_fund' | 'relay';

/**
 * Batch settlement record for Base L2.
 * Receipts are batched weekly and settled in a single transaction.
 *
 * Uses 50/20/20/10 reward split:
 * - 50% to contributor
 * - 20% to validator
 * - 20% to protocol treasury
 * - 10% to data fund
 */
export interface BatchSettlement {
  /** Unique settlement batch ID. */
  id: string;
  /** Settlement period start. */
  periodStart: Timestamp;
  /** Settlement period end. */
  periodEnd: Timestamp;
  /** Recipient payouts. */
  recipients: Array<{
    address: Address;
    amount: bigint;
    type: BatchRecipientType;
  }>;
  /** Total wei distributed. */
  totalAmount: bigint;
  /** Number of receipts in batch. */
  receiptCount: number;
  /** Settlement transaction hash. */
  transactionHash?: TxHash;
  /** Settlement timestamp. */
  settledAt?: Timestamp;
  /** Settlement status. */
  status: 'pending' | 'submitted' | 'confirmed' | 'failed';
  /** Error message if failed. */
  error?: string;
}

// =============================================================================
// Query and Filter Types
// =============================================================================

/**
 * Options for searching the catalog.
 */
export interface CatalogSearchOptions {
  /** Text search query (matches name, description). */
  query?: string;
  /** Filter by tags (OR logic). */
  tags?: string[];
  /** Filter by category. */
  category?: Category;
  /** Filter by contributor address. */
  contributor?: Address;
  /** Minimum reputation score. */
  minReputation?: number;
  /** Minimum verification level. */
  minVerification?: VerificationLevel;
  /** Pricing filter. */
  priceType?: 'all' | 'free' | 'paid';
  /** Maximum price (0 for free only). */
  maxPrice?: bigint;
  /** Require redistribution to be allowed. */
  redistributionOnly?: boolean;
  /** Price currency filter. */
  currency?: Currency;
  /** Temporal range filter (feed must overlap). */
  temporalRange?: {
    start: Timestamp;
    end: Timestamp;
  };
  /** Sort field. */
  sortBy?: 'relevance' | 'created' | 'updated' | 'popularity' | 'reputation';
  /** Sort direction. */
  sortOrder?: 'asc' | 'desc';
  /** Maximum results to return. */
  limit?: number;
  /** Offset for pagination. */
  offset?: number;
}

/**
 * Result of a catalog search.
 */
export interface CatalogSearchResult {
  /** Matching feeds. */
  feeds: FeedMetadata[];
  /** Total number of matches (for pagination). */
  total: number;
  /** Search execution time in ms. */
  executionTimeMs: number;
}

// =============================================================================
// Event Types (for subscriptions)
// =============================================================================

/** Catalog event types. */
export type CatalogEventType =
  | 'feed:created'
  | 'feed:updated'
  | 'feed:deleted'
  | 'attestation:created'
  | 'attestation:revoked'
  | 'verification:updated';

/**
 * Catalog event for subscriptions.
 */
export interface CatalogEvent<T = unknown> {
  /** Event type. */
  type: CatalogEventType;
  /** Event timestamp. */
  timestamp: Timestamp;
  /** Associated feed ID (if applicable). */
  feedId?: FeedId;
  /** Event payload. */
  payload: T;
}

// =============================================================================
// Validation Helpers
// =============================================================================

/**
 * Validation result with detailed errors.
 */
export interface ValidationResult {
  /** Whether validation passed. */
  valid: boolean;
  /** List of validation errors. */
  errors: ValidationError[];
}

/**
 * Detailed validation error.
 */
export interface ValidationError {
  /** Field path (e.g., "pricing.amount"). */
  field: string;
  /** Error message. */
  message: string;
  /** Error code for programmatic handling. */
  code: string;
}

/**
 * Validate FeedMetadata structure.
 */
export function validateFeedMetadata(feed: Partial<FeedMetadata>): ValidationResult {
  const errors: ValidationError[] = [];

  // Required fields
  if (!feed.id) {
    errors.push({ field: 'id', message: 'Feed ID is required', code: 'REQUIRED' });
  }
  if (!feed.cid) {
    errors.push({ field: 'cid', message: 'CID is required', code: 'REQUIRED' });
  }
  if (!feed.name?.trim()) {
    errors.push({ field: 'name', message: 'Name is required', code: 'REQUIRED' });
  }
  if (!feed.description?.trim()) {
    errors.push({ field: 'description', message: 'Description is required', code: 'REQUIRED' });
  }
  if (!feed.contributor?.address) {
    errors.push({ field: 'contributor.address', message: 'Contributor address is required', code: 'REQUIRED' });
  }

  // Name length
  if (feed.name && feed.name.length > 100) {
    errors.push({ field: 'name', message: 'Name must be 100 characters or less', code: 'MAX_LENGTH' });
  }

  // Description length
  if (feed.description && feed.description.length > 5000) {
    errors.push({ field: 'description', message: 'Description must be 5000 characters or less', code: 'MAX_LENGTH' });
  }

  // Tags limit
  if (feed.tags && feed.tags.length > 20) {
    errors.push({ field: 'tags', message: 'Maximum 20 tags allowed', code: 'MAX_COUNT' });
  }

  // Temporal coverage validation
  if (feed.coverage) {
    if (feed.coverage.start > feed.coverage.end) {
      errors.push({ field: 'coverage', message: 'Start time must be before end time', code: 'INVALID_RANGE' });
    }
  }

  // Pricing validation
  if (feed.pricing) {
    if (feed.pricing.type !== 'free' && (feed.pricing.amount === undefined || feed.pricing.amount < 0n)) {
      errors.push({ field: 'pricing.amount', message: 'Price amount required for paid feeds', code: 'REQUIRED' });
    }
    if (feed.pricing.type === 'subscription' && !feed.pricing.period) {
      errors.push({ field: 'pricing.period', message: 'Subscription period required', code: 'REQUIRED' });
    }
  }

  // Reputation bounds
  if (feed.contributor?.reputation !== undefined) {
    if (feed.contributor.reputation < 0 || feed.contributor.reputation > 100) {
      errors.push({ field: 'contributor.reputation', message: 'Reputation must be 0-100', code: 'OUT_OF_RANGE' });
    }
  }

  // License validation
  if (!feed.license) {
    errors.push({ field: 'license', message: 'License is required', code: 'REQUIRED' });
  } else {
    if (typeof feed.license.redistributionAllowed !== 'boolean') {
      errors.push({ field: 'license.redistributionAllowed', message: 'Redistribution flag must be boolean', code: 'REQUIRED' });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

// =============================================================================
// Factory Functions
// =============================================================================

/** Current schema version for migrations. */
export const CURRENT_SCHEMA_VERSION = 1;

/**
 * Create a new FeedMetadata with defaults.
 * Accepts plain numbers for timestamps and converts them to branded types.
 */
export function createFeedMetadata(
  params: Pick<FeedMetadata, 'name' | 'description' | 'category'> & {
    cid: CID;
    contributorAddress: Address;
    tags?: string[];
    unit?: string;
    coverage: {
      start: number;
      end: number;
      frequency: Frequency;
      timezone?: string;
    };
    source: Omit<SourceInfo, 'attestedAt'>;
    license?: LicenseInfo;
    pricing?: {
      type: PricingType;
      amount?: bigint;
      currency?: Currency;
      period?: number;
    };
  }
): FeedMetadata {
  const now = timestamp(Date.now());

  return {
    id: generateFeedId(),
    cid: params.cid,
    contributor: {
      address: params.contributorAddress,
      reputation: 0,
      feedCount: 0,
      createdAt: now,
    },
    name: params.name,
    description: params.description,
    tags: params.tags ?? [],
    category: params.category,
    unit: params.unit,
    coverage: {
      ...params.coverage,
      start: timestamp(params.coverage.start),
      end: timestamp(params.coverage.end),
      frequency: params.coverage.frequency,
    },
    source: {
      ...params.source,
      attestedAt: now,
    },
    license: params.license ?? {
      type: 'unknown',
      redistributionAllowed: false,
    },
    verification: {
      level: 'unverified',
      sourceVerified: false,
      communityAttestations: 0,
    },
    pricing: {
      type: params.pricing?.type ?? 'free',
      amount: params.pricing?.amount,
      currency: params.pricing?.currency,
      period: params.pricing?.period ? duration(params.pricing.period) : undefined,
    },
    stats: {
      rowCount: 0,
      sizeBytes: 0,
      accessCount: 0,
      uniqueUsers: 0,
      lastUpdatedAt: now,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: CURRENT_SCHEMA_VERSION,
  };
}

/**
 * Create a new Attestation.
 */
export function createAttestation(
  params: Pick<Attestation, 'subject' | 'attester' | 'type'> & {
    dataHash: Hash;
    signature: Signature;
    algorithm?: 'secp256k1' | 'ed25519';
    sourceUrl?: string;
  }
): Attestation {
  const now = timestamp(Date.now());

  return {
    id: crypto.randomUUID(),
    subject: params.subject,
    attester: params.attester,
    timestamp: now,
    proof: {
      dataHash: params.dataHash,
      signature: params.signature,
      algorithm: params.algorithm ?? 'secp256k1',
    },
    sourceVerification: params.sourceUrl
      ? {
          url: params.sourceUrl,
          fetchedAt: now,
          responseHash: params.dataHash,
          matches: true,
        }
      : undefined,
    type: params.type,
    valid: true,
  };
}
