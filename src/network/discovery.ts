/**
 * Peer Discovery
 *
 * Manages peer discovery and maintains an active peer list:
 * - Bootstrap node configuration
 * - Peer announcement and lookup
 * - Active peer list maintenance
 * - Peer reputation tracking
 * - Automatic peer timeout and cleanup
 *
 * Works in conjunction with DHT for content discovery.
 */

import type { PeerId, Address, Timestamp, Hash } from '../catalog/types';
import { timestamp } from '../catalog/types';
import type { PeerInfo, DiscoveryConfig, BootstrapNode } from './types';
import { createDefaultDiscoveryConfig } from './types';
import type { KademliaDHT } from './dht';
import type { SignalingClient } from './signaling';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';

function isWalletAddress(value: string): value is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

// =============================================================================
// PeerDiscovery Class
// =============================================================================

/**
 * Peer discovery and management.
 *
 * @example
 * ```ts
 * const discovery = createPeerDiscovery(dht, {
 *   bootstrapNodes: [{ peerId: 'peer1', multiaddr: '/ip4/...' }],
 *   maxPeers: 50,
 * });
 *
 * await discovery.start();
 * await discovery.announceSelf(myPeerId, myAddress, '/ip4/...');
 *
 * const peers = discovery.getActivePeers();
 * const peer = discovery.getPeer('peer-abc');
 * ```
 */
export class PeerDiscovery {
  private dht: KademliaDHT;
  private config: DiscoveryConfig;
  private peers: Map<PeerId, PeerInfo> = new Map();
  private signaling: SignalingClient | null = null;
  private announceTimer?: number;
  private cleanupTimer?: number;
  private started: boolean = false;

  constructor(dht: KademliaDHT, config?: Partial<DiscoveryConfig>) {
    this.dht = dht;
    this.config = config
      ? { ...createDefaultDiscoveryConfig(), ...config }
      : createDefaultDiscoveryConfig();
  }

  /**
   * Attach a signaling client for network-wide peer announcements.
   */
  attachSignaling(signaling: SignalingClient): void {
    this.signaling = signaling;
  }

