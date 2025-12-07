/**
 * Staking Types
 *
 * Defines types for the staking mechanism on Base L2.
 *
 * Contributors can stake USDC to:
 * - Increase reputation score (stake component)
 * - Enable high-value data feeds
 * - Get slashed for providing invalid data
 */

import type { Address, Timestamp, TxHash, FeedId } from '../catalog/types';

// =============================================================================
// Stake Types
// =============================================================================

/**
 * Stake status.
 */
export type StakeStatus = 'active' | 'pending' | 'withdrawing' | 'slashed' | 'withdrawn';

/**
 * Stake record for a contributor.
 */
export interface Stake {
  /** Unique stake ID */
  id: string;
  /** Staker address */
  staker: Address;
  /** Stake amount in USDC (6 decimals) */
  amount: bigint;
  /** When stake was created */
  createdAt: Timestamp;
  /** When stake was last updated */
  updatedAt: Timestamp;
  /** Current status */
  status: StakeStatus;
  /** Associated feed IDs (what this stake backs) */
  feedIds: FeedId[];
  /** Deposit transaction hash */
  depositTxHash?: TxHash;
  /** Withdrawal transaction hash (if withdrawing/withdrawn) */
  withdrawTxHash?: TxHash;
  /** Amount slashed (if any) */
  slashedAmount: bigint;
  /** Unlock timestamp (for withdrawal cooldown) */
  unlockAt?: Timestamp;
}

/**
 * Slashing event record.
 */
export interface SlashEvent {
  /** Event ID */
  id: string;
  /** Stake that was slashed */
  stakeId: string;
  /** Staker address */
  staker: Address;
  /** Amount slashed */
  amount: bigint;
  /** Reason for slashing */
  reason: SlashReason;
  /** Evidence hash (verification failure proof) */
  evidenceHash?: string;
  /** Feed ID that caused the slash */
  feedId?: FeedId;
  /** When slashing occurred */
  timestamp: Timestamp;
  /** Transaction hash */
  txHash?: TxHash;
}

/**
 * Reasons for slashing.
 */
export type SlashReason =
  | 'invalid_data' // Data failed verification
  | 'unavailable' // Data unavailable when claimed
  | 'manipulation' // Evidence of data manipulation
  | 'duplicate' // Duplicate data with different hash
  | 'other';

// =============================================================================
// Staking Configuration
// =============================================================================

/**
 * Staking configuration.
 */
export interface StakingConfig {
  /** Minimum stake amount (USDC, 6 decimals) */
  minStake: bigint;
  /** Maximum stake amount per address */
  maxStake: bigint;
  /** Withdrawal cooldown period (ms) */
  withdrawalCooldown: number;
  /** Slashing percentage (0-100) for invalid data */
  slashPercentInvalidData: number;
  /** Slashing percentage for unavailability */
  slashPercentUnavailable: number;
  /** USDC token address on Base */
  usdcAddress: Address;
  /** Staking contract address on Base */
  stakingContractAddress: Address;
}

/**
 * Default staking configuration.
 */
export const DEFAULT_STAKING_CONFIG: StakingConfig = {
  minStake: BigInt('100000000'), // 100 USDC
  maxStake: BigInt('1000000000000'), // 1M USDC
  withdrawalCooldown: 7 * 24 * 60 * 60 * 1000, // 7 days
  slashPercentInvalidData: 10, // 10% slash
  slashPercentUnavailable: 5, // 5% slash
  // Base mainnet USDC address
  usdcAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address,
  // TODO: Deploy and set actual staking contract
  stakingContractAddress: '0x0000000000000000000000000000000000000000' as Address,
};

// =============================================================================
// Staking Events
// =============================================================================

/**
 * Staking event types.
 */
export type StakingEventType =
  | 'stake:created'
  | 'stake:increased'
  | 'stake:withdrawal_requested'
  | 'stake:withdrawn'
  | 'stake:slashed';

/**
 * Staking event.
 */
export interface StakingEvent {
  type: StakingEventType;
  timestamp: Timestamp;
  stakeId: string;
  staker: Address;
  amount: bigint;
  txHash?: TxHash;
  details?: Record<string, unknown>;
}

// =============================================================================
// Staking Statistics
// =============================================================================

/**
 * Global staking statistics.
 */
export interface StakingStats {
  /** Total amount staked (USDC) */
  totalStaked: bigint;
  /** Number of active stakers */
  activeStakers: number;
  /** Total amount slashed (all time) */
  totalSlashed: bigint;
  /** Number of slash events (all time) */
  slashEventCount: number;
  /** Average stake amount */
  averageStake: bigint;
}

/**
 * Individual staker statistics.
 */
export interface StakerStats {
  /** Staker address */
  address: Address;
  /** Current stake amount */
  currentStake: bigint;
  /** Total ever staked */
  totalStaked: bigint;
  /** Total withdrawn */
  totalWithdrawn: bigint;
  /** Total slashed */
  totalSlashed: bigint;
  /** Number of feeds backed */
  feedsBacked: number;
  /** Slash count */
  slashCount: number;
}
