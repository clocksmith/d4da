/**
 * Wallet Integration for Base L2
 *
 * Provides wallet connection and signing capabilities using viem:
 * - Connect to browser wallets (MetaMask, Coinbase Wallet, etc.)
 * - Switch to Base L2 network
 * - Sign messages for receipts and attestations
 * - Track connection state
 *
 * This module provides the identity layer for D4DA, enabling:
 * - Contributor identification via wallet address
 * - Receipt signing for proof-of-transfer
 * - Settlement transaction signing
 */

import {
  createWalletClient,
  createPublicClient,
  custom,
  http,
  type WalletClient,
  type PublicClient,
  type Address as ViemAddress,
  type Chain,
} from 'viem';
import { base, baseSepolia } from 'viem/chains';
import type { Address, Signature } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';

// =============================================================================
// Types
// =============================================================================

/**
 * Wallet connection state.
 */
export type WalletState = 'disconnected' | 'connecting' | 'connected' | 'error';

/**
 * Wallet connection info.
 */
export interface WalletInfo {
  /** Connected wallet address. */
  address: Address;
  /** Current chain ID. */
  chainId: number;
  /** Chain name. */
  chainName: string;
  /** Whether on Base network. */
  isBase: boolean;
  /** Whether on testnet. */
  isTestnet: boolean;
}

/**
 * Wallet event handlers.
 */
export interface WalletEventHandlers {
  /** Called when wallet state changes. */
  onStateChange?: (state: WalletState) => void;
  /** Called when account changes. */
  onAccountChange?: (address: Address | null) => void;
  /** Called when chain changes. */
  onChainChange?: (chainId: number) => void;
  /** Called on errors. */
  onError?: (error: Error) => void;
}

/**
 * Network configuration.
 */
export type NetworkMode = 'mainnet' | 'testnet';

// =============================================================================
// Constants
// =============================================================================

/** Base mainnet chain ID */
export const BASE_MAINNET_CHAIN_ID = 8453;

/** Base Sepolia testnet chain ID */
export const BASE_SEPOLIA_CHAIN_ID = 84532;

// =============================================================================
// WalletManager Class
// =============================================================================

/**
 * Manages wallet connection and signing for Base L2.
 *
 * @example
 * ```ts
 * const wallet = new WalletManager({
 *   onStateChange: (state) => console.log('Wallet state:', state),
 *   onAccountChange: (addr) => console.log('Account:', addr),
 * });
 *
 * await wallet.connect();
 * if (wallet.isConnected()) {
 *   const signature = await wallet.signMessage('Hello D4DA');
 *   console.log('Signed:', signature);
 * }
 * ```
 */
export class WalletManager {
  private handlers: WalletEventHandlers;
  private state: WalletState = 'disconnected';
  private walletClient: WalletClient | null = null;
  private boundListeners: Array<{ event: string; handler: (...args: any[]) => void }> = [];
  private publicClient: PublicClient | null = null;
  private address: Address | null = null;
  private chainId: number | null = null;
  private networkMode: NetworkMode;

  constructor(
    handlers: WalletEventHandlers = {},
    networkMode: NetworkMode = 'mainnet'
  ) {
    this.handlers = handlers;
    this.networkMode = networkMode;

    // Setup event listeners if window.ethereum exists
    if (typeof window !== 'undefined' && window.ethereum) {
      this.setupEventListeners();
    }
  }

  /**
   * Connect to browser wallet.
   */
  async connect(): Promise<Result<WalletInfo, Error>> {
    if (typeof window === 'undefined' || !window.ethereum) {
      return err(new Error('No wallet provider found. Please install MetaMask or Coinbase Wallet.'));
    }

    try {
      this.setState('connecting');

      // Request account access
      const accounts = await window.ethereum.request({
        method: 'eth_requestAccounts',
      }) as string[];

      if (!accounts || accounts.length === 0) {
        this.setState('error');
        return err(new Error('No accounts found'));
      }

      this.address = accounts[0] as Address;

      // Get current chain ID
      const chainIdHex = await window.ethereum.request({
        method: 'eth_chainId',
      }) as string;
      this.chainId = parseInt(chainIdHex, 16);

      // Create viem clients
      const chain = this.getChain();

      this.walletClient = createWalletClient({
        chain,
        transport: custom(window.ethereum),
      });

      this.publicClient = createPublicClient({
        chain,
        transport: custom(window.ethereum),
      });

      this.setState('connected');
      this.handlers.onAccountChange?.(this.address);

      return ok(this.getInfo()!);
    } catch (error) {
      this.setState('error');
      const err_ = error instanceof Error ? error : new Error(String(error));
      this.handlers.onError?.(err_);
      return err(err_);
    }
  }