  /**
   * Start the discovery service.
   * Initializes bootstrap peers and starts periodic announcements.
   */
  async start(): Promise<Result<void, Error>> {
    if (this.started) {
      return ok(undefined);
    }

    try {
      // Add bootstrap nodes as initial peers
      const now = timestamp(Date.now());
      for (const node of this.config.bootstrapNodes) {
        this.peers.set(node.peerId, {
          id: node.peerId,
          address: node.address || ('' as Address), // Bootstrap nodes might not have address
          multiaddr: node.multiaddr,
          lastSeen: now,
          state: 'disconnected',
          transferCount: 0,
          reputation: 50, // Bootstrap nodes start with neutral reputation
        });
      }

      this.started = true;

      // Start periodic cleanup
      this.startCleanup();

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Announce this peer to the network.
   * Should be called periodically to maintain presence.
   *
   * Uses signaling server when available for network-wide announcements.
   *
   * @param peerId - This peer's ID
   * @param address - This peer's wallet address
   * @param multiaddr - This peer's connection address
   * @param contentHashes - Optional content hashes this peer serves
   */
  async announceSelf(
    peerId: PeerId,
    address: Address,
    multiaddr: string,
    contentHashes?: Hash[]
  ): Promise<Result<void, Error>> {
    try {
      const now = timestamp(Date.now());

      // Update our own info locally
      this.peers.set(peerId, {
        id: peerId,
        address,
        multiaddr,
        lastSeen: now,
        state: 'connected',
        transferCount: 0,
        reputation: 100, // We trust ourselves
      });

      // Announce to signaling server if connected
      if (this.signaling?.isReady()) {
        // The register message already announced us, but we can announce new content
        if (contentHashes && contentHashes.length > 0) {
          for (const hash of contentHashes) {
            this.signaling.announce(hash);
          }
        }
        console.log('[Discovery] Announced self to signaling server:', peerId.slice(0, 8));
      }

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Discover peers that might have specific content.
   * Uses DHT to find providers.
   *
   * @param contentHash - Hash of content to find peers for
   */
  async discoverPeers(contentHash: string | Hash): Promise<Result<PeerInfo[], Error>> {
    try {
      // Query DHT for providers
      const providersResult = await this.dht.findProviders(contentHash as Hash);

      if (!providersResult.ok) {
        return err(providersResult.error);
      }

      const peerInfos: PeerInfo[] = [];

      for (const peerId of providersResult.value) {
        // Get or create peer info
        let peerInfo = this.peers.get(peerId);

        if (!peerInfo) {
          // New peer discovered
          const providerRecord = this.dht.getProvider(contentHash as Hash, peerId);

          if (providerRecord) {
            const walletAddress = isWalletAddress(providerRecord.peerAddress)
              ? (providerRecord.peerAddress as Address)
              : ('' as Address);
            peerInfo = {
              id: peerId,
              address: walletAddress,
              multiaddr: walletAddress ? '' : providerRecord.peerAddress,
              lastSeen: providerRecord.timestamp,
              state: 'disconnected',
              transferCount: 0,
              reputation: 50, // New peers start with neutral reputation
            };

            this.peers.set(peerId, peerInfo);
          }
        }

        if (peerInfo) {
          peerInfos.push(peerInfo);
        }
      }

      return ok(peerInfos);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Add or update a peer.
   */
  addPeer(peerInfo: PeerInfo): void {
    this.peers.set(peerInfo.id, {
      ...peerInfo,
      lastSeen: timestamp(Date.now()),
    });
  }

  /**
   * Update peer information.
   */
  updatePeer(peerId: PeerId, updates: Partial<PeerInfo>): Result<void, Error> {
    const peer = this.peers.get(peerId);

    if (!peer) {
      return err(new Error(`Peer not found: ${peerId}`));
    }

    this.peers.set(peerId, {
      ...peer,
      ...updates,
      lastSeen: timestamp(Date.now()),
    });

    return ok(undefined);
  }

  /**
   * Get information about a specific peer.
   */
  getPeer(peerId: PeerId): PeerInfo | undefined {
    return this.peers.get(peerId);
  }

  /**
   * Get all active peers.
   * Active means: seen recently and meets minimum reputation.
   */
  getActivePeers(): PeerInfo[] {
    const now = Date.now();
    const peers: PeerInfo[] = [];

    for (const peer of this.peers.values()) {
      const age = now - (peer.lastSeen as number);

      if (
        age < this.config.peerTimeout &&
        peer.reputation >= this.config.minReputation
      ) {
        peers.push(peer);
      }
    }

    // Sort by reputation (descending)
    peers.sort((a, b) => b.reputation - a.reputation);

    // Limit to maxPeers
    return peers.slice(0, this.config.maxPeers);
  }

  /**
   * Get peers by connection state.
   */
  getPeersByState(state: PeerInfo['state']): PeerInfo[] {
    const peers: PeerInfo[] = [];

    for (const peer of this.peers.values()) {
      if (peer.state === state) {
        peers.push(peer);
      }
    }

    return peers;
  }

  /**
   * Record a successful transfer with a peer.
   * Increases reputation.
   */
  recordSuccessfulTransfer(peerId: PeerId): Result<void, Error> {
    const peer = this.peers.get(peerId);

    if (!peer) {
      return err(new Error(`Peer not found: ${peerId}`));
    }

    this.peers.set(peerId, {
      ...peer,
      transferCount: peer.transferCount + 1,
      reputation: Math.min(100, peer.reputation + 1), // Max 100
      lastSeen: timestamp(Date.now()),
    });

    return ok(undefined);
  }

  /**
   * Record a failed transfer with a peer.
   * Decreases reputation.
   */
  recordFailedTransfer(peerId: PeerId): Result<void, Error> {
    const peer = this.peers.get(peerId);

    if (!peer) {
      return err(new Error(`Peer not found: ${peerId}`));
    }

    this.peers.set(peerId, {
      ...peer,
      reputation: Math.max(0, peer.reputation - 5), // Failures hurt more
      lastSeen: timestamp(Date.now()),
    });

    return ok(undefined);
  }

  /**
   * Remove a peer from the list.
   */
  removePeer(peerId: PeerId): void {
    this.peers.delete(peerId);
  }

  /**
   * Get statistics about the discovery service.
   */
  getStats() {
    const active = this.getActivePeers();
    const connected = this.getPeersByState('connected');

    return {
      totalPeers: this.peers.size,
      activePeers: active.length,
      connectedPeers: connected.length,
      avgReputation:
        active.reduce((sum, p) => sum + p.reputation, 0) / active.length || 0,
    };
  }

  /**
   * Stop the discovery service and cleanup resources.
   */
  stop(): void {
    if (this.announceTimer) {
      clearInterval(this.announceTimer);
      this.announceTimer = undefined;
    }

    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }

    this.peers.clear();
    this.started = false;
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  /**
   * Start periodic cleanup of stale peers.
   */
  private startCleanup(): void {
    if (this.cleanupTimer) return;

    // Run cleanup every 5 minutes
    this.cleanupTimer = setInterval(() => {
      this.cleanup();
    }, 300000) as unknown as number;
  }

  /**
   * Remove stale peers that haven't been seen recently.
   */
  private cleanup(): void {
    const now = Date.now();
    const toRemove: PeerId[] = [];

    for (const [peerId, peer] of this.peers.entries()) {
      const age = now - (peer.lastSeen as number);

      if (age > this.config.peerTimeout * 2) {
        // Double timeout before removal
        toRemove.push(peerId);
      }
    }

    for (const peerId of toRemove) {
      this.peers.delete(peerId);
    }
  }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a new peer discovery instance.
 *
 * @param dht - DHT instance for content discovery
 * @param config - Optional discovery configuration
 * @returns PeerDiscovery instance
 *
 * @example
 * ```ts
 * const dht = createDHT('my-peer-id');
 * const discovery = createPeerDiscovery(dht, {
 *   bootstrapNodes: [
 *     { peerId: 'bootstrap1', multiaddr: '/ip4/1.2.3.4/tcp/4001' }
 *   ],
 *   maxPeers: 50,
 *   minReputation: 20,
 * });
 *
 * await discovery.start();
 * ```
 */
export function createPeerDiscovery(
  dht: KademliaDHT,
  config?: Partial<DiscoveryConfig>
): PeerDiscovery {
  return new PeerDiscovery(dht, config);
}
