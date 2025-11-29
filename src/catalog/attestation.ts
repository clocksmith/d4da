/**
 * Attestation Utilities
 *
 * Cryptographic functions for data attestation and verification.
 * Provides SHA-256 hashing, signature verification, and source re-fetch.
 */

import { verifyMessage } from 'viem';
import type { Hex } from 'viem';

import type {
  Hash,
  Signature,
  Address,
  Timestamp,
  CID,
  FeedId,
  Attestation,
  SourceVerification,
} from './types';

import {
  hash,
  timestamp,
  createAttestation,
} from './types';

// =============================================================================
// Hashing Utilities
// =============================================================================

/**
 * Constant-time string comparison to prevent timing attacks.
 * Always compares the full length regardless of where differences occur.
 */
export function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Compute SHA-256 hash of data.
 */
export async function sha256(data: ArrayBuffer | Uint8Array | string): Promise<Hash> {
  // Convert all inputs to Uint8Array for consistent handling
  let bytes: Uint8Array;

  if (typeof data === 'string') {
    bytes = new TextEncoder().encode(data);
  } else if (data instanceof Uint8Array) {
    bytes = data;
  } else {
    bytes = new Uint8Array(data);
  }

  // Type assertion needed due to ES2024 Uint8Array generic vs older BufferSource type
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

  return hash(hashHex);
}

/**
 * Compute hash of a file.
 */
export async function hashFile(file: File): Promise<Hash> {
  const buffer = await file.arrayBuffer();
  return sha256(buffer);
}

/**
 * Compute hash of a Blob.
 */
export async function hashBlob(blob: Blob): Promise<Hash> {
  const buffer = await blob.arrayBuffer();
  return sha256(buffer);
}

/**
 * Compute hash of JSON data (deterministic serialization).
 */
export async function hashJson(data: unknown): Promise<Hash> {
  // Sort object keys for deterministic serialization
  const serialized = JSON.stringify(data, (_, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.keys(value)
        .sort()
        .reduce((sorted: Record<string, unknown>, key) => {
          sorted[key] = value[key];
          return sorted;
        }, {});
    }
    return value;
  });

  return sha256(serialized);
}

/**
 * Compute hash of multiple items concatenated.
 */
export async function hashMultiple(...items: (string | ArrayBuffer | Uint8Array)[]): Promise<Hash> {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];

  for (const item of items) {
    if (typeof item === 'string') {
      parts.push(encoder.encode(item));
    } else if (item instanceof Uint8Array) {
      parts.push(item);
    } else {
      parts.push(new Uint8Array(item));
    }
  }

  // Concatenate all parts
  const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    combined.set(part, offset);
    offset += part.length;
  }

  return sha256(combined);
}

// =============================================================================
// Signature Utilities
// =============================================================================

/**
 * Message to sign for attestation.
 */
export interface AttestationMessage {
  /** Type of attestation. */
  type: 'source' | 'community' | 'stake';
  /** Feed or content CID. */
  cid: CID;
  /** Data hash. */
  dataHash: Hash;
  /** Timestamp of attestation. */
  timestamp: Timestamp;
  /** Optional nonce for uniqueness. */
  nonce?: string;
}

/**
 * Create a message string for signing.
 */
export function createSigningMessage(message: AttestationMessage): string {
  const parts = [
    `D4DA Attestation`,
    `Type: ${message.type}`,
    `CID: ${message.cid}`,
    `Data Hash: ${message.dataHash}`,
    `Timestamp: ${message.timestamp}`,
  ];

  if (message.nonce) {
    parts.push(`Nonce: ${message.nonce}`);
  }

  return parts.join('\n');
}

/**
 * Verify an Ethereum signature using viem.
 * Supports both EOA signatures and ERC-1271 contract wallet signatures.
 */
