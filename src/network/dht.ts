/**
 * Kademlia-style DHT for Peer and Content Discovery
 *
 * Implements a simplified Kademlia Distributed Hash Table for:
 * - Announcing content availability (hash -> [PeerId] mapping)
 * - Finding peers that have specific content
 * - Bootstrap node discovery
 * - Periodic refresh to maintain routing table
 */

import type { PeerId, Hash, Timestamp } from '../catalog/types';
import { timestamp } from '../catalog/types';
import type { DHTConfig, DataAnnouncement, BootstrapNode } from './types';
import { createDefaultDHTConfig } from './types';
import type { Result } from '../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../lib/result';

// =============================================================================
// DHT Message Types
// =============================================================================

export type DHTMessageType =
  | 'FIND_NODE'       // Find k closest nodes to a target
  | 'FIND_NODE_RESP'  // Response with closest nodes
  | 'FIND_VALUE'      // Find providers for content
  | 'FIND_VALUE_RESP' // Response with providers
  | 'STORE'           // Store provider announcement
  | 'STORE_ACK'       // Acknowledge storage
  | 'PING'            // Liveness check
  | 'PONG';           // Ping response

export interface DHTMessage {
  type: DHTMessageType;
  requestId: string;
  from: PeerId;
  target?: Hash | PeerId;
  nodes?: Array<{ peerId: PeerId; multiaddr: string }>;
  providers?: Array<{ peerId: PeerId; peerAddress: string }>;
  contentHash?: Hash;
  peerAddress?: string;
  timestamp: number;
}

/**
 * Callback type for sending messages to peers.
 */
export type SendMessageFn = (peerId: PeerId, message: DHTMessage) => Promise<boolean>;

/**
 * Callback for peer connection status.
 */
