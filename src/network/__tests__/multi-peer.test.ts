/**
 * Multi-Peer Integration Tests
 *
 * These tests verify P2P communication between multiple peers.
 * They require the signaling server to be running.
 *
 * Run the signaling server first:
 *   npm run signaling
 *
 * Then run these tests in a browser environment that supports WebRTC.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// In-memory signaling server for testing.
// Stores registered peers, content announcements, and relays messages.
const signalingServer = {
  peers: new Map<string, { ws: any; peerId: string | null }>(),
  contentProviders: new Map<string, Set<string>>(), // contentHash -> Set<peerId>

  addClient(ws: any): void {
    const id = Math.random().toString(36).slice(2);
    (ws as any).__serverId = id;
    this.peers.set(id, { ws, peerId: null });
  },

  removeClient(ws: any): void {
    const id = (ws as any).__serverId;
    const entry = this.peers.get(id);
    if (!entry) return;
    const disconnectedPeerId = entry.peerId;
    this.peers.delete(id);

    // Remove content announcements for this peer
    if (disconnectedPeerId) {
      for (const [hash, providers] of this.contentProviders) {
        providers.delete(disconnectedPeerId);
        if (providers.size === 0) this.contentProviders.delete(hash);
      }
      // Notify other registered peers
      for (const other of this.peers.values()) {
        if (other.peerId && other.ws !== ws) {
          other.ws.receiveMessage(JSON.stringify({
            type: 'peer-disconnected',
            peerId: disconnectedPeerId,
          }));
        }
      }
    }
  },

  handleMessage(ws: any, data: string): void {
    let msg: any;
    try { msg = JSON.parse(data); } catch { return; }
    const id = (ws as any).__serverId;
    const entry = this.peers.get(id);
    if (!entry) return;

    switch (msg.type) {
      case 'register': {
        entry.peerId = msg.peerId;
        // Register any initial content hashes
        if (msg.contentHashes?.length) {
          for (const hash of msg.contentHashes) {
            if (!this.contentProviders.has(hash)) {
              this.contentProviders.set(hash, new Set());
            }
            this.contentProviders.get(hash)!.add(msg.peerId);
          }
        }
        ws.receiveMessage(JSON.stringify({ type: 'registered', peerId: msg.peerId }));
        break;
      }
      case 'announce': {
        if (!this.contentProviders.has(msg.contentHash)) {
          this.contentProviders.set(msg.contentHash, new Set());
        }
        this.contentProviders.get(msg.contentHash)!.add(entry.peerId ?? msg.peerId);
        break;
      }
      case 'find-providers': {
        const providers = [...(this.contentProviders.get(msg.contentHash) ?? [])];
        ws.receiveMessage(JSON.stringify({
          type: 'providers',
          contentHash: msg.contentHash,
          providers,
        }));
        break;
      }
      case 'offer':
      case 'answer':
      case 'ice-candidate': {
        // Relay to target peer
        for (const other of this.peers.values()) {
          if (other.peerId === msg.to) {
            other.ws.receiveMessage(JSON.stringify({ ...msg, from: entry.peerId }));
            break;
          }
        }
        break;
      }
    }
  },

  reset(): void {
    this.peers.clear();
    this.contentProviders.clear();
  },
};

// Stub WebSocket for Node test environment (SignalingClient uses `new WebSocket(url)`)
beforeAll(() => {
  signalingServer.reset();

  vi.stubGlobal('WebSocket', class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    url: string;
    readyState: number = 0; // CONNECTING
    onopen: ((event: Event) => void) | null = null;
    onclose: ((event: CloseEvent) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;

    constructor(url: string) {
      this.url = url;
      signalingServer.addClient(this);
      // Simulate successful connection
      Promise.resolve().then(() => {
        this.readyState = 1; // OPEN
        this.onopen?.(new Event('open'));
      });
    }

    send(data: string): void {
      if (this.readyState === 1) {
        signalingServer.handleMessage(this, data);
      }
    }

    // Called by signalingServer to deliver messages to this client
    receiveMessage(data: string): void {
      if (this.readyState === 1 && this.onmessage) {
        this.onmessage(new MessageEvent('message', { data }));
      }
    }

    close(_code?: number, _reason?: string): void {
      if (this.readyState !== 3) {
        signalingServer.removeClient(this);
        this.readyState = 3; // CLOSED
        this.onclose?.({ code: 1000, reason: 'Normal closure' } as CloseEvent);
      }
    }
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

import type { Hash, PeerId, Address, FeedId } from '../../catalog/types';
import { address, feedId as createFeedId } from '../../catalog/types';
import { createDHT, type KademliaDHT } from '../dht';
import { createPeerDiscovery, type PeerDiscovery } from '../discovery';
import {
  createSignalingClient,
  type SignalingClient,
} from '../signaling';
import { sha256 } from '../../catalog/attestation';

// =============================================================================
// Test Helpers
// =============================================================================

const SIGNALING_URL = 'ws://localhost:8080';

function createTestPeerId(): PeerId {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return Array.from(array)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('') as PeerId;
}

function createTestAddress(): Address {
  const hex = Array.from({ length: 40 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return address(`0x${hex}`);
}

async function createTestHash(data: string): Promise<Hash> {
  return (await sha256(data)) as Hash;
}

/**
 * Create a peer with DHT, Discovery, and Signaling connected.
 */
