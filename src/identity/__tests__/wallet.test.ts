/**
 * Wallet Manager Unit Tests
 *
 * Tests for the WalletManager class and related functions.
 * These tests mock window.ethereum to simulate wallet interactions
 * without requiring actual browser wallet extensions.
 */

import { describe, it, expect } from 'vitest';

import {
  WalletManager,
  createWalletManager,
  getWallet,
  initWallet,
  BASE_MAINNET_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  type WalletState,
  type WalletInfo,
  type WalletEventHandlers,
  type NetworkMode,
} from '../wallet';
import { isOk, isErr } from '../../lib/result';
import type { Address } from '../../catalog/types';

// =============================================================================
// Mock Ethereum Provider
// =============================================================================

interface MockEthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, callback: (...args: any[]) => void) => void;
  removeListener?: (event: string, callback: (...args: any[]) => void) => void;
  _listeners: Record<string, Array<(...args: any[]) => void>>;
  _emit: (event: string, ...args: any[]) => void;
}

function createMockProvider(options: {
  accounts?: string[];
  chainId?: number;
  shouldReject?: boolean;
  rejectMessage?: string;
} = {}): MockEthereumProvider {
  const {
    accounts = ['0x1234567890123456789012345678901234567890'],
    chainId = BASE_MAINNET_CHAIN_ID,
    shouldReject = false,
    rejectMessage = 'User rejected',
  } = options;

  const listeners: Record<string, Array<(...args: any[]) => void>> = {};

  return {
    _listeners: listeners,
    _emit(event: string, ...args: any[]) {
      const eventListeners = listeners[event] || [];
      eventListeners.forEach((cb) => cb(...args));
    },
    async request({ method, params }) {
      if (shouldReject) {
        throw new Error(rejectMessage);
      }

      switch (method) {
        case 'eth_requestAccounts':
          return accounts;
        case 'eth_chainId':
          return `0x${chainId.toString(16)}`;
        case 'wallet_switchEthereumChain':
          // Simulate successful switch
          return null;
        case 'wallet_addEthereumChain':
          // Simulate successful add
          return null;
        default:
          throw new Error(`Unsupported method: ${method}`);
      }
    },
    on(event: string, callback: (...args: any[]) => void) {
      if (!listeners[event]) {
        listeners[event] = [];
      }
      listeners[event].push(callback);
    },
    removeListener(event: string, callback: (...args: any[]) => void) {
      if (listeners[event]) {
        listeners[event] = listeners[event].filter((cb) => cb !== callback);
      }
    },
  };
}

// Store original window.ethereum
let originalEthereum: typeof window.ethereum;

function setupMockEthereum(provider: MockEthereumProvider): void {
  originalEthereum = (globalThis as any).window?.ethereum;
  (globalThis as any).window = (globalThis as any).window || {};
  (globalThis as any).window.ethereum = provider;
}

function restoreEthereum(): void {
  if ((globalThis as any).window) {
    (globalThis as any).window.ethereum = originalEthereum;
  }
}

// =============================================================================
// Initial State Tests
// =============================================================================

describe('Initial State Tests', () => {
  it('WalletManager starts in disconnected state', () => {
    const wallet = new WalletManager();
    expect(wallet.getState()).toBe('disconnected');
    expect(wallet.isConnected()).toBe(false);
    expect(wallet.getAddress()).toBeNull();
    expect(wallet.getInfo()).toBeNull();
  });

  it('WalletManager accepts custom network mode', () => {
    const mainnetWallet = new WalletManager({}, 'mainnet');
    const testnetWallet = new WalletManager({}, 'testnet');

    // Both should start disconnected
    expect(mainnetWallet.getState()).toBe('disconnected');
    expect(testnetWallet.getState()).toBe('disconnected');
  });

  it('createWalletManager factory creates instance', () => {
    const wallet = createWalletManager();
    expect(wallet instanceof WalletManager).toBe(true);
    expect(wallet.getState()).toBe('disconnected');
  });

  it('createWalletManager accepts handlers and network mode', () => {
    let stateChanged = false;
    const handlers: WalletEventHandlers = {
      onStateChange: () => {
        stateChanged = true;
      },
    };

    const wallet = createWalletManager(handlers, 'testnet');
    expect(wallet instanceof WalletManager).toBe(true);
  });
});

// =============================================================================
// Connection Tests
// =============================================================================

