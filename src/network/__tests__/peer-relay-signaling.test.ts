/**
 * PeerRelaySignaling Unit Tests
 *
 * Tests for the PeerRelaySignaling class which handles:
 * - Peer-to-peer signaling relay network
 * - Message routing through connected peers
 * - Relay announcement and bootstrap
 * - Direct and gossip message delivery
 *
 * Note: These tests mock DHT and WebRTC APIs.
 */

import { describe, it, expect } from 'vitest';
import {
  PeerRelaySignaling,
  createPeerRelaySignaling,
  getPeerRelaySignaling,
  initPeerRelaySignaling,
  type PeerRelayHandlers,
  type RelayMessage,
  type PeerConnectionInfo,
} from '../peer-relay-signaling';
import type { PeerId, Hash } from '../../catalog/types';
import type { Result } from '../../lib/result';
import { ok, err } from '../../lib/result';
import type { KademliaDHT } from '../dht';

// =============================================================================
// Mock DHT
// =============================================================================

class MockDHT implements Partial<KademliaDHT> {
  private store = new Map<string, string>();
  putCalls: Array<{ key: Hash; value: string }> = [];
  getCalls: string[] = [];

  async put(key: Hash, value: string, _ttl?: number): Promise<Result<void, Error>> {
    this.putCalls.push({ key, value });
    this.store.set(key, value);
    return ok(undefined);
  }

  async get(key: Hash): Promise<Result<string | null, Error>> {
    this.getCalls.push(key);
    return ok(this.store.get(key) ?? null);
  }

  reset(): void {
    this.store.clear();
    this.putCalls = [];
    this.getCalls = [];
  }
}

// =============================================================================
// Mock RTCDataChannel
// =============================================================================

class MockRTCDataChannel {
  label: string;
  readyState: RTCDataChannelState = 'open';
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;

  sentMessages: string[] = [];

  constructor(label: string = 'test') {
    this.label = label;
  }

  send(data: string): void {
    if (this.readyState !== 'open') {
      throw new Error('Channel not open');
    }
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = 'closed';
    this.onclose?.();
  }

  simulateMessage(data: string): void {
    const event = new MessageEvent('message', { data });
    this.onmessage?.(event);
  }
}

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

// =============================================================================
// Tests: PeerRelaySignaling Class
// =============================================================================

