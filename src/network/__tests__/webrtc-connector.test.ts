/**
 * WebRTCConnector Unit Tests
 *
 * Tests for the WebRTCConnector class which handles:
 * - WebRTC peer connection management
 * - SDP offer/answer creation and handling
 * - ICE candidate management
 * - Data channel setup and messaging
 *
 * Note: These tests mock RTCPeerConnection since no browser API is available.
 */

import {
  WebRTCConnector,
  createWebRTCConnector,
  type WebRTCConnectionHandlers,
  type PeerConnection,
} from '../webrtc-connector';
import type { PeerId } from '../../catalog/types';
import { isOk, isErr } from '../../lib/result';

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

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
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

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

// =============================================================================
// Mock RTCDataChannel
// =============================================================================

class MockRTCDataChannel {
  label: string;
  readyState: RTCDataChannelState = 'connecting';
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  sentMessages: string[] = [];

  constructor(label: string) {
    this.label = label;
  }

  send(data: string): void {
    if (this.readyState !== 'open') {
      throw new Error('Data channel not open');
    }
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = 'closed';
    this.onclose?.(new Event('close'));
  }

  simulateOpen(): void {
    this.readyState = 'open';
    this.onopen?.(new Event('open'));
  }

  simulateMessage(data: string): void {
    const event = new MessageEvent('message', { data });
    this.onmessage?.(event);
  }

  simulateError(): void {
    this.onerror?.(new Event('error'));
  }
}

// =============================================================================
// Mock RTCPeerConnection
// =============================================================================

class MockRTCPeerConnection {
  static instances: MockRTCPeerConnection[] = [];

  connectionState: RTCPeerConnectionState = 'new';
  iceConnectionState: RTCIceConnectionState = 'new';
  iceGatheringState: RTCIceGatheringState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  signalingState: RTCSignalingState = 'stable';

  onconnectionstatechange: ((event: Event) => void) | null = null;
  oniceconnectionstatechange: ((event: Event) => void) | null = null;
  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;

  dataChannels: MockRTCDataChannel[] = [];
  addedCandidates: RTCIceCandidate[] = [];

  constructor(_config?: RTCConfiguration) {
    MockRTCPeerConnection.instances.push(this);
  }

  createDataChannel(label: string, _options?: RTCDataChannelInit): MockRTCDataChannel {
    const channel = new MockRTCDataChannel(label);
    this.dataChannels.push(channel);
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'mock-offer-sdp-v=0\r\no=-' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'mock-answer-sdp-v=0\r\no=-' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc;
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
  }

  async addIceCandidate(candidate: RTCIceCandidate | RTCIceCandidateInit): Promise<void> {
    this.addedCandidates.push(candidate as RTCIceCandidate);
  }

  close(): void {
    this.connectionState = 'closed';
    for (const channel of this.dataChannels) {
      channel.close();
    }
  }

  simulateConnectionStateChange(state: RTCPeerConnectionState): void {
    this.connectionState = state;
    this.onconnectionstatechange?.(new Event('connectionstatechange'));
  }

  simulateIceConnectionStateChange(state: RTCIceConnectionState): void {
    this.iceConnectionState = state;
    this.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
  }

  simulateIceCandidate(candidate: RTCIceCandidateInit): void {
    const event = { candidate: new RTCIceCandidate(candidate) } as RTCPeerConnectionIceEvent;
    this.onicecandidate?.(event);
  }

  simulateDataChannel(channel: MockRTCDataChannel): void {
    this.ondatachannel?.({ channel } as unknown as RTCDataChannelEvent);
  }

  static reset(): void {
    MockRTCPeerConnection.instances = [];
  }
}

// Mock RTCIceCandidate
class MockRTCIceCandidate implements RTCIceCandidate {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  component: RTCIceComponent | null = null;
  foundation: string | null = null;
  port: number | null = null;
  priority: number | null = null;
  address: string | null = null;
  protocol: RTCIceProtocol | null = null;
  relatedAddress: string | null = null;
  relatedPort: number | null = null;
  tcpType: RTCIceTcpCandidateType | null = null;
  type: RTCIceCandidateType | null = null;
  usernameFragment: string | null = null;