describe('Connection Tests', () => {
  it('connect() fails without ethereum provider', async () => {
    restoreEthereum();
    (globalThis as any).window = (globalThis as any).window || {};
    (globalThis as any).window.ethereum = undefined;

    const wallet = new WalletManager();
    const result = await wallet.connect();

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(
        result.error.message.includes('No wallet provider')
      ).toBe(true);
    }
    expect(wallet.getState()).toBe('disconnected');
  });

  it('connect() succeeds with valid provider', async () => {
    const mockProvider = createMockProvider({
      accounts: ['0xabcdef1234567890abcdef1234567890abcdef12'],
      chainId: BASE_MAINNET_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    const result = await wallet.connect();

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.chainId).toBe(BASE_MAINNET_CHAIN_ID);
      expect(result.value.isBase).toBe(true);
      expect(result.value.isTestnet).toBe(false);
    }
    expect(wallet.getState()).toBe('connected');
    expect(wallet.isConnected()).toBe(true);

    restoreEthereum();
  });

  it('connect() handles empty accounts', async () => {
    const mockProvider = createMockProvider({
      accounts: [],
      chainId: BASE_MAINNET_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    const result = await wallet.connect();

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message.includes('No accounts')).toBe(true);
    }
    expect(wallet.getState()).toBe('error');

    restoreEthereum();
  });

  it('connect() handles user rejection', async () => {
    const mockProvider = createMockProvider({
      shouldReject: true,
      rejectMessage: 'User rejected the request',
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    const result = await wallet.connect();

    expect(isErr(result)).toBe(true);
    expect(wallet.getState()).toBe('error');

    restoreEthereum();
  });

  it('connect() triggers state change callback', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    const states: WalletState[] = [];
    const wallet = new WalletManager({
      onStateChange: (state) => states.push(state),
    });

    await wallet.connect();

    expect(states.includes('connecting')).toBe(true);
    expect(states.includes('connected')).toBe(true);

    restoreEthereum();
  });

  it('connect() triggers account change callback', async () => {
    const mockProvider = createMockProvider({
      accounts: ['0x1234567890123456789012345678901234567890'],
    });
    setupMockEthereum(mockProvider);

    let receivedAddress: Address | null = null;
    const wallet = new WalletManager({
      onAccountChange: (addr) => {
        receivedAddress = addr;
      },
    });

    await wallet.connect();

    expect(receivedAddress).toBe(
      '0x1234567890123456789012345678901234567890' as Address
    );

    restoreEthereum();
  });
});

// =============================================================================
// Disconnection Tests
// =============================================================================

describe('Disconnection Tests', () => {
  it('disconnect() resets state', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();
    expect(wallet.isConnected()).toBe(true);

    wallet.disconnect();

    expect(wallet.getState()).toBe('disconnected');
    expect(wallet.isConnected()).toBe(false);
    expect(wallet.getAddress()).toBeNull();
    expect(wallet.getInfo()).toBeNull();
    expect(wallet.getWalletClient()).toBeNull();
    expect(wallet.getPublicClient()).toBeNull();

    restoreEthereum();
  });

  it('disconnect() triggers callbacks', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    let lastState: WalletState | null = null;
    let lastAddress: Address | null | undefined = undefined;

    const wallet = new WalletManager({
      onStateChange: (state) => {
        lastState = state;
      },
      onAccountChange: (addr) => {
        lastAddress = addr;
      },
    });

    await wallet.connect();
    wallet.disconnect();

    expect(lastState).toBe('disconnected');
    expect(lastAddress).toBeNull();

    restoreEthereum();
  });
});

// =============================================================================
// Chain/Network Tests
// =============================================================================

