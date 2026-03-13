/**
 * Settlement Scheduler (Layer 5)
 *
 * Manages automatic settlement scheduling:
 * - Weekly batch collection windows
 * - Automatic submission when thresholds met
 * - Retry logic for failed settlements
 * - Status reporting and monitoring
 */

import type {
  TransferReceipt,
  BatchSettlement,
  Address,
  Timestamp,
  TxHash,
} from '../catalog/types';
import type {
  SettlementConfig,
  SettlementEvent,
  SettlementStats,
} from './types';
import { timestamp } from '../catalog/types';
import { BatchManager } from './batch';
import { SettlementContract } from './contract';
import { DEFAULT_SETTLEMENT_CONFIG } from './types';
import { retry, type Result, isOk, type ApiError } from '../lib/result';

// =============================================================================
// Scheduler Types
// =============================================================================

/**
 * Settlement window for batching receipts.
 */
interface SettlementWindow {
  /** Window start timestamp. */
  start: Timestamp;
  /** Window end timestamp. */
  end: Timestamp;
  /** Whether this window has been settled. */
  settled: boolean;
}

/**
 * Pending settlement batch awaiting submission.
 */
interface PendingSettlement {
  /** Batch settlement. */
  batch: BatchSettlement;
  /** Number of submission attempts. */
  attempts: number;
  /** Last attempt timestamp. */
  lastAttempt?: Timestamp;
  /** Next scheduled retry. */
  nextRetry?: Timestamp;
}

// =============================================================================
// Settlement Scheduler
// =============================================================================

/**
 * Manages settlement scheduling and execution.
 */
export class SettlementScheduler {
  private config: SettlementConfig;
  private batchManager: BatchManager;
  private contract: SettlementContract;

  private currentWindow: SettlementWindow;
  private pendingSettlements: Map<string, PendingSettlement> = new Map();
  private settlementHistory: BatchSettlement[] = [];

  private stats: SettlementStats = {
    totalBatches: 0,
    successfulSettlements: 0,
    failedSettlements: 0,
    totalWeiSettled: 0n,
    totalReceiptsSettled: 0,
    avgBatchSize: 0n,
    avgReceiptsPerBatch: 0,
  };

  private eventListeners: Array<(event: SettlementEvent) => void> = [];
  private schedulerInterval?: ReturnType<typeof setInterval>;
  private isRunning = false;

  constructor(
    contract: SettlementContract,
    config: Partial<SettlementConfig> = {}
  ) {
    this.config = { ...DEFAULT_SETTLEMENT_CONFIG, ...config };
    this.batchManager = new BatchManager(this.config);
    this.contract = contract;
    this.currentWindow = this.createWindow(timestamp(Date.now()));
  }

  // ===========================================================================
  // Public API
  // ===========================================================================

  /**
   * Start the settlement scheduler.
   * Begins automatic settlement processing.
   */
  start(): void {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;

    // Check for settlements every minute
    this.schedulerInterval = setInterval(() => {
      this.tick().catch((error) => {
        console.error('Scheduler tick error:', error);
      });
    }, 60000); // 1 minute

    this.emitEvent({
      type: 'settlement:scheduled',
      timestamp: timestamp(Date.now()),
      message: 'Settlement scheduler started',
    });
  }

  /**
   * Stop the settlement scheduler.
   */
  stop(): void {
    if (!this.isRunning) {
      return;
    }

    this.isRunning = false;

    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
      this.schedulerInterval = undefined;
    }

