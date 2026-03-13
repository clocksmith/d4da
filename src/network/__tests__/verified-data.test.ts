/**
 * VerifiedData Unit Tests
 *
 * Tests for the verified data module which handles:
 * - Content-addressed data storage
 * - Data attestation and signing
 * - Hash computation and verification
 * - P2P data packet serialization
 */

import { describe, it, expect } from 'vitest';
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

describe('VerifiedData Hash Computation', () => {
  it('computeSeriesHash: should compute hash for series data', async () => {
    const hash = await computeSeriesHash('test-series', [1, 2, 3], [10, 20, 30]);

    expect(hash).toBeDefined();
    expect(hash.length > 0).toBe(true);
  });

  it('computeSeriesHash: should produce consistent hash', async () => {
    const hash1 = await computeSeriesHash('test-series', [1, 2, 3], [10, 20, 30]);
    const hash2 = await computeSeriesHash('test-series', [1, 2, 3], [10, 20, 30]);

    expect(hash1).toBe(hash2);
  });

  it('computeSeriesHash: should produce different hash for different data', async () => {
    const hash1 = await computeSeriesHash('series-a', [1, 2, 3], [10, 20, 30]);
    const hash2 = await computeSeriesHash('series-b', [1, 2, 3], [10, 20, 30]);

    expect(hash1 !== hash2).toBe(true);
  });

  it('computeSeriesHash: should handle empty arrays', async () => {
    const hash = await computeSeriesHash('empty-series', [], []);

    expect(hash).toBeDefined();
  });

  it('computeSeriesHash: should handle large arrays', async () => {
    const timestamps = Array.from({ length: 10000 }, (_, i) => i);
    const values = Array.from({ length: 10000 }, () => Math.random());

    const hash = await computeSeriesHash('large-series', timestamps, values);

    expect(hash).toBeDefined();
  });

  it('computeSeriesHash: should normalize floating point values', async () => {
    // Due to floating point precision, 0.1 + 0.2 !== 0.3
    // The hash function should normalize these
    const hash1 = await computeSeriesHash('float-series', [1], [0.30000000001]);
    const hash2 = await computeSeriesHash('float-series', [1], [0.30000000002]);

    // After normalization to fixed precision, these should be equal
    expect(hash1).toBe(hash2);
  });

  it('computePacketHash: should compute hash of packet', async () => {
    const contentHash = 'abc123' as Hash;
    const data = '{"test": true}';

    const hash = await computePacketHash(contentHash, data);

    expect(hash).toBeDefined();
    expect(hash.length > 0).toBe(true);
  });
});

// =============================================================================
// Tests: Data Creation
// =============================================================================

describe('VerifiedData Data Creation', () => {
  it('createVerifiedData: should create verified data', async () => {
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

    expect(data).toBeDefined();
    expect(data.seriesId).toBe('test-series');
    expect(data.timestamps.length).toBe(3);
    expect(data.values.length).toBe(3);
    expect(data.contentHash).toBeDefined();
    expect(data.attestation).toBeDefined();
    expect(data.createdAt).toBeDefined();
  });

  it('createVerifiedData: should include source URL in attestation', async () => {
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

    expect(data.attestation.sourceUrl).toBe(sourceUrl);
    expect(data.attestation.type).toBe('api');
  });

  it('createVerifiedData: should set type to p2p without URL', async () => {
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

    expect(data.attestation.type).toBe('p2p');
  });

  it('createVerifiedData: should include attester address', async () => {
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

    expect(data.attestation.attesterAddress).toBe(address);
  });
});

// =============================================================================
// Tests: Serialization
// =============================================================================

describe('VerifiedData Serialization', () => {
  it('serializeForTransfer: should serialize data packet', async () => {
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

    expect(packet).toBeDefined();
    expect(packet.hash).toBe(data.contentHash);
    expect(packet.senderPeerId).toBe(senderPeerId);
    expect(packet.attestation).toBe(data.attestation);
    expect(packet.data).toBeDefined();
  });

  it('deserializePacket: should deserialize packet data', async () => {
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

    expect(deserialized).toBeDefined();
    expect(deserialized!.seriesId).toBe('deserialize-series');
    expect(deserialized!.timestamps.length).toBe(3);
    expect(deserialized!.values.length).toBe(3);
  });

  it('deserializePacket: should return null for invalid JSON', () => {
    const packet: VerifiedDataPacket = {
      hash: 'test' as Hash,
      data: 'not valid json {{{',
      attestation: {} as DataAttestation,
      senderPeerId: generatePeerId(),
    };

    const deserialized = deserializePacket(packet);

    expect(deserialized).toBeNull();
  });
});