describe('Chain/Network Tests', () => {
  it('isOnBase() returns true for Base mainnet', async () => {
    const mockProvider = createMockProvider({
      chainId: BASE_MAINNET_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();

    expect(wallet.isOnBase()).toBe(true);

    restoreEthereum();
  });

  it('isOnBase() returns true for Base Sepolia', async () => {
    const mockProvider = createMockProvider({
      chainId: BASE_SEPOLIA_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager({}, 'testnet');
    await wallet.connect();

    expect(wallet.isOnBase()).toBe(true);

    restoreEthereum();
  });

  it('isOnBase() returns false for other chains', async () => {
    const mockProvider = createMockProvider({
      chainId: 1, // Ethereum mainnet
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();

    expect(wallet.isOnBase()).toBe(false);

    restoreEthereum();
  });

  it('getInfo() includes correct chain info', async () => {
    const mockProvider = createMockProvider({
      chainId: BASE_SEPOLIA_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager({}, 'testnet');
    await wallet.connect();

    const info = wallet.getInfo();
    expect(info !== null).toBe(true);
    if (info) {
      expect(info.chainId).toBe(BASE_SEPOLIA_CHAIN_ID);
      expect(info.isBase).toBe(true);
      expect(info.isTestnet).toBe(true);
      expect(info.chainName).toBe('Base Sepolia');
    }

    restoreEthereum();
  });

  it('switchToBase() succeeds when provider supports it', async () => {
    const mockProvider = createMockProvider({
      chainId: 1, // Start on Ethereum mainnet
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();

    const result = await wallet.switchToBase();
    expect(isOk(result)).toBe(true);

    restoreEthereum();
  });

  it('switchToBase() fails without provider', async () => {
    restoreEthereum();
    (globalThis as any).window = (globalThis as any).window || {};
    (globalThis as any).window.ethereum = undefined;

    const wallet = new WalletManager();
    const result = await wallet.switchToBase();

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(
        result.error.message.includes('No wallet provider')
      ).toBe(true);
    }
  });
});

// =============================================================================
// Signing Tests
// =============================================================================

describe('Signing Tests', () => {
  it('signMessage() fails when not connected', async () => {
    const wallet = new WalletManager();
    const result = await wallet.signMessage('test message');

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(
        result.error.message.includes('not connected')
      ).toBe(true);
    }
  });

  it('signTypedData() fails when not connected', async () => {
    const wallet = new WalletManager();
    const result = await wallet.signTypedData(
      {
        name: 'Test',
        version: '1',
        chainId: BASE_MAINNET_CHAIN_ID,
        verifyingContract: '0x1234567890123456789012345678901234567890' as `0x${string}`,
      },
      {
        Message: [{ name: 'content', type: 'string' }],
      },
      { content: 'Hello' }
    );

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(
        result.error.message.includes('not connected')
      ).toBe(true);
    }
  });
});

// =============================================================================
// Global Singleton Tests
// =============================================================================

describe('Singleton Tests', () => {
  it('getWallet() returns same instance', () => {
    const wallet1 = getWallet();
    const wallet2 = getWallet();

    expect(wallet1).toBe(wallet2);
  });

  it('initWallet() creates new instance with config', () => {
    let stateChanged = false;
    const wallet = initWallet(
      {
        onStateChange: () => {
          stateChanged = true;
        },
      },
      'testnet'
    );

    expect(wallet instanceof WalletManager).toBe(true);
    expect(wallet.getState()).toBe('disconnected');
  });

  it('initWallet() replaces global wallet', () => {
    const wallet1 = getWallet();
    const wallet2 = initWallet();
    const wallet3 = getWallet();

    expect(wallet2).toBe(wallet3);
    expect(wallet1 !== wallet3).toBe(true);
  });
});

// =============================================================================
// Constants Tests
// =============================================================================

describe('Constants Tests', () => {
  it('BASE_MAINNET_CHAIN_ID is correct', () => {
    expect(BASE_MAINNET_CHAIN_ID).toBe(8453);
  });

  it('BASE_SEPOLIA_CHAIN_ID is correct', () => {
    expect(BASE_SEPOLIA_CHAIN_ID).toBe(84532);
  });
});

// =============================================================================
// Event Listener Tests
// =============================================================================

describe('Event Listener Tests', () => {
  it('accountsChanged event triggers disconnect for empty accounts', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    let disconnected = false;
    const wallet = new WalletManager({
      onStateChange: (state) => {
        if (state === 'disconnected') {
          disconnected = true;
        }
      },
    });

    await wallet.connect();
    expect(wallet.isConnected()).toBe(true);

    // Simulate accounts changed to empty (wallet locked)
    mockProvider._emit('accountsChanged', []);

    expect(wallet.isConnected()).toBe(false);
    expect(disconnected).toBe(true);

    restoreEthereum();
  });

  it('accountsChanged event updates address', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    let receivedAddress: Address | null = null;
    const wallet = new WalletManager({
      onAccountChange: (addr) => {
        receivedAddress = addr;
      },
    });

    await wallet.connect();

    // Simulate account change
    const newAddress = '0xdeadbeef12345678deadbeef12345678deadbeef';
    mockProvider._emit('accountsChanged', [newAddress]);

    expect(receivedAddress).toBe(newAddress as Address);
    expect(wallet.getAddress()).toBe(newAddress as Address);

    restoreEthereum();
  });

  it('chainChanged event updates chainId', async () => {
    const mockProvider = createMockProvider({
      chainId: BASE_MAINNET_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    let receivedChainId: number | null = null;
    const wallet = new WalletManager({
      onChainChange: (chainId) => {
        receivedChainId = chainId;
      },
    });

    await wallet.connect();

    // Simulate chain change
    const newChainIdHex = `0x${BASE_SEPOLIA_CHAIN_ID.toString(16)}`;
    mockProvider._emit('chainChanged', newChainIdHex);

    expect(receivedChainId).toBe(BASE_SEPOLIA_CHAIN_ID);

    restoreEthereum();
  });

  it('disconnect event triggers wallet disconnect', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();
    expect(wallet.isConnected()).toBe(true);

    // Simulate provider disconnect
    mockProvider._emit('disconnect');

    expect(wallet.isConnected()).toBe(false);
    expect(wallet.getState()).toBe('disconnected');

    restoreEthereum();
  });
});

// =============================================================================
// Error Handler Tests
// =============================================================================

describe('Error Handler Tests', () => {
  it('onError callback receives connection errors', async () => {
    const mockProvider = createMockProvider({
      shouldReject: true,
      rejectMessage: 'Connection failed',
    });
    setupMockEthereum(mockProvider);

    let receivedError: Error | null = null;
    const wallet = new WalletManager({
      onError: (error: Error) => {
        receivedError = error;
      },
    });

    await wallet.connect();

    expect(receivedError !== null).toBe(true);
    expect(receivedError!.message).toBe('Connection failed');

    restoreEthereum();
  });
});
