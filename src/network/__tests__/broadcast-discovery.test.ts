/**
 * BroadcastDiscovery Unit Tests
 *
 * Tests for the BroadcastDiscovery class which handles:
 * - BroadcastChannel-based peer discovery between browser tabs
 * - Peer announcement and heartbeat
 * - WebRTC signaling relay via BroadcastChannel
 * - Stale peer cleanup
 *
 * Note: These tests mock BroadcastChannel since no browser API is available.
 */

import { describe, it, expect } from 'vitest';
import {
  BroadcastDiscovery,
  getBroadcastDiscovery,
  initBroadcastDiscovery,
  type BroadcastPeer,
  type BroadcastMessage,
  type BroadcastDiscoveryHandlers,
} from '../broadcast-discovery';
import type { PeerId } from '../../catalog/types';

// =============================================================================
// Mock BroadcastChannel
// =============================================================================

/**
 * Mock BroadcastChannel for testing without browser API.
 */
class MockBroadcastChannel {
  static instances: MockBroadcastChannel[] = [];
  static messageHistory: BroadcastMessage[] = [];

  name: string;
  onmessage: ((event: MessageEvent) => void) | null = null;
  private closed = false;

  constructor(name: string) {
    this.name = name;
    MockBroadcastChannel.instances.push(this);
  }

  postMessage(message: BroadcastMessage): void {
    if (this.closed) return;
    MockBroadcastChannel.messageHistory.push(message);

    // Deliver to all other channels with same name
    for (const channel of MockBroadcastChannel.instances) {
      if (channel !== this && channel.name === this.name && !channel.closed && channel.onmessage) {
        const event = new MessageEvent('message', { data: message });
        channel.onmessage(event);
      }
    }
  }

  close(): void {
    this.closed = true;
    const idx = MockBroadcastChannel.instances.indexOf(this);
    if (idx >= 0) {
      MockBroadcastChannel.instances.splice(idx, 1);
    }
  }

  static reset(): void {
    MockBroadcastChannel.instances = [];
    MockBroadcastChannel.messageHistory = [];
  }

  static simulateMessage(channelName: string, message: BroadcastMessage): void {
    for (const channel of MockBroadcastChannel.instances) {
      if (channel.name === channelName && !channel.closed && channel.onmessage) {
        const event = new MessageEvent('message', { data: message });
        channel.onmessage(event);
      }
    }
  }
}

