/**
 * Settlement Layer Types (Layer 5)
 *
 * This file defines settlement-specific types for batching receipts
 * and submitting them to Base L2 for final settlement.
 *
 * Settlement handles:
 * - Receipt batching configuration
 * - Reward calculations (50/20/20/10 split - see RewardSplit)
 * - Settlement events for logging and UI updates
 * - Gas optimization settings
 *
 * Reward Split (hardened economics to prevent wash trading):
 * - 50% Contributor - Reduced from 70% to limit wash trading incentives
 * - 20% Validator - Increased from 5% to raise bribery costs
 * - 20% Protocol - Development treasury
 * - 10% Data Fund - Subsidizes public goods data
 */

import type { Address, Timestamp, Duration } from '../catalog/types';

// =============================================================================
// Configuration Types
// =============================================================================

/**
 * Configuration for settlement batching and submission.
 */
export interface SettlementConfig {
  /**
   * Settlement batch period (e.g., weekly).
   * Default: 7 days (604800000 ms)
   */
  batchPeriod: Duration;

  /**
   * Minimum total amount (in wei) required to trigger settlement.
   * Prevents submitting batches with amounts below gas costs.
   * Default: 0.001 ETH (1000000000000000 wei)
   */
  minBatchAmount: bigint;

  /**
   * Minimum amount per recipient (in wei).
   * Recipients below this threshold are rolled into next batch.
   * Default: 0.0001 ETH (100000000000000 wei)
   */
  minRecipientAmount: bigint;

  /**
   * Maximum gas price willing to pay (in wei).
   * Settlement waits if current gas price exceeds this.
   * Default: 50 gwei (50000000000 wei)
   */
  maxGasPrice: bigint;

  /**
   * Gas limit for settlement transaction.
   * Default: 500000
   */
  gasLimit: bigint;

  /**
   * Maximum number of recipients per batch.
   * Large batches are split to fit within gas limits.
   * Default: 100
   */
  maxRecipientsPerBatch: number;

  /**
   * Enable automatic settlement (vs manual trigger).
   * Default: true
   */
  autoSettle: boolean;

  /**
   * Retry configuration for failed settlements.
   */
  retry: {
    /** Maximum retry attempts. Default: 3 */
    maxAttempts: number;
    /** Initial retry delay in ms. Default: 60000 (1 minute) */
    initialDelayMs: number;
    /** Maximum retry delay in ms. Default: 3600000 (1 hour) */
    maxDelayMs: number;
  };
}

/**
 * Default settlement configuration.
 */
export const DEFAULT_SETTLEMENT_CONFIG: SettlementConfig = {
  batchPeriod: 604800000 as Duration, // 7 days
  minBatchAmount: 1000000000000000n, // 0.001 ETH
  minRecipientAmount: 100000000000000n, // 0.0001 ETH
  maxGasPrice: 50000000000n, // 50 gwei
  gasLimit: 500000n,
  maxRecipientsPerBatch: 100,
  autoSettle: true,
  retry: {
    maxAttempts: 3,
    initialDelayMs: 60000, // 1 minute
    maxDelayMs: 3600000, // 1 hour
  },
};

// =============================================================================
// Reward Split Configuration
// =============================================================================

/**
 * Reward split percentages (must sum to 100).
 * These percentages are designed to prevent wash trading:
 * - Lower contributor share reduces self-dealing incentives
 * - Higher validator share makes bribery expensive
 */
export interface RewardSplit {
  /** Contributor share (data provider). Default: 50% */
  contributorPercent: number;
  /** Validator share (verifies data integrity). Default: 20% */
  validatorPercent: number;
  /** Protocol share (development treasury). Default: 20% */
  protocolPercent: number;
  /** Data fund share (public goods subsidy). Default: 10% */
  dataFundPercent: number;
}

/**
 * Default reward split: 50/20/20/10
 */
export const DEFAULT_REWARD_SPLIT: RewardSplit = {
  contributorPercent: 50,
  validatorPercent: 20,
  protocolPercent: 20,
  dataFundPercent: 10,
};

