/**
 * Kademlia-style DHT for Peer and Content Discovery
 *
 * Implements a simplified Kademlia Distributed Hash Table for:
 * - Announcing content availability (hash -> [PeerId] mapping)
 * - Finding peers that have specific content
 * - Bootstrap node discovery
 * - Periodic refresh to maintain routing table
 *
 * This is a foundational implementation with TODOs for full P2P integration.
 */

import type { PeerId, Hash, Timestamp } from '../catalog/types';
import { timestamp } from '../catalog/types';
import type { DHTConfig, DataAnnouncement, BootstrapNode } from './types';
import { createDefaultDHTConfig } from './types';
import type { Result } from '../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../lib/result';

// =============================================================================
// Types
// =============================================================================

/**
 * Internal routing table entry.
 */
interface RoutingEntry {
  peerId: PeerId;
  multiaddr: string;
  lastSeen: Timestamp;
  distance: bigint; // XOR distance from our node ID
}

/**
 * Content provider record.
 */
interface ProviderRecord {
  peerId: PeerId;
  peerAddress: string;
  timestamp: Timestamp;
  ttl: number;
}

// =============================================================================
// KademliaDHT Class
// =============================================================================

/**
 * Kademlia-style DHT for decentralized peer and content discovery.
 *
 * @example
 * ```ts
 * const dht = createDHT({
 *   bootstrapNodes: [{ peerId: 'peer1', multiaddr: '/ip4/...' }],
 *   bucketSize: 20,
 * });
 *
 * await dht.bootstrap();
 * await dht.announce(contentHash, myPeerId, myAddress);
 * const providers = await dht.findProviders(contentHash);
 * ```
 */
export class KademliaDHT {
  private config: DHTConfig;
  private nodeId: PeerId;
  private routingTable: Map<string, RoutingEntry[]>; // bucket ID -> entries
  private contentProviders: Map<Hash, ProviderRecord[]>; // content hash -> providers
  private bootstrapped: boolean = false;
  private refreshTimer?: number;

  constructor(nodeId: PeerId, config?: Partial<DHTConfig>) {
    this.nodeId = nodeId;
    this.config = config
      ? { ...createDefaultDHTConfig(), ...config }
      : createDefaultDHTConfig();
    this.routingTable = new Map();
    this.contentProviders = new Map();
  }

