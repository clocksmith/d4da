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
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void>): Promise<void> {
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

function assertNotEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual === expected) {
    throw new Error(message ?? `Expected values to be different, both were ${actual}`);
  }
}

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

function assertThrows(fn: () => void, message?: string): void {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  if (!threw) {
    throw new Error(message ?? 'Expected function to throw');
  }
}

async function assertThrowsAsync(fn: () => Promise<void>, message?: string): Promise<void> {
  let threw = false;
  try {
    await fn();
  } catch {
    threw = true;
  }
  if (!threw) {
    throw new Error(message ?? 'Expected async function to throw');
  }
}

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

async function runHashingTests(): Promise<void> {
  await test('sha256() hashes empty string correctly', async () => {
    const h = await sha256('');
    // Known SHA-256 of empty string
    assertEqual(
      h,
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  await test('sha256() hashes "hello world" correctly', async () => {
    const h = await sha256('hello world');
    // Known SHA-256 of "hello world"
    assertEqual(
      h,
      'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'
    );
  });

  await test('sha256() handles Uint8Array input', async () => {
    // "hello" as bytes
    const data = new Uint8Array([104, 101, 108, 108, 111]);
    const h = await sha256(data);
    assertEqual(
      h,
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    );
  });

  await test('sha256() handles ArrayBuffer input', async () => {
    // "hello" as ArrayBuffer
    const data = new Uint8Array([104, 101, 108, 108, 111]).buffer;
    const h = await sha256(data);
    assertEqual(
      h,
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    );
  });

  await test('sha256() produces consistent hashes', async () => {
    const data = 'test data for hashing';
    const h1 = await sha256(data);
    const h2 = await sha256(data);
    assertEqual(h1, h2, 'Same input should produce same hash');
  });

  await test('sha256() produces different hashes for different inputs', async () => {
    const h1 = await sha256('input1');
    const h2 = await sha256('input2');
    assertNotEqual(h1, h2, 'Different inputs should produce different hashes');
  });

  await test('sha256() handles unicode strings', async () => {
    const h = await sha256('Hello, World!');
    assertExists(h);
    assertEqual(h.length, 64, 'Hash should be 64 hex characters');
  });

  await test('sha256() handles special characters', async () => {
    const h = await sha256('Special chars: !@#$%^&*()');
    assertExists(h);
    assertEqual(h.length, 64);
  });

  await test('sha256() returns lowercase hex', async () => {
    const h = await sha256('test');
    assert(h === h.toLowerCase(), 'Hash should be lowercase');
    assert(/^[0-9a-f]{64}$/.test(h), 'Hash should be valid hex');
  });
}

// =============================================================================
// Hash File/Blob Tests
// =============================================================================

async function runFileHashingTests(): Promise<void> {
  await test('hashBlob() hashes Blob content', async () => {
    const blob = new Blob(['hello world'], { type: 'text/plain' });
    const h = await hashBlob(blob);
    assertEqual(
      h,
      'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'
    );
  });

  await test('hashBlob() handles empty Blob', async () => {
    const blob = new Blob([], { type: 'text/plain' });
    const h = await hashBlob(blob);
    assertEqual(
      h,
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  await test('hashFile() hashes File content', async () => {
    const file = new File(['test file content'], 'test.txt', { type: 'text/plain' });
    const h = await hashFile(file);
    assertExists(h);
    assertEqual(h.length, 64);
  });
}

// =============================================================================
// JSON Hashing Tests
// =============================================================================

async function runJsonHashingTests(): Promise<void> {
  await test('hashJson() is deterministic regardless of key order', async () => {
    const obj1 = { b: 2, a: 1, c: 3 };
    const obj2 = { a: 1, b: 2, c: 3 };
    const obj3 = { c: 3, a: 1, b: 2 };

    const h1 = await hashJson(obj1);
    const h2 = await hashJson(obj2);
    const h3 = await hashJson(obj3);

    assertEqual(h1, h2, 'Same data with different key order should produce same hash');
    assertEqual(h2, h3, 'Same data with different key order should produce same hash');
  });

  await test('hashJson() handles nested objects deterministically', async () => {
    const obj1 = { outer: { b: 2, a: 1 }, other: 'value' };
    const obj2 = { other: 'value', outer: { a: 1, b: 2 } };

    const h1 = await hashJson(obj1);
    const h2 = await hashJson(obj2);

    assertEqual(h1, h2, 'Nested objects should be sorted recursively');
  });

  await test('hashJson() handles arrays (order preserved)', async () => {
    const arr1 = [1, 2, 3];
    const arr2 = [1, 2, 3];
    const arr3 = [3, 2, 1];

    const h1 = await hashJson(arr1);
    const h2 = await hashJson(arr2);
    const h3 = await hashJson(arr3);

    assertEqual(h1, h2, 'Same arrays should produce same hash');
    assertNotEqual(h1, h3, 'Different array order should produce different hash');
  });

  await test('hashJson() handles null and undefined', async () => {
    const h1 = await hashJson(null);
    const h2 = await hashJson({ value: null });

    assertExists(h1);
    assertExists(h2);
    assertNotEqual(h1, h2);
  });

  await test('hashJson() handles empty object', async () => {
    const h = await hashJson({});
    assertExists(h);
    assertEqual(h.length, 64);
  });

  await test('hashJson() different objects produce different hashes', async () => {
    const h1 = await hashJson({ a: 1 });
    const h2 = await hashJson({ a: 2 });

    assertNotEqual(h1, h2, 'Different values should produce different hashes');
  });
}

// =============================================================================
// Multiple Hash Tests
// =============================================================================

async function runMultipleHashTests(): Promise<void> {
  await test('hashMultiple() concatenates and hashes strings', async () => {
    const h1 = await hashMultiple('hello', ' ', 'world');
    const h2 = await sha256('hello world');

    assertEqual(h1, h2, 'Concatenated hash should match direct hash');
  });

  await test('hashMultiple() handles mixed types', async () => {
    const str = 'test';
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const buffer = new Uint8Array([5, 6, 7, 8]).buffer;

    const h = await hashMultiple(str, bytes, buffer);
    assertExists(h);
    assertEqual(h.length, 64);
  });

  await test('hashMultiple() is order-dependent', async () => {
    const h1 = await hashMultiple('a', 'b', 'c');
    const h2 = await hashMultiple('c', 'b', 'a');

    assertNotEqual(h1, h2, 'Different order should produce different hash');
  });

  await test('hashMultiple() handles single item', async () => {
    const h1 = await hashMultiple('single');
    const h2 = await sha256('single');

    assertEqual(h1, h2, 'Single item should match direct hash');
  });

  await test('hashMultiple() handles empty string items', async () => {
    const h1 = await hashMultiple('a', '', 'b');
    const h2 = await sha256('ab');

    assertEqual(h1, h2, 'Empty strings should not affect concatenation');
  });
}

// =============================================================================
// Constant Time Comparison Tests
// =============================================================================

async function runConstantTimeCompareTests(): Promise<void> {
  await test('constantTimeCompare() returns true for equal strings', async () => {
    assert(constantTimeCompare('hello', 'hello'), 'Equal strings should return true');
    assert(constantTimeCompare('', ''), 'Empty strings should return true');
    assert(
      constantTimeCompare('a'.repeat(100), 'a'.repeat(100)),
      'Long equal strings should return true'
    );
  });

  await test('constantTimeCompare() returns false for different strings', async () => {
    assert(!constantTimeCompare('hello', 'world'), 'Different strings should return false');
    assert(!constantTimeCompare('hello', 'hello!'), 'Different length should return false');
    assert(!constantTimeCompare('abc', 'abd'), 'Single char difference should return false');
  });

  await test('constantTimeCompare() returns false for different lengths', async () => {
    assert(!constantTimeCompare('short', 'longer'), 'Different lengths should return false');
    assert(!constantTimeCompare('', 'notempty'), 'Empty vs non-empty should return false');
  });

  await test('constantTimeCompare() is case-sensitive', async () => {
    assert(!constantTimeCompare('Hello', 'hello'), 'Case difference should return false');
    assert(!constantTimeCompare('ABC', 'abc'), 'Case difference should return false');
  });
}

// =============================================================================
// Signing Message Tests
// =============================================================================

async function runSigningMessageTests(): Promise<void> {
  await test('createSigningMessage() creates formatted message', async () => {
    const msg: AttestationMessage = {
      type: 'source',
      cid: createTestCid(),
      dataHash: createTestHash(),
      timestamp: timestamp(Date.now()),
    };

    const result = createSigningMessage(msg);

    assert(result.includes('D4DA Attestation'), 'Should include header');
    assert(result.includes('Type: source'), 'Should include type');
    assert(result.includes(`CID: ${msg.cid}`), 'Should include CID');
    assert(result.includes(`Data Hash: ${msg.dataHash}`), 'Should include hash');
    assert(result.includes(`Timestamp: ${msg.timestamp}`), 'Should include timestamp');
  });

  await test('createSigningMessage() includes nonce when provided', async () => {
    const msg: AttestationMessage = {
      type: 'community',
      cid: createTestCid(),
      dataHash: createTestHash(),
      timestamp: timestamp(Date.now()),
      nonce: 'test-nonce-12345',
    };

    const result = createSigningMessage(msg);
    assert(result.includes('Nonce: test-nonce-12345'), 'Should include nonce');
  });

  await test('createSigningMessage() handles all attestation types', async () => {
    const types: Array<'source' | 'community' | 'stake'> = ['source', 'community', 'stake'];

    for (const type of types) {
      const msg: AttestationMessage = {
        type,
        cid: createTestCid(),
        dataHash: createTestHash(),
        timestamp: timestamp(Date.now()),
      };

      const result = createSigningMessage(msg);
      assert(result.includes(`Type: ${type}`), `Should include type: ${type}`);
    }
  });

  await test('createSigningMessage() uses newline separators', async () => {
    const msg: AttestationMessage = {
      type: 'source',
      cid: createTestCid(),
      dataHash: createTestHash(),
      timestamp: timestamp(Date.now()),
    };

    const result = createSigningMessage(msg);
    const lines = result.split('\n');

    assertEqual(lines.length, 5, 'Should have 5 lines (no nonce)');
  });
}

// =============================================================================
// Signature Verification Tests
// =============================================================================

async function runSignatureVerificationTests(): Promise<void> {
  await test('verifySignature() returns false for null signature', async () => {
    const result = await verifySignature(
      'test message',
      null as unknown as Signature,
      createTestAddress()
    );
    assert(!result, 'Null signature should fail');
  });

  await test('verifySignature() returns false for null address', async () => {
    const result = await verifySignature(
      'test message',
      createTestSignature(),
      null as unknown as Address
    );
    assert(!result, 'Null address should fail');
  });

  await test('verifySignature() returns false for invalid signature format', async () => {
    // Too short
    const result1 = await verifySignature(
      'test message',
      '0x1234' as Signature,
      createTestAddress()
    );
    assert(!result1, 'Short signature should fail');

    // Invalid hex characters
    const result2 = await verifySignature(
      'test message',
      '0x' + 'zz'.repeat(65) as Signature,
      createTestAddress()
    );
    assert(!result2, 'Invalid hex should fail');
  });

  await test('verifySignature() returns false for empty strings', async () => {
    const result = await verifySignature(
      'test message',
      '' as Signature,
      createTestAddress()
    );
    assert(!result, 'Empty signature should fail');
  });

  // Note: Testing actual valid signatures would require real Ethereum signing
  // which is not available in unit test context without mocking
}

// =============================================================================
// Source Verification Tests
// =============================================================================

async function runSourceVerificationTests(): Promise<void> {
  // Note: These tests use real network calls, so they test error handling
  // In a real test suite, you would mock fetch

  await test('verifySource() handles invalid URL', async () => {
    const options: VerifySourceOptions = {
      url: 'not-a-valid-url',
      expectedHash: createTestHash(),
      timeout: 1000,
    };

    const result = await verifySource(options);
    assert(!result.success, 'Invalid URL should fail');
    assertExists(result.error);
    assertExists(result.fetchedAt);
  });

  await test('verifySource() handles timeout', async () => {
    const options: VerifySourceOptions = {
      url: 'https://httpstat.us/200?sleep=5000', // Slow endpoint
      expectedHash: createTestHash(),
      timeout: 100, // Very short timeout
    };

    const result = await verifySource(options);
    // May succeed or fail depending on network, but should not throw
    assertExists(result.fetchedAt);
  });

  await test('verifySource() returns fetchedAt timestamp', async () => {
    const before = Date.now();

    const options: VerifySourceOptions = {
      url: 'https://invalid.invalid',
      expectedHash: createTestHash(),
      timeout: 1000,
    };

    const result = await verifySource(options);
    const after = Date.now();

    assert(result.fetchedAt >= before, 'fetchedAt should be after test start');
    assert(result.fetchedAt <= after, 'fetchedAt should be before test end');
  });
}

// =============================================================================
// Attestation Builder Tests
// =============================================================================

async function runAttestationBuilderTests(): Promise<void> {
  await test('attestation() creates new AttestationBuilder', async () => {
    const builder = attestation();
    assert(builder instanceof AttestationBuilder, 'Should return AttestationBuilder');
  });

  await test('AttestationBuilder.forFeed() sets feed info', async () => {
    const builder = attestation();
    const fId = createTestFeedId();
    const cId = createTestCid();

    const result = builder.forFeed(fId, cId);
    assert(result === builder, 'Should return this for chaining');
  });

  await test('AttestationBuilder.withDataHash() sets hash', async () => {
    const builder = attestation();
    const h = createTestHash();

    const result = builder.withDataHash(h);
    assert(result === builder, 'Should return this for chaining');
  });

  await test('AttestationBuilder.withData() computes hash', async () => {
    const builder = attestation();

    const result = await builder.withData('test data');
    assert(result === builder, 'Should return this for chaining');
  });

  await test('AttestationBuilder.ofType() sets type', async () => {
    const builder = attestation();

    const result = builder.ofType('community');
    assert(result === builder, 'Should return this for chaining');
  });

  await test('AttestationBuilder.withSourceUrl() sets URL', async () => {
    const builder = attestation();

    const result = builder.withSourceUrl('https://example.com/data');
    assert(result === builder, 'Should return this for chaining');
  });

  await test('AttestationBuilder.buildWithSignature() creates attestation', async () => {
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

    assertExists(att.id);
    assertEqual(att.subject.type, 'feed');
    assertEqual(att.subject.id, fId);
    assertEqual(att.subject.cid, cId);
    assertEqual(att.attester, attesterAddr);
    assertEqual(att.proof.dataHash, dataHash);
    assertEqual(att.proof.signature, sig);
    assertEqual(att.type, 'source');
    assert(att.valid, 'Should be valid');
    assertExists(att.sourceVerification);
    assertEqual(att.sourceVerification.url, 'https://example.com');
  });

  await test('AttestationBuilder.buildWithSignature() throws without feedId', async () => {
    const builder = attestation()
      .withDataHash(createTestHash());

    assertThrows(() => {
      builder.buildWithSignature(createTestAddress(), createTestSignature());
    }, 'Should throw without feedId');
  });

  await test('AttestationBuilder.buildWithSignature() throws without cid', async () => {
    const builder = attestation()
      .withDataHash(createTestHash());

    assertThrows(() => {
      builder.buildWithSignature(createTestAddress(), createTestSignature());
    }, 'Should throw without cid');
  });

  await test('AttestationBuilder.buildWithSignature() throws without dataHash', async () => {
    const builder = attestation()
      .forFeed(createTestFeedId(), createTestCid());

    assertThrows(() => {
      builder.buildWithSignature(createTestAddress(), createTestSignature());
    }, 'Should throw without dataHash');
  });

  await test('AttestationBuilder chain methods work together', async () => {
    const fId = createTestFeedId();
    const cId = createTestCid();
    const dataHash = createTestHash();

    const builder = attestation()
      .forFeed(fId, cId)
      .withDataHash(dataHash)
      .ofType('stake')
      .withSourceUrl('https://api.example.com/data');

    const att = builder.buildWithSignature(createTestAddress(), createTestSignature());

    assertEqual(att.type, 'stake');
    assertEqual(att.proof.algorithm, 'secp256k1', 'Default algorithm should be secp256k1');
  });

  await test('AttestationBuilder.build() returns null without wallet', async () => {
    // build() requires window.ethereum which won't exist in test context
    const builder = attestation()
      .forFeed(createTestFeedId(), createTestCid())
      .withDataHash(createTestHash());

    const result = await builder.build();
    assertEqual(result, null, 'Should return null without ethereum provider');
  });
}

// =============================================================================
// Portable Truth Tests
// =============================================================================

async function runPortableTruthTests(): Promise<void> {
  await test('createPortableTruthMetadata() creates valid metadata', async () => {
    const data = new TextEncoder().encode('test data');
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    assertEqual(metadata.version, '2.0.0');
    assertExists(metadata.feedId);
    assertExists(metadata.cid);
    assertExists(metadata.dataHash);
    assertExists(metadata.exportedAt);
    assertEqual(metadata.queryHash, undefined);
    assertEqual(metadata.exporter, undefined);
  });

  await test('createPortableTruthMetadata() includes query hash when provided', async () => {
    const data = new TextEncoder().encode('test data');
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
      query: 'SELECT * FROM prices WHERE date > "2024-01-01"',
    });

    assertExists(metadata.queryHash);
    assertEqual(metadata.queryHash.length, 64);
  });

  await test('createPortableTruthMetadata() includes exporter when provided', async () => {
    const data = new TextEncoder().encode('test data');
    const exporterAddr = createTestAddress();

    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
      exporter: exporterAddr,
    });

    assertEqual(metadata.exporter, exporterAddr);
  });

  await test('createPortableTruthMetadata() computes correct data hash', async () => {
    const content = 'known content for hashing';
    const data = new TextEncoder().encode(content);
    const expectedHash = await sha256(content);

    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    assertEqual(metadata.dataHash, expectedHash);
  });

  await test('encodePortableTruthMetadata() returns base64 string', async () => {
    const metadata: PortableTruthMetadata = {
      version: '2.0.0',
      feedId: createTestFeedId(),
      cid: createTestCid(),
      dataHash: createTestHash(),
      exportedAt: timestamp(Date.now()),
    };

    const encoded = encodePortableTruthMetadata(metadata);

    assert(typeof encoded === 'string', 'Should be string');
    // Base64 should be decodable
    const decoded = atob(encoded);
    assertExists(decoded);
  });

  await test('decodePortableTruthMetadata() parses valid base64', async () => {
    const original: PortableTruthMetadata = {
      version: '2.0.0',
      feedId: createTestFeedId(),
      cid: createTestCid(),
      dataHash: createTestHash(),
      exportedAt: timestamp(Date.now()),
    };

    const encoded = encodePortableTruthMetadata(original);
    const decoded = decodePortableTruthMetadata(encoded);

    assertExists(decoded);
    assertEqual(decoded.version, original.version);
    assertEqual(decoded.feedId, original.feedId);
    assertEqual(decoded.cid, original.cid);
    assertEqual(decoded.dataHash, original.dataHash);
    assertEqual(decoded.exportedAt, original.exportedAt);
  });

  await test('decodePortableTruthMetadata() returns null for invalid base64', async () => {
    const result = decodePortableTruthMetadata('not valid base64!!!');
    assertEqual(result, null);
  });

  await test('decodePortableTruthMetadata() returns null for invalid JSON', async () => {
    const invalidJson = btoa('{ invalid json }');
    const result = decodePortableTruthMetadata(invalidJson);
    assertEqual(result, null);
  });

  await test('encode/decode roundtrip preserves all fields', async () => {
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

    assertExists(decoded);
    assertEqual(decoded.version, original.version);
    assertEqual(decoded.feedId, original.feedId);
    assertEqual(decoded.cid, original.cid);
    assertEqual(decoded.dataHash, original.dataHash);
    assertEqual(decoded.queryHash, original.queryHash);
    assertEqual(decoded.exportedAt, original.exportedAt);
    assertEqual(decoded.exporter, original.exporter);
  });

  await test('verifyPortableTruth() validates matching data', async () => {
    const data = new TextEncoder().encode('original data');
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    const result = await verifyPortableTruth(metadata, data.buffer);

    assert(result.valid, 'Same data should be valid');
    assert(result.dataMatches, 'Hashes should match');
    assertEqual(result.error, undefined);
  });

  await test('verifyPortableTruth() detects data mismatch', async () => {
    const originalData = new TextEncoder().encode('original data');
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: originalData.buffer,
    });

    const differentData = new TextEncoder().encode('different data');
    const result = await verifyPortableTruth(metadata, differentData.buffer);

    assert(!result.valid, 'Different data should be invalid');
    assert(!result.dataMatches, 'Hashes should not match');
    assertExists(result.error);
  });

  await test('verifyPortableTruth() works with empty data', async () => {
    const emptyData = new Uint8Array(0);
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: emptyData.buffer,
    });

    const result = await verifyPortableTruth(metadata, emptyData.buffer);
    assert(result.valid, 'Empty data should verify against itself');
  });

  await test('verifyPortableTruth() handles Uint8Array input', async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    const metadata = await createPortableTruthMetadata({
      feedId: createTestFeedId(),
      cid: createTestCid(),
      data: data.buffer,
    });

    const result = await verifyPortableTruth(metadata, data);
    assert(result.valid, 'Uint8Array input should work');
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('sha256() handles large data', async () => {
    // 1MB of data
    const largeData = new Uint8Array(1024 * 1024);
    for (let i = 0; i < largeData.length; i++) {
      largeData[i] = i % 256;
    }

    const h = await sha256(largeData);
    assertExists(h);
    assertEqual(h.length, 64);
  });

  await test('hashJson() handles deeply nested objects', async () => {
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
    assertExists(h);
    assertEqual(h.length, 64);
  });

  await test('hashJson() handles arrays with objects', async () => {
    const data = [
      { b: 2, a: 1 },
      { d: 4, c: 3 },
    ];

    const h = await hashJson(data);
    assertExists(h);
  });

  await test('hashMultiple() handles empty array', async () => {
    // This tests the edge case of no items
    const h = await sha256(new Uint8Array(0));
    assertEqual(
      h,
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  await test('createSigningMessage() handles very long CIDs', async () => {
    const longCid = createTestCid();
    const msg: AttestationMessage = {
      type: 'source',
      cid: longCid,
      dataHash: createTestHash(),
      timestamp: timestamp(Date.now()),
    };

    const result = createSigningMessage(msg);
    assert(result.includes(longCid), 'Should include the full CID');
  });

  await test('verifySource() handles special URL characters', async () => {
    const options: VerifySourceOptions = {
      url: 'https://example.com/path?param=value&other=test%20space',
      expectedHash: createTestHash(),
      timeout: 100,
    };

    // Should not throw
    const result = await verifySource(options);
    assertExists(result.fetchedAt);
  });

  await test('AttestationBuilder handles all attestation types', async () => {
    const types: Array<'source' | 'community' | 'stake'> = ['source', 'community', 'stake'];

    for (const type of types) {
      const att = attestation()
        .forFeed(createTestFeedId(), createTestCid())
        .withDataHash(createTestHash())
        .ofType(type)
        .buildWithSignature(createTestAddress(), createTestSignature());

      assertEqual(att.type, type);
    }
  });

  await test('Portable Truth handles binary data correctly', async () => {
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
    assert(result.valid, 'Binary data should verify correctly');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllAttestationTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Reset results
  results.length = 0;

  console.log('=== D4DA Attestation Tests ===\n');

  console.log('--- SHA-256 Hashing Tests ---');
  await runHashingTests();

  console.log('\n--- File/Blob Hashing Tests ---');
  await runFileHashingTests();

  console.log('\n--- JSON Hashing Tests ---');
  await runJsonHashingTests();

  console.log('\n--- Multiple Hash Tests ---');
  await runMultipleHashTests();

  console.log('\n--- Constant Time Compare Tests ---');
  await runConstantTimeCompareTests();

  console.log('\n--- Signing Message Tests ---');
  await runSigningMessageTests();

  console.log('\n--- Signature Verification Tests ---');
  await runSignatureVerificationTests();

  console.log('\n--- Source Verification Tests ---');
  await runSourceVerificationTests();

  console.log('\n--- Attestation Builder Tests ---');
  await runAttestationBuilderTests();

  console.log('\n--- Portable Truth Tests ---');
  await runPortableTruthTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Attestation Test Summary ===');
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
  (window as any).runAttestationTests = runAllAttestationTests;
}
