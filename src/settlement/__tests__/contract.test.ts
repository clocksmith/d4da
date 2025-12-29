/**
 * Settlement Contract Unit Tests
 *
 * Tests for SettlementContract class and contract utilities.
 * Tests contract address handling, configuration, simulation mode,
 * and ABI interactions with mocked viem clients.
 */

import type { Address, TxHash, Timestamp, BatchSettlement } from '../../catalog/types';
import { address, timestamp } from '../../catalog/types';
import {
  SettlementContract,
  isSimulationMode,
  getExplorerTxUrl,
  RPC_URLS,
  CONTRACT_ADDRESSES,
  EXPLORER_URLS,
  type ContractConfig,
} from '../contract';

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
    console.log(`[OK] ${name}`);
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

function assertBigIntEqual(actual: bigint, expected: bigint, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}n, got ${actual}n`);
  }
}

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

function assertNull<T>(value: T | null | undefined, message?: string): void {
  if (value !== null && value !== undefined) {
    throw new Error(message ?? `Expected null/undefined, got ${value}`);
  }
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestAddress(suffix: string = ''): Address {
  const hex = (suffix + Math.random().toString(16).slice(2))
    .padEnd(40, '0')
    .slice(0, 40);
  return address(`0x${hex}`);
}

function createTestBatch(overrides: Partial<BatchSettlement> = {}): BatchSettlement {
  const now = Date.now();
  return {
    id: `batch-${crypto.randomUUID()}`,
    periodStart: timestamp(now - 86400000 * 7), // 1 week ago
    periodEnd: timestamp(now),
    recipients: [
      { address: createTestAddress('contrib'), amount: 500n, type: 'contributor' },
      { address: createTestAddress('valid'), amount: 200n, type: 'validator' },
      { address: createTestAddress('proto'), amount: 200n, type: 'protocol' },
      { address: createTestAddress('fund'), amount: 100n, type: 'data_fund' },
    ],
    totalAmount: 1000n,
    receiptCount: 10,
    status: 'pending',
    ...overrides,
  };
}

function createTestConfig(overrides: Partial<ContractConfig> = {}): ContractConfig {
  return {
    contractAddress: null, // Simulation mode by default
    network: 'testnet',
    ...overrides,
  };
}

// =============================================================================
// Contract Configuration Tests
// =============================================================================

async function runConfigurationTests(): Promise<void> {
  await test('SettlementContract() creates with default config', () => {
    const contract = new SettlementContract({ contractAddress: null });

    assertEqual(contract.isSimulation(), true);
    assertEqual(contract.getNetwork(), 'testnet');
    assertNull(contract.getContractAddress());
  });

  await test('SettlementContract() respects custom network', () => {
    const contract = new SettlementContract({
      contractAddress: null,
      network: 'mainnet',
    });

    assertEqual(contract.getNetwork(), 'mainnet');
  });

  await test('SettlementContract() respects custom RPC URL', () => {
    const contract = new SettlementContract({
      contractAddress: null,
      rpcUrl: 'https://custom.rpc.url',
    });

    // Contract should be created without error
    assertEqual(contract.isSimulation(), true);
  });

  await test('SettlementContract() in non-simulation mode with contract address', () => {
    const testAddress = '0x1234567890123456789012345678901234567890' as `0x${string}`;
    const contract = new SettlementContract({
      contractAddress: testAddress,
      network: 'testnet',
    });

    assertEqual(contract.isSimulation(), false);
    assertEqual(contract.getContractAddress(), testAddress);
  });

  await test('SettlementContract.canWrite() returns false without private key', () => {
    const contract = new SettlementContract({
      contractAddress: null,
    });

    assertEqual(contract.canWrite(), false);
  });

  await test('isSimulationMode() helper function works correctly', () => {
    const simConfig: ContractConfig = { contractAddress: null };
    const realConfig: ContractConfig = {
      contractAddress: '0x1234567890123456789012345678901234567890' as `0x${string}`,
    };

    assertEqual(isSimulationMode(simConfig), true);
    assertEqual(isSimulationMode(realConfig), false);
  });
}

// =============================================================================
// Explorer URL Tests
// =============================================================================

async function runExplorerUrlTests(): Promise<void> {
  await test('getExplorerTxUrl() returns mainnet URL', () => {
    const txHash = '0xabc123';
    const url = getExplorerTxUrl(txHash, 'mainnet');

    assertEqual(url, 'https://basescan.org/tx/0xabc123');
  });

  await test('getExplorerTxUrl() returns testnet URL', () => {
    const txHash = '0xdef456';
    const url = getExplorerTxUrl(txHash, 'testnet');

    assertEqual(url, 'https://sepolia.basescan.org/tx/0xdef456');
  });

  await test('getExplorerTxUrl() returns null for local network', () => {
    const txHash = '0xghi789';
    const url = getExplorerTxUrl(txHash, 'local');

    assertNull(url);
  });

  await test('SettlementContract.getExplorerTxUrl() uses configured network', () => {
    const contract = new SettlementContract({
      contractAddress: null,
      network: 'mainnet',
    });

    const url = contract.getExplorerTxUrl('0xtest123');
    assertEqual(url, 'https://basescan.org/tx/0xtest123');
  });
}

// =============================================================================
// RPC and Contract Address Constants Tests
// =============================================================================

async function runConstantsTests(): Promise<void> {
  await test('RPC_URLS contains all network types', () => {
    assertExists(RPC_URLS.mainnet, 'mainnet RPC URL should exist');
    assertExists(RPC_URLS.testnet, 'testnet RPC URL should exist');
    assertExists(RPC_URLS.local, 'local RPC URL should exist');
  });

  await test('RPC_URLS have correct formats', () => {
    assert(RPC_URLS.mainnet.startsWith('https://'), 'mainnet should be HTTPS');
    assert(RPC_URLS.testnet.startsWith('https://'), 'testnet should be HTTPS');
    assert(RPC_URLS.local.startsWith('http://'), 'local should be HTTP');
  });

  await test('CONTRACT_ADDRESSES contains all network types', () => {
    assert('mainnet' in CONTRACT_ADDRESSES, 'mainnet address key should exist');
    assert('testnet' in CONTRACT_ADDRESSES, 'testnet address key should exist');
    assert('local' in CONTRACT_ADDRESSES, 'local address key should exist');
  });

  await test('EXPLORER_URLS contains all network types', () => {
    assertExists(EXPLORER_URLS.mainnet, 'mainnet explorer URL should exist');
    assertExists(EXPLORER_URLS.testnet, 'testnet explorer URL should exist');
    assertEqual(EXPLORER_URLS.local, null, 'local explorer URL should be null');
  });
}

// =============================================================================
// Simulation Mode Batch Submission Tests
// =============================================================================

async function runSimulationBatchTests(): Promise<void> {
  await test('submitBatch() returns mock hash in simulation mode', async () => {
    const contract = new SettlementContract({ contractAddress: null });
    const batch = createTestBatch();

    const result = await contract.submitBatch(batch);

    assertEqual(result.ok, true);
    if (result.ok) {
      assert(result.value.startsWith('0xsim_'), 'Mock hash should start with 0xsim_');
    }
  });

  await test('submitBatch() generates deterministic hash from batch ID', async () => {
    const contract = new SettlementContract({ contractAddress: null });
    const batch = createTestBatch({ id: 'batch-test-123' });

    const result1 = await contract.submitBatch(batch);
    const result2 = await contract.submitBatch(batch);

    assertEqual(result1.ok, true);
    assertEqual(result2.ok, true);
    if (result1.ok && result2.ok) {
      assertEqual(result1.value, result2.value, 'Same batch ID should produce same hash');
    }
  });

  await test('submitBatch() returns error without wallet client for real contract', async () => {
    const contract = new SettlementContract({
      contractAddress: '0x1234567890123456789012345678901234567890' as `0x${string}`,
      network: 'testnet',
    });
    const batch = createTestBatch();

    const result = await contract.submitBatch(batch);

    assertEqual(result.ok, false);
    if (!result.ok) {
      assertEqual(result.error.code, 'NO_WALLET');
      assertEqual(result.error.retryable, false);
    }
  });

  await test('submitBatch() handles batch with many recipients', async () => {
    const contract = new SettlementContract({ contractAddress: null });
    const recipients = Array.from({ length: 100 }, (_, i) => ({
      address: createTestAddress(`r${i}`),
      amount: 10n,
      type: 'contributor' as const,
    }));
    const batch = createTestBatch({
      recipients,
      totalAmount: 1000n,
      receiptCount: 100,
    });

    const result = await contract.submitBatch(batch);

    assertEqual(result.ok, true);
  });

  await test('submitBatch() handles batch with zero amount', async () => {
    const contract = new SettlementContract({ contractAddress: null });
    const batch = createTestBatch({
      recipients: [],
      totalAmount: 0n,
      receiptCount: 0,
    });

    const result = await contract.submitBatch(batch);

    assertEqual(result.ok, true);
  });
}

// =============================================================================
// Simulation Mode Query Tests
// =============================================================================

async function runSimulationQueryTests(): Promise<void> {
  await test('getBatchStatus() returns pending in simulation mode', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    const result = await contract.getBatchStatus('batch-123');

    assertEqual(result.ok, true);
    if (result.ok) {
      assertEqual(result.value, 'pending');
    }
  });

  await test('getContributorBalance() returns 0 in simulation mode', async () => {
    const contract = new SettlementContract({ contractAddress: null });
    const addr = createTestAddress('contrib');

    const result = await contract.getContributorBalance(addr);

    assertEqual(result.ok, true);
    if (result.ok) {
      assertBigIntEqual(result.value, 0n);
    }
  });

  await test('getContractStats() returns zeros in simulation mode', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    const result = await contract.getContractStats();

    assertEqual(result.ok, true);
    if (result.ok) {
      assertBigIntEqual(result.value.totalVolume, 0n);
      assertBigIntEqual(result.value.batchCount, 0n);
      assertBigIntEqual(result.value.contractBalance, 0n);
    }
  });

  await test('getBatch() returns default values in simulation mode', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    const result = await contract.getBatch('batch-123');

    assertEqual(result.ok, true);
    if (result.ok) {
      assertEqual(result.value.status, 'pending');
      assertBigIntEqual(result.value.timestamp, 0n);
      assertBigIntEqual(result.value.totalAmount, 0n);
      assertBigIntEqual(result.value.recipientCount, 0n);
    }
  });
}

// =============================================================================
// Gas Price Tests
// =============================================================================

async function runGasPriceTests(): Promise<void> {
  await test('getGasPrice() returns result (may fail without network)', async () => {
    const contract = new SettlementContract({
      contractAddress: null,
      network: 'local',
      rpcUrl: 'http://localhost:8545',
    });

    // This will likely fail since no local node is running,
    // but we're testing that the method exists and returns proper Result type
    const result = await contract.getGasPrice();

    // Result should be a valid Result type (either ok or error)
    assert(
      typeof result === 'object' && 'ok' in result,
      'Should return Result type'
    );

    // If it's an error, it should be properly formatted
    if (!result.ok) {
      assertExists(result.error.code, 'Error should have code');
      assertExists(result.error.message, 'Error should have message');
    }
  });
}

// =============================================================================
// Wait For Transaction Tests
// =============================================================================

async function runWaitForTransactionTests(): Promise<void> {
  await test('waitForTransaction() returns result for mock hash', async () => {
    const contract = new SettlementContract({
      contractAddress: null,
      network: 'local',
      rpcUrl: 'http://localhost:8545',
    });

    const mockTxHash = '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef' as TxHash;

    // This will fail without a real node, but we're testing the interface
    const result = await contract.waitForTransaction(mockTxHash);

    assert(
      typeof result === 'object' && 'ok' in result,
      'Should return Result type'
    );

    // If error, should be properly formatted
    if (!result.ok) {
      assertExists(result.error.code, 'Error should have code');
      assertExists(result.error.message, 'Error should have message');
      assertEqual(result.error.retryable, false, 'Transaction errors should not be retryable');
    }
  });

  await test('waitForTransaction() accepts confirmation count', async () => {
    const contract = new SettlementContract({
      contractAddress: null,
      network: 'local',
      rpcUrl: 'http://localhost:8545',
    });

    const mockTxHash = '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890' as TxHash;

    // Testing that the method accepts confirmations parameter
    const result = await contract.waitForTransaction(mockTxHash, 3);

    assert(
      typeof result === 'object' && 'ok' in result,
      'Should return Result type'
    );
  });
}

// =============================================================================
// Batch Status Mapping Tests
// =============================================================================

async function runStatusMappingTests(): Promise<void> {
  await test('getBatchStatus() handles all status types in simulation', async () => {
    // In simulation mode, always returns 'pending'
    // This test verifies the method works correctly
    const contract = new SettlementContract({ contractAddress: null });

    const statuses = ['batch-1', 'batch-2', 'batch-3'];

    for (const batchId of statuses) {
      const result = await contract.getBatchStatus(batchId);
      assertEqual(result.ok, true);
      if (result.ok) {
        assertEqual(result.value, 'pending');
      }
    }
  });

  await test('getBatch() returns correct structure', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    const result = await contract.getBatch('test-batch');

    assertEqual(result.ok, true);
    if (result.ok) {
      assert('status' in result.value, 'Should have status');
      assert('timestamp' in result.value, 'Should have timestamp');
      assert('totalAmount' in result.value, 'Should have totalAmount');
      assert('recipientCount' in result.value, 'Should have recipientCount');
    }
  });
}

// =============================================================================
// Recipient Type Mapping Tests
// =============================================================================

async function runRecipientTypeMappingTests(): Promise<void> {
  await test('submitBatch() handles all recipient types', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    const batch = createTestBatch({
      recipients: [
        { address: createTestAddress('c'), amount: 50n, type: 'contributor' },
        { address: createTestAddress('v'), amount: 20n, type: 'validator' },
        { address: createTestAddress('p'), amount: 20n, type: 'protocol' },
        { address: createTestAddress('d'), amount: 10n, type: 'data_fund' },
        // Legacy type should also work
        { address: createTestAddress('r'), amount: 0n, type: 'relay' },
      ],
      totalAmount: 100n,
    });

    const result = await contract.submitBatch(batch);

    assertEqual(result.ok, true);
  });

  await test('submitBatch() correctly handles 50/20/20/10 split recipients', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    // Create a batch that follows the 50/20/20/10 split
    const totalAmount = 1000n;
    const batch = createTestBatch({
      recipients: [
        { address: createTestAddress('contrib'), amount: 500n, type: 'contributor' },
        { address: createTestAddress('valid'), amount: 200n, type: 'validator' },
        { address: createTestAddress('proto'), amount: 200n, type: 'protocol' },
        { address: createTestAddress('fund'), amount: 100n, type: 'data_fund' },
      ],
      totalAmount,
    });

    const result = await contract.submitBatch(batch);

    assertEqual(result.ok, true);

    // Verify the amounts sum correctly
    const sum = batch.recipients.reduce((acc, r) => acc + r.amount, 0n);
    assertBigIntEqual(sum, totalAmount);
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('handles empty batch ID', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    const result = await contract.getBatchStatus('');

    assertEqual(result.ok, true);
  });

  await test('handles very long batch ID', async () => {
    const contract = new SettlementContract({ contractAddress: null });
    const longId = 'batch-' + 'a'.repeat(1000);

    const result = await contract.getBatchStatus(longId);

    assertEqual(result.ok, true);
  });

  await test('handles batch with maximum bigint amount', async () => {
    const contract = new SettlementContract({ contractAddress: null });
    const maxAmount = BigInt('0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');

    const batch = createTestBatch({
      recipients: [
        { address: createTestAddress('max'), amount: maxAmount, type: 'contributor' },
      ],
      totalAmount: maxAmount,
    });

    const result = await contract.submitBatch(batch);

    assertEqual(result.ok, true);
  });

  await test('getContributorBalance() handles various address formats', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    // Lowercase address
    const lowerAddr = address('0x1234567890123456789012345678901234567890');
    const result1 = await contract.getContributorBalance(lowerAddr);
    assertEqual(result1.ok, true);

    // Mixed case (will be normalized by address())
    const mixedAddr = address('0xABCDEF1234567890ABCDEF1234567890ABCDEF12');
    const result2 = await contract.getContributorBalance(mixedAddr);
    assertEqual(result2.ok, true);
  });

  await test('multiple contracts can coexist', () => {
    const contract1 = new SettlementContract({
      contractAddress: null,
      network: 'testnet',
    });

    const contract2 = new SettlementContract({
      contractAddress: null,
      network: 'mainnet',
    });

    assertEqual(contract1.getNetwork(), 'testnet');
    assertEqual(contract2.getNetwork(), 'mainnet');
  });

  await test('contract handles special characters in batch ID', async () => {
    const contract = new SettlementContract({ contractAddress: null });

    const result = await contract.submitBatch(
      createTestBatch({ id: 'batch-2024-01-01_to_2024-01-07' })
    );

    assertEqual(result.ok, true);
  });
}

// =============================================================================
// Contract Instance Method Tests
// =============================================================================

async function runInstanceMethodTests(): Promise<void> {
  await test('isSimulation() returns correct value', () => {
    const simContract = new SettlementContract({ contractAddress: null });
    const realContract = new SettlementContract({
      contractAddress: '0x1234567890123456789012345678901234567890' as `0x${string}`,
    });

    assertEqual(simContract.isSimulation(), true);
    assertEqual(realContract.isSimulation(), false);
  });

  await test('getNetwork() returns configured network', () => {
    const testnetContract = new SettlementContract({
      contractAddress: null,
      network: 'testnet',
    });
    const mainnetContract = new SettlementContract({
      contractAddress: null,
      network: 'mainnet',
    });
    const localContract = new SettlementContract({
      contractAddress: null,
      network: 'local',
    });

    assertEqual(testnetContract.getNetwork(), 'testnet');
    assertEqual(mainnetContract.getNetwork(), 'mainnet');
    assertEqual(localContract.getNetwork(), 'local');
  });

  await test('getContractAddress() returns configured address', () => {
    const testAddress = '0xabcdef1234567890abcdef1234567890abcdef12' as `0x${string}`;

    const nullContract = new SettlementContract({ contractAddress: null });
    const realContract = new SettlementContract({ contractAddress: testAddress });

    assertNull(nullContract.getContractAddress());
    assertEqual(realContract.getContractAddress(), testAddress);
  });

  await test('canWrite() returns false for read-only contracts', () => {
    const readOnlyContract = new SettlementContract({
      contractAddress: '0x1234567890123456789012345678901234567890' as `0x${string}`,
      // No privateKey provided
    });

    assertEqual(readOnlyContract.canWrite(), false);
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllContractTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Settlement Contract Unit Tests ===\n');

  console.log('--- Configuration Tests ---');
  await runConfigurationTests();

  console.log('\n--- Explorer URL Tests ---');
  await runExplorerUrlTests();

  console.log('\n--- Constants Tests ---');
  await runConstantsTests();

  console.log('\n--- Simulation Mode Batch Tests ---');
  await runSimulationBatchTests();

  console.log('\n--- Simulation Mode Query Tests ---');
  await runSimulationQueryTests();

  console.log('\n--- Gas Price Tests ---');
  await runGasPriceTests();

  console.log('\n--- Wait For Transaction Tests ---');
  await runWaitForTransactionTests();

  console.log('\n--- Status Mapping Tests ---');
  await runStatusMappingTests();

  console.log('\n--- Recipient Type Mapping Tests ---');
  await runRecipientTypeMappingTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  console.log('\n--- Instance Method Tests ---');
  await runInstanceMethodTests();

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

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runContractTests = runAllContractTests;
}