describe('PeerRelaySignaling', () => {
  it('should create instance', () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);

    expect(signaling).toBeDefined();
    expect(signaling.isRunning()).toBe(false);
    expect(signaling.getPeerId()).toBe(peerId);
    expect(signaling.getConnectedPeersCount()).toBe(0);
  });

  it('should start successfully', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    const result = await signaling.start();

    expect(result.ok).toBe(true);
    expect(signaling.isRunning()).toBe(true);

    signaling.stop();
  });

  it('should announce as relay on start', async () => {
    const dht = new MockDHT();
    const peerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht as unknown as KademliaDHT, peerId);
    await signaling.start();

    // Should have announced as relay
    const relayPut = dht.putCalls.find(c => c.key.includes('relay/'));
    expect(relayPut).toBeDefined();
    expect(relayPut!.key.includes(peerId)).toBe(true);

    const relayInfo = JSON.parse(relayPut!.value);
    expect(relayInfo.peerId).toBe(peerId);

    signaling.stop();
  });

  it('should stop successfully', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();
    expect(signaling.isRunning()).toBe(true);

    signaling.stop();

    expect(signaling.isRunning()).toBe(false);
  });

  it('should not start twice', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);

    const first = await signaling.start();
    const second = await signaling.start();

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);

    signaling.stop();
  });

  it('should register peer connection', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const connected: PeerId[] = [];

    const signaling = new PeerRelaySignaling(dht, peerId, {
      onPeerConnected: (peer) => connected.push(peer),
    });

    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    expect(signaling.getConnectedPeersCount()).toBe(1);
    expect(connected.length).toBe(1);
    expect(connected[0]).toBe(remotePeerId);

    signaling.stop();
  });

  it('should send offer directly to connected peer', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    const result = await signaling.sendOffer(remotePeerId, 'test-sdp-offer');

    expect(result.ok).toBe(true);
    expect(channel.sentMessages.length).toBe(1);

    const message = JSON.parse(channel.sentMessages[0]) as { type: string; from?: PeerId; to?: PeerId };
    expect(message.type).toBe('relay-offer');
    expect(message.from).toBe(peerId);
    expect(message.to).toBe(remotePeerId);

    signaling.stop();
  });

  it('should send answer directly to connected peer', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    const result = await signaling.sendAnswer(remotePeerId, 'test-sdp-answer');

    expect(result.ok).toBe(true);

    const message: RelayMessage = JSON.parse(channel.sentMessages[0]);
    expect(message.type).toBe('relay-answer');

    signaling.stop();
  });

  it('should send ICE candidate directly to connected peer', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    const candidate: RTCIceCandidateInit = {
      candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    };

    const result = await signaling.sendIceCandidate(remotePeerId, candidate);

    expect(result.ok).toBe(true);

    const message: RelayMessage = JSON.parse(channel.sentMessages[0]);
    expect(message.type).toBe('relay-ice');

    signaling.stop();
  });

  it('should gossip message when no direct connection', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const targetPeerId = generatePeerId();
    const relayPeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    // Register a relay peer (not the target)
    const relayChannel = new MockRTCDataChannel();
    signaling.registerPeerConnection(relayPeerId, relayChannel as unknown as RTCDataChannel);

    // Send to target (not directly connected)
    const result = await signaling.sendOffer(targetPeerId, 'test-sdp');

    expect(result.ok).toBe(true);
    expect(relayChannel.sentMessages.length).toBe(1);

    signaling.stop();
  });

  it('should fail gossip with no peers', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const targetPeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const result = await signaling.sendOffer(targetPeerId, 'test-sdp');

    expect(result.ok).toBe(false);

    signaling.stop();
  });

  it('should receive offer via handler', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const offers: Array<{ from: PeerId; sdp: string }> = [];

    const signaling = new PeerRelaySignaling(dht, peerId, {
      onOffer: (from, sdp) => offers.push({ from, sdp }),
    });

    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    // Simulate receiving an offer
    const offerMessage: RelayMessage = {
      type: 'relay-offer',
      from: remotePeerId,
      to: peerId,
      sdp: 'incoming-sdp-offer',
      hops: 0,
      messageId: 'msg-123',
    };

    channel.simulateMessage(JSON.stringify(offerMessage));

    expect(offers.length).toBe(1);
    expect(offers[0].from).toBe(remotePeerId);
    expect(offers[0].sdp).toBe('incoming-sdp-offer');

    signaling.stop();
  });

  it('should receive answer via handler', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const answers: Array<{ from: PeerId; sdp: string }> = [];

    const signaling = new PeerRelaySignaling(dht, peerId, {
      onAnswer: (from, sdp) => answers.push({ from, sdp }),
    });

    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    const answerMessage: RelayMessage = {
      type: 'relay-answer',
      from: remotePeerId,
      to: peerId,
      sdp: 'incoming-sdp-answer',
      hops: 0,
      messageId: 'msg-456',
    };

    channel.simulateMessage(JSON.stringify(answerMessage));

    expect(answers.length).toBe(1);

    signaling.stop();
  });

  it('should receive ICE candidate via handler', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const candidates: Array<{ from: PeerId; candidate: RTCIceCandidateInit }> = [];

    const signaling = new PeerRelaySignaling(dht, peerId, {
      onIceCandidate: (from, candidate) => candidates.push({ from, candidate }),
    });

    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    const iceMessage: RelayMessage = {
      type: 'relay-ice',
      from: remotePeerId,
      to: peerId,
      candidate: { candidate: 'test-ice', sdpMid: '0', sdpMLineIndex: 0 },
      hops: 0,
      messageId: 'msg-789',
    };

    channel.simulateMessage(JSON.stringify(iceMessage));

    expect(candidates.length).toBe(1);

    signaling.stop();
  });

  it('should relay messages not for us', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const senderPeerId = generatePeerId();
    const targetPeerId = generatePeerId();
    const relayPeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    // Register two peers
    const senderChannel = new MockRTCDataChannel();
    const relayChannel = new MockRTCDataChannel();
    signaling.registerPeerConnection(senderPeerId, senderChannel as unknown as RTCDataChannel);
    signaling.registerPeerConnection(relayPeerId, relayChannel as unknown as RTCDataChannel);

    // Receive message for someone else
    const message: RelayMessage = {
      type: 'relay-offer',
      from: senderPeerId,
      to: targetPeerId, // Not us!
      sdp: 'relay-this-sdp',
      hops: 0,
      messageId: 'relay-msg',
    };

    senderChannel.simulateMessage(JSON.stringify(message));

    // Should relay to other peer
    expect(relayChannel.sentMessages.length).toBe(1);

    const relayedMsg = JSON.parse(relayChannel.sentMessages[0]) as { hops?: number };
    expect(relayedMsg.hops).toBe(1);

    signaling.stop();
  });

  it('should not relay messages at max hops', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const senderPeerId = generatePeerId();
    const targetPeerId = generatePeerId();
    const relayPeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const senderChannel = new MockRTCDataChannel();
    const relayChannel = new MockRTCDataChannel();
    signaling.registerPeerConnection(senderPeerId, senderChannel as unknown as RTCDataChannel);
    signaling.registerPeerConnection(relayPeerId, relayChannel as unknown as RTCDataChannel);

    // Message at max hops (5)
    const message: RelayMessage = {
      type: 'relay-offer',
      from: senderPeerId,
      to: targetPeerId,
      sdp: 'max-hops-sdp',
      hops: 5, // MAX_RELAY_HOPS
      messageId: 'max-hops-msg',
    };

    senderChannel.simulateMessage(JSON.stringify(message));

    // Should NOT relay
    expect(relayChannel.sentMessages.length).toBe(0);

    signaling.stop();
  });

  it('should dedupe messages', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const offers: Array<{ from: PeerId; sdp: string }> = [];

    const signaling = new PeerRelaySignaling(dht, peerId, {
      onOffer: (from, sdp) => offers.push({ from, sdp }),
    });

    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    const message: RelayMessage = {
      type: 'relay-offer',
      from: remotePeerId,
      to: peerId,
      sdp: 'duplicate-sdp',
      hops: 0,
      messageId: 'same-msg-id',
    };

    // Send same message twice
    channel.simulateMessage(JSON.stringify(message));
    channel.simulateMessage(JSON.stringify(message));

    expect(offers.length).toBe(1);

    signaling.stop();
  });

  it('should handle peer disconnect', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const disconnected: PeerId[] = [];

    const signaling = new PeerRelaySignaling(dht, peerId, {
      onPeerDisconnected: (peer) => disconnected.push(peer),
    });

    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);
    expect(signaling.getConnectedPeersCount()).toBe(1);

    // Close channel
    channel.close();

    expect(signaling.getConnectedPeersCount()).toBe(0);
    expect(disconnected.length).toBe(1);
    expect(disconnected[0]).toBe(remotePeerId);

    signaling.stop();
  });

  it('should close all connections on stop', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const channels = [
      new MockRTCDataChannel(),
      new MockRTCDataChannel(),
      new MockRTCDataChannel(),
    ];

    for (let i = 0; i < channels.length; i++) {
      signaling.registerPeerConnection(generatePeerId(), channels[i] as unknown as RTCDataChannel);
    }

    expect(signaling.getConnectedPeersCount()).toBe(3);

    signaling.stop();

    expect(signaling.getConnectedPeersCount()).toBe(0);
  });
});