export async function verifySignature(
  message: string,
  signature: Signature,
  expectedAddress: Address
): Promise<boolean> {
  // Validate inputs
  if (!signature || typeof signature !== 'string') {
    return false;
  }

  if (!expectedAddress || typeof expectedAddress !== 'string') {
    return false;
  }

  // Ethereum signatures are 65 bytes (130 hex chars) + optional 0x prefix
  const sigHex = signature.startsWith('0x') ? signature.slice(2) : signature;
  if (sigHex.length !== 130 || !/^[0-9a-fA-F]+$/.test(sigHex)) {
    return false;
  }

  try {
    // Normalize addresses for comparison
    const normalizedExpected = expectedAddress.toLowerCase();
    const signatureHex = (signature.startsWith('0x') ? signature : `0x${signature}`) as Hex;
    const addressHex = (expectedAddress.startsWith('0x') ? expectedAddress : `0x${expectedAddress}`) as Hex;

    // Use viem's verifyMessage - supports both EOA and ERC-1271 contract wallets
    const isValid = await verifyMessage({
      address: addressHex,
      message,
      signature: signatureHex,
    });

    return isValid;
  } catch (error) {
    // Log for debugging but don't expose details
    console.error('Signature verification failed:', error instanceof Error ? error.message : 'Unknown error');
    return false;
  }
}

/**
 * Request a signature from the user's wallet.
 * Note: This is a placeholder - in production, use WalletConnect.
 */
export async function requestSignature(
  message: string
): Promise<{ signature: Signature; address: Address } | null> {
  // In production, this would use WalletConnect or window.ethereum

  // Check if ethereum provider is available
  const ethereum = (window as any).ethereum;
  if (!ethereum) {
    console.warn('No ethereum provider found');
    return null;
  }

  try {
    // Request accounts
    const accounts = await ethereum.request({ method: 'eth_requestAccounts' });
    if (!accounts || accounts.length === 0) {
      return null;
    }

    const address = accounts[0].toLowerCase() as Address;

    // Sign message
    const signature = await ethereum.request({
      method: 'personal_sign',
      params: [message, address],
    });

    return {
      signature: signature as Signature,
      address,
    };
  } catch (error) {
    console.error('Failed to sign message:', error);
    return null;
  }
}

// =============================================================================
// Source Verification
// =============================================================================

/**
 * Options for source verification.
 */
export interface VerifySourceOptions {
  /** Source URL to fetch. */
  url: string;
  /** Expected data hash. */
  expectedHash: Hash;
  /** Request timeout in ms. */
  timeout?: number;
  /** Custom fetch headers. */
  headers?: Record<string, string>;
}

/**
 * Result of source verification.
 */
export interface VerifySourceResult {
  /** Whether the verification passed. */
  success: boolean;
  /** The fetched data hash (if successful). */
  fetchedHash?: Hash;
  /** Whether hashes match. */
  matches?: boolean;
  /** Error message (if failed). */
  error?: string;
  /** Fetch timestamp. */
  fetchedAt: Timestamp;
  /** Response status code. */
  statusCode?: number;
}

/**
 * Verify data by re-fetching from source and comparing hashes.
 */
