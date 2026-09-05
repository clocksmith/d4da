/**
 * Settlement Batch Manager (Layer 5)
 *
 * Handles receipt batching logic:
 * - Aggregates TransferReceipts into BatchSettlement
 * - Calculates rewards using 50/20/20/10 split (hardened economics)
 * - Groups payments by recipient address
 * - Validates batch before submission
 *
 * Reward Split:
 * - 50% Contributor (data provider)
 * - 20% Validator (verifies data integrity)
 * - 20% Protocol (development treasury)
 * - 10% Data Fund (public goods subsidy)
 */

import type {
  TransferReceipt,
  BatchSettlement,
  Address,
  Timestamp,
  Hash,
  FeedId,
} from '../catalog/types';
import type {
  SettlementConfig,
  RewardCalculation,
  RecipientRewards,
  RewardSplit,
  ProtocolAddresses,
  RecipientType,
} from './types';
import { timestamp } from '../catalog/types';
import { DEFAULT_SETTLEMENT_CONFIG, DEFAULT_REWARD_SPLIT } from './types';

// =============================================================================
// Pricing Configuration
// =============================================================================

/**
 * Pricing model for data transfers.
 */
export type PricingModel = 'per_kb' | 'per_mb' | 'flat' | 'tiered';

/**
 * Pricing configuration for settlement calculations.
 */
export interface PricingConfig {
  /** Base rate in wei per unit (depends on model). */
  baseRate: bigint;
  /** Pricing model to use. */
  model: PricingModel;
  /** Minimum charge per transfer in wei. */
  minCharge: bigint;
  /** Maximum charge per transfer in wei (0 = unlimited). */
  maxCharge: bigint;
}

/**
 * Default pricing: 10 wei per KB, minimum 1 wei, no maximum.
 * At current ETH prices (~$3000), this is essentially free for testing.
 * Real deployment would use USDC with meaningful rates.
 */
export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  baseRate: 10n, // 10 wei per KB
  model: 'per_kb',
  minCharge: 1n,
  maxCharge: 0n, // No max
};

/**
 * Calculate transfer price based on size and pricing config.
 *
 * @param sizeBytes - Size of transferred data in bytes
 * @param config - Pricing configuration
 * @param feedId - Optional feed ID for feed-specific pricing (future)
 * @returns Price in wei
 */
export function calculateTransferPrice(
  sizeBytes: number,
  config: PricingConfig = DEFAULT_PRICING_CONFIG,
  _feedId?: FeedId
): bigint {
  let price: bigint;

  switch (config.model) {
    case 'per_kb':
      // Price per kilobyte (round up)
      price = config.baseRate * BigInt(Math.ceil(sizeBytes / 1024));
      break;

    case 'per_mb':
      // Price per megabyte (round up)
      price = config.baseRate * BigInt(Math.ceil(sizeBytes / (1024 * 1024)));
      break;

    case 'flat':
      // Flat rate per transfer
      price = config.baseRate;
      break;

    case 'tiered':
      // Tiered pricing: cheaper per unit as size increases
      // <1KB: 2x base, 1KB-1MB: 1x base, >1MB: 0.5x base
      if (sizeBytes < 1024) {
        price = config.baseRate * 2n;
      } else if (sizeBytes < 1024 * 1024) {
        price = config.baseRate * BigInt(Math.ceil(sizeBytes / 1024));
      } else {
        price = (config.baseRate * BigInt(Math.ceil(sizeBytes / 1024))) / 2n;
      }
      break;

    default:
      price = config.baseRate;
  }

  // Apply min/max bounds
  if (price < config.minCharge) {
    price = config.minCharge;
  }
  if (config.maxCharge > 0n && price > config.maxCharge) {
    price = config.maxCharge;
  }

  return price;
}

// =============================================================================
// Reward Calculation
// =============================================================================

/**
 * Calculate reward distribution for a single transfer receipt.
 *
 * Distribution model (50/20/20/10 - hardened economics):
 * - 50% to data contributor (reduced from 70% to limit wash trading)
 * - 20% to validator (increased from 5% to raise bribery costs)
 * - 20% to protocol treasury
 * - 10% to data fund (public goods subsidy)
 *
 * @param receipt - Transfer receipt to calculate rewards for
 * @param contributorAddress - Address of the data contributor
 * @param validatorAddress - Address of the validator (optional, defaults to relay if present)
 * @param totalAmount - Total payment amount for this transfer
 * @param split - Reward split percentages (default: 50/20/20/10)
 * @returns Reward breakdown
 */