  /**
   * Disconnect wallet.
   */
  disconnect(): void {
    this.removeEventListeners();
    this.walletClient = null;
    this.publicClient = null;
    this.address = null;
    this.chainId = null;
    this.setState('disconnected');
    this.handlers.onAccountChange?.(null);
  }

  private removeEventListeners(): void {
    if (!window.ethereum?.removeListener) return;
    for (const { event, handler } of this.boundListeners) {
      window.ethereum.removeListener(event, handler);
    }
    this.boundListeners = [];
  }

  /**
   * Switch to Base network.
   */
  async switchToBase(): Promise<Result<void, Error>> {
    if (!window.ethereum) {
      return err(new Error('No wallet provider'));
    }

    const targetChainId = this.networkMode === 'mainnet'
      ? BASE_MAINNET_CHAIN_ID
      : BASE_SEPOLIA_CHAIN_ID;

    const targetChainIdHex = `0x${targetChainId.toString(16)}`;

    try {
      // Try to switch to Base
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: targetChainIdHex }],
      });

      this.chainId = targetChainId;
      this.handlers.onChainChange?.(targetChainId);

      return ok(undefined);
    } catch (switchError: any) {
      // Chain not added - try to add it
      if (switchError.code === 4902) {
        return this.addBaseNetwork();
      }
      return err(switchError instanceof Error ? switchError : new Error(String(switchError)));
    }
  }

  /**
   * Add Base network to wallet.
   */
  private async addBaseNetwork(): Promise<Result<void, Error>> {
    if (!window.ethereum) {
      return err(new Error('No wallet provider'));
    }

    const chain = this.networkMode === 'mainnet' ? base : baseSepolia;
    const chainIdHex = `0x${chain.id.toString(16)}`;

    try {
      await window.ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId: chainIdHex,
          chainName: chain.name,
          nativeCurrency: chain.nativeCurrency,
          rpcUrls: [chain.rpcUrls.default.http[0]],
          blockExplorerUrls: [chain.blockExplorers?.default.url],
        }],
      });

      this.chainId = chain.id;
      this.handlers.onChainChange?.(chain.id);

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Sign a message with the connected wallet.
   */
  async signMessage(message: string): Promise<Result<Signature, Error>> {
    if (!this.walletClient || !this.address) {
      return err(new Error('Wallet not connected'));
    }

    try {
      const signature = await this.walletClient.signMessage({
        account: this.address as ViemAddress,
        message,
      });

      return ok(signature as Signature);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Sign typed data (EIP-712).
   */
  async signTypedData(
    domain: {
      name: string;
      version: string;
      chainId: number;
      verifyingContract: ViemAddress;
    },
    types: Record<string, Array<{ name: string; type: string }>>,
    value: Record<string, unknown>
  ): Promise<Result<Signature, Error>> {
    if (!this.walletClient || !this.address) {
      return err(new Error('Wallet not connected'));
    }

    try {
      const signature = await this.walletClient.signTypedData({
        account: this.address as ViemAddress,
        domain,
        types,
        primaryType: Object.keys(types)[0],
        message: value,
      });

      return ok(signature as Signature);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Get current wallet info.
   */
  getInfo(): WalletInfo | null {
    if (!this.address || !this.chainId) {
      return null;
    }

    const isBase = this.chainId === BASE_MAINNET_CHAIN_ID || this.chainId === BASE_SEPOLIA_CHAIN_ID;
    const isTestnet = this.chainId === BASE_SEPOLIA_CHAIN_ID;

    return {
      address: this.address,
      chainId: this.chainId,
      chainName: this.getChainName(),
      isBase,
      isTestnet,
    };
  }

  /**
   * Get current address.
   */
  getAddress(): Address | null {
    return this.address;
  }

  /**
   * Get current state.
   */
  getState(): WalletState {
    return this.state;
  }

  /**
   * Check if wallet is connected.
   */
  isConnected(): boolean {
    return this.state === 'connected' && this.address !== null;
  }

  /**
   * Check if on Base network.
   */
  isOnBase(): boolean {
    return this.chainId === BASE_MAINNET_CHAIN_ID || this.chainId === BASE_SEPOLIA_CHAIN_ID;
  }

  /**
   * Get the viem wallet client (for advanced usage).
   */
  getWalletClient(): WalletClient | null {
    return this.walletClient;
  }

  /**
   * Get the viem public client (for advanced usage).
   */
  getPublicClient(): PublicClient | null {
    return this.publicClient;
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  /**
   * Set state and notify handler.
   */
  private setState(state: WalletState): void {
    this.state = state;
    this.handlers.onStateChange?.(state);
  }

  /**
   * Get chain object for current network mode.
   */
  private getChain(): Chain {
    return this.networkMode === 'mainnet' ? base : baseSepolia;
  }

  /**
   * Get chain name.
   */
  private getChainName(): string {
    if (!this.chainId) return 'Unknown';

    const chainNames: Record<number, string> = {
      1: 'Ethereum Mainnet',
      8453: 'Base',
      84532: 'Base Sepolia',
      10: 'Optimism',
      42161: 'Arbitrum',
    };

    return chainNames[this.chainId] || `Chain ${this.chainId}`;
  }

  /**
   * Setup event listeners for wallet changes.
   */
  private setupEventListeners(): void {
    if (!window.ethereum?.on) return;

    // Remove any previously attached listeners first
    this.removeEventListeners();

    // Account changed
    const onAccountsChanged = (accounts: string[]) => {
      if (accounts.length === 0) {
        this.disconnect();
      } else {
        this.address = accounts[0] as Address;
        this.handlers.onAccountChange?.(this.address);
      }
    };
    window.ethereum.on('accountsChanged', onAccountsChanged);
    this.boundListeners.push({ event: 'accountsChanged', handler: onAccountsChanged });

    // Chain changed
    const onChainChanged = (chainIdHex: string) => {
      this.chainId = parseInt(chainIdHex, 16);
      this.handlers.onChainChange?.(this.chainId);

      // Recreate clients with new chain
      if (this.isConnected()) {
        const chain = this.getChain();
        this.walletClient = createWalletClient({
          chain,
          transport: custom(window.ethereum!),
        });
        this.publicClient = createPublicClient({
          chain,
          transport: custom(window.ethereum!),
        });
      }
    };
    window.ethereum.on('chainChanged', onChainChanged);
    this.boundListeners.push({ event: 'chainChanged', handler: onChainChanged });

    // Disconnect
    const onDisconnect = () => {
      this.disconnect();
    };
    window.ethereum.on('disconnect', onDisconnect);
    this.boundListeners.push({ event: 'disconnect', handler: onDisconnect });
  }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a new wallet manager.
 */
export function createWalletManager(
  handlers?: WalletEventHandlers,
  networkMode?: NetworkMode
): WalletManager {
  return new WalletManager(handlers, networkMode);
}

// =============================================================================
// Global Singleton
// =============================================================================

let globalWallet: WalletManager | null = null;

/**
 * Get or create the global wallet manager.
 */
export function getWallet(): WalletManager {
  if (!globalWallet) {
    globalWallet = new WalletManager();
  }
  return globalWallet;
}

/**
 * Initialize the global wallet manager with custom config.
 */
export function initWallet(
  handlers?: WalletEventHandlers,
  networkMode?: NetworkMode
): WalletManager {
  globalWallet = new WalletManager(handlers, networkMode);
  return globalWallet;
}

// =============================================================================
// Type Augmentation for window.ethereum
// =============================================================================

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
      on?: (event: string, callback: (...args: any[]) => void) => void;
      removeListener?: (event: string, callback: (...args: any[]) => void) => void;
    };
  }
}