  /**
   * Bootstrap the DHT by connecting to bootstrap nodes.
   * This initializes the routing table with known peers.
   */
  async bootstrap(): Promise<Result<void, Error>> {
    if (this.bootstrapped) {
      return ok(undefined);
    }

    try {
      // TODO: Implement actual network connection to bootstrap nodes
      // For now, just add them to the routing table
      for (const node of this.config.bootstrapNodes) {
        const distance = this.calculateDistance(this.nodeId, node.peerId);
        const bucketId = this.getBucketId(distance);

        this.addToRoutingTable(bucketId, {
          peerId: node.peerId,
          multiaddr: node.multiaddr,
          lastSeen: timestamp(Date.now()),
          distance,
        });
      }

      this.bootstrapped = true;

      // Start periodic refresh
      this.startRefresh();

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Announce that this node has content with the given hash.
   * Stores the announcement in the DHT for other peers to discover.
   *
   * @param contentHash - SHA-256 hash of the content
   * @param peerId - ID of the peer announcing
   * @param peerAddress - Address/multiaddr of the peer
   */
  async announce(
    contentHash: Hash,
    peerId: PeerId,
    peerAddress: string
  ): Promise<Result<void, Error>> {
    try {
      const now = timestamp(Date.now());
      const providers = this.contentProviders.get(contentHash) || [];

      // Remove existing announcement from this peer (update)
      const filtered = providers.filter((p) => p.peerId !== peerId);

      // Add new announcement
      filtered.push({
        peerId,
        peerAddress,
        timestamp: now,
        ttl: this.config.announceTTL,
      });

      this.contentProviders.set(contentHash, filtered);

      // TODO: Propagate announcement to closest nodes in DHT
      // For now, just store locally

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Find peers that have announced availability for the given content hash.
   *
   * @param contentHash - SHA-256 hash of the content to find
   * @returns List of peer IDs that have the content
   */
  async findProviders(contentHash: Hash): Promise<Result<PeerId[], Error>> {
    try {
      const providers = this.contentProviders.get(contentHash) || [];
      const now = Date.now();

      // Filter out expired announcements
      const active = providers.filter((p) => {
        const age = now - (p.timestamp as number);
        return age < p.ttl;
      });

      // Update the map with filtered providers
      if (active.length > 0) {
        this.contentProviders.set(contentHash, active);
      } else {
        this.contentProviders.delete(contentHash);
      }

      // TODO: Query other DHT nodes if we don't have enough local providers
      // For now, return what we have locally

      const peerIds = active
        .slice(0, this.config.maxProviders)
        .map((p) => p.peerId);

      return ok(peerIds);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Get information about a specific provider for content.
   *
   * @param contentHash - Content hash
   * @param peerId - Peer ID to get info for
   */
  getProvider(contentHash: Hash, peerId: PeerId): ProviderRecord | undefined {
    const providers = this.contentProviders.get(contentHash) || [];
    return providers.find((p) => p.peerId === peerId);
  }

  /**
   * Get all content hashes announced by a specific peer.
   *
   * @param peerId - Peer ID to query
   */
  getContentByPeer(peerId: PeerId): Hash[] {
    const hashes: Hash[] = [];

    for (const [hash, providers] of this.contentProviders.entries()) {
      if (providers.some((p) => p.peerId === peerId)) {
        hashes.push(hash);
      }
    }

    return hashes;
  }

  /**
   * Generic key-value storage for DHT (used by decentralized signaling)
   */
  private kvStore: Map<Hash, { value: string; timestamp: number; ttl: number }> = new Map();

  /**
   * Store arbitrary data in the DHT with a key
   *
   * @param key - Storage key (hash)
   * @param value - Data to store (will be stringified)
   * @param ttl - Time-to-live in milliseconds (default: 60s)
   */
  async put(key: Hash, value: string, ttl: number = 60000): Promise<Result<void, Error>> {
    try {
      this.kvStore.set(key, {
        value,
        timestamp: Date.now(),
        ttl,
      });
      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Retrieve data from the DHT by key
   *
   * @param key - Storage key (hash)
   */
  async get(key: Hash): Promise<Result<string | null, Error>> {
    try {
      const entry = this.kvStore.get(key);
      if (!entry) {
        return ok(null);
      }

      const now = Date.now();
      const age = now - entry.timestamp;

      // Check if expired
      if (age > entry.ttl) {
        this.kvStore.delete(key);
        return ok(null);
      }

      return ok(entry.value);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Delete data from the DHT by key
   *
   * @param key - Storage key (hash)
   */
  async delete(key: Hash): Promise<Result<void, Error>> {
    try {
      this.kvStore.delete(key);
      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Get statistics about the DHT.
   */
  getStats() {
    let totalRoutingEntries = 0;
    for (const entries of this.routingTable.values()) {
      totalRoutingEntries += entries.length;
    }

    return {
      nodeId: this.nodeId,
      bootstrapped: this.bootstrapped,
      routingTableSize: totalRoutingEntries,
      bucketCount: this.routingTable.size,
      contentHashes: this.contentProviders.size,
      totalProviders: Array.from(this.contentProviders.values()).reduce(
        (sum, providers) => sum + providers.length,
        0
      ),
      kvStoreSize: this.kvStore.size,
    };
  }

  /**
   * Shutdown the DHT and cleanup resources.
   */
  shutdown(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = undefined;
    }

    this.routingTable.clear();
    this.contentProviders.clear();
    this.bootstrapped = false;
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  /**
   * Calculate XOR distance between two peer IDs.
   * Used for Kademlia routing.
   */
  private calculateDistance(peerId1: PeerId, peerId2: PeerId): bigint {
    // Simple implementation: convert to hex and XOR
    // In production, use actual peer ID bytes
    const hash1 = this.peerIdToHash(peerId1);
    const hash2 = this.peerIdToHash(peerId2);

    return hash1 ^ hash2;
  }

  /**
   * Convert peer ID to bigint for distance calculation.
   */
  private peerIdToHash(peerId: PeerId): bigint {
    // Simple hash: use first 16 chars of peer ID
    const hex = peerId.slice(0, 16).padEnd(16, '0');
    return BigInt('0x' + hex);
  }

  /**
   * Get the k-bucket ID for a given distance.
   * Bucket ID is the position of the most significant bit.
   */
  private getBucketId(distance: bigint): string {
    if (distance === 0n) return '0';

    let bucketId = 0;
    let d = distance;

    while (d > 1n) {
      d = d >> 1n;
      bucketId++;
    }

    return bucketId.toString();
  }

  /**
   * Add an entry to the routing table.
   */
  private addToRoutingTable(bucketId: string, entry: RoutingEntry): void {
    let bucket = this.routingTable.get(bucketId) || [];

    // Remove if already exists (update)
    bucket = bucket.filter((e) => e.peerId !== entry.peerId);

    // Add to front (most recently seen)
    bucket.unshift(entry);

    // Trim to bucket size
    if (bucket.length > this.config.bucketSize) {
      bucket = bucket.slice(0, this.config.bucketSize);
    }

    this.routingTable.set(bucketId, bucket);
  }

  /**
   * Start periodic DHT refresh.
   * Cleans up stale entries and re-announces content.
   */
  private startRefresh(): void {
    if (this.refreshTimer) return;

    this.refreshTimer = setInterval(() => {
      this.refresh();
    }, this.config.refreshInterval) as unknown as number;
  }

  /**
   * Perform DHT refresh.
   * Removes expired provider records.
   */
  private refresh(): void {
    const now = Date.now();

    // Clean up expired provider records
    for (const [hash, providers] of this.contentProviders.entries()) {
      const active = providers.filter((p) => {
        const age = now - (p.timestamp as number);
        return age < p.ttl;
      });

      if (active.length > 0) {
        this.contentProviders.set(hash, active);
      } else {
        this.contentProviders.delete(hash);
      }
    }

    // TODO: Refresh routing table by pinging peers
    // TODO: Re-announce our content to the network
  }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a new DHT instance.
 *
 * @param nodeId - This node's peer ID
 * @param config - Optional DHT configuration
 * @returns KademliaDHT instance
 *
 * @example
 * ```ts
 * const dht = createDHT('peer-abc123', {
 *   bootstrapNodes: [
 *     { peerId: 'bootstrap1', multiaddr: '/ip4/1.2.3.4/tcp/4001' }
 *   ],
 *   bucketSize: 20,
 * });
 * ```
 */
export function createDHT(
  nodeId: PeerId,
  config?: Partial<DHTConfig>
): KademliaDHT {
  return new KademliaDHT(nodeId, config);
}
