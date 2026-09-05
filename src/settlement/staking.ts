/**
 * Staking and Validator Slashing (Layer 5)
 *
 * Provides scaffolding for validator staking and slashing mechanics.
 * Validators stake collateral to participate in data verification,
 * earning 20% of transfer fees. Slashing penalizes malicious behavior.
 *
 * Slashable offenses:
 * - Providing invalid data (hash mismatch)
 * - Failing to serve announced content
 * - Signing conflicting attestations
 * - Prolonged unavailability after announcing data
 *
 * NOTE: This is scaffolding for when the settlement contract is deployed.
 * All contract interactions are simulated until deployment.
 *
 * @module settlement/staking
 */

import type { Address, Hash, FeedId, Timestamp } from '../catalog/types';
import type { TransferReceipt } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err, apiError, type ApiError } from '../lib/result';
import { timestamp } from '../catalog/types';

// =============================================================================
// Slashing Condition Types
// =============================================================================

/**
 * Types of slashable offenses.
 */
export type SlashingReason =
  | 'invalid_data'           // Data hash doesn't match announced hash
  | 'unavailable_content'    // Failed to serve content after announcement
  | 'conflicting_attestation'// Signed multiple attestations for same content with different hashes
  | 'prolonged_unavailability'// Node offline for extended period after announcing
  | 'invalid_receipt'        // Signed invalid or fraudulent transfer receipt
  | 'collusion';             // Evidence of coordinated manipulation

/**
 * Severity level determines slash percentage.
 */
export type SlashingSeverity = 'minor' | 'moderate' | 'severe' | 'critical';

/**
 * Conditions that trigger slashing.
 */
export interface SlashingConditions {
  /** Reason for slashing. */
  reason: SlashingReason;

  /** Severity level. */
  severity: SlashingSeverity;

  /** Evidence supporting the slash. */
  evidence: SlashingEvidence;

  /** Timestamp of the offense. */
  timestamp: Timestamp;

  /** Optional grace period before slash is executed (ms). */
  gracePeriodMs?: number;
}

/**
 * Evidence for a slashing event.
 */
export interface SlashingEvidence {
  /** Type of evidence. */
  type: 'hash_mismatch' | 'timeout' | 'conflicting_signatures' | 'receipt_fraud' | 'other';

  /** Expected value (e.g., expected hash). */
  expected?: string;

  /** Actual value observed. */
  actual?: string;

  /** Related receipts or attestations. */
  relatedIds?: string[];

  /** Additional context. */
  details?: Record<string, unknown>;
}

/**
 * Slash percentage by severity.
 */
export const SLASH_PERCENTAGES: Record<SlashingSeverity, number> = {
  minor: 1,       // 1% of stake
  moderate: 5,    // 5% of stake
  severe: 25,     // 25% of stake
  critical: 100,  // Full stake (ejection)
};

/**
 * Map slashing reasons to default severity.
 */
export const DEFAULT_SEVERITY: Record<SlashingReason, SlashingSeverity> = {
  invalid_data: 'severe',
  unavailable_content: 'moderate',
  conflicting_attestation: 'critical',
  prolonged_unavailability: 'minor',
  invalid_receipt: 'severe',
  collusion: 'critical',
};

// =============================================================================
// Validator Types
// =============================================================================

/**
 * Validator registration status.
 */
export type ValidatorStatus =
  | 'pending'    // Registered but stake not confirmed
  | 'active'     // Actively validating
  | 'jailed'     // Temporarily suspended (can be released)
  | 'slashed'    // Stake partially slashed
  | 'ejected';   // Fully slashed and removed

/**
 * Validator information.
 */
export interface ValidatorInfo {
  /** Validator wallet address. */
  address: Address;

  /** Current stake amount (wei). */
  stakeAmount: bigint;

  /** Current status. */
  status: ValidatorStatus;

  /** When validator registered. */
  registeredAt: Timestamp;

  /** Last activity timestamp. */
  lastActiveAt: Timestamp;

  /** Total data validated (bytes). */
  totalValidatedBytes: bigint;

  /** Total receipts validated. */
  totalReceiptsValidated: number;

  /** Number of successful validations. */
  successfulValidations: number;

  /** Number of failed validations. */
  failedValidations: number;

  /** Historical slashing events. */
  slashingHistory: SlashingRecord[];

