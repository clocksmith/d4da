/**
 * Reputation Engine
 *
 * Calculates and tracks contributor reputation scores (0-100).
 *
 * Reputation is based on:
 * - Data quality: Verification pass rate
 * - Consistency: Uptime and data availability
 * - Stake: Amount staked (higher stake = higher trust)
 * - History: Length of contribution history
 * - Volume: Total data served successfully
 *
 * Score breakdown (weights configurable):
 * - Quality: 40% - Verification success rate
 * - Stake: 25% - Stake amount (log scale, caps at 10k USDC)
 * - History: 15% - Account age and consistency
 * - Volume: 20% - Total successful transfers
 */

import type { Address, Timestamp, Hash } from '../catalog/types';
import { timestamp } from '../catalog/types';

// =============================================================================
// Types
// =============================================================================

/**
 * Reputation score components.
 */
export interface ReputationComponents {
  /** Quality score (0-100): verification pass rate */
  quality: number;
  /** Stake score (0-100): based on stake amount */
  stake: number;
  /** History score (0-100): account age and consistency */
  history: number;
  /** Volume score (0-100): total data served */
  volume: number;
}

/**
 * Full reputation record for a contributor.
 */
export interface ReputationRecord {
  /** Contributor address */
  address: Address;
  /** Overall reputation score (0-100) */
  score: number;
  /** Component breakdown */
  components: ReputationComponents;
  /** Last calculation timestamp */
  calculatedAt: Timestamp;
  /** Total verifications (pass + fail) */
  totalVerifications: number;
  /** Passed verifications */
  passedVerifications: number;
  /** Total bytes served */
  totalBytesServed: bigint;
  /** Total successful transfers */
  totalTransfers: number;
  /** Account creation timestamp */
  accountCreatedAt: Timestamp;
  /** Current stake amount (in wei/USDC) */
  stakeAmount: bigint;
}

/**
 * Input data for reputation calculation.
 */
export interface ReputationInput {
  /** Total verification attempts */
  totalVerifications: number;
  /** Passed verifications */
  passedVerifications: number;
  /** Total bytes served successfully */
  totalBytesServed: bigint;
  /** Total successful transfers */
  totalTransfers: number;
  /** Account creation timestamp */
  accountCreatedAt: Timestamp;
  /** Current stake amount (in smallest unit) */
  stakeAmount: bigint;
  /** Failed verification hashes (for penalty tracking) */
  failedHashes?: Hash[];
}

/**
 * Reputation calculation weights.
 */
export interface ReputationWeights {
  /** Weight for quality component (default: 0.40) */
  quality: number;
  /** Weight for stake component (default: 0.25) */
  stake: number;
  /** Weight for history component (default: 0.15) */
  history: number;
  /** Weight for volume component (default: 0.20) */
  volume: number;
}

/**
 * Reputation engine configuration.
 */
