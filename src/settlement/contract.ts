/**
 * Settlement Contract Interface (Layer 5)
 *
 * Provides interface to the Base L2 settlement contract using viem.
 * Handles:
 * - Batch submission to L2
 * - Transaction status tracking
 * - Balance queries
 * - Contract interaction
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  type PublicClient,
  type WalletClient,
  type Address as ViemAddress,
  type Hash as ViemHash,
  type TransactionReceipt,
} from 'viem';
import { base } from 'viem/chains';
import type { BatchSettlement, Address, TxHash } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err, apiError, ApiErrorCode, type ApiError } from '../lib/result';

// =============================================================================
// Contract ABI
// =============================================================================

/**
 * D4DASettlement contract ABI - compiled from contracts/src/D4DASettlement.sol
 *
 * Recipient types (50/20/20/10 split):
 * - 0 = contributor (50%)
 * - 1 = validator (20%)
 * - 2 = protocol (20%)
 * - 3 = data_fund (10%)
 * - 4 = relay (legacy, deprecated)
 *
 * Batch status:
 * - 0 = pending
 * - 1 = confirmed
 * - 2 = failed
 */
const SETTLEMENT_CONTRACT_ABI = [
  {
    type: 'constructor',
    inputs: [
      { name: '_protocolTreasury', type: 'address', internalType: 'address' },
      { name: '_dataFund', type: 'address', internalType: 'address' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'receive',
    stateMutability: 'payable',
  },
  {
    type: 'function',
    name: 'balances',
    inputs: [{ name: '', type: 'address', internalType: 'address' }],
    outputs: [{ name: '', type: 'uint256', internalType: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'batchCount',
    inputs: [],
    outputs: [{ name: '', type: 'uint256', internalType: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'batches',
    inputs: [{ name: '', type: 'string', internalType: 'string' }],
    outputs: [
      { name: 'status', type: 'uint8', internalType: 'enum D4DASettlement.BatchStatus' },
      { name: 'timestamp', type: 'uint256', internalType: 'uint256' },
      { name: 'totalAmount', type: 'uint256', internalType: 'uint256' },
      { name: 'recipientCount', type: 'uint256', internalType: 'uint256' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'dataFund',
    inputs: [],
    outputs: [{ name: '', type: 'address', internalType: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getBalance',
    inputs: [{ name: 'account', type: 'address', internalType: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256', internalType: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getBatch',
    inputs: [{ name: 'batchId', type: 'string', internalType: 'string' }],
    outputs: [
      { name: 'status', type: 'uint8', internalType: 'uint8' },
      { name: 'timestamp', type: 'uint256', internalType: 'uint256' },
      { name: 'totalAmount', type: 'uint256', internalType: 'uint256' },
      { name: 'recipientCount', type: 'uint256', internalType: 'uint256' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getBatchStatus',
    inputs: [{ name: 'batchId', type: 'string', internalType: 'string' }],
    outputs: [
      { name: 'status', type: 'uint8', internalType: 'uint8' },
      { name: 'timestamp', type: 'uint256', internalType: 'uint256' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getStats',
    inputs: [],
    outputs: [
      { name: '_totalVolume', type: 'uint256', internalType: 'uint256' },
      { name: '_batchCount', type: 'uint256', internalType: 'uint256' },
      { name: '_contractBalance', type: 'uint256', internalType: 'uint256' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'owner',
    inputs: [],
    outputs: [{ name: '', type: 'address', internalType: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'protocolTreasury',
    inputs: [],
    outputs: [{ name: '', type: 'address', internalType: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'setProtocolAddresses',
    inputs: [
      { name: '_protocolTreasury', type: 'address', internalType: 'address' },
      { name: '_dataFund', type: 'address', internalType: 'address' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'submitBatch',
    inputs: [
      { name: 'batchId', type: 'string', internalType: 'string' },
      { name: 'recipients', type: 'address[]', internalType: 'address[]' },
      { name: 'amounts', type: 'uint256[]', internalType: 'uint256[]' },
      { name: 'types', type: 'uint8[]', internalType: 'uint8[]' },
    ],
    outputs: [{ name: 'success', type: 'bool', internalType: 'bool' }],
    stateMutability: 'payable',
  },
  {
    type: 'function',
    name: 'totalVolume',
    inputs: [],
    outputs: [{ name: '', type: 'uint256', internalType: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'transferOwnership',
    inputs: [{ name: 'newOwner', type: 'address', internalType: 'address' }],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'withdraw',
    inputs: [],
    outputs: [{ name: 'amount', type: 'uint256', internalType: 'uint256' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'withdrawTo',
    inputs: [{ name: 'to', type: 'address', internalType: 'address' }],
    outputs: [{ name: 'amount', type: 'uint256', internalType: 'uint256' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'event',
    name: 'BatchConfirmed',
    inputs: [{ name: 'batchId', type: 'string', indexed: true, internalType: 'string' }],
    anonymous: false,
  },
  {
    type: 'event',
    name: 'BatchFailed',
    inputs: [
      { name: 'batchId', type: 'string', indexed: true, internalType: 'string' },
      { name: 'reason', type: 'string', indexed: false, internalType: 'string' },
    ],
    anonymous: false,
  },
  {
    type: 'event',
    name: 'BatchSubmitted',
    inputs: [
      { name: 'batchId', type: 'string', indexed: true, internalType: 'string' },
      { name: 'totalAmount', type: 'uint256', indexed: false, internalType: 'uint256' },
      { name: 'recipientCount', type: 'uint256', indexed: false, internalType: 'uint256' },
    ],
    anonymous: false,
  },
  {
    type: 'event',
    name: 'PaymentReceived',
    inputs: [
      { name: 'recipient', type: 'address', indexed: true, internalType: 'address' },
      { name: 'amount', type: 'uint256', indexed: false, internalType: 'uint256' },
      { name: 'recipientType', type: 'uint8', indexed: false, internalType: 'enum D4DASettlement.RecipientType' },
      { name: 'batchId', type: 'string', indexed: false, internalType: 'string' },
    ],
    anonymous: false,
  },
  {
    type: 'event',
    name: 'ProtocolAddressesUpdated',
    inputs: [
      { name: 'treasury', type: 'address', indexed: false, internalType: 'address' },
      { name: 'dataFund', type: 'address', indexed: false, internalType: 'address' },
    ],
    anonymous: false,
  },
  {
    type: 'event',
    name: 'Withdrawal',
    inputs: [
      { name: 'account', type: 'address', indexed: true, internalType: 'address' },
      { name: 'amount', type: 'uint256', indexed: false, internalType: 'uint256' },
    ],
    anonymous: false,
  },
] as const;

// =============================================================================
// Contract Configuration
// =============================================================================

/**
 * Settlement contract configuration.
 */
export interface ContractConfig {
  /**
   * Contract address on Base L2.
   * Set to null for testnet/development (will simulate transactions).
   */
  contractAddress: ViemAddress | null;

  /**
   * Network mode: 'mainnet' | 'testnet' | 'local'
   */
  network?: 'mainnet' | 'testnet' | 'local';

  /**
   * Base L2 RPC URL.
   * Default: Based on network mode
   */
  rpcUrl?: string;

  /**
   * Private key for signing transactions (optional).
   * If not provided, contract is read-only.
   */
  privateKey?: `0x${string}`;

  /**
   * Maximum gas price (wei) willing to pay.
   * Default: 50 gwei
   */
  maxGasPrice?: bigint;

  /**
   * Gas limit multiplier for safety margin.
   * Default: 1.2 (20% buffer)
   */
  gasLimitMultiplier?: number;
}

/**
 * RPC URLs by network.
 */
export const RPC_URLS = {
  mainnet: 'https://mainnet.base.org',
  testnet: 'https://sepolia.base.org',
  local: 'http://localhost:8545',
} as const;

/**
 * Deployed contract addresses by network.
 * TODO: Update these after deployment
 */
export const CONTRACT_ADDRESSES: Record<string, ViemAddress | null> = {
  // Base Sepolia testnet - TODO: deploy and update
  testnet: null,
  // Base mainnet - TODO: deploy and update
  mainnet: null,
  // Local anvil
  local: null,
};

/**
 * BaseScan URLs for transaction verification.
 */
export const EXPLORER_URLS = {
  mainnet: 'https://basescan.org',
  testnet: 'https://sepolia.basescan.org',
  local: null,
} as const;

/**
 * Get explorer URL for a transaction hash.
 */
export function getExplorerTxUrl(txHash: string, network: 'mainnet' | 'testnet' | 'local'): string | null {
  const baseUrl = EXPLORER_URLS[network];
  if (!baseUrl) return null;
  return `${baseUrl}/tx/${txHash}`;
}

/**
 * Default contract configuration (testnet for safety).
 */
const DEFAULT_CONTRACT_CONFIG = {
  network: 'testnet' as const,
  rpcUrl: RPC_URLS.testnet,
  maxGasPrice: 50000000000n, // 50 gwei
  gasLimitMultiplier: 1.2,
  contractAddress: CONTRACT_ADDRESSES.testnet,
};

/**
 * Check if running in simulation mode (no real contract).
 */
export function isSimulationMode(config: ContractConfig): boolean {
  return config.contractAddress === null;
}

// =============================================================================
// Settlement Contract Class
// =============================================================================

/**
 * Settlement contract interface for Base L2.
 */
export class SettlementContract {
  private config: Required<ContractConfig>;
  private publicClient: PublicClient;
  private walletClient?: WalletClient;

  constructor(config: ContractConfig) {
    this.config = {
      ...DEFAULT_CONTRACT_CONFIG,
      ...config,
      privateKey: config.privateKey,
    } as Required<ContractConfig>;

    // Create public client for reading
    this.publicClient = createPublicClient({
      chain: base,
      transport: http(this.config.rpcUrl),
    }) as PublicClient;

    // TODO: Create wallet client if private key provided
    // This is a stub implementation. Real implementation would:
    // 1. Import privateKeyToAccount from viem/accounts
    // 2. Create account from private key
    // 3. Create wallet client with account
    if (config.privateKey) {
      // this.walletClient = createWalletClient({
      //   chain: base,
      //   transport: http(this.config.rpcUrl),
      //   account: privateKeyToAccount(config.privateKey),
      // });
    }
  }

  /**
   * Check if running in simulation mode.
   */
  isSimulation(): boolean {
    return this.config.contractAddress === null;
  }

  /**
   * Get current network configuration.
   */
  getNetwork(): string {
    return this.config.network || 'testnet';
  }

  /**
   * Submit a batch settlement to Base L2.
   * In simulation mode, returns a mock transaction hash.
   *
   * @param batch - Batch settlement to submit
   * @returns Transaction hash on success, ApiError on failure
   */
  async submitBatch(
    batch: BatchSettlement
  ): Promise<Result<TxHash, ApiError>> {
    // Simulation mode - return mock hash
    if (this.isSimulation()) {
      console.log('[Settlement] SIMULATION MODE - batch not actually submitted');
      console.log(`[Settlement] Would submit batch ${batch.id}:`);
      console.log(`  - Recipients: ${batch.recipients.length}`);
      console.log(`  - Total Amount: ${batch.totalAmount} wei`);
      console.log(`  - Receipt Count: ${batch.receiptCount}`);

      // Generate deterministic mock hash from batch ID
      const mockHash = `0xsim_${batch.id.replace(/-/g, '')}`.padEnd(66, '0') as TxHash;
      return ok(mockHash);
    }

    if (!this.walletClient) {
      return err(
        apiError(
          'NO_WALLET',
          'Cannot submit batch: no private key configured',
          { retryable: false }
        )
      );
    }

    try {
      // Check gas price
      const gasPrice = await this.publicClient.getGasPrice();
      if (gasPrice > this.config.maxGasPrice) {
        return err(
          apiError(
            'GAS_PRICE_TOO_HIGH',
            `Gas price ${gasPrice} exceeds maximum ${this.config.maxGasPrice}`,
            { retryable: true, details: { gasPrice, maxGasPrice: this.config.maxGasPrice } }
          )
        );
      }

      // Prepare transaction data
      const recipients = batch.recipients.map((r) => r.address as ViemAddress);
      const amounts = batch.recipients.map((r) => r.amount);

      // Map recipient types to contract enum values
      // 0=contributor, 1=validator, 2=protocol, 3=data_fund, 4=relay
      const typeMap: Record<string, number> = {
        contributor: 0,
        validator: 1,
        protocol: 2,
        data_fund: 3,
        relay: 4,
      };
      const types = batch.recipients.map((r) => typeMap[r.type] ?? 0);

      // Estimate gas
      const estimatedGas = await this.publicClient.estimateContractGas({
        address: this.config.contractAddress!,
        abi: SETTLEMENT_CONTRACT_ABI,
        functionName: 'submitBatch',
        args: [batch.id, recipients, amounts, types],
        value: batch.totalAmount,
      });

      // Add safety margin
      const gasLimit = BigInt(
        Math.ceil(Number(estimatedGas) * this.config.gasLimitMultiplier)
      );

      // Real transaction submission would go here
      // For now, this path is only reached with a real contract address
      // but no wallet client implementation
      console.log(`[Settlement] Would submit with gas limit: ${gasLimit}`);

      // Generate transaction hash (real implementation would return actual hash)
      const txHash = `0x${Array.from({ length: 64 }, () =>
        Math.floor(Math.random() * 16).toString(16)
      ).join('')}` as TxHash;

      return ok(txHash);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err(
        apiError(ApiErrorCode.UNKNOWN, `Failed to submit batch: ${message}`, {
          retryable: true,
          details: { batchId: batch.id, error: message },
        })
      );
    }
  }

  /**
   * Get the status of a batch settlement.
   *
   * @param batchId - Batch ID to query
   * @returns Batch status
   */
  async getBatchStatus(
    batchId: string
  ): Promise<Result<BatchSettlement['status'], ApiError>> {
    // Simulation mode - return pending
    if (this.isSimulation()) {
      console.log(`[Settlement] SIMULATION MODE - batch ${batchId} status: pending`);
      return ok('pending');
    }

    try {
      const result = await this.publicClient.readContract({
        address: this.config.contractAddress!,
        abi: SETTLEMENT_CONTRACT_ABI,
        functionName: 'getBatchStatus',
        args: [batchId],
      });

      const [statusCode] = result as [number, bigint];

      const statusMap: Record<number, BatchSettlement['status']> = {
        0: 'pending',
        1: 'confirmed',
        2: 'failed',
      };

      return ok(statusMap[statusCode] || 'pending');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err(
        apiError(
          ApiErrorCode.UNKNOWN,
          `Failed to get batch status: ${message}`,
          { retryable: true, details: { batchId, error: message } }
        )
      );
    }
  }

  /**
   * Get pending balance for a contributor or relay.
   *
   * @param address - Address to query
   * @returns Pending balance in wei
   */
  async getContributorBalance(
    address: Address
  ): Promise<Result<bigint, ApiError>> {
    // Simulation mode - return 0 balance
    if (this.isSimulation()) {
      console.log(`[Settlement] SIMULATION MODE - balance for ${address}: 0`);
      return ok(0n);
    }

    try {
      const balance = await this.publicClient.readContract({
        address: this.config.contractAddress!,
        abi: SETTLEMENT_CONTRACT_ABI,
        functionName: 'getBalance',
        args: [address as ViemAddress],
      });

      return ok(balance as bigint);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err(
        apiError(
          ApiErrorCode.UNKNOWN,
          `Failed to get balance: ${message}`,
          { retryable: true, details: { address, error: message } }
        )
      );
    }
  }

  /**
   * Get current gas price on Base L2.
   *
   * @returns Current gas price in wei
   */
  async getGasPrice(): Promise<Result<bigint, ApiError>> {
    try {
      const gasPrice = await this.publicClient.getGasPrice();
      return ok(gasPrice);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err(
        apiError(
          ApiErrorCode.NETWORK_ERROR,
          `Failed to get gas price: ${message}`,
          { retryable: true, details: { error: message } }
        )
      );
    }
  }

  /**
   * Wait for a transaction to be confirmed.
   *
   * @param txHash - Transaction hash to wait for
   * @param confirmations - Number of confirmations to wait for (default: 1)
   * @returns Transaction receipt
   */
  async waitForTransaction(
    txHash: TxHash,
    confirmations = 1
  ): Promise<Result<TransactionReceipt, ApiError>> {
    try {
      const receipt = await this.publicClient.waitForTransactionReceipt({
        hash: txHash as ViemHash,
        confirmations,
      });

      return ok(receipt);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err(
        apiError(
          ApiErrorCode.UNKNOWN,
          `Transaction failed: ${message}`,
          { retryable: false, details: { txHash, error: message } }
        )
      );
    }
  }

  /**
   * Get contract-level statistics.
   *
   * @returns Total volume, batch count, and contract balance
   */
  async getContractStats(): Promise<Result<{ totalVolume: bigint; batchCount: bigint; contractBalance: bigint }, ApiError>> {
    // Simulation mode - return zeros
    if (this.isSimulation()) {
      return ok({ totalVolume: 0n, batchCount: 0n, contractBalance: 0n });
    }

    try {
      const result = await this.publicClient.readContract({
        address: this.config.contractAddress!,
        abi: SETTLEMENT_CONTRACT_ABI,
        functionName: 'getStats',
        args: [],
      });

      const [totalVolume, batchCount, contractBalance] = result as [bigint, bigint, bigint];
      return ok({ totalVolume, batchCount, contractBalance });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err(
        apiError(
          ApiErrorCode.UNKNOWN,
          `Failed to get contract stats: ${message}`,
          { retryable: true, details: { error: message } }
        )
      );
    }
  }

  /**
   * Get full batch details.
   *
   * @param batchId - Batch ID to query
   * @returns Batch status, timestamp, total amount, recipient count
   */
  async getBatch(
    batchId: string
  ): Promise<Result<{ status: BatchSettlement['status']; timestamp: bigint; totalAmount: bigint; recipientCount: bigint }, ApiError>> {
    // Simulation mode
    if (this.isSimulation()) {
      return ok({ status: 'pending', timestamp: 0n, totalAmount: 0n, recipientCount: 0n });
    }

    try {
      const result = await this.publicClient.readContract({
        address: this.config.contractAddress!,
        abi: SETTLEMENT_CONTRACT_ABI,
        functionName: 'getBatch',
        args: [batchId],
      });

      const [statusCode, timestamp, totalAmount, recipientCount] = result as [number, bigint, bigint, bigint];

      const statusMap: Record<number, BatchSettlement['status']> = {
        0: 'pending',
        1: 'confirmed',
        2: 'failed',
      };

      return ok({
        status: statusMap[statusCode] || 'pending',
        timestamp,
        totalAmount,
        recipientCount,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err(
        apiError(
          ApiErrorCode.UNKNOWN,
          `Failed to get batch: ${message}`,
          { retryable: true, details: { batchId, error: message } }
        )
      );
    }
  }

  /**
   * Get the contract address.
   * Returns null in simulation mode.
   */
  getContractAddress(): ViemAddress | null {
    return this.config.contractAddress;
  }

  /**
   * Check if the contract is configured for writing (has private key).
   */
  canWrite(): boolean {
    return this.walletClient !== undefined;
  }

  /**
   * Get explorer URL for a transaction.
   */
  getExplorerTxUrl(txHash: string): string | null {
    return getExplorerTxUrl(txHash, this.config.network);
  }
}