  /** Total amount slashed (wei). */
  totalSlashed: bigint;

  /** Feeds this validator is responsible for. */
  assignedFeeds?: FeedId[];

  /** Validator metadata (optional name, URL, etc.). */
  metadata?: Record<string, unknown>;
}

/**
 * Record of a slashing event.
 */
export interface SlashingRecord {
  /** Unique identifier. */
  id: string;

  /** Validator address. */
  validator: Address;

  /** Slashing conditions. */
  conditions: SlashingConditions;

  /** Amount slashed (wei). */
  amount: bigint;

  /** Status of slash execution. */
  status: 'pending' | 'executed' | 'contested' | 'reverted';

  /** Transaction hash (if executed). */
  txHash?: string;

  /** When slash was recorded. */
  recordedAt: Timestamp;

  /** When slash was executed (if applicable). */
  executedAt?: Timestamp;
}

/**
 * Stake operation parameters.
 */
export interface StakeParams {
  /** Amount to stake (wei). */
  amount: bigint;

  /** Optional feeds to validate. */
  feeds?: FeedId[];

  /** Optional metadata. */
  metadata?: Record<string, unknown>;
}

/**
 * Unstake operation parameters.
 */
export interface UnstakeParams {
  /** Amount to unstake (wei). */
  amount: bigint;
}

// =============================================================================
// Validator Registry Interface
// =============================================================================

/**
 * Validator registry interface for tracking validators and stakes.
 * Implementations may be in-memory (for testing) or contract-backed.
 */
export interface ValidatorRegistry {
  /**
   * Register a new validator with stake.
   */
  register(
    address: Address,
    params: StakeParams
  ): Promise<Result<ValidatorInfo, ApiError>>;

  /**
   * Add stake to existing validator.
   */
  stake(
    address: Address,
    amount: bigint
  ): Promise<Result<ValidatorInfo, ApiError>>;

  /**
   * Initiate unstaking (subject to unbonding period).
   */
  unstake(
    address: Address,
    params: UnstakeParams
  ): Promise<Result<ValidatorInfo, ApiError>>;

  /**
   * Execute a slash against a validator.
   */
  slash(
    address: Address,
    conditions: SlashingConditions
  ): Promise<Result<SlashingRecord, ApiError>>;

  /**
   * Get validator info by address.
   */
  getValidator(address: Address): Promise<Result<ValidatorInfo | null, ApiError>>;

  /**
   * Get all active validators.
   */
  getActiveValidators(): Promise<Result<ValidatorInfo[], ApiError>>;

  /**
   * Get validators for a specific feed.
   */
  getValidatorsForFeed(feedId: FeedId): Promise<Result<ValidatorInfo[], ApiError>>;

  /**
   * Check if address is an active validator.
   */
  isActiveValidator(address: Address): Promise<Result<boolean, ApiError>>;

  /**
   * Get minimum stake requirement.
   */
  getMinimumStake(): Promise<Result<bigint, ApiError>>;

  /**
   * Get total staked amount across all validators.
   */
  getTotalStaked(): Promise<Result<bigint, ApiError>>;
}

// =============================================================================
// Staking Configuration
// =============================================================================

/**
 * Staking configuration.
 */
export interface StakingConfig {
  /** Minimum stake to become a validator (wei). */
  minimumStake: bigint;

  /** Unbonding period (ms) - time between unstake request and withdrawal. */
  unbondingPeriod: number;

  /** Maximum validators per feed. */
  maxValidatorsPerFeed: number;

  /** Grace period before slashing for unavailability (ms). */
  unavailabilityGracePeriod: number;

  /** Whether slashing is enabled (can be disabled for testing). */
  slashingEnabled: boolean;
}

/**
 * Default staking configuration.
 */
export const DEFAULT_STAKING_CONFIG: StakingConfig = {
  minimumStake: 100000000000000000n, // 0.1 ETH
  unbondingPeriod: 604800000,        // 7 days
  maxValidatorsPerFeed: 10,
  unavailabilityGracePeriod: 86400000, // 24 hours
  slashingEnabled: true,
};

// =============================================================================
// In-Memory Validator Registry (Testing/Development)
// =============================================================================

/**
 * In-memory validator registry for testing and development.
 * Production should use contract-backed implementation.
 */