  constructor(init?: RTCIceCandidateInit) {
    this.candidate = init?.candidate ?? '';
    this.sdpMid = init?.sdpMid ?? null;
    this.sdpMLineIndex = init?.sdpMLineIndex ?? null;
  }

  toJSON(): RTCIceCandidateInit {
    return {
      candidate: this.candidate,
      sdpMid: this.sdpMid,
      sdpMLineIndex: this.sdpMLineIndex,
    };
  }
}

// Install mocks
const originalRTCPeerConnection = (globalThis as unknown as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;
const originalRTCIceCandidate = (globalThis as unknown as { RTCIceCandidate?: typeof RTCIceCandidate }).RTCIceCandidate;

(globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = MockRTCPeerConnection;
(globalThis as unknown as { RTCIceCandidate: unknown }).RTCIceCandidate = MockRTCIceCandidate;

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

function resetMocks(): void {
  MockRTCPeerConnection.reset();
}

// =============================================================================
// Tests: WebRTCConnector Class
// =============================================================================

await test('WebRTCConnector: should create instance with peer ID', () => {
  resetMocks();
  const localPeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  assertExists(connector, 'Connector should be created');
});

await test('WebRTCConnector: should accept handlers in constructor', () => {
  resetMocks();
  const localPeerId = generatePeerId();
  let channelOpened = false;

  const connector = new WebRTCConnector(localPeerId, {
    onDataChannelOpen: () => { channelOpened = true; },
  });

  assertExists(connector, 'Connector should be created with handlers');
});

await test('WebRTCConnector: should return empty connected peers initially', () => {
  resetMocks();
  const localPeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  const peers = connector.getConnectedPeers();

  assertEqual(peers.length, 0, 'Should have no connected peers');
});

await test('WebRTCConnector: should return null for unknown peer state', () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const unknownPeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  const state = connector.getConnectionState(unknownPeerId);

  assertEqual(state, null, 'Should return null for unknown peer');
});

await test('WebRTCConnector: createOffer should create peer connection and offer', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  const result = await connector.createOffer(remotePeerId);

  assert(isOk(result), 'Should create offer successfully');
  if (!isOk(result)) return;
  assertExists(result.value, 'Should return SDP');
  assert(result.value.includes('mock-offer-sdp'), 'SDP should contain offer');
  assertEqual(MockRTCPeerConnection.instances.length, 1, 'Should create one peer connection');
});

await test('WebRTCConnector: createOffer should fail for existing connection', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  const first = await connector.createOffer(remotePeerId);
  assert(isOk(first), 'First offer should succeed');

  const second = await connector.createOffer(remotePeerId);
  assert(isErr(second), 'Second offer should fail');
  if (!isErr(second)) return;
  assert(second.error.message.includes('Already connected'), 'Should report already connected');
});

await test('WebRTCConnector: handleOffer should create answer', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  const result = await connector.handleOffer(remotePeerId, 'remote-offer-sdp');

  assert(isOk(result), 'Should handle offer successfully');
  if (!isOk(result)) return;
  assertExists(result.value, 'Should return SDP answer');
  assert(result.value.includes('mock-answer-sdp'), 'SDP should contain answer');
});

await test('WebRTCConnector: handleOffer should fail for existing connection', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  const first = await connector.handleOffer(remotePeerId, 'offer-1');
  assert(isOk(first), 'First offer should succeed');

  const second = await connector.handleOffer(remotePeerId, 'offer-2');
  assert(isErr(second), 'Second offer should fail');
});

await test('WebRTCConnector: handleAnswer should set remote description', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  // First create offer
  await connector.createOffer(remotePeerId);

  // Then handle answer
  const result = await connector.handleAnswer(remotePeerId, 'remote-answer-sdp');

  assert(isOk(result), 'Should handle answer successfully');

  const pc = MockRTCPeerConnection.instances[0];
  assertExists(pc.remoteDescription, 'Should set remote description');
  assertEqual(pc.remoteDescription.sdp, 'remote-answer-sdp', 'SDP should match');
});

await test('WebRTCConnector: handleAnswer should fail without prior offer', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  const result = await connector.handleAnswer(remotePeerId, 'answer-sdp');

  assert(isErr(result), 'Should fail without prior offer');
  if (!isErr(result)) return;
  assert(result.error.message.includes('No connection found'), 'Should report no connection');
});

