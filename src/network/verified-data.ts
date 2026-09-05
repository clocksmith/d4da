/**
 * Verified Data Module
 *
 * Provides content-addressed, signed, and verified data sharing across the P2P mesh.
 *
 * Features:
 * 1. Content-addressed storage: Data is identified by SHA-256 hash
 * 2. Signature verification: Data is signed by the peer who fetched it
 * 3. Source attestation: Includes proof of where data came from
 * 4. Hash verification: Receivers verify data matches requested hash
 *
 * Data flow:
 * 1. Peer A fetches data from API
 * 2. Peer A computes hash, signs data, creates attestation
 * 3. Peer A stores locally and announces hash to mesh
 * 4. Peer B requests data by hash
 * 5. Peer A sends data + signature + attestation
 * 6. Peer B verifies: hash matches, signature valid, attestation checks out
 * 7. Peer B stores verified data and can now serve it too
 */

import { sha256, hashJson, verifySignature, constantTimeCompare } from '../catalog/attestation';
import type { Hash, Signature, Address, Timestamp, PeerId } from '../catalog/types';
import { hash, timestamp } from '../catalog/types';
import { canonicalize, digestRecord, getSigningIdentity, signRecord, verifyRecord, type SignedRecord } from '../lib/signed-record';

// =============================================================================
// Types
// =============================================================================

/**
 * Verified series data with cryptographic proofs.
 */
export interface VerifiedSeriesData {
  hashVersion?: 'jcs-v2';
  proof?: SignedRecord<SeriesStatement>;
  /** Content hash (SHA-256 of canonical JSON) */
  contentHash: Hash;
  /** Series identifier */
  seriesId: string;
  /** Timestamps array */
  timestamps: number[];
  /** Values array */
  values: number[];
  /** Source attestation */
  attestation: DataAttestation;
  /** When this data was created/fetched */
  createdAt: Timestamp;
}

/**
 * Attestation proving data origin and authenticity.
 */
export interface DataAttestation {
  /** Type of attestation */
  type: 'api' | 'p2p' | 'file';
  /** Peer ID of the data source */
  sourcePeerId: PeerId;
  /** Wallet address of attester (if available) */
  attesterAddress?: Address;
  /** Signature over the content hash */
  signature?: Signature;
  /** Original source URL (for API data) */
  sourceUrl?: string;
  /** Timestamp when data was fetched/created */
  fetchedAt: Timestamp;
  /** Provider name (e.g., 'coingecko', 'openmeteo') */
  provider: string;
  /** License type */
  license: string;
  /** Whether data can be redistributed */
  shareable: boolean;
}

/**
 * Wire format for P2P data transfer.
 */
export interface VerifiedDataPacket {
  hashVersion?: 'jcs-v2';
  proof?: SignedRecord<SeriesStatement>;
  /** Content hash */
  hash: Hash;
  /** Serialized data */
  data: string; // JSON string
  /** Attestation */
  attestation: DataAttestation;
  /** Signature over (hash + data) by sender */
  senderSignature?: Signature;
  /** Sender's peer ID */
  senderPeerId: PeerId;
}

interface SeriesStatement {
  contentHash: Hash;
  seriesId: string;
  timestamps: number[];
  values: number[];
  attestation: DataAttestation;
}

function seriesStatement(data: SeriesStatement): SeriesStatement {
  // Optional legacy wallet fields are omitted from the JSON wire representation.
  return JSON.parse(JSON.stringify({ contentHash: data.contentHash, seriesId: data.seriesId,
    timestamps: data.timestamps, values: data.values, attestation: data.attestation })) as SeriesStatement;
}

export async function computeExactSeriesHash(seriesId: string, timestamps: number[], values: number[]): Promise<Hash> {
  return await digestRecord({ schema: 'd4da.series-content/v2', seriesId, timestamps, values }) as Hash;
}

/**
 * Verification result.
 */
export interface VerificationResult {
  valid: boolean;
  hashMatches: boolean;
  signatureValid: boolean;
  attestationValid: boolean;
  errors: string[];
}

// =============================================================================
// Hash Computation
// =============================================================================

/**
 * Compute content hash for series data.
 * Uses deterministic JSON serialization.
 */
export async function computeSeriesHash(
  seriesId: string,
  timestamps: number[],
  values: number[]
): Promise<Hash> {
  // Create canonical representation
  const canonical = {
    seriesId,
    timestamps: timestamps.map(t => Math.round(t)), // Normalize to integers
    values: values.map(v => Number(v.toFixed(10))), // Normalize precision
  };
  return hashJson(canonical);
}

/**
 * Compute hash of a data packet for signing.
 */
export async function computePacketHash(
  contentHash: Hash,
  data: string
): Promise<Hash> {
  return sha256(contentHash + data);
}