export class InMemoryValidatorRegistry implements ValidatorRegistry {
  private validators: Map<Address, ValidatorInfo> = new Map();
  private feedValidators: Map<FeedId, Set<Address>> = new Map();
  private slashingRecords: Map<string, SlashingRecord> = new Map();
  private config: StakingConfig;

  constructor(config: Partial<StakingConfig> = {}) {
    this.config = { ...DEFAULT_STAKING_CONFIG, ...config };
  }

  async register(
    address: Address,
    params: StakeParams
  ): Promise<Result<ValidatorInfo, ApiError>> {
    // Check if already registered
    if (this.validators.has(address)) {
      return err(
        apiError('ALREADY_REGISTERED', 'Validator already registered', {
          retryable: false,
          details: { address },
        })
      );
    }

    // Check minimum stake
    if (params.amount < this.config.minimumStake) {
      return err(
        apiError('INSUFFICIENT_STAKE', 'Stake below minimum requirement', {
          retryable: false,
          details: {
            provided: params.amount.toString(),
            minimum: this.config.minimumStake.toString(),
          },
        })
      );
    }

    const now = timestamp(Date.now());
    const validator: ValidatorInfo = {
      address,
      stakeAmount: params.amount,
      status: 'active',
      registeredAt: now,
      lastActiveAt: now,
      totalValidatedBytes: 0n,
      totalReceiptsValidated: 0,
      successfulValidations: 0,
      failedValidations: 0,
      slashingHistory: [],
      totalSlashed: 0n,
      assignedFeeds: params.feeds,
      metadata: params.metadata,
    };

    this.validators.set(address, validator);

    // Register for feeds
    if (params.feeds) {
      for (const feedId of params.feeds) {
        if (!this.feedValidators.has(feedId)) {
          this.feedValidators.set(feedId, new Set());
        }
        this.feedValidators.get(feedId)!.add(address);
      }
    }

    console.log(`[Staking] Validator registered: ${address} with ${params.amount} wei`);
    return ok(validator);
  }

  async stake(
    address: Address,
    amount: bigint
  ): Promise<Result<ValidatorInfo, ApiError>> {
    const validator = this.validators.get(address);
    if (!validator) {
      return err(
        apiError('NOT_FOUND', 'Validator not registered', {
          retryable: false,
          details: { address },
        })
      );
    }

    if (validator.status === 'ejected') {
      return err(
        apiError('EJECTED', 'Validator has been ejected and cannot stake', {
          retryable: false,
          details: { address },
        })
      );
    }

    validator.stakeAmount += amount;
    validator.lastActiveAt = timestamp(Date.now());

    // Reactivate if jailed and meets minimum
    if (validator.status === 'jailed' && validator.stakeAmount >= this.config.minimumStake) {
      validator.status = 'active';
    }

    console.log(`[Staking] Validator ${address} added stake: ${amount} wei`);
    return ok(validator);
  }

  async unstake(
    address: Address,
    params: UnstakeParams
  ): Promise<Result<ValidatorInfo, ApiError>> {
    const validator = this.validators.get(address);
    if (!validator) {
      return err(
        apiError('NOT_FOUND', 'Validator not registered', {
          retryable: false,
          details: { address },
        })
      );
    }

    if (params.amount > validator.stakeAmount) {
      return err(
        apiError('INSUFFICIENT_STAKE', 'Unstake amount exceeds stake', {
          retryable: false,
          details: {
            requested: params.amount.toString(),
            available: validator.stakeAmount.toString(),
          },
        })
      );
    }

    // Note: In real implementation, this would initiate unbonding period
    validator.stakeAmount -= params.amount;
    validator.lastActiveAt = timestamp(Date.now());

    // Check if below minimum
    if (validator.stakeAmount < this.config.minimumStake) {
      validator.status = 'jailed';
      console.log(`[Staking] Validator ${address} jailed: stake below minimum`);
    }

    console.log(`[Staking] Validator ${address} unstaked: ${params.amount} wei`);
    return ok(validator);
  }