interface TestPeer {
  id: PeerId;
  address: Address;
  dht: KademliaDHT;
  discovery: PeerDiscovery;
  signaling: SignalingClient;
  cleanup: () => void;
}

async function createTestPeer(
  id?: PeerId,
  waitForRegistration = true
): Promise<TestPeer> {
  const peerId = id || createTestPeerId();
  const peerAddress = createTestAddress();

  const dht = createDHT(peerId);
  await dht.bootstrap();

  const discovery = createPeerDiscovery(dht);
  await discovery.start();

  const signaling = createSignalingClient(SIGNALING_URL, {
    onError: (err) => console.error(`[Peer ${peerId.slice(0, 8)}] Error:`, err),
  });

  const connectResult = await signaling.connect();
  if (!connectResult.ok) {
    throw new Error(`Failed to connect peer ${peerId.slice(0, 8)}: ${connectResult.error.message}`);
  }

  if (waitForRegistration) {
    const registerResult = await signaling.register(peerId, []);
    if (!registerResult.ok) {
      throw new Error(`Failed to register peer ${peerId.slice(0, 8)}: ${registerResult.error.message}`);
    }
  }

  discovery.attachSignaling(signaling);

  return {
    id: peerId,
    address: peerAddress,
    dht,
    discovery,
    signaling,
    cleanup: () => {
      signaling.close();
      discovery.stop();
      dht.shutdown();
    },
  };
}

async function waitForCondition(
  condition: () => boolean,
  timeoutMs = 5000,
  intervalMs = 100
): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timeout waiting for condition');
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

// =============================================================================
// Connection Tests
// =============================================================================

