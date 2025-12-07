/**
 * Identity Layer
 *
 * Handles wallet connection and identity management for D4DA:
 * - Browser wallet integration (MetaMask, Coinbase Wallet, etc.)
 * - Base L2 network support
 * - Message signing for receipts and attestations
 * - Connection state management
 *
 * @module identity
 */

export {
  WalletManager,
  createWalletManager,
  getWallet,
  initWallet,
  BASE_MAINNET_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
} from './wallet';

export type {
  WalletState,
  WalletInfo,
  WalletEventHandlers,
  NetworkMode,
} from './wallet';