// =============================================================================
// Data Creation
// =============================================================================

/**
 * Create verified series data from raw data.
 */
export async function createVerifiedData(params: {
  seriesId: string;
  timestamps: number[];
  values: number[];
  sourcePeerId: PeerId;
  provider: string;
  license: string;
  shareable: boolean;
  sourceUrl?: string;
  attesterAddress?: Address;
  signFn?: (message: string) => Promise<Signature>;
}): Promise<VerifiedSeriesData> {
  const {
    seriesId,
    timestamps,
    values,
    sourcePeerId,
    provider,
    license,
    shareable,
    sourceUrl,
    attesterAddress,
    signFn,
  } = params;

  // Compute content hash
  const contentHash = await computeExactSeriesHash(seriesId, timestamps, values);

  // Create attestation
  const attestation: DataAttestation = {
    type: sourceUrl ? 'api' : 'p2p',
    sourcePeerId,
    attesterAddress,
    sourceUrl,
    fetchedAt: timestamp(Date.now()),
    provider,
    license,
    shareable,
  };

  // Sign if we have a signing function and address
  if (signFn && attesterAddress) {
    const message = createSigningMessage(contentHash, seriesId, attestation.fetchedAt);
    attestation.signature = await signFn(message);
  }

  const statement = seriesStatement({ contentHash, seriesId, timestamps, values, attestation });
  const proof = await signRecord('d4da.series/v2', statement, await getSigningIdentity());
  return {
    hashVersion: 'jcs-v2',
    proof,
    contentHash,
    seriesId,
    timestamps,
    values,
    attestation,
    createdAt: timestamp(Date.now()),
  };
}

/**
 * Create message for signing.
 */
function createSigningMessage(
  contentHash: Hash,
  seriesId: string,
  fetchedAt: Timestamp
): string {
  return [
    'D4DA Data Attestation',
    `Hash: ${contentHash}`,
    `Series: ${seriesId}`,
    `Timestamp: ${fetchedAt}`,
  ].join('\n');
}

// =============================================================================
// Serialization
// =============================================================================

/**
 * Serialize verified data for P2P transfer.
 */
export function serializeForTransfer(
  data: VerifiedSeriesData,
  senderPeerId: PeerId
): VerifiedDataPacket {
  const serializedData = JSON.stringify({
    seriesId: data.seriesId,
    timestamps: data.timestamps,
    values: data.values,
  });

  return {
    hashVersion: data.hashVersion,
    proof: data.proof,
    hash: data.contentHash,
    data: serializedData,
    attestation: data.attestation,
    senderPeerId,
  };
}

/**
 * Deserialize data packet.
 */
export function deserializePacket(packet: VerifiedDataPacket): {
  seriesId: string;
  timestamps: number[];
  values: number[];
} | null {
  try {
    if (typeof packet?.data !== 'string' || packet.data.length > 16 * 1024 * 1024) return null;
    const data = JSON.parse(packet.data);
    if (typeof data?.seriesId !== 'string' || !data.seriesId || data.seriesId.length > 1024 ||
        !Array.isArray(data.timestamps) || !Array.isArray(data.values) ||
        data.timestamps.length > 500_000 || data.values.length > 500_000 ||
        !data.timestamps.every((v: unknown) => typeof v === 'number' && Number.isSafeInteger(v)) ||
        !data.values.every((v: unknown) => typeof v === 'number' && Number.isFinite(v))) return null;
    return data;
  } catch {
    return null;
  }
}

// =============================================================================
// Verification
// =============================================================================

/**
 * Verify a received data packet.
 */