  async slash(
    address: Address,
    conditions: SlashingConditions
  ): Promise<Result<SlashingRecord, ApiError>> {
    const validator = this.validators.get(address);
    if (!validator) {
      return err(
        apiError('NOT_FOUND', 'Validator not registered', {
          retryable: false,
          details: { address },
        })
      );
    }

    if (!this.config.slashingEnabled) {
      console.log(`[Staking] Slashing disabled, skipping slash for ${address}`);
      return err(
        apiError('SLASHING_DISABLED', 'Slashing is currently disabled', {
          retryable: false,
        })
      );
    }

    // Calculate slash amount
    const slashPercent = SLASH_PERCENTAGES[conditions.severity];
    const slashAmount = (validator.stakeAmount * BigInt(slashPercent)) / 100n;

    const now = timestamp(Date.now());
    const record: SlashingRecord = {
      id: crypto.randomUUID(),
      validator: address,
      conditions,
      amount: slashAmount,
      status: 'executed', // In-memory executes immediately
      recordedAt: now,
      executedAt: now,
    };

    // Apply slash
    validator.stakeAmount -= slashAmount;
    validator.totalSlashed += slashAmount;
    validator.slashingHistory.push(record);
    validator.failedValidations++;

    // Update status based on severity
    if (conditions.severity === 'critical' || validator.stakeAmount < this.config.minimumStake) {
      validator.status = 'ejected';
      // Remove from all feeds
      for (const feedValidators of this.feedValidators.values()) {
        feedValidators.delete(address);
      }
      console.log(`[Staking] Validator ${address} EJECTED: ${conditions.reason}`);
    } else {
      validator.status = 'slashed';
      console.log(`[Staking] Validator ${address} slashed ${slashPercent}%: ${conditions.reason}`);
    }

    this.slashingRecords.set(record.id, record);
    return ok(record);
  }

  async getValidator(address: Address): Promise<Result<ValidatorInfo | null, ApiError>> {
    return ok(this.validators.get(address) || null);
  }

  async getActiveValidators(): Promise<Result<ValidatorInfo[], ApiError>> {
    const active = Array.from(this.validators.values()).filter(
      (v) => v.status === 'active'
    );
    return ok(active);
  }

  async getValidatorsForFeed(feedId: FeedId): Promise<Result<ValidatorInfo[], ApiError>> {
    const addresses = this.feedValidators.get(feedId);
    if (!addresses) {
      return ok([]);
    }

    const validators: ValidatorInfo[] = [];
    for (const addr of addresses) {
      const v = this.validators.get(addr);
      if (v && v.status === 'active') {
        validators.push(v);
      }
    }
    return ok(validators);
  }

  async isActiveValidator(address: Address): Promise<Result<boolean, ApiError>> {
    const validator = this.validators.get(address);
    return ok(validator?.status === 'active');
  }

  async getMinimumStake(): Promise<Result<bigint, ApiError>> {
    return ok(this.config.minimumStake);
  }

  async getTotalStaked(): Promise<Result<bigint, ApiError>> {
    let total = 0n;
    for (const v of this.validators.values()) {
      total += v.stakeAmount;
    }
    return ok(total);
  }

  /**
   * Get slashing record by ID.
   */
  getSlashingRecord(id: string): SlashingRecord | undefined {
    return this.slashingRecords.get(id);
  }

  /**
   * Get all slashing records.
   */
  getAllSlashingRecords(): SlashingRecord[] {
    return Array.from(this.slashingRecords.values());
  }

  /**
   * Clear all data (for testing).
   */
  clear(): void {
    this.validators.clear();
    this.feedValidators.clear();
    this.slashingRecords.clear();
  }
}

// =============================================================================
// Slashing Detection Hooks
// =============================================================================

/**
 * Detect invalid data slashing condition from receipt verification failure.
 */
export function detectInvalidDataSlash(
  receipt: TransferReceipt,
  expectedHash: Hash,
  actualHash: Hash
): SlashingConditions | null {
  if (expectedHash === actualHash) {
    return null;
  }

  return {
    reason: 'invalid_data',
    severity: DEFAULT_SEVERITY.invalid_data,
    evidence: {
      type: 'hash_mismatch',
      expected: expectedHash,
      actual: actualHash,
      relatedIds: [receipt.id],
      details: {
        feedId: receipt.feedId,
        dataHash: receipt.dataHash,
        from: receipt.from,
      },
    },
    timestamp: timestamp(Date.now()),
  };
}

/**
 * Detect unavailable content slashing condition.
 */