// =============================================================================
// Tests: Verification
// =============================================================================

describe('VerifiedData Verification', () => {
  it('verifyDataPacket: should verify valid packet', async () => {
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

    expect(result.valid).toBe(true);
    expect(result.hashMatches).toBe(true);
    expect(result.attestationValid).toBe(true);
    expect(result.errors.length).toBe(0);
  });

  it('verifyDataPacket: should detect hash mismatch', async () => {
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

    expect(result.valid).toBe(false);
    expect(result.hashMatches).toBe(false);
    expect(result.errors.some(e => e.includes('Hash mismatch'))).toBe(true);
  });

  it('verifyDataPacket: should detect empty data', async () => {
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

    expect(result.attestationValid).toBe(false);
    expect(result.errors.some(e => e.includes('empty'))).toBe(true);
  });

  it('verifyDataPacket: should detect mismatched array lengths', async () => {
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

    expect(result.attestationValid).toBe(false);
    expect(result.errors.some(e => e.includes('different lengths'))).toBe(true);
  });

  it('verifyDataPacket: should detect future timestamp', async () => {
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

    expect(result.attestationValid).toBe(false);
    expect(result.errors.some(e => e.includes('future'))).toBe(true);
  });

  it('verifyDataPacket: should warn about old data', async () => {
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

    expect(result.errors.some(e => e.includes('older than 1 week'))).toBe(true);
  });
});

// =============================================================================
// Tests: Registry
// =============================================================================

describe('VerifiedData Registry', () => {
  it('should store and retrieve by hash', async () => {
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
    expect(retrieved).toBeDefined();
    expect(retrieved!.seriesId).toBe('registry-series');
  });

  it('should store and retrieve by series', async () => {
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
    expect(retrieved).toBeDefined();
    expect(retrieved!.contentHash).toBe(data.contentHash);
  });

  it('should check existence by hash', async () => {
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

    expect(verifiedDataRegistry.hasByHash(data.contentHash)).toBe(false);

    verifiedDataRegistry.store(data);

    expect(verifiedDataRegistry.hasByHash(data.contentHash)).toBe(true);
  });

  it('should check existence by series', async () => {
    resetRegistry();
    const peerId = generatePeerId();

    expect(verifiedDataRegistry.hasBySeries('check-series')).toBe(false);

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

    expect(verifiedDataRegistry.hasBySeries('check-series')).toBe(true);
  });

  it('should list hashes', async () => {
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
    expect(hashes.length).toBe(2);
  });

  it('should list series', async () => {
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
    expect(series.length).toBe(2);
    expect(series.includes('series-a')).toBe(true);
    expect(series.includes('series-b')).toBe(true);
  });

  it('should report size', async () => {
    resetRegistry();
    expect(verifiedDataRegistry.size()).toBe(0);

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
    expect(verifiedDataRegistry.size()).toBe(1);
  });

  it('should clear all data', async () => {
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
    expect(verifiedDataRegistry.size()).toBe(1);

    verifiedDataRegistry.clear();
    expect(verifiedDataRegistry.size()).toBe(0);
  });
});

// =============================================================================
// Tests: Convenience Functions
// =============================================================================

describe('VerifiedData Convenience Functions', () => {
  it('receiveAndVerify: should verify and store valid data', async () => {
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

    expect(result).toBeDefined();
    expect(result!.seriesId).toBe('receive-series');
    expect(verifiedDataRegistry.hasBySeries('receive-series')).toBe(true);
  });

  it('receiveAndVerify: should return null for invalid data', async () => {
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

    expect(result).toBeNull();
  });

  it('prepareForTransfer: should prepare stored data', async () => {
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

    expect(packet).toBeDefined();
    expect(packet!.hash).toBe(data.contentHash);
    expect(packet!.senderPeerId).toBe(senderPeerId);
  });

  it('prepareForTransfer: should return null for unknown series', () => {
    resetRegistry();
    const senderPeerId = generatePeerId();

    const packet = prepareForTransfer('unknown-series', senderPeerId);

    expect(packet).toBeNull();
  });
});