export function calculateRewards(
  receipt: TransferReceipt,
  contributorAddress: Address,
  validatorAddress: Address | undefined,
  totalAmount: bigint,
  split: RewardSplit = DEFAULT_REWARD_SPLIT
): RewardCalculation {
  // Validate split percentages sum to 100
  const totalPercent =
    split.contributorPercent +
    split.validatorPercent +
    split.protocolPercent +
    split.dataFundPercent;

  if (totalPercent !== 100) {
    throw new Error(`Reward split must sum to 100, got ${totalPercent}`);
  }

  // Calculate rewards using the split
  const contributorReward = (totalAmount * BigInt(split.contributorPercent)) / 100n;
  const validatorReward = (totalAmount * BigInt(split.validatorPercent)) / 100n;
  const protocolFee = (totalAmount * BigInt(split.protocolPercent)) / 100n;
  const dataFundContribution = (totalAmount * BigInt(split.dataFundPercent)) / 100n;

  // Handle rounding - any remainder goes to protocol
  const allocated = contributorReward + validatorReward + protocolFee + dataFundContribution;
  const remainder = totalAmount - allocated;
  const adjustedProtocolFee = protocolFee + remainder;

  return {
    receiptId: receipt.id,
    totalAmount,
    contributorAddress,
    contributorReward,
    validatorAddress,
    validatorReward,
    protocolFee: adjustedProtocolFee,
    dataFundContribution,
  };
}

/**
 * Calculate rewards with legacy relay chain (deprecated).
 * Use calculateRewards() with validatorAddress instead.
 *
 * @deprecated Use calculateRewards() with validatorAddress
 */
export function calculateRewardsLegacy(
  receipt: TransferReceipt,
  contributorAddress: Address,
  relayChain: Address[],
  totalAmount: bigint
): RewardCalculation {
  // Use first relay as validator if present
  const validatorAddress = relayChain.length > 0 ? relayChain[0] : undefined;
  return calculateRewards(receipt, contributorAddress, validatorAddress, totalAmount);
}

/**
 * Aggregate rewards by recipient address.
 *
 * @param calculations - Array of reward calculations
 * @param protocolAddresses - Protocol and data fund addresses
 * @returns Map of address to aggregated rewards
 */
function aggregateByRecipient(
  calculations: RewardCalculation[],
  protocolAddresses: ProtocolAddresses
): Map<Address, RecipientRewards> {
  const recipientMap = new Map<Address, RecipientRewards>();

  // Helper to add or update recipient
  const addRecipient = (
    address: Address,
    type: RecipientType,
    amount: bigint,
    receiptId: string
  ) => {
    if (!recipientMap.has(address)) {
      recipientMap.set(address, {
        address,
        type,
        amount: 0n,
        receiptCount: 0,
        receiptIds: [],
      });
    }
    const recipient = recipientMap.get(address)!;
    recipient.amount += amount;
    recipient.receiptCount++;
    if (!recipient.receiptIds.includes(receiptId)) {
      recipient.receiptIds.push(receiptId);
    }
  };

  for (const calc of calculations) {
    // Add contributor reward (50%)
    addRecipient(
      calc.contributorAddress,
      'contributor',
      calc.contributorReward,
      calc.receiptId
    );

    // Add validator reward (20%) - if validator exists
    if (calc.validatorAddress) {
      addRecipient(
        calc.validatorAddress,
        'validator',
        calc.validatorReward,
        calc.receiptId
      );
    } else {
      // No validator - split validator share between data fund and contributor
      // to preserve 50/20/20/10 invariant (protocol must not exceed 20%)
      const halfValidator = calc.validatorReward / 2n;
      const remainderValidator = calc.validatorReward - halfValidator;
      addRecipient(
        calc.contributorAddress,
        'contributor',
        halfValidator,
        calc.receiptId
      );
      addRecipient(
        protocolAddresses.dataFund,
        'data_fund',
        remainderValidator,
        calc.receiptId
      );
    }

    // Add protocol fee (20%)
    addRecipient(
      protocolAddresses.protocolTreasury,
      'protocol',
      calc.protocolFee,
      calc.receiptId
    );

    // Add data fund contribution (10%)
    addRecipient(
      protocolAddresses.dataFund,
      'data_fund',
      calc.dataFundContribution,
      calc.receiptId
    );
  }

  return recipientMap;
}

