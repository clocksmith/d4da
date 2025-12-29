/**
 * Settlement Initialization
 *
 * Helper to initialize the settlement scheduler with proper configuration.
 * This module handles:
 * - Creating the settlement contract interface
 * - Configuring the scheduler with defaults
 * - Wiring receipt processing from the network layer
 *
 * Prerequisites:
 * - Settlement contract must be deployed to Base Sepolia
 * - Contract address must be updated in contract.ts
 * - Private key required for signing transactions (via wallet)
 */

import { SettlementContract, CONTRACT_ADDRESSES } from './contract';
import { SettlementScheduler } from './scheduler';
import { DEFAULT_SETTLEMENT_CONFIG } from './types';
import type { TransferReceipt, Address } from '../catalog/types';
import type { WalletManager } from '../identity/wallet';
import { getPersistentReceiptStorage } from '../network/persistent-receipts';
import { catalog } from '../catalog';

// Singleton scheduler instance
let scheduler: SettlementScheduler | null = null;

/**
 * Settlement configuration options.
 */
export interface SettlementInitOptions {
  /** Network: 'testnet' | 'mainnet' | 'local' */
  network?: 'testnet' | 'mainnet' | 'local';
  /** Connected wallet for signing */
  wallet?: WalletManager;
  /** Custom protocol treasury address */
  protocolTreasury?: Address;
  /** Custom data fund address */
  dataFund?: Address;
  /** Auto-start the scheduler */
  autoStart?: boolean;
}

/**
 * Initialize the settlement scheduler.
 *
 * @param options - Configuration options
 * @returns Settlement scheduler instance
 *
 * @example
 * ```ts
 * const scheduler = initSettlement({
 *   network: 'testnet',
 *   wallet: walletManager,
 *   autoStart: true,
 * });
 *
 * scheduler.onEvent((event) => {
 *   console.log('Settlement:', event.type, event.message);
 * });
 * ```
 */
export function initSettlement(options: SettlementInitOptions = {}): SettlementScheduler | null {
  const network = options.network ?? 'testnet';
  const contractAddress = CONTRACT_ADDRESSES[network];

  // Check if contract is deployed
  if (!contractAddress) {
    console.warn(
      `[Settlement] Contract not deployed to ${network}. Settlement disabled.`,
      'Deploy using: forge script script/Deploy.s.sol:DeployD4DA --rpc-url https://sepolia.base.org --broadcast'
    );
    return null;
  }

  // Create contract interface
  const contract = new SettlementContract({
    network,
    contractAddress,
    // Note: privateKey would come from wallet connection
  });

  // Create scheduler
  scheduler = new SettlementScheduler(contract, {
    ...DEFAULT_SETTLEMENT_CONFIG,
    autoSettle: true,
  });

  // Set up event logging
  scheduler.onEvent((event) => {
    console.log(`[Settlement] ${event.type}: ${event.message}`);
  });

  // Auto-start if requested
  if (options.autoStart) {
    scheduler.start();
    console.log('[Settlement] Scheduler started with weekly settlement window');
  }

  return scheduler;
}

/**
 * Get the current settlement scheduler instance.
 */
export function getSettlementScheduler(): SettlementScheduler | null {
  return scheduler;
}

/**
 * Process pending receipts through the settlement scheduler.
 *
 * This function:
 * 1. Fetches unsettled receipts from persistent storage
 * 2. Looks up contributors for each feed
 * 3. Creates a batch settlement with 50/20/20/10 split
 *
 * @returns The created batch settlement, or null if no receipts
 */
export async function processPendingReceipts(): Promise<void> {
  if (!scheduler) {
    console.warn('[Settlement] Scheduler not initialized');
    return;
  }

  try {
    // Get unsettled receipts from persistent storage
    const receiptStorage = getPersistentReceiptStorage();
    const receipts = await receiptStorage.getUnsettled();

    if (receipts.length === 0) {
      console.log('[Settlement] No unsettled receipts to process');
      return;
    }

    console.log(`[Settlement] Processing ${receipts.length} unsettled receipts`);

    // Initialize catalog for contributor lookup
    await catalog.init();

    // Create batch using 50/20/20/10 split
    const batch = await scheduler.processReceipts(
      receipts,
      // Contributor lookup (50% share)
      (feedId) => {
        // In production, look up the contributor from catalog metadata
        // For now, return a placeholder
        return '0x0000000000000000000000000000000000000000' as Address;
      },
      // Validator lookup (20% share) - use first attester as validator
      (receipt) => {
        // In production, this would be the actual validator that verified the transfer
        // For now, return undefined to skip validator rewards
        return undefined;
      }
    );

    console.log(`[Settlement] Created batch ${batch.id} with ${batch.receiptCount} receipts`);
    console.log(`[Settlement] Total amount: ${batch.totalAmount} wei`);
  } catch (error) {
    console.error('[Settlement] Failed to process receipts:', error);
  }
}

/**
 * Check settlement status and stats.
 */
export function getSettlementStatus(): {
  active: boolean;
  stats: ReturnType<SettlementScheduler['getStats']> | null;
  pendingReceipts: number;
} {
  if (!scheduler) {
    return {
      active: false,
      stats: null,
      pendingReceipts: 0,
    };
  }

  return {
    active: true,
    stats: scheduler.getStats(),
    pendingReceipts: 0, // Would need async call to get actual count
  };
}

/**
 * Stop the settlement scheduler.
 */
export function stopSettlement(): void {
  if (scheduler) {
    scheduler.stop();
    console.log('[Settlement] Scheduler stopped');
  }
}
