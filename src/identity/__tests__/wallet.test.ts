/**
 * Wallet Manager Unit Tests
 *
 * Tests for the WalletManager class and related functions.
 * These tests mock window.ethereum to simulate wallet interactions
 * without requiring actual browser wallet extensions.
 */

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
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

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

async function runInitialStateTests(): Promise<void> {
  await test('WalletManager starts in disconnected state', () => {
    const wallet = new WalletManager();
    assertEqual(wallet.getState(), 'disconnected');
    assertEqual(wallet.isConnected(), false);
    assertEqual(wallet.getAddress(), null);
    assertEqual(wallet.getInfo(), null);
  });

  await test('WalletManager accepts custom network mode', () => {
    const mainnetWallet = new WalletManager({}, 'mainnet');
    const testnetWallet = new WalletManager({}, 'testnet');

    // Both should start disconnected
    assertEqual(mainnetWallet.getState(), 'disconnected');
    assertEqual(testnetWallet.getState(), 'disconnected');
  });

  await test('createWalletManager factory creates instance', () => {
    const wallet = createWalletManager();
    assert(wallet instanceof WalletManager, 'Should be WalletManager instance');
    assertEqual(wallet.getState(), 'disconnected');
  });

  await test('createWalletManager accepts handlers and network mode', () => {
    let stateChanged = false;
    const handlers: WalletEventHandlers = {
      onStateChange: () => {
        stateChanged = true;
      },
    };

    const wallet = createWalletManager(handlers, 'testnet');
    assert(wallet instanceof WalletManager, 'Should be WalletManager instance');
  });
}

// =============================================================================
// Connection Tests
// =============================================================================