export async function verifySource(options: VerifySourceOptions): Promise<VerifySourceResult> {
  const fetchedAt = timestamp(Date.now());

  try {
    // Create abort controller for timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      options.timeout ?? 30000
    );

    // Fetch the source
    const response = await fetch(options.url, {
      signal: controller.signal,
      headers: options.headers,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      return {
        success: false,
        error: `HTTP ${response.status}: ${response.statusText}`,
        fetchedAt,
        statusCode: response.status,
      };
    }

    // Hash the response body
    const buffer = await response.arrayBuffer();
    const fetchedHash = await sha256(buffer);

    // Use constant-time comparison to prevent timing attacks
    const matches = constantTimeCompare(fetchedHash, options.expectedHash);

    return {
      success: true,
      fetchedHash,
      matches,
      fetchedAt,
      statusCode: response.status,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return {
      success: false,
      error: message,
      fetchedAt,
    };
  }
}

// =============================================================================
// Attestation Builder
// =============================================================================

/**
 * Builder for creating attestations with proper hashing and signing.
 */
export class AttestationBuilder {
  private feedId?: FeedId;
  private cid?: CID;
  private dataHash?: Hash;
  private type: 'source' | 'community' | 'stake' = 'source';
  private sourceUrl?: string;

  /**
   * Set the feed being attested.
   */
  forFeed(feedId: FeedId, cid: CID): this {
    this.feedId = feedId;
    this.cid = cid;
    return this;
  }

  /**
   * Set the data hash.
   */
  withDataHash(dataHash: Hash): this {
    this.dataHash = dataHash;
    return this;
  }

  /**
   * Compute data hash from raw data.
   */
  async withData(data: ArrayBuffer | Uint8Array | string): Promise<this> {
    this.dataHash = await sha256(data);
    return this;
  }

  /**
   * Set attestation type.
   */
  ofType(type: 'source' | 'community' | 'stake'): this {
    this.type = type;
    return this;
  }

  /**
   * Set source URL for re-verification.
   */
  withSourceUrl(url: string): this {
    this.sourceUrl = url;
    return this;
  }

  /**
   * Build the attestation by requesting a signature.
   */
  async build(): Promise<Attestation | null> {
    if (!this.feedId || !this.cid || !this.dataHash) {
      throw new Error('Missing required fields: feedId, cid, or dataHash');
    }

    // Create the message to sign
    const now = timestamp(Date.now());
    const message = createSigningMessage({
      type: this.type,
      cid: this.cid,
      dataHash: this.dataHash,
      timestamp: now,
    });

    // Request signature
    const result = await requestSignature(message);
    if (!result) {
      return null;
    }

    // Create attestation
    return createAttestation({
      subject: {
        type: 'feed',
        id: this.feedId,
        cid: this.cid,
      },
      attester: result.address,
      dataHash: this.dataHash,
      signature: result.signature,
      type: this.type,
      sourceUrl: this.sourceUrl,
    });
  }

  /**
   * Build attestation with a provided signature (for testing or custom signing).
   */
  buildWithSignature(attester: Address, signature: Signature): Attestation {
    if (!this.feedId || !this.cid || !this.dataHash) {
      throw new Error('Missing required fields: feedId, cid, or dataHash');
    }

    return createAttestation({
      subject: {
        type: 'feed',
        id: this.feedId,
        cid: this.cid,
      },
      attester,
      dataHash: this.dataHash,
      signature,
      type: this.type,
      sourceUrl: this.sourceUrl,
    });
  }
}

/**
 * Create a new attestation builder.
 */
export function attestation(): AttestationBuilder {
  return new AttestationBuilder();
}

// =============================================================================
// Portable Truth Protocol
// =============================================================================

/**
 * Metadata to embed in exported images.
 */
export interface PortableTruthMetadata {
  /** D4DA version. */
  version: string;
  /** Feed ID. */
  feedId: FeedId;
  /** Content CID. */
  cid: CID;
  /** Query hash (if applicable). */
  queryHash?: Hash;
  /** Data hash at time of export. */
  dataHash: Hash;
  /** Export timestamp. */
  exportedAt: Timestamp;
  /** Exporter address (if signed). */
  exporter?: Address;
}

/**
 * Create Portable Truth metadata for an export.
 */
export async function createPortableTruthMetadata(params: {
  feedId: FeedId;
  cid: CID;
  data: ArrayBuffer | Uint8Array;
  query?: string;
  exporter?: Address;
}): Promise<PortableTruthMetadata> {
  const dataHash = await sha256(params.data);
  const queryHash = params.query ? await sha256(params.query) : undefined;

  return {
    version: '2.0.0',
    feedId: params.feedId,
    cid: params.cid,
    queryHash,
    dataHash,
    exportedAt: timestamp(Date.now()),
    exporter: params.exporter,
  };
}

/**
 * Encode Portable Truth metadata to a string for EXIF embedding.
 */
export function encodePortableTruthMetadata(metadata: PortableTruthMetadata): string {
  return btoa(JSON.stringify(metadata));
}

/**
 * Decode Portable Truth metadata from EXIF string.
 */
export function decodePortableTruthMetadata(encoded: string): PortableTruthMetadata | null {
  try {
    const json = atob(encoded);
    return JSON.parse(json) as PortableTruthMetadata;
  } catch {
    return null;
  }
}

/**
 * Verify Portable Truth metadata against current data.
 */
export async function verifyPortableTruth(
  metadata: PortableTruthMetadata,
  currentData: ArrayBuffer | Uint8Array
): Promise<{
  valid: boolean;
  dataMatches: boolean;
  error?: string;
}> {
  try {
    const currentHash = await sha256(currentData);
    const dataMatches = currentHash === metadata.dataHash;

    return {
      valid: dataMatches,
      dataMatches,
      error: dataMatches ? undefined : 'Data hash mismatch - data may have changed',
    };
  } catch (error) {
    return {
      valid: false,
      dataMatches: false,
      error: error instanceof Error ? error.message : 'Verification failed',
    };
  }
}
