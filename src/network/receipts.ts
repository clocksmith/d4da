/**
 * Proof-of-Transfer Receipt Handling
 *
 * Manages cryptographic receipts for data transfers:
 * - Create transfer receipts with cryptographic signatures
 * - Verify receipt signatures
 * - Sign receipts with wallet (viem integration)
 * - Store and retrieve receipts
 * - Track settlement status
 *
 * Receipts are used for:
 * 1. Proving data was transferred
 * 2. Calculating rewards for contributors and relay nodes
 * 3. Settling payments on Base L2
 */

import type {
  TransferReceipt,
  Hash,
  FeedId,
  Address,
  Signature,
  TxHash,
} from '../catalog/types';
import { timestamp } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';
import type { WalletClient, Account } from 'viem';
import { hashMessage, recoverMessageAddress } from 'viem';
import { walletReceiptMessage } from './receipt-contract';

// =============================================================================
// Types
// =============================================================================

/**
 * Receipt creation parameters.
 */
export interface CreateReceiptParams {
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
}

/**
 * Receipt storage interface.
 * Can be implemented with different backends (IndexedDB, SQLite, etc.).
 */
export interface ReceiptStorage {
  /** Store a receipt. */
  store(receipt: TransferReceipt): Promise<Result<void, Error>>;
  /** Retrieve a receipt by ID. */
  get(id: string): Promise<Result<TransferReceipt | null, Error>>;
  /** Get all receipts for a feed. */
  getByFeed(feedId: FeedId): Promise<Result<TransferReceipt[], Error>>;
  /** Get all receipts from an address. */
  getByFrom(from: Address): Promise<Result<TransferReceipt[], Error>>;
  /** Get all receipts to an address. */
  getByTo(to: Address): Promise<Result<TransferReceipt[], Error>>;
  /** Get unsettled receipts. */
  getUnsettled(): Promise<Result<TransferReceipt[], Error>>;
  /** Mark receipt as settled. */
  markSettled(
    id: string,
    settlementTx: TxHash
  ): Promise<Result<void, Error>>;
  /** Delete a receipt. */
  delete(id: string): Promise<Result<void, Error>>;
}

// =============================================================================
// Receipt Functions
// =============================================================================

/**
 * Create a transfer receipt.
 * Does not include signature - use signReceipt() to sign.
 *
 * @param params - Receipt parameters
 * @returns Unsigned transfer receipt
 *
 * @example
 * ```ts
 * const receipt = createTransferReceipt({
 *   dataHash: hash('abc...'),
 *   feedId: feedId('feed-123'),
 *   from: address('0x1234...'),
 *   to: address('0x5678...'),
 *   sizeBytes: 1024,
 * });
 * ```
 */
export function createTransferReceipt(
  params: CreateReceiptParams
): TransferReceipt {
  return {
    id: crypto.randomUUID(),
    dataHash: params.dataHash,
    feedId: params.feedId,
    from: params.from,
    to: params.to,
    sizeBytes: params.sizeBytes,
    timestamp: timestamp(Date.now()),
    signature: '' as Signature, // Will be filled by signReceipt
    settled: false,
  };
}

/**
 * Sign a transfer receipt with a wallet.
 * The receiver signs to acknowledge receipt of data.
 *
 * @param receipt - Receipt to sign
 * @param walletClient - Viem wallet client
 * @returns Signed receipt
 *
 * @example
 * ```ts
 * import { createWalletClient, custom } from 'viem';
 *
 * const walletClient = createWalletClient({
 *   account: '0x...',
 *   transport: custom(window.ethereum),
 * });
 *
 * const result = await signReceipt(receipt, walletClient);
 * if (result.ok) {
 *   console.log('Signed receipt:', result.value);
 * }
 * ```
 */
export async function signReceipt(
  receipt: TransferReceipt,
  walletClient: WalletClient
): Promise<Result<TransferReceipt, Error>> {
  try {
    // Ensure wallet has an account
    if (!walletClient.account) {
      return err(new Error('Wallet client has no account'));
    }

    // Create message to sign
    const message = walletReceiptMessage(receipt);

    // Sign with wallet
    const signature = await walletClient.signMessage({
      account: walletClient.account,
      message,
    });

    if (!signature) return err(new Error('Wallet returned an empty receipt signature'));
    // Return receipt with signature
    const signedReceipt: TransferReceipt = {
      ...receipt,
      signature: signature as Signature,
      signatureKind: 'wallet-v2',
    };

    return ok(signedReceipt);
  } catch (error) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}

/**
 * Verify a transfer receipt signature.
 * Checks that the signature matches the 'to' address (receiver).
 *
 * @param receipt - Receipt to verify
 * @returns True if signature is valid
 *
 * @example
 * ```ts
 * const result = await verifyTransferReceipt(receipt);
 * if (result.ok && result.value) {
 *   console.log('Receipt is valid');
 * } else {
 *   console.log('Receipt verification failed');
 * }
 * ```
 */