// Install mock
const originalBroadcastChannel = (globalThis as unknown as { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
(globalThis as unknown as { BroadcastChannel: unknown }).BroadcastChannel = MockBroadcastChannel;

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// =============================================================================
// Tests: BroadcastDiscovery Class
// =============================================================================

describe('BroadcastDiscovery', () => {
  it('should create instance with peer ID', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();
    const discovery = new BroadcastDiscovery(peerId);

    expect(discovery !== null).toBe(true);
    expect(discovery.isRunning()).toBe(false);
    expect(discovery.getPeerCount()).toBe(0);
  });

  it('should start and create BroadcastChannel', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();
    const discovery = new BroadcastDiscovery(peerId);

    const started = discovery.start();

    expect(started).toBe(true);
    expect(discovery.isRunning()).toBe(true);
    expect(MockBroadcastChannel.instances.length).toBe(1);

    discovery.stop();
  });

  it('should send announce message on start', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();
    const discovery = new BroadcastDiscovery(peerId);

    discovery.start();

    expect(MockBroadcastChannel.messageHistory.length > 0).toBe(true);
    const announceMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'announce');
    expect(announceMsg).toBeDefined();
    expect((announceMsg as { type: 'announce'; peerId: PeerId }).peerId).toBe(peerId);

    discovery.stop();
  });

  it('should not start twice', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();
    const discovery = new BroadcastDiscovery(peerId);

    const first = discovery.start();
    const second = discovery.start();

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(MockBroadcastChannel.instances.length).toBe(1);

    discovery.stop();
  });

  it('should stop and close channel', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();
    const discovery = new BroadcastDiscovery(peerId);

    discovery.start();
    expect(discovery.isRunning()).toBe(true);

    discovery.stop();

    expect(discovery.isRunning()).toBe(false);
  });

  it('should discover peer on announce', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();
    const discovered: PeerId[] = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onPeerDiscovered: (peerId) => discovered.push(peerId),
    });

    discovery.start();

    // Simulate announce from another peer
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: peerId2,
      tabId: 'tab-123',
    });

    expect(discovered.length).toBe(1);
    expect(discovered[0]).toBe(peerId2);
    expect(discovery.getPeerCount()).toBe(1);
    expect(discovery.getPeers().includes(peerId2)).toBe(true);

    discovery.stop();
  });

  it('should not discover self', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();
    const discovered: PeerId[] = [];

    const discovery = new BroadcastDiscovery(peerId, {
      onPeerDiscovered: (id) => discovered.push(id),
    });

    discovery.start();

    // Get tabId from the announce message
    const announceMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'announce') as { type: 'announce'; tabId: string };
    expect(announceMsg).toBeDefined();

    // Simulate announce with same tabId (our own message)
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: peerId,
      tabId: announceMsg.tabId,
    });

    expect(discovered.length).toBe(0);
    expect(discovery.getPeerCount()).toBe(0);

    discovery.stop();
  });

  it('should handle ping/pong', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId1);
    discovery.start();

    // Send ping directly without prior announce to avoid throttle
    // Pong is throttled to max once per 500ms; first ping triggers pong
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'ping',
      from: peerId2,
      tabId: 'tab-2',
    });

    // Check that pong was sent (first ping always triggers pong since no prior pong)
    const pongMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'pong');
    expect(pongMsg).toBeDefined();

    discovery.stop();
  });

  it('should handle bye message', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();
    const lost: PeerId[] = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onPeerLost: (peerId) => lost.push(peerId),
    });

    discovery.start();

    // Announce peer2
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: peerId2,
      tabId: 'tab-2',
    });

    expect(discovery.getPeerCount()).toBe(1);

    // Peer2 sends bye
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'bye',
      peerId: peerId2,
      tabId: 'tab-2',
    });

    expect(discovery.getPeerCount()).toBe(0);
    expect(lost.length).toBe(1);
    expect(lost[0]).toBe(peerId2);

    discovery.stop();
  });

  it('should send WebRTC offer', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId1);
    discovery.start();

    MockBroadcastChannel.messageHistory = [];

    const sdp = 'v=0\r\no=- test SDP offer';
    discovery.sendOffer(peerId2, sdp);

    const offerMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'offer');
    expect(offerMsg).toBeDefined();
    expect((offerMsg as { from: PeerId }).from).toBe(peerId1);
    expect((offerMsg as { to: PeerId }).to).toBe(peerId2);
    expect((offerMsg as { sdp: string }).sdp).toBe(sdp);

    discovery.stop();
  });

  it('should send WebRTC answer', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId1);
    discovery.start();

    MockBroadcastChannel.messageHistory = [];

    const sdp = 'v=0\r\no=- test SDP answer';
    discovery.sendAnswer(peerId2, sdp);

    const answerMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'answer');
    expect(answerMsg).toBeDefined();
    expect((answerMsg as { from: PeerId }).from).toBe(peerId1);
    expect((answerMsg as { to: PeerId }).to).toBe(peerId2);

    discovery.stop();
  });

  it('should send ICE candidate', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId1);
    discovery.start();

    MockBroadcastChannel.messageHistory = [];

    const candidate: RTCIceCandidateInit = {
      candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    };
    discovery.sendIceCandidate(peerId2, candidate);

    const iceMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'ice');
    expect(iceMsg).toBeDefined();
    expect((iceMsg as { from: PeerId }).from).toBe(peerId1);
    expect((iceMsg as { to: PeerId }).to).toBe(peerId2);

    discovery.stop();
  });

  it('should receive WebRTC offer', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();
    const offers: Array<{ from: PeerId; sdp: string }> = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onOffer: (from, sdp) => offers.push({ from, sdp }),
    });

    discovery.start();

    const sdp = 'v=0\r\no=- test SDP offer from peer2';
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'offer',
      from: peerId2,
      to: peerId1,
      sdp,
    });

    expect(offers.length).toBe(1);
    expect(offers[0].from).toBe(peerId2);
    expect(offers[0].sdp).toBe(sdp);

    discovery.stop();
  });

  it('should ignore offers to other peers', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();
    const peerId3 = generatePeerId();
    const offers: Array<{ from: PeerId; sdp: string }> = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onOffer: (from, sdp) => offers.push({ from, sdp }),
    });

    discovery.start();

    // Offer to peer3, not peer1
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'offer',
      from: peerId2,
      to: peerId3,
      sdp: 'v=0\r\no=- SDP',
    });

    expect(offers.length).toBe(0);

    discovery.stop();
  });

  it('should receive WebRTC answer', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();
    const answers: Array<{ from: PeerId; sdp: string }> = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onAnswer: (from, sdp) => answers.push({ from, sdp }),
    });

    discovery.start();

    const sdp = 'v=0\r\no=- test SDP answer';
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'answer',
      from: peerId2,
      to: peerId1,
      sdp,
    });

    expect(answers.length).toBe(1);
    expect(answers[0].from).toBe(peerId2);

    discovery.stop();
  });

  it('should receive ICE candidate', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();
    const candidates: Array<{ from: PeerId; candidate: RTCIceCandidateInit }> = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onIceCandidate: (from, candidate) => candidates.push({ from, candidate }),
    });

    discovery.start();

    const candidate: RTCIceCandidateInit = {
      candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    };

    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'ice',
      from: peerId2,
      to: peerId1,
      candidate,
    });

    expect(candidates.length).toBe(1);
    expect(candidates[0].from).toBe(peerId2);

    discovery.stop();
  });

  it('should update peer on ping', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId1);
    discovery.start();

    // Announce peer2
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: peerId2,
      tabId: 'tab-2',
    });

    expect(discovery.getPeerCount()).toBe(1);

    // Send ping - should not add duplicate
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'ping',
      from: peerId2,
      tabId: 'tab-2',
    });

    expect(discovery.getPeerCount()).toBe(1);

    discovery.stop();
  });

  it('should add unknown peer on ping', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();
    const discovered: PeerId[] = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onPeerDiscovered: (peerId) => discovered.push(peerId),
    });

    discovery.start();

    // Send ping from unknown peer - should discover them
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'ping',
      from: peerId2,
      tabId: 'tab-2',
    });

    expect(discovery.getPeerCount()).toBe(1);
    expect(discovered.length).toBe(1);
    expect(discovered[0]).toBe(peerId2);

    discovery.stop();
  });
});