    this.emitEvent({
      type: 'settlement:cancelled',
      timestamp: timestamp(Date.now()),
      message: 'Settlement scheduler stopped',
    });
  }

  /**
   * Process receipts and create a settlement batch.
   *
   * Uses 50/20/20/10 reward split:
   * - 50% to contributor
   * - 20% to validator
   * - 20% to protocol treasury
   * - 10% to data fund
   *
   * @param receipts - Transfer receipts to settle
   * @param getFeedContributor - Function to lookup contributor for a feed
   * @param getValidator - Function to get validator address for a transfer
   * @returns Created batch settlement
   */
  async processReceipts(
    receipts: TransferReceipt[],
    getFeedContributor: (feedId: string) => Address,
    getValidator: (receipt: TransferReceipt) => Address | undefined
  ): Promise<BatchSettlement> {
    const now = timestamp(Date.now());

    // Check if we need to start a new window
    if (now >= this.currentWindow.end) {
      this.currentWindow = this.createWindow(now);
    }

    // Aggregate receipts into batch using 50/20/20/10 split
    const batch = this.batchManager.aggregateReceipts(
      receipts,
      this.currentWindow,
      getFeedContributor,
      getValidator
    );

    // Validate batch
    const validation = this.batchManager.validateBatch(batch);
    if (!validation.valid) {
      throw new Error(`Invalid batch: ${validation.error}`);
    }

    this.emitEvent({
      type: 'batch:created',
      timestamp: now,
      batchId: batch.id,
      message: `Created batch ${batch.id} with ${batch.receiptCount} receipts`,
      metadata: {
        receiptCount: batch.receiptCount,
        totalAmount: batch.totalAmount.toString(),
        recipientCount: batch.recipients.length,
      },
    });

    // Add to pending settlements if auto-settle enabled
    if (this.config.autoSettle) {
      this.pendingSettlements.set(batch.id, {
        batch,
        attempts: 0,
      });
    }

    this.stats.totalBatches++;

    return batch;
  }

  /**
   * Manually submit a batch for settlement.
   *
   * @param batchId - Batch ID to submit
   * @returns Transaction hash on success
   */
  async submitBatch(batchId: string): Promise<Result<TxHash, ApiError>> {
    const pending = this.pendingSettlements.get(batchId);
    if (!pending) {
      throw new Error(`Batch ${batchId} not found`);
    }

    return this.submitBatchInternal(pending);
  }

  /**
   * Get current settlement statistics.
   */
  getStats(): SettlementStats {
    const now = timestamp(Date.now());
    const gasPriceResult = this.contract.getGasPrice();

    return {
      ...this.stats,
      lastSettlementAt: this.getLastSettlementTime(),
      nextSettlementAt: this.currentWindow.end,
      currentGasPrice: undefined, // Will be updated async
    };
  }

  /**
   * Get settlement history.
   *
   * @param limit - Maximum number of batches to return
   * @returns Recent settlement batches
   */
  getHistory(limit = 10): BatchSettlement[] {
    return this.settlementHistory.slice(-limit).reverse();
  }

  /**
   * Add event listener for settlement events.
   *
   * @param listener - Event listener callback
   * @returns Unsubscribe function
   */
  onEvent(listener: (event: SettlementEvent) => void): () => void {
    this.eventListeners.push(listener);
    return () => {
      const index = this.eventListeners.indexOf(listener);
      if (index >= 0) {
        this.eventListeners.splice(index, 1);
      }
    };
  }

  // ===========================================================================
  // Internal Methods
  // ===========================================================================

  /**
   * Scheduler tick - check for pending settlements and process them.
   */
  private async tick(): Promise<void> {
    const now = timestamp(Date.now());

    // Check if current window has ended
    if (now >= this.currentWindow.end && !this.currentWindow.settled) {
      this.currentWindow.settled = true;
      this.currentWindow = this.createWindow(now);
    }

    // Process pending settlements
    for (const [batchId, pending] of this.pendingSettlements.entries()) {
      // Check if batch is ready for retry
      if (
        pending.nextRetry &&
        now < pending.nextRetry
      ) {
        continue;
      }

      // Check if max attempts reached
      if (pending.attempts >= this.config.retry.maxAttempts) {
        this.handleFailedSettlement(pending);
        this.pendingSettlements.delete(batchId);
        continue;
      }

      // Check gas price
      const gasPriceResult = await this.contract.getGasPrice();
      if (isOk(gasPriceResult)) {
        const gasPrice = gasPriceResult.value;
        if (gasPrice > this.config.maxGasPrice) {
          this.emitEvent({
            type: 'settlement:delayed',
            timestamp: now,
            batchId: pending.batch.id,
            message: `Settlement delayed: gas price ${gasPrice} exceeds max ${this.config.maxGasPrice}`,
            metadata: { gasPrice: gasPrice.toString(), maxGasPrice: this.config.maxGasPrice.toString() },
          });
          continue;
        }
      }

      // Attempt submission
      await this.submitBatchInternal(pending);
    }
  }

  /**
   * Submit a batch with retry logic.
   */
  private async submitBatchInternal(
    pending: PendingSettlement
  ): Promise<Result<TxHash, ApiError>> {
    const now = timestamp(Date.now());
    pending.attempts++;
    pending.lastAttempt = now;

    this.emitEvent({
      type: 'batch:submitted',
      timestamp: now,
      batchId: pending.batch.id,
      message: `Submitting batch ${pending.batch.id} (attempt ${pending.attempts})`,
      metadata: { attempt: pending.attempts },
    });

    // Submit to contract
    const result = await this.contract.submitBatch(pending.batch);

    if (isOk(result)) {
      const txHash = result.value;

      // Update batch status
      pending.batch.transactionHash = txHash;
      pending.batch.status = 'submitted';
      pending.batch.settledAt = now;

      // Wait for confirmation
      const receiptResult = await this.contract.waitForTransaction(txHash);

      if (isOk(receiptResult)) {
        pending.batch.status = 'confirmed';
        this.handleSuccessfulSettlement(pending);
        this.pendingSettlements.delete(pending.batch.id);

        this.emitEvent({
          type: 'batch:confirmed',
          timestamp: timestamp(Date.now()),
          batchId: pending.batch.id,
          message: `Batch ${pending.batch.id} confirmed`,
          metadata: { txHash },
        });
      } else {
        pending.batch.status = 'failed';
        pending.batch.error = receiptResult.error.message;
        this.scheduleRetry(pending);

        this.emitEvent({
          type: 'batch:failed',
          timestamp: timestamp(Date.now()),
          batchId: pending.batch.id,
          message: `Batch ${pending.batch.id} failed: ${receiptResult.error.message}`,
          metadata: { error: receiptResult.error.message },
        });
      }

      return result;
    } else {
      // Schedule retry
      this.scheduleRetry(pending);

      this.emitEvent({
        type: 'batch:retrying',
        timestamp: now,
        batchId: pending.batch.id,
        message: `Batch ${pending.batch.id} failed, scheduling retry`,
        metadata: {
          error: result.error.message,
          attempt: pending.attempts,
          maxAttempts: this.config.retry.maxAttempts,
        },
      });

      return result;
    }
  }

  /**
   * Schedule a retry for a failed batch.
   */
  private scheduleRetry(pending: PendingSettlement): void {
    const delay = Math.min(
      this.config.retry.initialDelayMs * Math.pow(2, pending.attempts - 1),
      this.config.retry.maxDelayMs
    );

    pending.nextRetry = timestamp(Date.now() + delay);
  }

  /**
   * Handle successful settlement.
   */
  private handleSuccessfulSettlement(pending: PendingSettlement): void {
    this.stats.successfulSettlements++;
    this.stats.totalWeiSettled += pending.batch.totalAmount;
    this.stats.totalReceiptsSettled += pending.batch.receiptCount;
    this.stats.avgBatchSize =
      this.stats.totalWeiSettled / BigInt(this.stats.successfulSettlements);
    this.stats.avgReceiptsPerBatch = this.stats.successfulSettlements > 0
      ? this.stats.totalReceiptsSettled / this.stats.successfulSettlements
      : 0;

    this.settlementHistory.push(pending.batch);

    // Keep only last 100 settlements in history
    if (this.settlementHistory.length > 100) {
      this.settlementHistory.shift();
    }
  }

  /**
   * Handle failed settlement after all retries exhausted.
   */
  private handleFailedSettlement(pending: PendingSettlement): void {
    this.stats.failedSettlements++;
    pending.batch.status = 'failed';
    pending.batch.error = 'Max retry attempts exceeded';

    this.emitEvent({
      type: 'batch:failed',
      timestamp: timestamp(Date.now()),
      batchId: pending.batch.id,
      message: `Batch ${pending.batch.id} failed after ${pending.attempts} attempts`,
      metadata: {
        attempts: pending.attempts,
        error: pending.batch.error,
      },
    });
  }

  /**
   * Create a new settlement window.
   */
  private createWindow(startTime: Timestamp): SettlementWindow {
    return {
      start: startTime,
      end: timestamp(startTime + this.config.batchPeriod),
      settled: false,
    };
  }

  /**
   * Get timestamp of last successful settlement.
   */
  private getLastSettlementTime(): Timestamp | undefined {
    if (this.settlementHistory.length === 0) {
      return undefined;
    }
    return this.settlementHistory[this.settlementHistory.length - 1].settledAt;
  }

  /**
   * Emit a settlement event to all listeners.
   */
  private emitEvent(event: SettlementEvent): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('Event listener error:', error);
      }
    }
  }
}