describe('Connection Tests', () => {
  it('Multi-Peer: Two peers can connect to signaling server', async () => {
    const peer1 = await createTestPeer();
    const peer2 = await createTestPeer();

    try {
      expect(peer1.signaling.isReady()).toBe(true);
      expect(peer2.signaling.isReady()).toBe(true);
      expect(peer1.id !== peer2.id).toBe(true);
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });

  it('Multi-Peer: Three peers register simultaneously', async () => {
    const peers: TestPeer[] = [];

    try {
      // Create 3 peers in parallel
      const peerPromises = [
        createTestPeer(),
        createTestPeer(),
        createTestPeer(),
      ];
      peers.push(...(await Promise.all(peerPromises)));

      expect(peers.every((p) => p.signaling.isReady())).toBe(true);

      const uniqueIds = new Set(peers.map((p) => p.id));
      expect(uniqueIds.size).toBe(3);
    } finally {
      peers.forEach((p) => p.cleanup());
    }
  });
});

// =============================================================================
// Content Discovery Tests
// =============================================================================

describe('Content Discovery Tests', () => {
  it('Multi-Peer: Peer can announce and find content', async () => {
    const peer1 = await createTestPeer();
    const peer2 = await createTestPeer();

    try {
      const contentHash = await createTestHash('shared content');

      // Peer 1 announces content
      peer1.signaling.announce(contentHash);
      await peer1.dht.announce(contentHash, peer1.id, 'local:test');

      // Wait a bit for announcement to propagate
      await new Promise((r) => setTimeout(r, 500));

      // Peer 2 finds providers via signaling
      const providersResult = await peer2.signaling.findProviders(contentHash);
      expect(providersResult.ok).toBe(true);
      if (!providersResult.ok) throw new Error('unreachable');

      expect(providersResult.value.includes(peer1.id)).toBe(true);
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });

  it('Multi-Peer: Multiple providers for same content', async () => {
    const peers = await Promise.all([
      createTestPeer(),
      createTestPeer(),
      createTestPeer(),
    ]);

    try {
      const contentHash = await createTestHash('popular content');

      // All peers announce the same content
      for (const peer of peers) {
        peer.signaling.announce(contentHash);
        await peer.dht.announce(contentHash, peer.id, 'local:test');
      }

      await new Promise((r) => setTimeout(r, 500));

      // Create a new peer to search
      const searcher = await createTestPeer();

      try {
        const result = await searcher.signaling.findProviders(contentHash);
        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error('unreachable');

        expect(result.value.length).toBe(3);
      } finally {
        searcher.cleanup();
      }
    } finally {
      peers.forEach((p) => p.cleanup());
    }
  });

  it('Multi-Peer: Content not found returns empty array', async () => {
    const peer = await createTestPeer();

    try {
      const nonexistentHash = await createTestHash('nonexistent-' + Date.now());

      const result = await peer.signaling.findProviders(nonexistentHash);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('unreachable');

      expect(result.value.length).toBe(0);
    } finally {
      peer.cleanup();
    }
  });
});

// =============================================================================
// Signaling Exchange Tests
// =============================================================================

describe('Signaling Exchange Tests', () => {
  it('Multi-Peer: SDP offer is relayed between peers', async () => {
    let offerReceived = false;
    let receivedFrom: PeerId | null = null;

    const peer1 = await createTestPeer();

    // Create peer2 with offer handler
    const peer2Id = createTestPeerId();
    const peer2Address = createTestAddress();
    const dht2 = createDHT(peer2Id);
    await dht2.bootstrap();
    const discovery2 = createPeerDiscovery(dht2);
    await discovery2.start();

    const signaling2 = createSignalingClient(SIGNALING_URL, {
      onOffer: (from, sdp) => {
        offerReceived = true;
        receivedFrom = from;
        console.log(`  [Test] Peer 2 received offer from ${from.slice(0, 8)}`);
      },
    });

    await signaling2.connect();
    await signaling2.register(peer2Id, []);

    const peer2: TestPeer = {
      id: peer2Id,
      address: peer2Address,
      dht: dht2,
      discovery: discovery2,
      signaling: signaling2,
      cleanup: () => {
        signaling2.close();
        discovery2.stop();
        dht2.shutdown();
      },
    };

    try {
      // Peer 1 sends offer to peer 2
      peer1.signaling.sendOffer(peer2.id, 'test-sdp-offer-content');

      // Wait for relay
      await waitForCondition(() => offerReceived, 3000);

      expect(offerReceived).toBe(true);
      expect(receivedFrom).toBe(peer1.id);
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });

  it('Multi-Peer: SDP answer is relayed back', async () => {
    let answerReceived = false;
    let receivedSdp: string | null = null;

    // Create peer1 with answer handler
    const peer1Id = createTestPeerId();
    const dht1 = createDHT(peer1Id);
    await dht1.bootstrap();
    const discovery1 = createPeerDiscovery(dht1);
    await discovery1.start();

    const signaling1 = createSignalingClient(SIGNALING_URL, {
      onAnswer: (from, sdp) => {
        answerReceived = true;
        receivedSdp = sdp;
      },
    });

    await signaling1.connect();
    await signaling1.register(peer1Id, []);

    const peer1: TestPeer = {
      id: peer1Id,
      address: createTestAddress(),
      dht: dht1,
      discovery: discovery1,
      signaling: signaling1,
      cleanup: () => {
        signaling1.close();
        discovery1.stop();
        dht1.shutdown();
      },
    };

    const peer2 = await createTestPeer();

    try {
      // Peer 2 sends answer to peer 1
      const testAnswerSdp = 'test-sdp-answer-' + Date.now();
      peer2.signaling.sendAnswer(peer1.id, testAnswerSdp);

      await waitForCondition(() => answerReceived, 3000);

      expect(answerReceived).toBe(true);
      expect(receivedSdp).toBe(testAnswerSdp);
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });

  it('Multi-Peer: ICE candidates are relayed', async () => {
    const state = {
      candidateReceived: false,
      receivedCandidate: null as RTCIceCandidateInit | null,
    };

    // Create peer1 with ICE handler
    const peer1Id = createTestPeerId();
    const dht1 = createDHT(peer1Id);
    await dht1.bootstrap();
    const discovery1 = createPeerDiscovery(dht1);
    await discovery1.start();

    const signaling1 = createSignalingClient(SIGNALING_URL, {
      onIceCandidate: (from, candidate) => {
        state.candidateReceived = true;
        state.receivedCandidate = candidate;
      },
    });

    await signaling1.connect();
    await signaling1.register(peer1Id, []);

    const peer1: TestPeer = {
      id: peer1Id,
      address: createTestAddress(),
      dht: dht1,
      discovery: discovery1,
      signaling: signaling1,
      cleanup: () => {
        signaling1.close();
        discovery1.stop();
        dht1.shutdown();
      },
    };

    const peer2 = await createTestPeer();

    try {
      const testCandidate: RTCIceCandidateInit = {
        candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 54321 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      };

      peer2.signaling.sendIceCandidate(peer1.id, testCandidate);

      await waitForCondition(() => state.candidateReceived, 3000);

      expect(state.candidateReceived).toBe(true);
      expect(state.receivedCandidate).not.toBeNull();
      expect(state.receivedCandidate!.candidate).toBe(testCandidate.candidate);
    } finally {
      peer1.cleanup();
      peer2.cleanup();
    }
  });
});

// =============================================================================
// Peer Disconnect Tests
// =============================================================================

describe('Disconnect Tests', () => {
  it('Multi-Peer: Peer disconnect is notified', async () => {
    let disconnectedPeerId: PeerId | null = null;

    // Create peer1 with disconnect handler
    const peer1Id = createTestPeerId();
    const dht1 = createDHT(peer1Id);
    await dht1.bootstrap();
    const discovery1 = createPeerDiscovery(dht1);
    await discovery1.start();

    const signaling1 = createSignalingClient(SIGNALING_URL, {
      onPeerDisconnected: (peerId) => {
        disconnectedPeerId = peerId;
      },
    });

    await signaling1.connect();
    await signaling1.register(peer1Id, []);

    const peer1: TestPeer = {
      id: peer1Id,
      address: createTestAddress(),
      dht: dht1,
      discovery: discovery1,
      signaling: signaling1,
      cleanup: () => {
        signaling1.close();
        discovery1.stop();
        dht1.shutdown();
      },
    };

    const peer2 = await createTestPeer();
    const peer2Id = peer2.id;

    try {
      // Verify both are connected
      expect(peer1.signaling.isReady()).toBe(true);
      expect(peer2.signaling.isReady()).toBe(true);

      // Disconnect peer 2
      peer2.signaling.close();

      // Wait for notification
      await waitForCondition(() => disconnectedPeerId !== null, 3000);

      expect(disconnectedPeerId).toBe(peer2Id);
    } finally {
      peer1.cleanup();
      // peer2 already cleaned up via close()
      peer2.dht.shutdown();
      peer2.discovery.stop();
    }
  });

  it('Multi-Peer: Content becomes unavailable after provider disconnect', async () => {
    const peer1 = await createTestPeer();
    const peer2 = await createTestPeer();

    try {
      const contentHash = await createTestHash('temporary-content');

      // Peer 1 announces content
      peer1.signaling.announce(contentHash);
      await new Promise((r) => setTimeout(r, 300));

      // Verify content is findable
      let result = await peer2.signaling.findProviders(contentHash);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('unreachable');
      expect(result.value.length).toBe(1);

      // Disconnect peer 1
      peer1.signaling.close();
      await new Promise((r) => setTimeout(r, 500));

      // Content should no longer have providers
      result = await peer2.signaling.findProviders(contentHash);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('unreachable');
      expect(result.value.length).toBe(0);
    } finally {
      // Clean up remaining resources
      peer1.dht.shutdown();
      peer1.discovery.stop();
      peer2.cleanup();
    }
  });
});
