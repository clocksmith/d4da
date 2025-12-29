/**
 * Settlement Layer (Layer 5)
 *
 * The Settlement Layer handles batching of transfer receipts and
 * submission to Base L2 for final settlement.
 *
 * Key responsibilities:
 * - Aggregate transfer receipts into batches
 * - Calculate reward distributions using 50/20/20/10 split:
 *   - 50% Contributor (data provider)
 *   - 20% Validator (verifies data integrity)
 *   - 20% Protocol (development treasury)
 *   - 10% Data Fund (public goods subsidy)
 * - Submit batches to Base L2 settlement contract
 * - Schedule automatic weekly settlements
 * - Track settlement status and statistics
 * - Validator staking and slashing mechanics
 *
 * Architecture:
 * - types.ts: Settlement-specific types and configuration
 * - batch.ts: Receipt batching and reward calculation logic
 * - contract.ts: Base L2 contract interface using viem
 * - scheduler.ts: Automatic settlement scheduling
 * - staking.ts: Validator registry and slashing hooks
 *
 * @module settlement
 */

// =============================================================================
// Type Exports
// =============================================================================

export type {
  SettlementConfig,
  RewardCalculation,
  RecipientRewards,
  RecipientType,
  RewardSplit,
  ProtocolAddresses,
  SettlementEventType,
  SettlementEvent,
  SettlementStats,
} from './types';

export { DEFAULT_SETTLEMENT_CONFIG, DEFAULT_REWARD_SPLIT } from './types';

// =============================================================================
// Class Exports
// =============================================================================

export { BatchManager, calculateRewards } from './batch';
export { SettlementContract } from './contract';
export type { ContractConfig } from './contract';
export { SettlementScheduler } from './scheduler';

// =============================================================================
// Staking Exports
// =============================================================================

export type {
  SlashingReason,
  SlashingSeverity,
  SlashingConditions,
  SlashingEvidence,
  ValidatorStatus,
  ValidatorInfo,
  SlashingRecord,
  StakeParams,
  UnstakeParams,
  ValidatorRegistry,
  StakingConfig,
} from './staking';

export {
  SLASH_PERCENTAGES,
  DEFAULT_SEVERITY,
  DEFAULT_STAKING_CONFIG,
  InMemoryValidatorRegistry,
  detectInvalidDataSlash,
  detectUnavailableContentSlash,
  detectConflictingAttestationSlash,
  detectInvalidReceiptSlash,
  verifyReceiptForSlashing,
  createValidatorRegistry,
  createSlashingConditions,
} from './staking';

// =============================================================================
// Re-export Catalog Types Used by Settlement
// =============================================================================

export type {
  TransferReceipt,
  BatchSettlement,
  ContributorRewards,
  RelayRewards,
  Address,
  TxHash,
  Timestamp,
} from '../catalog/types';

// =============================================================================
// Usage Example
// =============================================================================

/**
 * Example usage of the Settlement Layer:
 *
 * ```typescript
 * import {
 *   SettlementContract,
 *   SettlementScheduler,
 *   BatchManager,
 *   DEFAULT_SETTLEMENT_CONFIG,
 *   DEFAULT_REWARD_SPLIT,
 *   createValidatorRegistry,
 *   verifyReceiptForSlashing,
 *   detectInvalidDataSlash,
 * } from './settlement';
 *
 * // 1. Create settlement contract interface
 * const contract = new SettlementContract({
 *   contractAddress: '0x...', // TODO: Add deployed contract address
 *   privateKey: '0x...', // Private key for signing transactions
 * });
 *
 * // 2. Create scheduler with custom config
 * const scheduler = new SettlementScheduler(contract, {
 *   ...DEFAULT_SETTLEMENT_CONFIG,
 *   batchPeriod: 604800000, // 7 days
 *   minBatchAmount: 1000000000000000n, // 0.001 ETH
 * });
 *
 * // 3. Listen for settlement events
 * scheduler.onEvent((event) => {
 *   console.log(`Settlement event: ${event.type}`, event);
 * });
 *
 * // 4. Start automatic settlement
 * scheduler.start();
 *
 * // 5. Process receipts using 50/20/20/10 split
 * const batch = await scheduler.processReceipts(
 *   receipts,
 *   (feedId) => getFeedContributor(feedId),  // 50% to contributor
 *   (receipt) => getValidator(receipt)        // 20% to validator
 * );
 * // Protocol treasury (20%) and Data Fund (10%) are set via ProtocolAddresses
 *
 * // 6. Monitor settlement status
 * const stats = scheduler.getStats();
 * console.log('Settlement stats:', stats);
 *
 * // 7. Get settlement history
 * const history = scheduler.getHistory(10);
 * console.log('Recent settlements:', history);
 *
 * // 8. Validator staking example
 * const registry = createValidatorRegistry({
 *   minimumStake: 100000000000000000n, // 0.1 ETH
 *   slashingEnabled: true,
 * });
 *
 * // Register a validator
 * const validator = await registry.register(validatorAddress, {
 *   amount: 500000000000000000n, // 0.5 ETH
 *   feeds: [feedId],
 * });
 *
 * // Verify receipt and check for slashable offenses
 * const slashConditions = await verifyReceiptForSlashing(
 *   receipt,
 *   registry,
 *   { signatureValid: true, expectedHash, actualHash }
 * );
 *
 * if (slashConditions.ok && slashConditions.value) {
 *   // Validator should be slashed
 *   await registry.slash(receipt.from, slashConditions.value);
 * }
 * ```
 */