export function detectUnavailableContentSlash(
  validatorAddress: Address,
  contentHash: Hash,
  feedId: FeedId,
  announcedAt: Timestamp,
  config: StakingConfig = DEFAULT_STAKING_CONFIG
): SlashingConditions | null {
  const now = Date.now();
  const timeSinceAnnounce = now - announcedAt;

  // Only slash after grace period
  if (timeSinceAnnounce < config.unavailabilityGracePeriod) {
    return null;
  }

  return {
    reason: 'unavailable_content',
    severity: DEFAULT_SEVERITY.unavailable_content,
    evidence: {
      type: 'timeout',
      expected: 'content available',
      actual: 'content unavailable',
      details: {
        contentHash,
        feedId,
        announcedAt,
        checkedAt: now,
        unavailableDuration: timeSinceAnnounce,
      },
    },
    timestamp: timestamp(now),
    gracePeriodMs: config.unavailabilityGracePeriod,
  };
}

/**
 * Detect conflicting attestation slashing condition.
 */
export function detectConflictingAttestationSlash(
  validatorAddress: Address,
  feedId: FeedId,
  hash1: Hash,
  hash2: Hash,
  attestationIds: [string, string]
): SlashingConditions {
  return {
    reason: 'conflicting_attestation',
    severity: DEFAULT_SEVERITY.conflicting_attestation,
    evidence: {
      type: 'conflicting_signatures',
      expected: 'single hash per content',
      actual: `two different hashes: ${hash1.slice(0, 16)}... and ${hash2.slice(0, 16)}...`,
      relatedIds: attestationIds,
      details: {
        feedId,
        hash1,
        hash2,
      },
    },
    timestamp: timestamp(Date.now()),
  };
}

/**
 * Detect invalid receipt slashing condition.
 */
export function detectInvalidReceiptSlash(
  receipt: TransferReceipt,
  reason: string
): SlashingConditions {
  return {
    reason: 'invalid_receipt',
    severity: DEFAULT_SEVERITY.invalid_receipt,
    evidence: {
      type: 'receipt_fraud',
      actual: reason,
      relatedIds: [receipt.id],
      details: {
        receiptId: receipt.id,
        from: receipt.from,
        to: receipt.to,
        feedId: receipt.feedId,
        dataHash: receipt.dataHash,
      },
    },
    timestamp: timestamp(Date.now()),
  };
}

// =============================================================================
// Receipt Verification Hook
// =============================================================================

/**
 * Hook for verifying transfer receipts and detecting slashable offenses.
 * Call this after receipt signature verification.
 */
export async function verifyReceiptForSlashing(
  receipt: TransferReceipt,
  registry: ValidatorRegistry,
  options: {
    /** Expected data hash for content verification. */
    expectedHash?: Hash;
    /** Actual hash of received data. */
    actualHash?: Hash;
    /** Whether the receipt signature is valid. */
    signatureValid: boolean;
  }
): Promise<Result<SlashingConditions | null, ApiError>> {
  const { expectedHash, actualHash, signatureValid } = options;
  if (receipt.signatureKind === 'peer-p256' || receipt.signatureKind === 'local-cache') return ok(null);

  // Check if sender is a validator
  const isValidatorResult = await registry.isActiveValidator(receipt.from);
  if (!isValidatorResult.ok) {
    return err(isValidatorResult.error);
  }

  // Non-validators can't be slashed
  if (!isValidatorResult.value) {
    return ok(null);
  }

  // Check for invalid receipt (bad signature)
  if (!signatureValid) {
    const conditions = detectInvalidReceiptSlash(receipt, 'Invalid signature');
    return ok(conditions);
  }

  // Check for data hash mismatch
  if (expectedHash && actualHash && expectedHash !== actualHash) {
    const conditions = detectInvalidDataSlash(receipt, expectedHash, actualHash);
    return ok(conditions);
  }

  return ok(null);
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create an in-memory validator registry.
 */
export function createValidatorRegistry(
  config?: Partial<StakingConfig>
): InMemoryValidatorRegistry {
  return new InMemoryValidatorRegistry(config);
}

/**
 * Create slashing conditions from a reason.
 */
export function createSlashingConditions(
  reason: SlashingReason,
  evidence: SlashingEvidence,
  severity?: SlashingSeverity
): SlashingConditions {
  return {
    reason,
    severity: severity ?? DEFAULT_SEVERITY[reason],
    evidence,
    timestamp: timestamp(Date.now()),
  };
}