// =============================================================================
// Tests: Factory Functions
// =============================================================================

describe('Factory Functions', () => {
  it('createPeerRelaySignaling: should create instance', () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();

    const signaling = createPeerRelaySignaling(dht, peerId);

    expect(signaling).toBeDefined();
    expect(signaling.getPeerId()).toBe(peerId);
  });

  it('createPeerRelaySignaling: should accept handlers', () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();

    const signaling = createPeerRelaySignaling(dht, peerId, {
      onOffer: () => {},
    });

    expect(signaling).toBeDefined();
  });

  it('initPeerRelaySignaling: should create and start global instance', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();

    const result = await initPeerRelaySignaling(dht, peerId);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toBeDefined();
    expect(result.value.isRunning()).toBe(true);

    const global = getPeerRelaySignaling();
    expect(global).toBe(result.value);

    result.value.stop();
  });

  it('initPeerRelaySignaling: should replace existing instance', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const first = await initPeerRelaySignaling(dht, peerId1);
    expect(first.ok).toBe(true);
    const firstValue = first.ok ? first.value : null;

    const second = await initPeerRelaySignaling(dht, peerId2);
    expect(second.ok).toBe(true);
    const secondValue = second.ok ? second.value : null;

    expect(firstValue?.isRunning()).toBe(false);
    expect(secondValue?.isRunning()).toBe(true);

    secondValue?.stop();
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('should handle closed channel on send', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const channel = new MockRTCDataChannel();
    channel.readyState = 'closed';
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    const result = await signaling.sendOffer(remotePeerId, 'test-sdp');

    expect(result.ok).toBe(false);

    signaling.stop();
  });

  it('should update lastSeen on message', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    // Simulate message to update lastSeen
    const message: RelayMessage = {
      type: 'relay-offer',
      from: remotePeerId,
      to: peerId,
      sdp: 'test',
      hops: 0,
      messageId: 'update-lastseen',
    };

    channel.simulateMessage(JSON.stringify(message));

    // Peer should still be connected
    expect(signaling.getConnectedPeersCount()).toBe(1);

    signaling.stop();
  });

  it('should generate unique message IDs', async () => {
    const dht = new MockDHT() as unknown as KademliaDHT;
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const signaling = new PeerRelaySignaling(dht, peerId);
    await signaling.start();

    const channel = new MockRTCDataChannel();
    signaling.registerPeerConnection(remotePeerId, channel as unknown as RTCDataChannel);

    // Send multiple messages
    await signaling.sendOffer(remotePeerId, 'sdp-1');
    await signaling.sendOffer(remotePeerId, 'sdp-2');
    await signaling.sendOffer(remotePeerId, 'sdp-3');

    const messageIds = channel.sentMessages.map(m => (JSON.parse(m) as RelayMessage).messageId);
    const uniqueIds = new Set(messageIds);

    expect(uniqueIds.size).toBe(3);

    signaling.stop();
  });
});