// =============================================================================
// Tests: Module Functions
// =============================================================================

describe('BroadcastDiscovery Module Functions', () => {
  it('initBroadcastDiscovery: should create and start global instance', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();

    const discovery = initBroadcastDiscovery(peerId);

    expect(discovery).toBeDefined();
    expect(discovery?.isRunning()).toBe(true);

    const global = getBroadcastDiscovery();
    expect(global).toBe(discovery);

    discovery?.stop();
  });

  it('initBroadcastDiscovery: should replace existing instance', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const first = initBroadcastDiscovery(peerId1);
    expect(first).toBeDefined();

    const second = initBroadcastDiscovery(peerId2);
    expect(second).toBeDefined();

    expect(first?.isRunning()).toBe(false);
    expect(second?.isRunning()).toBe(true);

    const global = getBroadcastDiscovery();
    expect(global).toBe(second);

    second?.stop();
  });

  it('initBroadcastDiscovery: should support handlers', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const discovered: PeerId[] = [];

    const discovery = initBroadcastDiscovery(peerId, {
      onPeerDiscovered: (peer) => discovered.push(peer),
    });

    expect(discovery).toBeDefined();

    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: remotePeerId,
      tabId: 'tab-remote',
    });

    expect(discovered.length).toBe(1);

    discovery?.stop();
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('BroadcastDiscovery Edge Cases', () => {
  it('should handle multiple peers', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peers = [generatePeerId(), generatePeerId(), generatePeerId()];
    const discovered: PeerId[] = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onPeerDiscovered: (peerId) => discovered.push(peerId),
    });

    discovery.start();

    // Announce all peers
    for (let i = 0; i < peers.length; i++) {
      MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
        type: 'announce',
        peerId: peers[i],
        tabId: `tab-${i}`,
      });
    }

    expect(discovery.getPeerCount()).toBe(3);
    expect(discovered.length).toBe(3);

    for (const peer of peers) {
      expect(discovery.getPeers().includes(peer)).toBe(true);
    }

    discovery.stop();
  });

  it('should handle duplicate announcements', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();
    const discovered: PeerId[] = [];

    const discovery = new BroadcastDiscovery(peerId1, {
      onPeerDiscovered: (peerId) => discovered.push(peerId),
    });

    discovery.start();

    // Announce same peer twice
    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: peerId2,
      tabId: 'tab-2',
    });

    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: peerId2,
      tabId: 'tab-2',
    });

    expect(discovery.getPeerCount()).toBe(1);
    expect(discovered.length).toBe(1);

    discovery.stop();
  });

  it('should clear peers on stop', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId1);
    discovery.start();

    MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
      type: 'announce',
      peerId: peerId2,
      tabId: 'tab-2',
    });

    expect(discovery.getPeerCount()).toBe(1);

    discovery.stop();

    expect(discovery.getPeerCount()).toBe(0);
    expect(discovery.getPeers().length).toBe(0);
  });

  it('should send bye on stop', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId);
    discovery.start();

    MockBroadcastChannel.messageHistory = [];
    discovery.stop();

    const byeMsg = MockBroadcastChannel.messageHistory.find(m => m.type === 'bye');
    expect(byeMsg).toBeDefined();
    expect((byeMsg as { peerId: PeerId }).peerId).toBe(peerId);
  });

  it('should handle stop when not running', () => {
    MockBroadcastChannel.reset();
    const peerId = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId);

    // Should not throw
    discovery.stop();
    expect(discovery.isRunning()).toBe(false);
  });

  it('pong throttling should work', () => {
    MockBroadcastChannel.reset();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const discovery = new BroadcastDiscovery(peerId1);
    discovery.start();

    MockBroadcastChannel.messageHistory = [];

    // Send multiple pings rapidly
    for (let i = 0; i < 5; i++) {
      MockBroadcastChannel.simulateMessage('d4da-peer-discovery', {
        type: 'ping',
        from: peerId2,
        tabId: 'tab-2',
      });
    }

    // Should only get one pong due to throttling
    const pongs = MockBroadcastChannel.messageHistory.filter(m => m.type === 'pong');
    expect(pongs.length).toBe(1);

    discovery.stop();
  });
});