export async function verifyTransferReceipt(
  receipt: TransferReceipt
): Promise<Result<boolean, Error>> {
  try {
    if (receipt.signatureKind === 'peer-p256' || receipt.signatureKind === 'local-cache') return ok(false);
    // Check if receipt has signature
    if (!receipt.signature) {
      return ok(false);
    }

    // Create message that was signed
    const message = receipt.signatureKind === 'wallet-v2' ? walletReceiptMessage(receipt) : createReceiptMessage(receipt);

    // Recover signer address from signature
    const recoveredAddress = await recoverMessageAddress({
      message,
      signature: receipt.signature as `0x${string}`,
    });

    // Verify signer is the receiver (to address)
    const isValid =
      recoveredAddress.toLowerCase() === receipt.to.toLowerCase();

    return ok(isValid);
  } catch (error) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}

/**
 * Create the message string for receipt signing.
 * This creates a deterministic message from receipt data.
 */
function createReceiptMessage(receipt: TransferReceipt): string {
  return [
    'D4DA Transfer Receipt',
    `ID: ${receipt.id}`,
    `Data Hash: ${receipt.dataHash}`,
    `Feed ID: ${receipt.feedId}`,
    `From: ${receipt.from}`,
    `To: ${receipt.to}`,
    `Size: ${receipt.sizeBytes} bytes`,
    `Timestamp: ${receipt.timestamp}`,
  ].join('\n');
}

// =============================================================================
// In-Memory Receipt Storage
// =============================================================================

/**
 * Simple in-memory receipt storage implementation.
 * For production, replace with persistent storage (IndexedDB, SQLite, etc.).
 */
export class InMemoryReceiptStorage implements ReceiptStorage {
  private receipts: Map<string, TransferReceipt> = new Map();

  async store(receipt: TransferReceipt): Promise<Result<void, Error>> {
    try {
      this.receipts.set(receipt.id, receipt);
      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async get(id: string): Promise<Result<TransferReceipt | null, Error>> {
    try {
      const receipt = this.receipts.get(id) || null;
      return ok(receipt);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async getByFeed(feedId: FeedId): Promise<Result<TransferReceipt[], Error>> {
    try {
      const receipts: TransferReceipt[] = [];

      for (const receipt of this.receipts.values()) {
        if (receipt.feedId === feedId) {
          receipts.push(receipt);
        }
      }

      return ok(receipts);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async getByFrom(from: Address): Promise<Result<TransferReceipt[], Error>> {
    try {
      const receipts: TransferReceipt[] = [];

      for (const receipt of this.receipts.values()) {
        if (receipt.from.toLowerCase() === from.toLowerCase()) {
          receipts.push(receipt);
        }
      }

      return ok(receipts);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async getByTo(to: Address): Promise<Result<TransferReceipt[], Error>> {
    try {
      const receipts: TransferReceipt[] = [];

      for (const receipt of this.receipts.values()) {
        if (receipt.to.toLowerCase() === to.toLowerCase()) {
          receipts.push(receipt);
        }
      }

      return ok(receipts);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async getUnsettled(): Promise<Result<TransferReceipt[], Error>> {
    try {
      const receipts: TransferReceipt[] = [];

      for (const receipt of this.receipts.values()) {
        if (!receipt.settled) {
          receipts.push(receipt);
        }
      }

      return ok(receipts);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async markSettled(
    id: string,
    settlementTx: TxHash
  ): Promise<Result<void, Error>> {
    try {
      const receipt = this.receipts.get(id);

      if (!receipt) {
        return err(new Error(`Receipt not found: ${id}`));
      }

      this.receipts.set(id, {
        ...receipt,
        settled: true,
        settlementTx,
      });

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async delete(id: string): Promise<Result<void, Error>> {
    try {
      this.receipts.delete(id);
      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Get all receipts (for debugging/testing).
   */
  getAll(): TransferReceipt[] {
    return Array.from(this.receipts.values());
  }

  /**
   * Get statistics about stored receipts.
   */
  getStats() {
    const all = this.getAll();
    const settled = all.filter((r) => r.settled);
    const totalSize = all.reduce((sum, r) => sum + r.sizeBytes, 0);

    return {
      total: all.length,
      settled: settled.length,
      unsettled: all.length - settled.length,
      totalSizeBytes: totalSize,
    };
  }

  /**
   * Clear all receipts (for testing).
   */
  clear(): void {
    this.receipts.clear();
  }
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create an in-memory receipt storage instance.
 *
 * @example
 * ```ts
 * const storage = createReceiptStorage();
 * await storage.store(receipt);
 * const result = await storage.get(receipt.id);
 * ```
 */
export function createReceiptStorage(): InMemoryReceiptStorage {
  return new InMemoryReceiptStorage();
}