export type IsPeerConnectedFn = (peerId: PeerId) => boolean;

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
  /** Wallet address when available; otherwise a peer contact identifier. */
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

  // Callbacks for network communication
  private sendMessage?: SendMessageFn;
  private isPeerConnected?: IsPeerConnectedFn;

  // Pending requests for async responses
  private pendingRequests: Map<string, {
    resolve: (msg: DHTMessage) => void;
    reject: (err: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }> = new Map();

  // Our own announced content for re-announcement
  private ownAnnouncements: Map<Hash, { peerAddress: string; ttl: number }> = new Map();

  constructor(nodeId: PeerId, config?: Partial<DHTConfig>) {
    this.nodeId = nodeId;
    this.config = config
      ? { ...createDefaultDHTConfig(), ...config }
      : createDefaultDHTConfig();
    this.routingTable = new Map();
    this.contentProviders = new Map();
  }

  /**
   * Set the message sending callback.
   * Must be called before bootstrap for full P2P functionality.
   */
  setSendMessage(fn: SendMessageFn): void {
    this.sendMessage = fn;
  }

  /**
   * Set the peer connection check callback.
   */
  setIsPeerConnected(fn: IsPeerConnectedFn): void {
    this.isPeerConnected = fn;
  }

  /**
   * Handle incoming DHT message from a peer.
   */
  async handleMessage(message: DHTMessage): Promise<DHTMessage | null> {
    // Update routing table with sender
    const distance = this.calculateDistance(this.nodeId, message.from);
    const bucketId = this.getBucketId(distance);
    this.addToRoutingTable(bucketId, {
      peerId: message.from,
      multiaddr: '', // Will be updated if FIND_NODE response
      lastSeen: timestamp(Date.now()),
      distance,
    });

    switch (message.type) {
      case 'PING':
        return this.createMessage('PONG', message.requestId);

      case 'PONG':
      case 'FIND_NODE_RESP':
      case 'FIND_VALUE_RESP':
      case 'STORE_ACK':
        // Handle as response to pending request
        this.handleResponse(message);
        return null;

      case 'FIND_NODE':
        return this.handleFindNode(message);

      case 'FIND_VALUE':
        return this.handleFindValue(message);

      case 'STORE':
        return this.handleStore(message);

      default:
        return null;
    }
  }

  private handleFindNode(message: DHTMessage): DHTMessage {
    const target = message.target as PeerId;
    const closest = this.findClosestNodes(target, this.config.bucketSize);

    return this.createMessage('FIND_NODE_RESP', message.requestId, {
      nodes: closest.map(e => ({ peerId: e.peerId, multiaddr: e.multiaddr })),
    });
  }

  private handleFindValue(message: DHTMessage): DHTMessage {
    const contentHash = message.contentHash as Hash;
    const providers = this.contentProviders.get(contentHash) || [];
    const now = Date.now();

    // Filter active providers
    const active = providers.filter(p => {
      const age = now - (p.timestamp as number);
      return age < p.ttl;
    });

    if (active.length > 0) {
      return this.createMessage('FIND_VALUE_RESP', message.requestId, {
        providers: active.map(p => ({ peerId: p.peerId, peerAddress: p.peerAddress })),
        contentHash,
      });
    }

    // No providers, return closest nodes instead
    const closest = this.findClosestNodes(contentHash as unknown as PeerId, this.config.bucketSize);
    return this.createMessage('FIND_VALUE_RESP', message.requestId, {
      nodes: closest.map(e => ({ peerId: e.peerId, multiaddr: e.multiaddr })),
      contentHash,
    });
  }

  private handleStore(message: DHTMessage): DHTMessage {
    const { contentHash, from, peerAddress } = message;
    if (contentHash && peerAddress) {
      const providers = this.contentProviders.get(contentHash) || [];
      const filtered = providers.filter(p => p.peerId !== from);
      filtered.push({
        peerId: from,
        peerAddress,
        timestamp: timestamp(Date.now()),
        ttl: this.config.announceTTL,
      });
      this.contentProviders.set(contentHash, filtered);
    }

    return this.createMessage('STORE_ACK', message.requestId);
  }

  private handleResponse(message: DHTMessage): void {
    const pending = this.pendingRequests.get(message.requestId);
    if (pending) {
      clearTimeout(pending.timeout);
      this.pendingRequests.delete(message.requestId);
      pending.resolve(message);
    }
  }

  private createMessage(type: DHTMessageType, requestId?: string, extra?: Partial<DHTMessage>): DHTMessage {
    return {
      type,
      requestId: requestId || crypto.randomUUID(),
      from: this.nodeId,
      timestamp: Date.now(),
      ...extra,
    };
  }

  private async sendRequest(peerId: PeerId, message: DHTMessage, timeoutMs = 10000): Promise<DHTMessage | null> {
    if (!this.sendMessage) return null;

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(message.requestId);
        resolve(null); // Timeout returns null, not error
      }, timeoutMs);

      this.pendingRequests.set(message.requestId, { resolve, reject, timeout });

      this.sendMessage!(peerId, message).then(sent => {
        if (!sent) {
          clearTimeout(timeout);
          this.pendingRequests.delete(message.requestId);
          resolve(null);
        }
      }).catch(() => {
        clearTimeout(timeout);
        this.pendingRequests.delete(message.requestId);
        resolve(null);
      });
    });
  }

  /**
   * Find k closest nodes to a target.
   */
  private findClosestNodes(target: PeerId, k: number): RoutingEntry[] {
    const allNodes: RoutingEntry[] = [];

    for (const entries of this.routingTable.values()) {
      for (const entry of entries) {
        const dist = this.calculateDistance(target, entry.peerId);
        allNodes.push({ ...entry, distance: dist });
      }
    }

    // Sort by distance and return top k
    allNodes.sort((a, b) => (a.distance < b.distance ? -1 : a.distance > b.distance ? 1 : 0));
    return allNodes.slice(0, k);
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
      // Add bootstrap nodes to routing table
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

      // If we have send capability, do a FIND_NODE lookup on ourselves
      // to populate routing table with nearby peers
      if (this.sendMessage) {
        await this.iterativeFindNode(this.nodeId);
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
   * Iterative FIND_NODE lookup.
   * Queries progressively closer nodes to find the k closest to target.
   */
  private async iterativeFindNode(target: PeerId): Promise<RoutingEntry[]> {
    const queried = new Set<PeerId>();
    let closest = this.findClosestNodes(target, this.config.bucketSize);

    for (let round = 0; round < 3; round++) { // Max 3 rounds
      const toQuery = closest
        .filter(e => !queried.has(e.peerId))
        .slice(0, this.config.alpha);

      if (toQuery.length === 0) break;

      const responses = await Promise.all(
        toQuery.map(async entry => {
          queried.add(entry.peerId);
          const msg = this.createMessage('FIND_NODE', undefined, { target });
          return this.sendRequest(entry.peerId, msg);
        })
      );

      // Collect new nodes from responses
      for (const resp of responses) {
        if (resp?.nodes) {
          for (const node of resp.nodes) {
            const distance = this.calculateDistance(this.nodeId, node.peerId);
            const bucketId = this.getBucketId(distance);
            this.addToRoutingTable(bucketId, {
              peerId: node.peerId,
              multiaddr: node.multiaddr,
              lastSeen: timestamp(Date.now()),
              distance,
            });
          }
        }
      }

      // Update closest list
      closest = this.findClosestNodes(target, this.config.bucketSize);
    }

    return closest;
  }

  /**
   * Announce that this node has content with the given hash.
   * Stores the announcement in the DHT for other peers to discover.
   *
   * @param contentHash - SHA-256 hash of the content
   * @param peerId - ID of the peer announcing
   * @param peerAddress - Wallet address when available; otherwise a peer contact identifier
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

      // Track our own announcements for re-announcement
      if (peerId === this.nodeId) {
        this.ownAnnouncements.set(contentHash, { peerAddress, ttl: this.config.announceTTL });
      }

      // Propagate announcement to closest nodes in DHT
      if (this.sendMessage) {
        const closest = this.findClosestNodes(contentHash as unknown as PeerId, this.config.bucketSize);
        const msg = this.createMessage('STORE', undefined, {
          contentHash,
          peerAddress,
        });

        // Send to alpha closest nodes in parallel
        await Promise.all(
          closest.slice(0, this.config.alpha).map(entry =>
            this.sendRequest(entry.peerId, msg, 5000).catch(() => null)
          )
        );
      }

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
      let providers = this.contentProviders.get(contentHash) || [];
      const now = Date.now();

      // Filter out expired announcements
      let active = providers.filter((p) => {
        const age = now - (p.timestamp as number);
        return age < p.ttl;
      });

      // Update the map with filtered providers
      if (active.length > 0) {
        this.contentProviders.set(contentHash, active);
      } else {
        this.contentProviders.delete(contentHash);
      }

      // Query other DHT nodes if we don't have enough local providers
      if (active.length < this.config.maxProviders && this.sendMessage) {
        const remoteProviders = await this.iterativeFindValue(contentHash);

        // Merge remote providers with local
        for (const rp of remoteProviders) {
          if (!active.some(p => p.peerId === rp.peerId)) {
            active.push({
              peerId: rp.peerId,
              peerAddress: rp.peerAddress,
              timestamp: timestamp(now),
              ttl: this.config.announceTTL,
            });
          }
        }

        // Update cache with merged providers
        if (active.length > 0) {
          this.contentProviders.set(contentHash, active);
        }
      }

      const peerIds = active
        .slice(0, this.config.maxProviders)
        .map((p) => p.peerId);

      return ok(peerIds);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Iterative FIND_VALUE lookup.
   * Queries progressively closer nodes to find providers.
   */
  private async iterativeFindValue(contentHash: Hash): Promise<Array<{ peerId: PeerId; peerAddress: string }>> {
    const queried = new Set<PeerId>();
    const foundProviders: Array<{ peerId: PeerId; peerAddress: string }> = [];
    let closest = this.findClosestNodes(contentHash as unknown as PeerId, this.config.bucketSize);

    for (let round = 0; round < 3 && foundProviders.length < this.config.maxProviders; round++) {
      const toQuery = closest
        .filter(e => !queried.has(e.peerId))
        .slice(0, this.config.alpha);

      if (toQuery.length === 0) break;

      const responses = await Promise.all(
        toQuery.map(async entry => {
          queried.add(entry.peerId);
          const msg = this.createMessage('FIND_VALUE', undefined, { contentHash });
          return this.sendRequest(entry.peerId, msg);
        })
      );

      for (const resp of responses) {
        if (!resp) continue;

        // If we got providers, add them
        if (resp.providers && resp.providers.length > 0) {
          for (const p of resp.providers) {
            if (!foundProviders.some(fp => fp.peerId === p.peerId)) {
              foundProviders.push(p);
            }
          }
        }

        // If we got closer nodes, add them
        if (resp.nodes) {
          for (const node of resp.nodes) {
            const distance = this.calculateDistance(this.nodeId, node.peerId);
            const bucketId = this.getBucketId(distance);
            this.addToRoutingTable(bucketId, {
              peerId: node.peerId,
              multiaddr: node.multiaddr,
              lastSeen: timestamp(Date.now()),
              distance,
            });
          }
        }
      }

      // Update closest list for next round
      closest = this.findClosestNodes(contentHash as unknown as PeerId, this.config.bucketSize);
    }

    return foundProviders;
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
   * Query data from the DHT by key prefix
   *
   * Used for pattern-based lookups like signaling messages.
   * Automatically cleans up expired entries during iteration.
   *
   * @param prefix - Key prefix to match (e.g., 'signal/peer-xyz/from/')
   * @returns Array of matching key-value pairs
   */
  async queryByPrefix(prefix: string): Promise<Result<Array<{ key: Hash; value: string }>, Error>> {
    try {
      const results: Array<{ key: Hash; value: string }> = [];
      const now = Date.now();
      const expiredKeys: Hash[] = [];

      for (const [key, entry] of this.kvStore.entries()) {
        // Check if key matches prefix
        if (!key.startsWith(prefix)) {
          continue;
        }

        // Check if expired
        const age = now - entry.timestamp;
        if (age > entry.ttl) {
          expiredKeys.push(key);
          continue;
        }

        // Include non-expired entries
        results.push({
          key,
          value: entry.value,
        });
      }

      // Clean up expired entries
      for (const key of expiredKeys) {
        this.kvStore.delete(key);
      }

      return ok(results);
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

    // Clear all pending request timeouts to prevent post-shutdown firing
    for (const req of this.pendingRequests.values()) {
      clearTimeout(req.timeout);
    }
    this.pendingRequests.clear();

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
   * Removes expired provider records, pings stale peers, re-announces content.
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

    // Clean up expired KV store entries
    for (const [key, entry] of this.kvStore.entries()) {
      const age = now - entry.timestamp;
      if (age > entry.ttl) {
        this.kvStore.delete(key);
      }
    }

    // Refresh routing table by pinging stale peers
    if (this.sendMessage) {
      this.refreshRoutingTable().catch(console.error);
    }

    // Re-announce our content to the network
    if (this.sendMessage && this.ownAnnouncements.size > 0) {
      this.reannounceContent().catch(console.error);
    }
  }

  /**
   * Ping stale peers in the routing table to verify liveness.
   * Removes peers that don't respond.
   */
  private async refreshRoutingTable(): Promise<void> {
    const now = Date.now();
    const staleThreshold = this.config.refreshInterval / 2; // Ping if not seen in half refresh interval

    for (const [bucketId, entries] of this.routingTable.entries()) {
      const toRemove: PeerId[] = [];

      for (const entry of entries) {
        const age = now - (entry.lastSeen as number);

        // Skip recently seen peers
        if (age < staleThreshold) continue;

        // Check if peer is connected (use callback if available)
        if (this.isPeerConnected && this.isPeerConnected(entry.peerId)) {
          // Update last seen
          entry.lastSeen = timestamp(now);
          continue;
        }

        // Ping the peer
        const msg = this.createMessage('PING');
        const response = await this.sendRequest(entry.peerId, msg, 5000);

        if (response?.type === 'PONG') {
          entry.lastSeen = timestamp(now);
        } else {
          toRemove.push(entry.peerId);
        }
      }

      // Remove unresponsive peers
      if (toRemove.length > 0) {
        const filtered = entries.filter(e => !toRemove.includes(e.peerId));
        if (filtered.length > 0) {
          this.routingTable.set(bucketId, filtered);
        } else {
          this.routingTable.delete(bucketId);
        }
      }
    }
  }

  /**
   * Re-announce our content to the network.
   */
  private async reannounceContent(): Promise<void> {
    for (const [contentHash, info] of this.ownAnnouncements.entries()) {
      // Re-announce to closest nodes
      const closest = this.findClosestNodes(contentHash as unknown as PeerId, this.config.bucketSize);
      const msg = this.createMessage('STORE', undefined, {
        contentHash,
        peerAddress: info.peerAddress,
      });

      await Promise.all(
        closest.slice(0, this.config.alpha).map(entry =>
          this.sendRequest(entry.peerId, msg, 5000).catch(() => null)
        )
      );
    }
  }

  /**
   * Manually trigger a routing table refresh.
   */
  async manualRefresh(): Promise<void> {
    this.refresh();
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