// =============================================================================
// Default Protocol Addresses
// =============================================================================

/**
 * Default protocol addresses (placeholder - should be configured at deployment).
 * These addresses receive the protocol (20%) and data fund (10%) shares.
 */
export const DEFAULT_PROTOCOL_ADDRESSES: ProtocolAddresses = {
  // TODO: Replace with actual deployed addresses
  protocolTreasury: '0x0000000000000000000000000000000000000001' as Address,
  dataFund: '0x0000000000000000000000000000000000000002' as Address,
};

// =============================================================================
// Batch Manager
// =============================================================================

/**
 * Manages receipt batching for settlement.
 * Uses the 50/20/20/10 reward split for hardened economics.
 */
export class BatchManager {
  private config: SettlementConfig;
  private rewardSplit: RewardSplit;
  private protocolAddresses: ProtocolAddresses;
  private pricingConfig: PricingConfig;

  constructor(
    config: Partial<SettlementConfig> = {},
    rewardSplit: RewardSplit = DEFAULT_REWARD_SPLIT,
    protocolAddresses: ProtocolAddresses = DEFAULT_PROTOCOL_ADDRESSES,
    pricingConfig: PricingConfig = DEFAULT_PRICING_CONFIG
  ) {
    this.config = { ...DEFAULT_SETTLEMENT_CONFIG, ...config };
    this.rewardSplit = rewardSplit;
    this.protocolAddresses = protocolAddresses;
    this.pricingConfig = pricingConfig;
  }

  /**
   * Get current pricing configuration.
   */
  getPricingConfig(): PricingConfig {
    return { ...this.pricingConfig };
  }

  /**
   * Update pricing configuration.
   */
  setPricingConfig(config: Partial<PricingConfig>): void {
    this.pricingConfig = { ...this.pricingConfig, ...config };
  }

  /**
   * Aggregate receipts into a batch settlement ready for submission.
   *
   * Uses the 50/20/20/10 split:
   * - 50% to contributor (data provider)
   * - 20% to validator (who verified the data)
   * - 20% to protocol treasury
   * - 10% to data fund
   *
   * @param receipts - Transfer receipts to batch
   * @param window - Time window for this batch
   * @param getFeedContributor - Function to lookup contributor for a feed
   * @param getValidator - Function to get validator address for a transfer
   * @returns Batch settlement ready for submission
   */
  aggregateReceipts(
    receipts: TransferReceipt[],
    window: { start: Timestamp; end: Timestamp },
    getFeedContributor: (feedId: string) => Address,
    getValidator: (receipt: TransferReceipt) => Address | undefined
  ): BatchSettlement {
    // Filter unsettled receipts within time window
    const validReceipts = receipts.filter(
      (r) =>
        r.signatureKind !== 'peer-p256' && r.signatureKind !== 'local-cache' &&
        !r.settled &&
        r.timestamp >= window.start &&
        r.timestamp <= window.end
    );

    // Calculate rewards for each receipt using 50/20/20/10 split
    const calculations: RewardCalculation[] = validReceipts.map((receipt) => {
      const contributorAddress = getFeedContributor(receipt.feedId);
      const validatorAddress = getValidator(receipt);

      // Calculate price based on pricing configuration
      const totalAmount = calculateTransferPrice(
        receipt.sizeBytes,
        this.pricingConfig,
        receipt.feedId
      );

      return calculateRewards(
        receipt,
        contributorAddress,
        validatorAddress,
        totalAmount,
        this.rewardSplit
      );
    });

    // Aggregate by recipient (includes protocol and data fund addresses)
    const recipientMap = aggregateByRecipient(calculations, this.protocolAddresses);

    // Filter recipients below minimum threshold
    const recipients = Array.from(recipientMap.values()).filter(
      (r) => r.amount >= this.config.minRecipientAmount
    );

    // Calculate total amount
    const totalAmount = recipients.reduce((sum, r) => sum + r.amount, 0n);

    // Generate batch ID
    const batchId = this.generateBatchId(window.start, window.end);

    return {
      id: batchId,
      periodStart: window.start,
      periodEnd: window.end,
      recipients: recipients.map((r) => ({
        address: r.address,
        amount: r.amount,
        type: r.type,
      })),
      totalAmount,
      receiptCount: validReceipts.length,
      status: 'pending',
    };
  }

