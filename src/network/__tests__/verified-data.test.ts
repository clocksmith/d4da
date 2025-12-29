/**
 * VerifiedData Unit Tests
 *
 * Tests for the verified data module which handles:
 * - Content-addressed data storage
 * - Data attestation and signing
 * - Hash computation and verification
 * - P2P data packet serialization
 */

import {
  computeSeriesHash,
  computePacketHash,
  createVerifiedData,
  serializeForTransfer,
  deserializePacket,
  verifyDataPacket,
  receiveAndVerify,
  prepareForTransfer,
  verifiedDataRegistry,
  type VerifiedSeriesData,
  type VerifiedDataPacket,
  type DataAttestation,
  type VerificationResult,
} from '../verified-data';
import type { Hash, PeerId, Address, Signature, Timestamp } from '../../catalog/types';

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

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}` as PeerId;
}

function generateAddress(): Address {
  return `0x${Math.random().toString(16).slice(2, 42).padEnd(40, '0')}` as Address;
}

// Reset registry before each test group
function resetRegistry(): void {
  verifiedDataRegistry.clear();
}

// =============================================================================
// Tests: Hash Computation
// =============================================================================

await test('computeSeriesHash: should compute hash for series data', async () => {
  const hash = await computeSeriesHash('test-series', [1, 2, 3], [10, 20, 30]);

  assertExists(hash, 'Should return hash');
  assert(hash.length > 0, 'Hash should not be empty');
});

await test('computeSeriesHash: should produce consistent hash', async () => {
  const hash1 = await computeSeriesHash('test-series', [1, 2, 3], [10, 20, 30]);
  const hash2 = await computeSeriesHash('test-series', [1, 2, 3], [10, 20, 30]);

  assertEqual(hash1, hash2, 'Same data should produce same hash');
});

await test('computeSeriesHash: should produce different hash for different data', async () => {
  const hash1 = await computeSeriesHash('series-a', [1, 2, 3], [10, 20, 30]);
  const hash2 = await computeSeriesHash('series-b', [1, 2, 3], [10, 20, 30]);

  assert(hash1 !== hash2, 'Different series should produce different hash');
});

await test('computeSeriesHash: should handle empty arrays', async () => {
  const hash = await computeSeriesHash('empty-series', [], []);

  assertExists(hash, 'Should return hash for empty data');
});

await test('computeSeriesHash: should handle large arrays', async () => {
  const timestamps = Array.from({ length: 10000 }, (_, i) => i);
  const values = Array.from({ length: 10000 }, () => Math.random());

  const hash = await computeSeriesHash('large-series', timestamps, values);

  assertExists(hash, 'Should handle large arrays');
});

await test('computeSeriesHash: should normalize floating point values', async () => {
  // Due to floating point precision, 0.1 + 0.2 !== 0.3
  // The hash function should normalize these
  const hash1 = await computeSeriesHash('float-series', [1], [0.30000000001]);
  const hash2 = await computeSeriesHash('float-series', [1], [0.30000000002]);

  // After normalization to fixed precision, these should be equal
  assertEqual(hash1, hash2, 'Should normalize floating point precision');
});

await test('computePacketHash: should compute hash of packet', async () => {
  const contentHash = 'abc123' as Hash;
  const data = '{"test": true}';

  const hash = await computePacketHash(contentHash, data);

  assertExists(hash, 'Should return hash');
  assert(hash.length > 0, 'Hash should not be empty');
});

// =============================================================================
// Tests: Data Creation
// =============================================================================

await test('createVerifiedData: should create verified data', async () => {
  const peerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'test-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test-provider',
    license: 'MIT',
    shareable: true,
  });

  assertExists(data, 'Should create verified data');
  assertEqual(data.seriesId, 'test-series', 'Series ID should match');
  assertEqual(data.timestamps.length, 3, 'Timestamps should match');
  assertEqual(data.values.length, 3, 'Values should match');
  assertExists(data.contentHash, 'Should have content hash');
  assertExists(data.attestation, 'Should have attestation');
  assertExists(data.createdAt, 'Should have createdAt');
});

await test('createVerifiedData: should include source URL in attestation', async () => {
  const peerId = generatePeerId();
  const sourceUrl = 'https://api.example.com/data';

  const data = await createVerifiedData({
    seriesId: 'api-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'example',
    license: 'CC-BY',
    shareable: true,
    sourceUrl,
  });

  assertEqual(data.attestation.sourceUrl, sourceUrl, 'Source URL should be included');
  assertEqual(data.attestation.type, 'api', 'Type should be api');
});

await test('createVerifiedData: should set type to p2p without URL', async () => {
  const peerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'p2p-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'peer',
    license: 'public',
    shareable: true,
  });

  assertEqual(data.attestation.type, 'p2p', 'Type should be p2p');
});

await test('createVerifiedData: should include attester address', async () => {
  const peerId = generatePeerId();
  const address = generateAddress();

  const data = await createVerifiedData({
    seriesId: 'signed-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
    attesterAddress: address,
  });

  assertEqual(data.attestation.attesterAddress, address, 'Attester address should be included');
});

// =============================================================================
// Tests: Serialization
// =============================================================================

await test('serializeForTransfer: should serialize data packet', async () => {
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'transfer-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  const packet = serializeForTransfer(data, senderPeerId);

  assertExists(packet, 'Should create packet');
  assertEqual(packet.hash, data.contentHash, 'Hash should match');
  assertEqual(packet.senderPeerId, senderPeerId, 'Sender should match');
  assertEqual(packet.attestation, data.attestation, 'Attestation should match');
  assertExists(packet.data, 'Should have serialized data');
});

await test('deserializePacket: should deserialize packet data', async () => {
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();

  const originalData = await createVerifiedData({
    seriesId: 'deserialize-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  const packet = serializeForTransfer(originalData, senderPeerId);
  const deserialized = deserializePacket(packet);

  assertExists(deserialized, 'Should deserialize data');
  assertEqual(deserialized.seriesId, 'deserialize-series', 'Series ID should match');
  assertEqual(deserialized.timestamps.length, 3, 'Timestamps should match');
  assertEqual(deserialized.values.length, 3, 'Values should match');
});

await test('deserializePacket: should return null for invalid JSON', () => {
  const packet: VerifiedDataPacket = {
    hash: 'test' as Hash,
    data: 'not valid json {{{',
    attestation: {} as DataAttestation,
    senderPeerId: generatePeerId(),
  };

  const deserialized = deserializePacket(packet);

  assertEqual(deserialized, null, 'Should return null for invalid JSON');
});

// =============================================================================
// Tests: Verification
// =============================================================================

await test('verifyDataPacket: should verify valid packet', async () => {
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'verify-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  const packet = serializeForTransfer(data, senderPeerId);
  const result = await verifyDataPacket(packet);

  assertEqual(result.valid, true, 'Should be valid');
  assertEqual(result.hashMatches, true, 'Hash should match');
  assertEqual(result.attestationValid, true, 'Attestation should be valid');
  assertEqual(result.errors.length, 0, 'Should have no errors');
});

await test('verifyDataPacket: should detect hash mismatch', async () => {
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'tamper-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  const packet = serializeForTransfer(data, senderPeerId);

  // Tamper with data
  const parsed = JSON.parse(packet.data);
  parsed.values = [100, 200, 300]; // Changed values
  packet.data = JSON.stringify(parsed);

  const result = await verifyDataPacket(packet);

  assertEqual(result.valid, false, 'Should be invalid');
  assertEqual(result.hashMatches, false, 'Hash should not match');
  assert(result.errors.some(e => e.includes('Hash mismatch')), 'Should report hash mismatch');
});

await test('verifyDataPacket: should detect empty data', async () => {
  const packet: VerifiedDataPacket = {
    hash: 'test' as Hash,
    data: JSON.stringify({ seriesId: 'empty', timestamps: [], values: [] }),
    attestation: {
      type: 'p2p',
      sourcePeerId: generatePeerId(),
      fetchedAt: Date.now() as unknown as Timestamp,
      provider: 'test',
      license: 'MIT',
      shareable: true,
    },
    senderPeerId: generatePeerId(),
  };

  const result = await verifyDataPacket(packet);

  assertEqual(result.attestationValid, false, 'Should detect empty data');
  assert(result.errors.some(e => e.includes('empty')), 'Should report empty data');
});

await test('verifyDataPacket: should detect mismatched array lengths', async () => {
  const packet: VerifiedDataPacket = {
    hash: 'test' as Hash,
    data: JSON.stringify({ seriesId: 'mismatch', timestamps: [1, 2, 3], values: [10, 20] }),
    attestation: {
      type: 'p2p',
      sourcePeerId: generatePeerId(),
      fetchedAt: Date.now() as unknown as Timestamp,
      provider: 'test',
      license: 'MIT',
      shareable: true,
    },
    senderPeerId: generatePeerId(),
  };

  const result = await verifyDataPacket(packet);

  assertEqual(result.attestationValid, false, 'Should detect mismatched lengths');
  assert(result.errors.some(e => e.includes('different lengths')), 'Should report length mismatch');
});

await test('verifyDataPacket: should detect future timestamp', async () => {
  const packet: VerifiedDataPacket = {
    hash: 'test' as Hash,
    data: JSON.stringify({ seriesId: 'future', timestamps: [1], values: [10] }),
    attestation: {
      type: 'p2p',
      sourcePeerId: generatePeerId(),
      fetchedAt: (Date.now() + 3600000) as unknown as Timestamp, // 1 hour in future
      provider: 'test',
      license: 'MIT',
      shareable: true,
    },
    senderPeerId: generatePeerId(),
  };

  const result = await verifyDataPacket(packet);

  assertEqual(result.attestationValid, false, 'Should detect future timestamp');
  assert(result.errors.some(e => e.includes('future')), 'Should report future timestamp');
});

await test('verifyDataPacket: should warn about old data', async () => {
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'old-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  const packet = serializeForTransfer(data, senderPeerId);

  // Make attestation old (more than 1 week)
  packet.attestation.fetchedAt = (Date.now() - 8 * 24 * 60 * 60 * 1000) as unknown as Timestamp;

  // Recompute hash for the modified data
  const hash = await computeSeriesHash('old-series', [1, 2, 3], [10, 20, 30]);
  packet.hash = hash;

  const result = await verifyDataPacket(packet);

  assert(result.errors.some(e => e.includes('older than 1 week')), 'Should warn about old data');
});

// =============================================================================
// Tests: Registry
// =============================================================================

await test('verifiedDataRegistry: should store and retrieve by hash', async () => {
  resetRegistry();
  const peerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'registry-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  verifiedDataRegistry.store(data);

  const retrieved = verifiedDataRegistry.getByHash(data.contentHash);
  assertExists(retrieved, 'Should retrieve by hash');
  assertEqual(retrieved.seriesId, 'registry-series', 'Series ID should match');
});

await test('verifiedDataRegistry: should store and retrieve by series', async () => {
  resetRegistry();
  const peerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'series-lookup',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  verifiedDataRegistry.store(data);

  const retrieved = verifiedDataRegistry.getBySeries('series-lookup');
  assertExists(retrieved, 'Should retrieve by series');
  assertEqual(retrieved.contentHash, data.contentHash, 'Hash should match');
});

await test('verifiedDataRegistry: should check existence by hash', async () => {
  resetRegistry();
  const peerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'exists-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  assertEqual(verifiedDataRegistry.hasByHash(data.contentHash), false, 'Should not exist before store');

  verifiedDataRegistry.store(data);

  assertEqual(verifiedDataRegistry.hasByHash(data.contentHash), true, 'Should exist after store');
});

await test('verifiedDataRegistry: should check existence by series', async () => {
  resetRegistry();
  const peerId = generatePeerId();

  assertEqual(verifiedDataRegistry.hasBySeries('check-series'), false, 'Should not exist');

  const data = await createVerifiedData({
    seriesId: 'check-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  verifiedDataRegistry.store(data);

  assertEqual(verifiedDataRegistry.hasBySeries('check-series'), true, 'Should exist');
});

await test('verifiedDataRegistry: should list hashes', async () => {
  resetRegistry();
  const peerId = generatePeerId();

  const data1 = await createVerifiedData({
    seriesId: 'list-series-1',
    timestamps: [1],
    values: [10],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  const data2 = await createVerifiedData({
    seriesId: 'list-series-2',
    timestamps: [2],
    values: [20],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  verifiedDataRegistry.store(data1);
  verifiedDataRegistry.store(data2);

  const hashes = verifiedDataRegistry.listHashes();
  assertEqual(hashes.length, 2, 'Should list two hashes');
});

await test('verifiedDataRegistry: should list series', async () => {
  resetRegistry();
  const peerId = generatePeerId();

  const data1 = await createVerifiedData({
    seriesId: 'series-a',
    timestamps: [1],
    values: [10],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  const data2 = await createVerifiedData({
    seriesId: 'series-b',
    timestamps: [2],
    values: [20],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  verifiedDataRegistry.store(data1);
  verifiedDataRegistry.store(data2);

  const series = verifiedDataRegistry.listSeries();
  assertEqual(series.length, 2, 'Should list two series');
  assert(series.includes('series-a'), 'Should include series-a');
  assert(series.includes('series-b'), 'Should include series-b');
});

await test('verifiedDataRegistry: should report size', async () => {
  resetRegistry();
  assertEqual(verifiedDataRegistry.size(), 0, 'Should be empty initially');

  const peerId = generatePeerId();
  const data = await createVerifiedData({
    seriesId: 'size-series',
    timestamps: [1],
    values: [10],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  verifiedDataRegistry.store(data);
  assertEqual(verifiedDataRegistry.size(), 1, 'Should have one item');
});

await test('verifiedDataRegistry: should clear all data', async () => {
  resetRegistry();
  const peerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'clear-series',
    timestamps: [1],
    values: [10],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  verifiedDataRegistry.store(data);
  assertEqual(verifiedDataRegistry.size(), 1, 'Should have one item');

  verifiedDataRegistry.clear();
  assertEqual(verifiedDataRegistry.size(), 0, 'Should be empty after clear');
});

// =============================================================================
// Tests: Convenience Functions
// =============================================================================

await test('receiveAndVerify: should verify and store valid data', async () => {
  resetRegistry();
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'receive-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  const packet = serializeForTransfer(data, senderPeerId);
  const result = await receiveAndVerify(packet);

  assertExists(result, 'Should return verified data');
  assertEqual(result.seriesId, 'receive-series', 'Series ID should match');
  assertEqual(verifiedDataRegistry.hasBySeries('receive-series'), true, 'Should be stored');
});

await test('receiveAndVerify: should return null for invalid data', async () => {
  resetRegistry();

  const packet: VerifiedDataPacket = {
    hash: 'wrong-hash' as Hash,
    data: JSON.stringify({ seriesId: 'invalid', timestamps: [1], values: [10] }),
    attestation: {
      type: 'p2p',
      sourcePeerId: generatePeerId(),
      fetchedAt: Date.now() as unknown as Timestamp,
      provider: 'test',
      license: 'MIT',
      shareable: true,
    },
    senderPeerId: generatePeerId(),
  };

  const result = await receiveAndVerify(packet);

  assertEqual(result, null, 'Should return null for invalid data');
});

await test('prepareForTransfer: should prepare stored data', async () => {
  resetRegistry();
  const peerId = generatePeerId();
  const senderPeerId = generatePeerId();

  const data = await createVerifiedData({
    seriesId: 'prepare-series',
    timestamps: [1, 2, 3],
    values: [10, 20, 30],
    sourcePeerId: peerId,
    provider: 'test',
    license: 'MIT',
    shareable: true,
  });

  verifiedDataRegistry.store(data);

  const packet = prepareForTransfer('prepare-series', senderPeerId);

  assertExists(packet, 'Should create packet');
  assertEqual(packet.hash, data.contentHash, 'Hash should match');
  assertEqual(packet.senderPeerId, senderPeerId, 'Sender should match');
});

await test('prepareForTransfer: should return null for unknown series', () => {
  resetRegistry();
  const senderPeerId = generatePeerId();

  const packet = prepareForTransfer('unknown-series', senderPeerId);

  assertEqual(packet, null, 'Should return null for unknown series');
});

// =============================================================================
// Test Summary
// =============================================================================

console.log('\n========================================');
console.log('VerifiedData Test Results');
console.log('========================================');

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const total = results.length;

console.log(`\nTotal: ${total} | Passed: ${passed} | Failed: ${failed}`);

if (failed > 0) {
  console.log('\nFailed tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  - ${result.name}: ${result.error}`);
  }
}

const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);
console.log(`\nTotal duration: ${totalDuration.toFixed(2)}ms`);

export { results };