export async function verifyDataPacket(
  packet: VerifiedDataPacket
): Promise<VerificationResult> {
  const errors: string[] = [];
  let hashMatches = false;
  let signatureValid = false;
  let attestationValid = true;

  // 1. Deserialize and verify hash matches content
  const parsed = deserializePacket(packet);
  if (!parsed) {
    errors.push('Failed to parse data packet');
    return { valid: false, hashMatches: false, signatureValid: false, attestationValid: false, errors };
  }

  // 2. Recompute hash and verify
  const computedHash = await (packet.hashVersion === 'jcs-v2' ? computeExactSeriesHash : computeSeriesHash)(
    parsed.seriesId,
    parsed.timestamps,
    parsed.values
  );

  hashMatches = constantTimeCompare(computedHash, packet.hash);
  if (!hashMatches) {
    errors.push(`Hash mismatch: expected ${packet.hash}, got ${computedHash}`);
  }

  // Shared acceptance requires a statement covering the exact payload AND its
  // rights/source metadata. Legacy wallet signatures cover too little for v2.
  if (packet.hashVersion === 'jcs-v2' && packet.proof && packet.attestation) {
    const expected = seriesStatement({ ...parsed, contentHash: packet.hash, attestation: packet.attestation });
    signatureValid = await verifyRecord(packet.proof, 'd4da.series/v2') &&
      canonicalize(packet.proof.payload) === canonicalize(expected);
  }
  if (!signatureValid) errors.push('Missing or invalid required data signature');

  // 4. Verify attestation is reasonable
  const fetchedAt = Number(packet.attestation?.fetchedAt);
  const now = Date.now();
  const oneWeekMs = 7 * 24 * 60 * 60 * 1000;

  if (!Number.isSafeInteger(fetchedAt) || fetchedAt > now + 60000) {
    attestationValid = false;
    errors.push('Attestation timestamp is in the future');
  }
  if (packet.attestation?.shareable !== true || typeof packet.attestation?.license !== 'string' || !packet.attestation.license.trim()) {
    attestationValid = false;
    errors.push('Redistribution is not authorized');
  }
  if (now - fetchedAt > oneWeekMs) {
    // Data is old, might be stale but still valid
    errors.push('Warning: Data attestation is older than 1 week');
  }

  // 5. Verify data is reasonable
  if (parsed.timestamps.length !== parsed.values.length) {
    attestationValid = false;
    errors.push('Timestamps and values arrays have different lengths');
  }
  if (parsed.timestamps.length === 0) {
    attestationValid = false;
    errors.push('Data is empty');
  }

  const valid = hashMatches && signatureValid && attestationValid;

  return {
    valid,
    hashMatches,
    signatureValid,
    attestationValid,
    errors,
  };
}

// =============================================================================
// Data Registry
// =============================================================================

/**
 * In-memory registry of verified data.
 * Maps content hash to verified data.
 */
class VerifiedDataRegistry {
  private data = new Map<Hash, VerifiedSeriesData>();
  private seriesIndex = new Map<string, Hash>(); // seriesId -> latest hash

  /**
   * Store verified data.
   */
  store(data: VerifiedSeriesData): void {
    this.data.set(data.contentHash, data);
    this.seriesIndex.set(data.seriesId, data.contentHash);
    console.log(`[VerifiedData] Stored ${data.seriesId} with hash ${data.contentHash.slice(0, 16)}...`);
  }

  /**
   * Get data by content hash.
   */
  getByHash(contentHash: Hash): VerifiedSeriesData | null {
    return this.data.get(contentHash) || null;
  }

  /**
   * Get latest data for a series ID.
   */
  getBySeries(seriesId: string): VerifiedSeriesData | null {
    const hash = this.seriesIndex.get(seriesId);
    return hash ? this.data.get(hash) || null : null;
  }

  /**
   * Check if we have data by hash.
   */
  hasByHash(contentHash: Hash): boolean {
    return this.data.has(contentHash);
  }

  /**
   * Check if we have data for a series.
   */
  hasBySeries(seriesId: string): boolean {
    return this.seriesIndex.has(seriesId);
  }

  /**
   * Get all content hashes.
   */
  listHashes(): Hash[] {
    return Array.from(this.data.keys());
  }

  /**
   * Get all series IDs.
   */
  listSeries(): string[] {
    return Array.from(this.seriesIndex.keys());
  }

  /**
   * Get count of stored items.
   */
  size(): number {
    return this.data.size;
  }

  /**
   * Clear all data.
   */
  clear(): void {
    this.data.clear();
    this.seriesIndex.clear();
  }
}

// Singleton registry
export const verifiedDataRegistry = new VerifiedDataRegistry();

// =============================================================================
// Convenience Functions
// =============================================================================

/**
 * Store and verify incoming P2P data.
 * Returns the verified data if valid, null if verification fails.
 */
export async function receiveAndVerify(
  packet: VerifiedDataPacket
): Promise<VerifiedSeriesData | null> {
  packet = structuredClone(packet);
  const result = await verifyDataPacket(packet);

  if (!result.valid) {
    console.warn('[VerifiedData] Verification failed:', result.errors);
    return null;
  }

  const parsed = deserializePacket(packet)!;

  const verifiedData: VerifiedSeriesData = {
    hashVersion: packet.hashVersion,
    proof: packet.proof,
    contentHash: packet.hash,
    seriesId: parsed.seriesId,
    timestamps: parsed.timestamps,
    values: parsed.values,
    attestation: packet.attestation,
    createdAt: timestamp(Date.now()),
  };

  verifiedDataRegistry.store(verifiedData);
  return verifiedData;
}

/**
 * Prepare local data for P2P transfer.
 */
export function prepareForTransfer(
  seriesId: string,
  senderPeerId: PeerId
): VerifiedDataPacket | null {
  const data = verifiedDataRegistry.getBySeries(seriesId);
  if (!data) return null;

  return serializeForTransfer(data, senderPeerId);
}