await test('WebRTCConnector: handleIceCandidate should add candidate', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  // Create offer first to establish connection
  await connector.createOffer(remotePeerId);

  // Set remote description (needed for adding candidates)
  const pc = MockRTCPeerConnection.instances[0];
  pc.remoteDescription = { type: 'answer', sdp: 'sdp' };

  const candidate: RTCIceCandidateInit = {
    candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };

  const result = await connector.handleIceCandidate(remotePeerId, candidate);

  assert(isOk(result), 'Should handle ICE candidate');
  assertEqual(pc.addedCandidates.length, 1, 'Should add one candidate');
});

await test('WebRTCConnector: handleIceCandidate should queue for pending connection', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  // Handle ICE without connection - should queue
  const candidate: RTCIceCandidateInit = {
    candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };

  const result = await connector.handleIceCandidate(remotePeerId, candidate);

  assert(isOk(result), 'Should queue ICE candidate');
});

await test('WebRTCConnector: send should fail without data channel', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  // Create offer but data channel not open
  await connector.createOffer(remotePeerId);

  const result = await connector.send(remotePeerId, 'test message');

  assert(isErr(result), 'Should fail without open data channel');
});

await test('WebRTCConnector: send should send data via open channel', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  await connector.createOffer(remotePeerId);

  // Simulate channel opening
  const pc = MockRTCPeerConnection.instances[0];
  const channel = pc.dataChannels[0];
  channel.simulateOpen();

  const result = await connector.send(remotePeerId, 'test message');

  assert(isOk(result), 'Should send successfully');
  assertEqual(channel.sentMessages.length, 1, 'Should send one message');
  assertEqual(channel.sentMessages[0], 'test message', 'Message should match');
});

await test('WebRTCConnector: closeConnection should close peer connection', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  await connector.createOffer(remotePeerId);

  connector.closeConnection(remotePeerId);

  const pc = MockRTCPeerConnection.instances[0];
  assertEqual(pc.connectionState, 'closed', 'Connection should be closed');
});

await test('WebRTCConnector: cleanup should close all connections', async () => {
  resetMocks();
  const localPeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  await connector.createOffer(generatePeerId());
  await connector.handleOffer(generatePeerId(), 'offer-sdp');

  assertEqual(MockRTCPeerConnection.instances.length, 2, 'Should have two connections');

  connector.cleanup();

  for (const pc of MockRTCPeerConnection.instances) {
    assertEqual(pc.connectionState, 'closed', 'All connections should be closed');
  }
});

// =============================================================================
// Tests: Event Handlers
// =============================================================================

await test('WebRTCConnector: should call onDataChannelOpen handler', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const opened: Array<{ peerId: PeerId; channel: RTCDataChannel }> = [];

  const connector = new WebRTCConnector(localPeerId, {
    onDataChannelOpen: (peerId, channel) => opened.push({ peerId, channel }),
  });

  await connector.createOffer(remotePeerId);

  const pc = MockRTCPeerConnection.instances[0];
  const channel = pc.dataChannels[0];
  channel.simulateOpen();

  assertEqual(opened.length, 1, 'Should call handler');
  assertEqual(opened[0].peerId, remotePeerId, 'Peer ID should match');
});

await test('WebRTCConnector: should call onDataChannelClose handler', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const closed: PeerId[] = [];

  const connector = new WebRTCConnector(localPeerId, {
    onDataChannelClose: (peerId) => closed.push(peerId),
  });

  await connector.createOffer(remotePeerId);

  const pc = MockRTCPeerConnection.instances[0];
  const channel = pc.dataChannels[0];
  channel.simulateOpen();
  channel.close();

  assertEqual(closed.length, 1, 'Should call handler');
  assertEqual(closed[0], remotePeerId, 'Peer ID should match');
});