  /**
   * Get current reward split configuration.
   */
  getRewardSplit(): RewardSplit {
    return { ...this.rewardSplit };
  }

  /**
   * Get protocol addresses.
   */
  getProtocolAddresses(): ProtocolAddresses {
    return { ...this.protocolAddresses };
  }

  /**
   * Update protocol addresses.
   */
  setProtocolAddresses(addresses: Partial<ProtocolAddresses>): void {
    this.protocolAddresses = { ...this.protocolAddresses, ...addresses };
  }

  /**
   * Validate a batch before submission.
   *
   * @param batch - Batch to validate
   * @returns Validation result with error message if invalid
   */
  validateBatch(batch: BatchSettlement): { valid: boolean; error?: string } {
    // Check minimum batch amount
    if (batch.totalAmount < this.config.minBatchAmount) {
      return {
        valid: false,
        error: `Batch amount ${batch.totalAmount} below minimum ${this.config.minBatchAmount}`,
      };
    }

    // Check recipient count
    if (batch.recipients.length === 0) {
      return {
        valid: false,
        error: 'Batch has no recipients',
      };
    }

    if (batch.recipients.length > this.config.maxRecipientsPerBatch) {
      return {
        valid: false,
        error: `Batch has ${batch.recipients.length} recipients, max is ${this.config.maxRecipientsPerBatch}`,
      };
    }

    // Check recipient amounts
    for (const recipient of batch.recipients) {
      if (recipient.amount < this.config.minRecipientAmount) {
        return {
          valid: false,
          error: `Recipient ${recipient.address} amount ${recipient.amount} below minimum ${this.config.minRecipientAmount}`,
        };
      }
    }

    // Verify total amount matches sum of recipients
    const calculatedTotal = batch.recipients.reduce(
      (sum, r) => sum + r.amount,
      0n
    );
    if (calculatedTotal !== batch.totalAmount) {
      return {
        valid: false,
        error: `Total amount mismatch: ${batch.totalAmount} != ${calculatedTotal}`,
      };
    }

    return { valid: true };
  }

  /**
   * Split a large batch into multiple smaller batches.
   *
   * @param batch - Large batch to split
   * @returns Array of smaller batches
   */
  splitBatch(batch: BatchSettlement): BatchSettlement[] {
    if (batch.recipients.length <= this.config.maxRecipientsPerBatch) {
      return [batch];
    }

    const batches: BatchSettlement[] = [];
    const chunkSize = this.config.maxRecipientsPerBatch;

    for (let i = 0; i < batch.recipients.length; i += chunkSize) {
      const recipients = batch.recipients.slice(i, i + chunkSize);
      const totalAmount = recipients.reduce((sum, r) => sum + r.amount, 0n);

      batches.push({
        id: `${batch.id}-${Math.floor(i / chunkSize)}`,
        periodStart: batch.periodStart,
        periodEnd: batch.periodEnd,
        recipients,
        totalAmount,
        receiptCount: Math.floor(
          (recipients.length / batch.recipients.length) * batch.receiptCount
        ),
        status: 'pending',
      });
    }

    return batches;
  }

  /**
   * Generate a unique batch ID from the settlement window.
   *
   * @param start - Window start timestamp
   * @param end - Window end timestamp
   * @returns Batch ID
   */
  private generateBatchId(start: Timestamp, end: Timestamp): string {
    const startDate = new Date(start).toISOString().split('T')[0];
    const endDate = new Date(end).toISOString().split('T')[0];
    return `batch-${startDate}-to-${endDate}`;
  }

  /**
   * Get current settlement configuration.
   */
  getConfig(): SettlementConfig {
    return { ...this.config };
  }

  /**
   * Update settlement configuration.
   */
  updateConfig(updates: Partial<SettlementConfig>): void {
    this.config = { ...this.config, ...updates };
  }
}