async function runConnectionTests(): Promise<void> {
  await test('connect() fails without ethereum provider', async () => {
    restoreEthereum();
    (globalThis as any).window = (globalThis as any).window || {};
    (globalThis as any).window.ethereum = undefined;

    const wallet = new WalletManager();
    const result = await wallet.connect();

    assert(isErr(result), 'Should return error');
    if (isErr(result)) {
      assert(
        result.error.message.includes('No wallet provider'),
        'Should mention no wallet provider'
      );
    }
    assertEqual(wallet.getState(), 'disconnected');
  });

  await test('connect() succeeds with valid provider', async () => {
    const mockProvider = createMockProvider({
      accounts: ['0xabcdef1234567890abcdef1234567890abcdef12'],
      chainId: BASE_MAINNET_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    const result = await wallet.connect();

    assert(isOk(result), 'Should return success');
    if (isOk(result)) {
      assertEqual(result.value.chainId, BASE_MAINNET_CHAIN_ID);
      assertEqual(result.value.isBase, true);
      assertEqual(result.value.isTestnet, false);
    }
    assertEqual(wallet.getState(), 'connected');
    assertEqual(wallet.isConnected(), true);

    restoreEthereum();
  });

  await test('connect() handles empty accounts', async () => {
    const mockProvider = createMockProvider({
      accounts: [],
      chainId: BASE_MAINNET_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    const result = await wallet.connect();

    assert(isErr(result), 'Should return error');
    if (isErr(result)) {
      assert(result.error.message.includes('No accounts'), 'Should mention no accounts');
    }
    assertEqual(wallet.getState(), 'error');

    restoreEthereum();
  });

  await test('connect() handles user rejection', async () => {
    const mockProvider = createMockProvider({
      shouldReject: true,
      rejectMessage: 'User rejected the request',
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    const result = await wallet.connect();

    assert(isErr(result), 'Should return error');
    assertEqual(wallet.getState(), 'error');

    restoreEthereum();
  });

  await test('connect() triggers state change callback', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    const states: WalletState[] = [];
    const wallet = new WalletManager({
      onStateChange: (state) => states.push(state),
    });

    await wallet.connect();

    assert(states.includes('connecting'), 'Should have connecting state');
    assert(states.includes('connected'), 'Should have connected state');

    restoreEthereum();
  });

  await test('connect() triggers account change callback', async () => {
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

    assertEqual(
      receivedAddress,
      '0x1234567890123456789012345678901234567890' as Address
    );

    restoreEthereum();
  });
}

// =============================================================================
// Disconnection Tests
// =============================================================================

async function runDisconnectionTests(): Promise<void> {
  await test('disconnect() resets state', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();
    assertEqual(wallet.isConnected(), true);

    wallet.disconnect();

    assertEqual(wallet.getState(), 'disconnected');
    assertEqual(wallet.isConnected(), false);
    assertEqual(wallet.getAddress(), null);
    assertEqual(wallet.getInfo(), null);
    assertEqual(wallet.getWalletClient(), null);
    assertEqual(wallet.getPublicClient(), null);

    restoreEthereum();
  });

  await test('disconnect() triggers callbacks', async () => {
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

    assertEqual(lastState, 'disconnected');
    assertEqual(lastAddress, null);

    restoreEthereum();
  });
}

// =============================================================================
// Chain/Network Tests
// =============================================================================

async function runChainTests(): Promise<void> {
  await test('isOnBase() returns true for Base mainnet', async () => {
    const mockProvider = createMockProvider({
      chainId: BASE_MAINNET_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();

    assertEqual(wallet.isOnBase(), true);

    restoreEthereum();
  });

  await test('isOnBase() returns true for Base Sepolia', async () => {
    const mockProvider = createMockProvider({
      chainId: BASE_SEPOLIA_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager({}, 'testnet');
    await wallet.connect();

    assertEqual(wallet.isOnBase(), true);

    restoreEthereum();
  });

  await test('isOnBase() returns false for other chains', async () => {
    const mockProvider = createMockProvider({
      chainId: 1, // Ethereum mainnet
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();

    assertEqual(wallet.isOnBase(), false);

    restoreEthereum();
  });

  await test('getInfo() includes correct chain info', async () => {
    const mockProvider = createMockProvider({
      chainId: BASE_SEPOLIA_CHAIN_ID,
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager({}, 'testnet');
    await wallet.connect();

    const info = wallet.getInfo();
    assert(info !== null, 'Info should not be null');
    if (info) {
      assertEqual(info.chainId, BASE_SEPOLIA_CHAIN_ID);
      assertEqual(info.isBase, true);
      assertEqual(info.isTestnet, true);
      assertEqual(info.chainName, 'Base Sepolia');
    }

    restoreEthereum();
  });

  await test('switchToBase() succeeds when provider supports it', async () => {
    const mockProvider = createMockProvider({
      chainId: 1, // Start on Ethereum mainnet
    });
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();

    const result = await wallet.switchToBase();
    assert(isOk(result), 'Should succeed');

    restoreEthereum();
  });

  await test('switchToBase() fails without provider', async () => {
    restoreEthereum();
    (globalThis as any).window = (globalThis as any).window || {};
    (globalThis as any).window.ethereum = undefined;

    const wallet = new WalletManager();
    const result = await wallet.switchToBase();

    assert(isErr(result), 'Should return error');
    if (isErr(result)) {
      assert(
        result.error.message.includes('No wallet provider'),
        'Should mention no wallet provider'
      );
    }
  });
}

// =============================================================================
// Signing Tests
// =============================================================================

async function runSigningTests(): Promise<void> {
  await test('signMessage() fails when not connected', async () => {
    const wallet = new WalletManager();
    const result = await wallet.signMessage('test message');

    assert(isErr(result), 'Should return error');
    if (isErr(result)) {
      assert(
        result.error.message.includes('not connected'),
        'Should mention not connected'
      );
    }
  });

  await test('signTypedData() fails when not connected', async () => {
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

    assert(isErr(result), 'Should return error');
    if (isErr(result)) {
      assert(
        result.error.message.includes('not connected'),
        'Should mention not connected'
      );
    }
  });
}

// =============================================================================
// Global Singleton Tests
// =============================================================================

async function runSingletonTests(): Promise<void> {
  await test('getWallet() returns same instance', () => {
    const wallet1 = getWallet();
    const wallet2 = getWallet();

    assertEqual(wallet1, wallet2, 'Should return same instance');
  });

  await test('initWallet() creates new instance with config', () => {
    let stateChanged = false;
    const wallet = initWallet(
      {
        onStateChange: () => {
          stateChanged = true;
        },
      },
      'testnet'
    );

    assert(wallet instanceof WalletManager, 'Should be WalletManager instance');
    assertEqual(wallet.getState(), 'disconnected');
  });

  await test('initWallet() replaces global wallet', () => {
    const wallet1 = getWallet();
    const wallet2 = initWallet();
    const wallet3 = getWallet();

    assertEqual(wallet2, wallet3, 'getWallet should return new instance');
    assert(wallet1 !== wallet3, 'Should be different from original');
  });
}

// =============================================================================
// Constants Tests
// =============================================================================

async function runConstantsTests(): Promise<void> {
  await test('BASE_MAINNET_CHAIN_ID is correct', () => {
    assertEqual(BASE_MAINNET_CHAIN_ID, 8453);
  });

  await test('BASE_SEPOLIA_CHAIN_ID is correct', () => {
    assertEqual(BASE_SEPOLIA_CHAIN_ID, 84532);
  });
}

// =============================================================================
// Event Listener Tests
// =============================================================================

async function runEventListenerTests(): Promise<void> {
  await test('accountsChanged event triggers disconnect for empty accounts', async () => {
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
    assertEqual(wallet.isConnected(), true);

    // Simulate accounts changed to empty (wallet locked)
    mockProvider._emit('accountsChanged', []);

    assertEqual(wallet.isConnected(), false);
    assertEqual(disconnected, true);

    restoreEthereum();
  });

  await test('accountsChanged event updates address', async () => {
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

    assertEqual(receivedAddress, newAddress as Address);
    assertEqual(wallet.getAddress(), newAddress as Address);

    restoreEthereum();
  });

  await test('chainChanged event updates chainId', async () => {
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

    assertEqual(receivedChainId, BASE_SEPOLIA_CHAIN_ID);

    restoreEthereum();
  });

  await test('disconnect event triggers wallet disconnect', async () => {
    const mockProvider = createMockProvider();
    setupMockEthereum(mockProvider);

    const wallet = new WalletManager();
    await wallet.connect();
    assertEqual(wallet.isConnected(), true);

    // Simulate provider disconnect
    mockProvider._emit('disconnect');

    assertEqual(wallet.isConnected(), false);
    assertEqual(wallet.getState(), 'disconnected');

    restoreEthereum();
  });
}

// =============================================================================
// Error Handler Tests
// =============================================================================

async function runErrorHandlerTests(): Promise<void> {
  await test('onError callback receives connection errors', async () => {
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

    assert(receivedError !== null, 'Should receive error');
    assertEqual(receivedError!.message, 'Connection failed');

    restoreEthereum();
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllWalletTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  console.log('=== D4DA Wallet Manager Tests ===\n');

  console.log('--- Initial State Tests ---');
  await runInitialStateTests();

  console.log('\n--- Connection Tests ---');
  await runConnectionTests();

  console.log('\n--- Disconnection Tests ---');
  await runDisconnectionTests();

  console.log('\n--- Chain/Network Tests ---');
  await runChainTests();

  console.log('\n--- Signing Tests ---');
  await runSigningTests();

  console.log('\n--- Singleton Tests ---');
  await runSingletonTests();

  console.log('\n--- Constants Tests ---');
  await runConstantsTests();

  console.log('\n--- Event Listener Tests ---');
  await runEventListenerTests();

  console.log('\n--- Error Handler Tests ---');
  await runErrorHandlerTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly
if (typeof window !== 'undefined') {
  (window as any).runWalletTests = runAllWalletTests;
}