// =============================================================================
// Reward Calculation Types
// =============================================================================

/**
 * Reward distribution breakdown for a single transfer.
 * Uses the 50/20/20/10 split to prevent wash trading.
 */
export interface RewardCalculation {
  /** Transfer receipt ID. */
  receiptId: string;

  /** Total payment amount (100%). */
  totalAmount: bigint;

  /** Contributor address (data provider). */
  contributorAddress: Address;

  /** Contributor reward (50% of total). */
  contributorReward: bigint;

  /** Validator address (verified the data). */
  validatorAddress?: Address;

  /** Validator reward (20% of total). */
  validatorReward: bigint;

  /** Protocol fee (20% - development treasury). */
  protocolFee: bigint;

  /** Data fund contribution (10% - public goods). */
  dataFundContribution: bigint;

  /**
   * Optional relay rewards (for multi-hop transfers).
   * Relays are paid from the validator's share if they performed validation.
   * @deprecated Relay rewards are now included in validator share
   */
  relayRewards?: Array<{
    address: Address;
    reward: bigint;
    hopIndex: number;
  }>;
}

/**
 * Recipient type in reward distribution.
 */
export type RecipientType = 'contributor' | 'validator' | 'protocol' | 'data_fund' | 'relay';

/**
 * Aggregated rewards for a single recipient.
 */
export interface RecipientRewards {
  /** Recipient address. */
  address: Address;

  /** Recipient type (contributor, validator, protocol, data_fund). */
  type: RecipientType;

  /** Total amount to pay. */
  amount: bigint;

  /** Number of receipts contributing to this amount. */
  receiptCount: number;

  /** IDs of receipts included. */
  receiptIds: string[];
}

/**
 * Well-known addresses for protocol and data fund.
 * These should be configured at deployment time.
 */
export interface ProtocolAddresses {
  /** Protocol treasury address (receives 20%). */
  protocolTreasury: Address;
  /** Data fund address (receives 10%). */
  dataFund: Address;
}

// =============================================================================
// Settlement Event Types
// =============================================================================

/**
 * Settlement event types for logging and UI updates.
 */
export type SettlementEventType =
  | 'batch:created' // New batch created
  | 'batch:validated' // Batch passed validation
  | 'batch:submitted' // Batch submitted to L2
  | 'batch:confirmed' // Batch confirmed on-chain
  | 'batch:failed' // Batch submission failed
  | 'batch:retrying' // Batch retry attempt
  | 'settlement:scheduled' // Settlement scheduled
  | 'settlement:delayed' // Settlement delayed (gas price too high)
  | 'settlement:cancelled'; // Settlement cancelled

/**
 * Settlement event for logging and monitoring.
 */
export interface SettlementEvent {
  /** Event type. */
  type: SettlementEventType;

  /** Event timestamp. */
  timestamp: Timestamp;

  /** Batch ID (if applicable). */
  batchId?: string;

  /** Event message. */
  message: string;

  /**
   * Event metadata (varies by type).
   * Examples:
   * - batch:created: { receiptCount, totalAmount, recipientCount }
   * - batch:submitted: { txHash, gasPrice, gasUsed }
   * - batch:failed: { error, retryAttempt }
   */
  metadata?: Record<string, unknown>;
}

/**
 * Settlement statistics for monitoring.
 */
export interface SettlementStats {
  /** Total batches created (all time). */
  totalBatches: number;

  /** Successful settlements. */
  successfulSettlements: number;

  /** Failed settlements (after all retries). */
  failedSettlements: number;

  /** Total wei settled (all time). */
  totalWeiSettled: bigint;

  /** Total receipts settled. */
  totalReceiptsSettled: number;

  /** Average batch size (wei). */
  avgBatchSize: bigint;

  /** Average receipts per batch. */
  avgReceiptsPerBatch: number;

  /** Last settlement timestamp. */
  lastSettlementAt?: Timestamp;

  /** Next scheduled settlement. */
  nextSettlementAt?: Timestamp;

  /** Current gas price (wei). */
  currentGasPrice?: bigint;
}
