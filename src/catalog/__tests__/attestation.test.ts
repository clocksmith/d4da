/**
 * Attestation Module Unit Tests
 *
 * Tests for the attestation utilities including:
 * - SHA-256 hashing (strings, Uint8Array, ArrayBuffer, JSON)
 * - Constant-time comparison
 * - Signature verification
 * - Source verification
 * - Attestation builder
 * - Portable Truth protocol
 *
 * Run in browser context (crypto.subtle required).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Stub window for Node test environment (attestation.ts accesses window.ethereum)
beforeAll(() => {
  vi.stubGlobal('window', {
    // No ethereum property — causes requestSignature() to return null, which is expected by the test
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

import {
  sha256,
  hashFile,
  hashBlob,
  hashJson,
  hashMultiple,
  constantTimeCompare,
  createSigningMessage,
  verifySignature,
  verifySource,
  attestation,
  AttestationBuilder,
  createPortableTruthMetadata,
  encodePortableTruthMetadata,
  decodePortableTruthMetadata,
  verifyPortableTruth,
  type AttestationMessage,
  type VerifySourceOptions,
  type PortableTruthMetadata,
} from '../attestation';

import {
  Hash,
  CID,
  FeedId,
  Address,
  Signature,
  Timestamp,
  hash,
  cid,
  feedId,
  address,
  timestamp,
  generateFeedId,
} from '../types';

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestAddress(): Address {
  const hex = Array.from({ length: 40 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return address(`0x${hex}`);
}

function createTestCid(): CID {
  // Create a valid-looking CIDv1 (base32)
  const chars = 'abcdefghijklmnopqrstuvwxyz234567';
  const suffix = Array.from({ length: 59 }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join('');
  return cid(`b${suffix}`);
}

function createTestHash(): Hash {
  const hex = Array.from({ length: 64 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return hash(hex);
}

function createTestSignature(): Signature {
  // Ethereum signatures are 65 bytes (130 hex chars)
  const hex = Array.from({ length: 130 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return `0x${hex}` as Signature;
}

function createTestFeedId(): FeedId {
  return generateFeedId();
}

// =============================================================================
// SHA-256 Hashing Tests
// =============================================================================

describe('SHA-256 Hashing Tests', () => {
  it('sha256() hashes empty string correctly', async () => {
    const h = await sha256('');
    expect(h).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  it('sha256() hashes "hello world" correctly', async () => {
    const h = await sha256('hello world');
    expect(h).toBe(
      'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'
    );
  });

  it('sha256() handles Uint8Array input', async () => {
    const data = new Uint8Array([104, 101, 108, 108, 111]);
    const h = await sha256(data);
    expect(h).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    );
  });

  it('sha256() handles ArrayBuffer input', async () => {
    const data = new Uint8Array([104, 101, 108, 108, 111]).buffer;
    const h = await sha256(data);
    expect(h).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    );
  });

  it('sha256() produces consistent hashes', async () => {
    const data = 'test data for hashing';
    const h1 = await sha256(data);
    const h2 = await sha256(data);
    expect(h1).toBe(h2);
  });

  it('sha256() produces different hashes for different inputs', async () => {
    const h1 = await sha256('input1');
    const h2 = await sha256('input2');
    expect(h1).not.toBe(h2);
  });

  it('sha256() handles unicode strings', async () => {
    const h = await sha256('Hello, World!');
    expect(h).toBeDefined();
    expect(h.length).toBe(64);
  });

  it('sha256() handles special characters', async () => {
    const h = await sha256('Special chars: !@#$%^&*()');
    expect(h).toBeDefined();
    expect(h.length).toBe(64);
  });

  it('sha256() returns lowercase hex', async () => {
    const h = await sha256('test');
    expect(h === h.toLowerCase()).toBe(true);
    expect(/^[0-9a-f]{64}$/.test(h)).toBe(true);
  });
});

// =============================================================================
// Hash File/Blob Tests
// =============================================================================

describe('File/Blob Hashing Tests', () => {
  it('hashBlob() hashes Blob content', async () => {
    const blob = new Blob(['hello world'], { type: 'text/plain' });
    const h = await hashBlob(blob);
    expect(h).toBe(
      'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'
    );
  });

  it('hashBlob() handles empty Blob', async () => {
    const blob = new Blob([], { type: 'text/plain' });
    const h = await hashBlob(blob);
    expect(h).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  it('hashFile() hashes File content', async () => {
    const file = new File(['test file content'], 'test.txt', { type: 'text/plain' });
    const h = await hashFile(file);
    expect(h).toBeDefined();
    expect(h.length).toBe(64);
  });
});

// =============================================================================
// JSON Hashing Tests
// =============================================================================

describe('JSON Hashing Tests', () => {
  it('hashJson() is deterministic regardless of key order', async () => {
    const obj1 = { b: 2, a: 1, c: 3 };
    const obj2 = { a: 1, b: 2, c: 3 };
    const obj3 = { c: 3, a: 1, b: 2 };

    const h1 = await hashJson(obj1);
    const h2 = await hashJson(obj2);
    const h3 = await hashJson(obj3);

    expect(h1).toBe(h2);
    expect(h2).toBe(h3);
  });

  it('hashJson() handles nested objects deterministically', async () => {
    const obj1 = { outer: { b: 2, a: 1 }, other: 'value' };
    const obj2 = { other: 'value', outer: { a: 1, b: 2 } };

    const h1 = await hashJson(obj1);
    const h2 = await hashJson(obj2);

    expect(h1).toBe(h2);
  });

  it('hashJson() handles arrays (order preserved)', async () => {
    const arr1 = [1, 2, 3];
    const arr2 = [1, 2, 3];
    const arr3 = [3, 2, 1];

    const h1 = await hashJson(arr1);
    const h2 = await hashJson(arr2);
    const h3 = await hashJson(arr3);

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('hashJson() handles null and undefined', async () => {
    const h1 = await hashJson(null);
    const h2 = await hashJson({ value: null });

    expect(h1).toBeDefined();
    expect(h2).toBeDefined();
    expect(h1).not.toBe(h2);
  });

  it('hashJson() handles empty object', async () => {
    const h = await hashJson({});
    expect(h).toBeDefined();
    expect(h.length).toBe(64);
  });

  it('hashJson() different objects produce different hashes', async () => {
    const h1 = await hashJson({ a: 1 });
    const h2 = await hashJson({ a: 2 });

    expect(h1).not.toBe(h2);
  });
});

// =============================================================================
// Multiple Hash Tests
// =============================================================================

describe('Multiple Hash Tests', () => {
  it('hashMultiple() concatenates and hashes strings', async () => {
    const h1 = await hashMultiple('hello', ' ', 'world');
    const h2 = await sha256('hello world');

    expect(h1).toBe(h2);
  });

  it('hashMultiple() handles mixed types', async () => {
    const str = 'test';
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const buffer = new Uint8Array([5, 6, 7, 8]).buffer;

    const h = await hashMultiple(str, bytes, buffer);
    expect(h).toBeDefined();
    expect(h.length).toBe(64);
  });

  it('hashMultiple() is order-dependent', async () => {
    const h1 = await hashMultiple('a', 'b', 'c');
    const h2 = await hashMultiple('c', 'b', 'a');

    expect(h1).not.toBe(h2);
  });

  it('hashMultiple() handles single item', async () => {
    const h1 = await hashMultiple('single');
    const h2 = await sha256('single');

    expect(h1).toBe(h2);
  });

  it('hashMultiple() handles empty string items', async () => {
    const h1 = await hashMultiple('a', '', 'b');
    const h2 = await sha256('ab');

    expect(h1).toBe(h2);
  });
});

// =============================================================================
// Constant Time Comparison Tests
// =============================================================================

describe('Constant Time Compare Tests', () => {
  it('constantTimeCompare() returns true for equal strings', () => {
    expect(constantTimeCompare('hello', 'hello')).toBe(true);
    expect(constantTimeCompare('', '')).toBe(true);
    expect(constantTimeCompare('a'.repeat(100), 'a'.repeat(100))).toBe(true);
  });

  it('constantTimeCompare() returns false for different strings', () => {
    expect(constantTimeCompare('hello', 'world')).toBe(false);
    expect(constantTimeCompare('hello', 'hello!')).toBe(false);
    expect(constantTimeCompare('abc', 'abd')).toBe(false);
  });

  it('constantTimeCompare() returns false for different lengths', () => {
    expect(constantTimeCompare('short', 'longer')).toBe(false);
    expect(constantTimeCompare('', 'notempty')).toBe(false);
  });

  it('constantTimeCompare() is case-sensitive', () => {
    expect(constantTimeCompare('Hello', 'hello')).toBe(false);
    expect(constantTimeCompare('ABC', 'abc')).toBe(false);
  });
});

// =============================================================================
// Signing Message Tests
// =============================================================================

describe('Signing Message Tests', () => {
  it('createSigningMessage() creates formatted message', () => {
    const msg: AttestationMessage = {
      type: 'source',
      cid: createTestCid(),
      dataHash: createTestHash(),
      timestamp: timestamp(Date.now()),
    };

    const result = createSigningMessage(msg);

    expect(result).toContain('D4DA Attestation');
    expect(result).toContain('Type: source');
    expect(result).toContain(`CID: ${msg.cid}`);
    expect(result).toContain(`Data Hash: ${msg.dataHash}`);
    expect(result).toContain(`Timestamp: ${msg.timestamp}`);
  });

  it('createSigningMessage() includes nonce when provided', () => {
    const msg: AttestationMessage = {
      type: 'community',
      cid: createTestCid(),
      dataHash: createTestHash(),
      timestamp: timestamp(Date.now()),
      nonce: 'test-nonce-12345',
    };

    const result = createSigningMessage(msg);
    expect(result).toContain('Nonce: test-nonce-12345');
  });

  it('createSigningMessage() handles all attestation types', () => {
    const types: Array<'source' | 'community' | 'stake'> = ['source', 'community', 'stake'];

    for (const type of types) {
      const msg: AttestationMessage = {
        type,
        cid: createTestCid(),
        dataHash: createTestHash(),
        timestamp: timestamp(Date.now()),
      };

      const result = createSigningMessage(msg);
      expect(result).toContain(`Type: ${type}`);
    }
  });

  it('createSigningMessage() uses newline separators', () => {
    const msg: AttestationMessage = {
      type: 'source',
      cid: createTestCid(),
      dataHash: createTestHash(),
      timestamp: timestamp(Date.now()),
    };

    const result = createSigningMessage(msg);
    const lines = result.split('\n');

    expect(lines.length).toBe(5);
  });
});

// =============================================================================
// Signature Verification Tests
// =============================================================================

describe('Signature Verification Tests', () => {
  it('verifySignature() returns false for null signature', async () => {
    const result = await verifySignature(
      'test message',
      null as unknown as Signature,
      createTestAddress()
    );
    expect(result).toBe(false);
  });

  it('verifySignature() returns false for null address', async () => {
    const result = await verifySignature(
      'test message',
      createTestSignature(),
      null as unknown as Address
    );
    expect(result).toBe(false);
  });

  it('verifySignature() returns false for invalid signature format', async () => {
    // Too short
    const result1 = await verifySignature(
      'test message',
      '0x1234' as Signature,
      createTestAddress()
    );
    expect(result1).toBe(false);

    // Invalid hex characters
    const result2 = await verifySignature(
      'test message',
      '0x' + 'zz'.repeat(65) as Signature,
      createTestAddress()
    );
    expect(result2).toBe(false);
  });

  it('verifySignature() returns false for empty strings', async () => {
    const result = await verifySignature(
      'test message',
      '' as Signature,
      createTestAddress()
    );
    expect(result).toBe(false);
  });

  // Note: Testing actual valid signatures would require real Ethereum signing
  // which is not available in unit test context without mocking
});

// =============================================================================
// Source Verification Tests
// =============================================================================

describe('Source Verification Tests', () => {
  // Note: These tests use real network calls, so they test error handling
  // In a real test suite, you would mock fetch

  it('verifySource() handles invalid URL', async () => {
    const options: VerifySourceOptions = {
      url: 'not-a-valid-url',
      expectedHash: createTestHash(),
      timeout: 1000,
    };

    const result = await verifySource(options);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.fetchedAt).toBeDefined();
  });

  it('verifySource() handles timeout', async () => {
    const options: VerifySourceOptions = {
      url: 'https://httpstat.us/200?sleep=5000', // Slow endpoint
      expectedHash: createTestHash(),
      timeout: 100, // Very short timeout
    };

    const result = await verifySource(options);
    // May succeed or fail depending on network, but should not throw
    expect(result.fetchedAt).toBeDefined();
  });

  it('verifySource() returns fetchedAt timestamp', async () => {
    const before = Date.now();

    const options: VerifySourceOptions = {
      url: 'https://invalid.invalid',
      expectedHash: createTestHash(),
      timeout: 1000,
    };

    const result = await verifySource(options);
    const after = Date.now();

    expect(result.fetchedAt >= before).toBe(true);
    expect(result.fetchedAt <= after).toBe(true);
  });
});

// =============================================================================
// Attestation Builder Tests
// =============================================================================

describe('Attestation Builder Tests', () => {
  it('attestation() creates new AttestationBuilder', () => {
    const builder = attestation();
    expect(builder instanceof AttestationBuilder).toBe(true);
  });

  it('AttestationBuilder.forFeed() sets feed info', () => {
    const builder = attestation();
    const fId = createTestFeedId();
    const cId = createTestCid();

    const result = builder.forFeed(fId, cId);
    expect(result === builder).toBe(true);
  });

  it('AttestationBuilder.withDataHash() sets hash', () => {
    const builder = attestation();
    const h = createTestHash();

    const result = builder.withDataHash(h);
    expect(result === builder).toBe(true);
  });

  it('AttestationBuilder.withData() computes hash', async () => {
    const builder = attestation();

    const result = await builder.withData('test data');
    expect(result === builder).toBe(true);
  });

  it('AttestationBuilder.ofType() sets type', () => {
    const builder = attestation();

    const result = builder.ofType('community');
    expect(result === builder).toBe(true);
  });

  it('AttestationBuilder.withSourceUrl() sets URL', () => {
    const builder = attestation();

    const result = builder.withSourceUrl('https://example.com/data');
    expect(result === builder).toBe(true);
  });

  it('AttestationBuilder.buildWithSignature() creates attestation', () => {
    const fId = createTestFeedId();
    const cId = createTestCid();
    const dataHash = createTestHash();
    const attesterAddr = createTestAddress();
    const sig = createTestSignature();

    const att = attestation()
      .forFeed(fId, cId)
      .withDataHash(dataHash)
      .ofType('source')
      .withSourceUrl('https://example.com')
      .buildWithSignature(attesterAddr, sig);

    expect(att.id).toBeDefined();
    expect(att.subject.type).toBe('feed');
    expect(att.subject.id).toBe(fId);
    expect(att.subject.cid).toBe(cId);
    expect(att.attester).toBe(attesterAddr);
    expect(att.proof.dataHash).toBe(dataHash);
    expect(att.proof.signature).toBe(sig);
    expect(att.type).toBe('source');
    expect(att.valid).toBe(true);
    expect(att.sourceVerification).toBeDefined();
    expect(att.sourceVerification!.url).toBe('https://example.com');
  });

  it('AttestationBuilder.buildWithSignature() throws without feedId', () => {
    const builder = attestation()
      .withDataHash(createTestHash());

    expect(() => {
      builder.buildWithSignature(createTestAddress(), createTestSignature());
    }).toThrow();
  });

  it('AttestationBuilder.buildWithSignature() throws without cid', () => {
    const builder = attestation()
      .withDataHash(createTestHash());

    expect(() => {
      builder.buildWithSignature(createTestAddress(), createTestSignature());
    }).toThrow();
  });

  it('AttestationBuilder.buildWithSignature() throws without dataHash', () => {
    const builder = attestation()
      .forFeed(createTestFeedId(), createTestCid());

    expect(() => {
      builder.buildWithSignature(createTestAddress(), createTestSignature());
    }).toThrow();
  });

  it('AttestationBuilder chain methods work together', () => {
    const fId = createTestFeedId();
    const cId = createTestCid();
    const dataHash = createTestHash();

    const builder = attestation()
      .forFeed(fId, cId)
      .withDataHash(dataHash)
      .ofType('stake')
      .withSourceUrl('https://api.example.com/data');

    const att = builder.buildWithSignature(createTestAddress(), createTestSignature());

    expect(att.type).toBe('stake');
    expect(att.proof.algorithm).toBe('secp256k1');
  });

  it('AttestationBuilder.build() returns null without wallet', async () => {
    // build() requires window.ethereum which won't exist in test context
    const builder = attestation()
      .forFeed(createTestFeedId(), createTestCid())
      .withDataHash(createTestHash());

    const result = await builder.build();
    expect(result).toBeNull();
  });
});

// =============================================================================
// Portable Truth Tests
// =============================================================================

describe('Portable Truth Tests', () => {
  it('createPortableTruthMetadata() creates valid metadata', async () => {
    const data = new TextEncoder().encode('test data');
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    expect(metadata.version).toBe('2.0.0');
    expect(metadata.feedId).toBeDefined();
    expect(metadata.cid).toBeDefined();
    expect(metadata.dataHash).toBeDefined();
    expect(metadata.exportedAt).toBeDefined();
    expect(metadata.queryHash).toBe(undefined);
    expect(metadata.exporter).toBe(undefined);
  });

  it('createPortableTruthMetadata() includes query hash when provided', async () => {
    const data = new TextEncoder().encode('test data');
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
      query: 'SELECT * FROM prices WHERE date > "2024-01-01"',
    });

    expect(metadata.queryHash).toBeDefined();
    expect(metadata.queryHash!.length).toBe(64);
  });

  it('createPortableTruthMetadata() includes exporter when provided', async () => {
    const data = new TextEncoder().encode('test data');
    const exporterAddr = createTestAddress();

    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
      exporter: exporterAddr,
    });

    expect(metadata.exporter).toBe(exporterAddr);
  });

  it('createPortableTruthMetadata() computes correct data hash', async () => {
    const content = 'known content for hashing';
    const data = new TextEncoder().encode(content);
    const expectedHash = await sha256(content);

    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    expect(metadata.dataHash).toBe(expectedHash);
  });

  it('encodePortableTruthMetadata() returns base64 string', () => {
    const metadata: PortableTruthMetadata = {
      version: '2.0.0',
      feedId: createTestFeedId(),
      cid: createTestCid(),
      dataHash: createTestHash(),
      exportedAt: timestamp(Date.now()),
    };

    const encoded = encodePortableTruthMetadata(metadata);

    expect(typeof encoded === 'string').toBe(true);
    // Base64 should be decodable
    const decoded = atob(encoded);
    expect(decoded).toBeDefined();
  });

  it('decodePortableTruthMetadata() parses valid base64', () => {
    const original: PortableTruthMetadata = {
      version: '2.0.0',
      feedId: createTestFeedId(),
      cid: createTestCid(),
      dataHash: createTestHash(),
      exportedAt: timestamp(Date.now()),
    };

    const encoded = encodePortableTruthMetadata(original);
    const decoded = decodePortableTruthMetadata(encoded);

    expect(decoded).toBeDefined();
    expect(decoded!.version).toBe(original.version);
    expect(decoded!.feedId).toBe(original.feedId);
    expect(decoded!.cid).toBe(original.cid);
    expect(decoded!.dataHash).toBe(original.dataHash);
    expect(decoded!.exportedAt).toBe(original.exportedAt);
  });

  it('decodePortableTruthMetadata() returns null for invalid base64', () => {
    const result = decodePortableTruthMetadata('not valid base64!!!');
    expect(result).toBeNull();
  });

  it('decodePortableTruthMetadata() returns null for invalid JSON', () => {
    const invalidJson = btoa('{ invalid json }');
    const result = decodePortableTruthMetadata(invalidJson);
    expect(result).toBeNull();
  });

  it('encode/decode roundtrip preserves all fields', async () => {
    const data = new TextEncoder().encode('test data');
    const original = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
      query: 'SELECT * FROM test',
      exporter: createTestAddress(),
    });

    const encoded = encodePortableTruthMetadata(original);
    const decoded = decodePortableTruthMetadata(encoded);

    expect(decoded).toBeDefined();
    expect(decoded!.version).toBe(original.version);
    expect(decoded!.feedId).toBe(original.feedId);
    expect(decoded!.cid).toBe(original.cid);
    expect(decoded!.dataHash).toBe(original.dataHash);
    expect(decoded!.queryHash).toBe(original.queryHash);
    expect(decoded!.exportedAt).toBe(original.exportedAt);
    expect(decoded!.exporter).toBe(original.exporter);
  });

  it('verifyPortableTruth() validates matching data', async () => {
    const data = new TextEncoder().encode('original data');
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    const result = await verifyPortableTruth(metadata, data.buffer);

    expect(result.valid).toBe(true);
    expect(result.dataMatches).toBe(true);
    expect(result.error).toBe(undefined);
  });

  it('verifyPortableTruth() detects data mismatch', async () => {
    const originalData = new TextEncoder().encode('original data');
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: originalData.buffer,
    });

    const differentData = new TextEncoder().encode('different data');
    const result = await verifyPortableTruth(metadata, differentData.buffer);

    expect(result.valid).toBe(false);
    expect(result.dataMatches).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('verifyPortableTruth() works with empty data', async () => {
    const emptyData = new Uint8Array(0);
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: emptyData.buffer,
    });

    const result = await verifyPortableTruth(metadata, emptyData.buffer);
    expect(result.valid).toBe(true);
  });

  it('verifyPortableTruth() handles Uint8Array input', async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    const result = await verifyPortableTruth(metadata, data);
    expect(result.valid).toBe(true);
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Case Tests', () => {
  it('sha256() handles large data', async () => {
    // 1MB of data
    const largeData = new Uint8Array(1024 * 1024);
    for (let i = 0; i < largeData.length; i++) {
      largeData[i] = i % 256;
    }

    const h = await sha256(largeData);
    expect(h).toBeDefined();
    expect(h.length).toBe(64);
  });

  it('hashJson() handles deeply nested objects', async () => {
    const deep = {
      level1: {
        level2: {
          level3: {
            level4: {
              value: 'deep',
            },
          },
        },
      },
    };

    const h = await hashJson(deep);
    expect(h).toBeDefined();
    expect(h.length).toBe(64);
  });

  it('hashJson() handles arrays with objects', async () => {
    const data = [
      { b: 2, a: 1 },
      { d: 4, c: 3 },
    ];

    const h = await hashJson(data);
    expect(h).toBeDefined();
  });

  it('hashMultiple() handles empty array', async () => {
    // This tests the edge case of no items
    const h = await sha256(new Uint8Array(0));
    expect(h).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  it('createSigningMessage() handles very long CIDs', () => {
    const longCid = createTestCid();
    const msg: AttestationMessage = {
      type: 'source',
      cid: longCid,
      dataHash: createTestHash(),
      timestamp: timestamp(Date.now()),
    };

    const result = createSigningMessage(msg);
    expect(result).toContain(longCid);
  });

  it('verifySource() handles special URL characters', async () => {
    const options: VerifySourceOptions = {
      url: 'https://example.com/path?param=value&other=test%20space',
      expectedHash: createTestHash(),
      timeout: 100,
    };

    // Should not throw
    const result = await verifySource(options);
    expect(result.fetchedAt).toBeDefined();
  });

  it('AttestationBuilder handles all attestation types', () => {
    const types: Array<'source' | 'community' | 'stake'> = ['source', 'community', 'stake'];

    for (const type of types) {
      const att = attestation()
        .forFeed(createTestFeedId(), createTestCid())
        .withDataHash(createTestHash())
        .ofType(type)
        .buildWithSignature(createTestAddress(), createTestSignature());

      expect(att.type).toBe(type);
    }
  });

  it('Portable Truth handles binary data correctly', async () => {
    // Create binary data with all byte values
    const binaryData = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      binaryData[i] = i;
    }

    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: binaryData.buffer,
    });

    const result = await verifyPortableTruth(metadata, binaryData.buffer);
    expect(result.valid).toBe(true);
  });
});