await test('WebRTCConnector: should call onMessage handler', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const messages: Array<{ peerId: PeerId; data: string }> = [];

  const connector = new WebRTCConnector(localPeerId, {
    onMessage: (peerId, data) => messages.push({ peerId, data }),
  });

  await connector.createOffer(remotePeerId);

  const pc = MockRTCPeerConnection.instances[0];
  const channel = pc.dataChannels[0];
  channel.simulateOpen();
  channel.simulateMessage('test message');

  assertEqual(messages.length, 1, 'Should call handler');
  assertEqual(messages[0].peerId, remotePeerId, 'Peer ID should match');
  assertEqual(messages[0].data, 'test message', 'Data should match');
});

await test('WebRTCConnector: should call onConnectionStateChange handler', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const states: Array<{ peerId: PeerId; state: RTCPeerConnectionState }> = [];

  const connector = new WebRTCConnector(localPeerId, {
    onConnectionStateChange: (peerId, state) => states.push({ peerId, state }),
  });

  await connector.createOffer(remotePeerId);

  const pc = MockRTCPeerConnection.instances[0];
  pc.simulateConnectionStateChange('connected');

  assertEqual(states.length, 1, 'Should call handler');
  assertEqual(states[0].state, 'connected', 'State should match');
});

await test('WebRTCConnector: should call onError handler', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();
  const errors: Array<{ peerId: PeerId; error: Error }> = [];

  const connector = new WebRTCConnector(localPeerId, {
    onError: (peerId, error) => errors.push({ peerId, error }),
  });

  await connector.createOffer(remotePeerId);

  const pc = MockRTCPeerConnection.instances[0];
  const channel = pc.dataChannels[0];
  channel.simulateOpen();
  channel.simulateError();

  assertEqual(errors.length, 1, 'Should call handler');
  assertEqual(errors[0].peerId, remotePeerId, 'Peer ID should match');
});

await test('WebRTCConnector: should auto-close on failed connection', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const remotePeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  await connector.createOffer(remotePeerId);

  const pc = MockRTCPeerConnection.instances[0];
  pc.simulateConnectionStateChange('failed');

  assertEqual(pc.connectionState, 'closed', 'Connection should be closed');
});

// =============================================================================
// Tests: Factory Function
// =============================================================================

await test('createWebRTCConnector: should create instance', () => {
  resetMocks();
  const localPeerId = generatePeerId();

  const connector = createWebRTCConnector(localPeerId);

  assertExists(connector, 'Should create connector');
});

await test('createWebRTCConnector: should accept handlers', () => {
  resetMocks();
  const localPeerId = generatePeerId();

  const connector = createWebRTCConnector(localPeerId, {
    onDataChannelOpen: () => {},
  });

  assertExists(connector, 'Should create connector with handlers');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('WebRTCConnector: closeConnection on non-existent peer should not throw', () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const unknownPeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);

  // Should not throw
  connector.closeConnection(unknownPeerId);
});

await test('WebRTCConnector: send to non-existent peer should fail', async () => {
  resetMocks();
  const localPeerId = generatePeerId();
  const unknownPeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  const result = await connector.send(unknownPeerId, 'test');

  assert(isErr(result), 'Should fail for non-existent peer');
});

await test('WebRTCConnector: cleanup should be idempotent', async () => {
  resetMocks();
  const localPeerId = generatePeerId();

  const connector = new WebRTCConnector(localPeerId);
  await connector.createOffer(generatePeerId());

  connector.cleanup();
  connector.cleanup();
  connector.cleanup();

  assertEqual(connector.getConnectedPeers().length, 0, 'Should have no peers');
});

// =============================================================================
// Test Summary
// =============================================================================

console.log('\n========================================');
console.log('WebRTCConnector Test Results');
console.log('========================================');

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const total = results.length;

console.log(`\nTotal: ${total} | Passed: ${passed} | Failed: ${failed}`);

if (failed > 0) {
  console.log('\nFailed tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  - ${result.name}: ${result.error}`);
  }
}

const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);
console.log(`\nTotal duration: ${totalDuration.toFixed(2)}ms`);

// Restore original constructors
if (originalRTCPeerConnection) {
  (globalThis as unknown as { RTCPeerConnection: typeof RTCPeerConnection }).RTCPeerConnection = originalRTCPeerConnection;
}
if (originalRTCIceCandidate) {
  (globalThis as unknown as { RTCIceCandidate: typeof RTCIceCandidate }).RTCIceCandidate = originalRTCIceCandidate;
}

export { results };