export interface ReputationConfig {
  /** Component weights */
  weights: ReputationWeights;
  /** Minimum verifications for full quality score */
  minVerificationsForFullScore: number;
  /** Stake amount for maximum stake score (in smallest unit) */
  maxStakeForFullScore: bigint;
  /** Account age for maximum history score (in ms) */
  maxAgeForFullScore: number;
  /** Transfers for maximum volume score */
  maxTransfersForFullScore: number;
  /** Penalty per failed verification (0-1) */
  failurePenalty: number;
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Default reputation weights (sum to 1.0).
 */
export const DEFAULT_WEIGHTS: ReputationWeights = {
  quality: 0.40,
  stake: 0.25,
  history: 0.15,
  volume: 0.20,
};

/**
 * Default configuration.
 */
export const DEFAULT_CONFIG: ReputationConfig = {
  weights: DEFAULT_WEIGHTS,
  minVerificationsForFullScore: 100,
  maxStakeForFullScore: BigInt('10000000000'), // 10,000 USDC (6 decimals)
  maxAgeForFullScore: 365 * 24 * 60 * 60 * 1000, // 1 year
  maxTransfersForFullScore: 10000,
  failurePenalty: 0.05, // 5% penalty per failure
};

// =============================================================================
// Reputation Calculation Functions
// =============================================================================

/**
 * Calculate quality score based on verification pass rate.
 *
 * @param passed - Number of passed verifications
 * @param total - Total verifications
 * @param minForFull - Minimum verifications for full score
 * @returns Quality score (0-100)
 */
export function calculateQualityScore(
  passed: number,
  total: number,
  minForFull: number = DEFAULT_CONFIG.minVerificationsForFullScore
): number {
  if (total === 0) return 50; // Neutral score for no history

  const passRate = passed / total;

  // Scale by verification count (more verifications = more confident)
  const confidence = Math.min(1, total / minForFull);

  // Base score from pass rate
  const baseScore = passRate * 100;

  // Adjust towards 50 based on confidence
  const adjustedScore = 50 + (baseScore - 50) * confidence;

  return Math.round(Math.max(0, Math.min(100, adjustedScore)));
}

/**
 * Calculate stake score based on stake amount (log scale).
 *
 * @param stakeAmount - Current stake in smallest unit
 * @param maxStake - Maximum stake for full score
 * @returns Stake score (0-100)
 */
export function calculateStakeScore(
  stakeAmount: bigint,
  maxStake: bigint = DEFAULT_CONFIG.maxStakeForFullScore
): number {
  if (stakeAmount === 0n) return 0;
  if (stakeAmount >= maxStake) return 100;

  // Log scale: each 10x increase is significant
  const ratio = Number(stakeAmount) / Number(maxStake);
  const logScore = Math.log10(ratio * 9 + 1) / Math.log10(10);

  return Math.round(Math.max(0, Math.min(100, logScore * 100)));
}

/**
 * Calculate history score based on account age.
 *
 * @param createdAt - Account creation timestamp
 * @param maxAge - Maximum age for full score
 * @returns History score (0-100)
 */
export function calculateHistoryScore(
  createdAt: Timestamp,
  maxAge: number = DEFAULT_CONFIG.maxAgeForFullScore
): number {
  const now = Date.now();
  const age = now - (createdAt as number);

  if (age <= 0) return 0;
  if (age >= maxAge) return 100;

  // Linear scale with slight curve favoring older accounts
  const ratio = age / maxAge;
  const score = Math.sqrt(ratio) * 100;

  return Math.round(Math.max(0, Math.min(100, score)));
}

/**
 * Calculate volume score based on total transfers.
 *
 * @param transfers - Total successful transfers
 * @param maxTransfers - Maximum transfers for full score
 * @returns Volume score (0-100)
 */
export function calculateVolumeScore(
  transfers: number,
  maxTransfers: number = DEFAULT_CONFIG.maxTransfersForFullScore
): number {
  if (transfers === 0) return 0;
  if (transfers >= maxTransfers) return 100;

  // Log scale for volume
  const ratio = transfers / maxTransfers;
  const logScore = Math.log10(ratio * 9 + 1) / Math.log10(10);

  return Math.round(Math.max(0, Math.min(100, logScore * 100)));
}

/**
 * Calculate overall reputation score from components.
 *
 * @param components - Individual component scores
 * @param weights - Component weights
 * @returns Overall score (0-100)
 */
export function calculateOverallScore(
  components: ReputationComponents,
  weights: ReputationWeights = DEFAULT_WEIGHTS
): number {
  const score =
    components.quality * weights.quality +
    components.stake * weights.stake +
    components.history * weights.history +
    components.volume * weights.volume;

  return Math.round(Math.max(0, Math.min(100, score)));
}

/**
 * Calculate full reputation record from input data.
 *
 * @param address - Contributor address
 * @param input - Input data for calculation
 * @param config - Configuration options
 * @returns Full reputation record
 */
export function calculateReputation(
  address: Address,
  input: ReputationInput,
  config: ReputationConfig = DEFAULT_CONFIG
): ReputationRecord {
  // Calculate individual components
  const components: ReputationComponents = {
    quality: calculateQualityScore(
      input.passedVerifications,
      input.totalVerifications,
      config.minVerificationsForFullScore
    ),
    stake: calculateStakeScore(input.stakeAmount, config.maxStakeForFullScore),
    history: calculateHistoryScore(input.accountCreatedAt, config.maxAgeForFullScore),
    volume: calculateVolumeScore(input.totalTransfers, config.maxTransfersForFullScore),
  };

  // Apply failure penalties to quality score
  if (input.failedHashes && input.failedHashes.length > 0) {
    const penalty = input.failedHashes.length * config.failurePenalty * 100;
    components.quality = Math.max(0, components.quality - penalty);
  }

  // Calculate overall score
  const score = calculateOverallScore(components, config.weights);

  return {
    address,
    score,
    components,
    calculatedAt: timestamp(Date.now()),
    totalVerifications: input.totalVerifications,
    passedVerifications: input.passedVerifications,
    totalBytesServed: input.totalBytesServed,
    totalTransfers: input.totalTransfers,
    accountCreatedAt: input.accountCreatedAt,
    stakeAmount: input.stakeAmount,
  };
}

// =============================================================================
// Reputation Engine Class
// =============================================================================

/**
 * Reputation calculation engine with caching.
 */
export class ReputationEngine {
  private config: ReputationConfig;
  private cache: Map<Address, ReputationRecord> = new Map();
  private cacheMaxAge: number = 5 * 60 * 1000; // 5 minutes

  constructor(config: Partial<ReputationConfig> = {}) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      weights: { ...DEFAULT_WEIGHTS, ...config.weights },
    };
  }

  /**
   * Calculate reputation for a contributor.
   */
  calculate(address: Address, input: ReputationInput): ReputationRecord {
    const record = calculateReputation(address, input, this.config);
    this.cache.set(address, record);
    return record;
  }

  /**
   * Get cached reputation (if still valid).
   */
  getCached(address: Address): ReputationRecord | null {
    const cached = this.cache.get(address);
    if (!cached) return null;

    const age = Date.now() - (cached.calculatedAt as number);
    if (age > this.cacheMaxAge) {
      this.cache.delete(address);
      return null;
    }

    return cached;
  }

  /**
   * Get reputation tier based on score.
   */
  getTier(score: number): 'unverified' | 'newcomer' | 'established' | 'trusted' | 'elite' {
    if (score < 10) return 'unverified';
    if (score < 40) return 'newcomer';
    if (score < 70) return 'established';
    if (score < 90) return 'trusted';
    return 'elite';
  }

  /**
   * Get tier color for UI.
   */
  getTierColor(tier: string): string {
    const colors: Record<string, string> = {
      unverified: '#666666',
      newcomer: '#888888',
      established: '#4a9eff',
      trusted: '#00ff41',
      elite: '#ffd700',
    };
    return colors[tier] || '#666666';
  }

  /**
   * Get current configuration.
   */
  getConfig(): ReputationConfig {
    return { ...this.config };
  }

  /**
   * Clear the cache.
   */
  clearCache(): void {
    this.cache.clear();
  }
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create a new reputation engine.
 */
export function createReputationEngine(
  config?: Partial<ReputationConfig>
): ReputationEngine {
  return new ReputationEngine(config);
}

// =============================================================================
// Global Singleton
// =============================================================================

let globalEngine: ReputationEngine | null = null;

/**
 * Get the global reputation engine.
 */
export function getReputationEngine(): ReputationEngine {
  if (!globalEngine) {
    globalEngine = new ReputationEngine();
  }
  return globalEngine;
}
