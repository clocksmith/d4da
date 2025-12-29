/**
 * WebRTC Connection Unit Tests
 *
 * Tests for the WebRTCConnection class which provides peer-to-peer
 * data transfer using WebRTC DataChannels.
 *
 * Note: These tests mock RTCPeerConnection since WebRTC may not be
 * available in all test environments.
 */

import {
  WebRTCConnection,
  createConnection,
  type SignalingMessage,
  type WebRTCEventHandlers,
} from '../webrtc';
import type { PeerId } from '../../catalog/types';
import type { PeerConnectionState, WebRTCConfig } from '../types';
import { createDefaultWebRTCConfig } from '../types';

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

// =============================================================================
// Mock RTCPeerConnection
// =============================================================================

/**
 * Mock RTCPeerConnection for testing without WebRTC support.
 * Simulates basic WebRTC connection behavior.
 */
class MockRTCPeerConnection {
  connectionState: RTCPeerConnectionState = 'new';
  iceConnectionState: RTCIceConnectionState = 'new';
  localDescription: RTCSessionDescription | null = null;
  remoteDescription: RTCSessionDescription | null = null;

  onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ondatachannel: ((event: { channel: MockRTCDataChannel }) => void) | null = null;
  onicecandidateerror: ((event: unknown) => void) | null = null;

  private dataChannels: MockRTCDataChannel[] = [];

  constructor(_config?: RTCConfiguration) {
    // Configuration is received but not used in mock
  }

  createDataChannel(label: string, _options?: RTCDataChannelInit): MockRTCDataChannel {
    const channel = new MockRTCDataChannel(label);
    this.dataChannels.push(channel);
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return {
      type: 'offer',
      sdp: 'mock-offer-sdp',
    };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return {
      type: 'answer',
      sdp: 'mock-answer-sdp',
    };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc as RTCSessionDescription;
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc as RTCSessionDescription;
  }

  async addIceCandidate(_candidate: RTCIceCandidateInit): Promise<void> {
    // Simulate adding ICE candidate
  }

  async getStats(): Promise<RTCStatsReport> {
    return new Map() as unknown as RTCStatsReport;
  }

  close(): void {
    this.connectionState = 'closed';
    this.dataChannels.forEach((ch) => ch.close());
  }

  // Test helpers
  simulateConnected(): void {
    this.connectionState = 'connected';
    this.onconnectionstatechange?.();
  }

  simulateDisconnected(): void {
    this.connectionState = 'disconnected';
    this.onconnectionstatechange?.();
  }

  simulateFailed(): void {
    this.connectionState = 'failed';
    this.onconnectionstatechange?.();
  }

  simulateIceCandidate(candidate: RTCIceCandidateInit): void {
    this.onicecandidate?.({
      candidate: {
        ...candidate,
        toJSON: () => candidate,
      } as RTCIceCandidate,
    });
  }

  simulateDataChannel(channel: MockRTCDataChannel): void {
    this.ondatachannel?.({ channel });
  }
}

/**
 * Mock RTCDataChannel for testing.
 */
class MockRTCDataChannel {
  label: string;
  readyState: RTCDataChannelState = 'connecting';

  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;

  private sentData: ArrayBuffer[] = [];

  constructor(label: string) {
    this.label = label;
  }

  send(data: ArrayBuffer): void {
    if (this.readyState !== 'open') {
      throw new Error('Data channel not open');
    }
    this.sentData.push(data);
  }

  close(): void {
    this.readyState = 'closed';
    this.onclose?.();
  }

  // Test helpers
  simulateOpen(): void {
    this.readyState = 'open';
    this.onopen?.();
  }

  simulateClose(): void {
    this.readyState = 'closed';
    this.onclose?.();
  }

  simulateError(): void {
    this.onerror?.({});
  }

  simulateMessage(data: Uint8Array): void {
    this.onmessage?.({ data: data.buffer as ArrayBuffer });
  }

  getSentData(): ArrayBuffer[] {
    return this.sentData;
  }
}

/**
 * Mock RTCIceCandidate constructor.
 */
class MockRTCIceCandidate {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;

  constructor(init: RTCIceCandidateInit) {
    this.candidate = init.candidate ?? '';
    this.sdpMid = init.sdpMid ?? null;
    this.sdpMLineIndex = init.sdpMLineIndex ?? null;
  }

  toJSON(): RTCIceCandidateInit {
    return {
      candidate: this.candidate,
      sdpMid: this.sdpMid,
      sdpMLineIndex: this.sdpMLineIndex,
    };
  }
}

// =============================================================================
// Mock Setup
// =============================================================================

let originalRTCPeerConnection: typeof RTCPeerConnection | undefined;
let originalRTCIceCandidate: typeof RTCIceCandidate | undefined;
let mockPeerConnections: MockRTCPeerConnection[] = [];

function setupMocks(): void {
  mockPeerConnections = [];

  // Save originals if they exist
  if (typeof globalThis.RTCPeerConnection !== 'undefined') {
    originalRTCPeerConnection = globalThis.RTCPeerConnection;
  }
  if (typeof globalThis.RTCIceCandidate !== 'undefined') {
    originalRTCIceCandidate = globalThis.RTCIceCandidate;
  }

  // Install mocks
  (globalThis as any).RTCPeerConnection = class extends MockRTCPeerConnection {
    constructor(config?: RTCConfiguration) {
      super(config);
      mockPeerConnections.push(this);
    }
  };
  (globalThis as any).RTCIceCandidate = MockRTCIceCandidate;
}

function teardownMocks(): void {
  // Restore originals
  if (originalRTCPeerConnection) {
    (globalThis as any).RTCPeerConnection = originalRTCPeerConnection;
  } else {
    delete (globalThis as any).RTCPeerConnection;
  }

  if (originalRTCIceCandidate) {
    (globalThis as any).RTCIceCandidate = originalRTCIceCandidate;
  } else {
    delete (globalThis as any).RTCIceCandidate;
  }

  mockPeerConnections = [];
}

function getLatestMockPeerConnection(): MockRTCPeerConnection | undefined {
  return mockPeerConnections[mockPeerConnections.length - 1];
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestPeerId(suffix: string = ''): PeerId {
  return `peer-${suffix || Math.random().toString(36).slice(2)}` as PeerId;
}

function createTestHandlers(): WebRTCEventHandlers & {
  stateChanges: PeerConnectionState[];
  receivedData: Uint8Array[];
  errors: Error[];
  signals: SignalingMessage[];
} {
  const stateChanges: PeerConnectionState[] = [];
  const receivedData: Uint8Array[] = [];
  const errors: Error[] = [];
  const signals: SignalingMessage[] = [];

  return {
    stateChanges,
    receivedData,
    errors,
    signals,
    onStateChange: (state) => stateChanges.push(state),
    onData: (data) => receivedData.push(data),
    onError: (error) => errors.push(error),
    onSignal: (message) => signals.push(message),
  };
}

// =============================================================================
// Instantiation Tests
// =============================================================================

async function runInstantiationTests(): Promise<void> {
  await test('WebRTCConnection can be instantiated with peerId only', () => {
    const peerId = createTestPeerId('basic');
    const conn = new WebRTCConnection(peerId);

    assertExists(conn);
    assertEqual(conn.getPeerId(), peerId);
    assertEqual(conn.getState(), 'disconnected');
  });

  await test('WebRTCConnection can be instantiated with handlers', () => {
    const peerId = createTestPeerId('handlers');
    const handlers = createTestHandlers();
    const conn = new WebRTCConnection(peerId, handlers);

    assertExists(conn);
    assertEqual(conn.getPeerId(), peerId);
  });

  await test('WebRTCConnection can be instantiated with custom config', () => {
    const peerId = createTestPeerId('config');
    const handlers = createTestHandlers();
    const config: Partial<WebRTCConfig> = {
      maxMessageSize: 32768,
      connectionTimeout: 15000,
      ordered: true,
    };
    const conn = new WebRTCConnection(peerId, handlers, config);

    assertExists(conn);
    assertEqual(conn.getPeerId(), peerId);
  });

  await test('createConnection() factory creates WebRTCConnection', () => {
    const peerId = createTestPeerId('factory');
    const conn = createConnection(peerId);

    assert(conn instanceof WebRTCConnection, 'Should be WebRTCConnection instance');
    assertEqual(conn.getPeerId(), peerId);
  });

  await test('createConnection() with handlers', () => {
    const peerId = createTestPeerId('factory-handlers');
    const handlers = createTestHandlers();
    const conn = createConnection(peerId, handlers);

    assert(conn instanceof WebRTCConnection, 'Should be WebRTCConnection instance');
    assertEqual(conn.getPeerId(), peerId);
  });

  await test('createConnection() with config', () => {
    const peerId = createTestPeerId('factory-config');
    const handlers = createTestHandlers();
    const config: Partial<WebRTCConfig> = { maxMessageSize: 16384 };
    const conn = createConnection(peerId, handlers, config);

    assert(conn instanceof WebRTCConnection, 'Should be WebRTCConnection instance');
  });
}

// =============================================================================
// State Management Tests
// =============================================================================

async function runStateManagementTests(): Promise<void> {
  await test('initial state is disconnected', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assertEqual(conn.getState(), 'disconnected');
  });

  await test('getState() returns current connection state', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    const state = conn.getState();

    assert(
      ['disconnected', 'connecting', 'connected', 'failed', 'closed'].includes(state),
      'Should be valid PeerConnectionState'
    );
  });

  await test('getPeerId() returns the peer ID', () => {
    const peerId = createTestPeerId('get-peer');
    const conn = new WebRTCConnection(peerId);

    assertEqual(conn.getPeerId(), peerId);
  });

  await test('close() transitions to closed state', () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      conn.close();

      assertEqual(conn.getState(), 'closed');
      assert(handlers.stateChanges.includes('closed'), 'Should emit closed state');
    } finally {
      teardownMocks();
    }
  });

  await test('state changes trigger onStateChange handler', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      assert(handlers.stateChanges.includes('connecting'), 'Should emit connecting state');
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// API Method Tests
// =============================================================================

async function runApiMethodTests(): Promise<void> {
  await test('WebRTCConnection has createOffer method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.createOffer === 'function', 'Should have createOffer method');
  });

  await test('WebRTCConnection has handleOffer method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.handleOffer === 'function', 'Should have handleOffer method');
  });

  await test('WebRTCConnection has handleAnswer method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.handleAnswer === 'function', 'Should have handleAnswer method');
  });

  await test('WebRTCConnection has handleIceCandidate method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.handleIceCandidate === 'function', 'Should have handleIceCandidate method');
  });

  await test('WebRTCConnection has send method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.send === 'function', 'Should have send method');
  });

  await test('WebRTCConnection has getState method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.getState === 'function', 'Should have getState method');
  });

  await test('WebRTCConnection has getPeerId method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.getPeerId === 'function', 'Should have getPeerId method');
  });

  await test('WebRTCConnection has getStats method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.getStats === 'function', 'Should have getStats method');
  });

  await test('WebRTCConnection has close method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    assert(typeof conn.close === 'function', 'Should have close method');
  });
}

// =============================================================================
// Event Handler Tests
// =============================================================================

async function runEventHandlerTests(): Promise<void> {
  await test('onStateChange is called on state transitions', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      assert(handlers.stateChanges.length > 0, 'Should have state changes');
      assertEqual(handlers.stateChanges[0], 'connecting');
    } finally {
      teardownMocks();
    }
  });

  await test('onSignal is called when offer is created', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      assert(handlers.signals.length > 0, 'Should have signals');
      assertEqual(handlers.signals[0].type, 'offer');
      const offerSignal = handlers.signals[0];
      if (offerSignal.type === 'offer') {
        assertExists(offerSignal.sdp);
      }
    } finally {
      teardownMocks();
    }
  });

  await test('onSignal is called when answer is created', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('remote-offer-sdp');

      const answerSignals = handlers.signals.filter((s) => s.type === 'answer');
      assert(answerSignals.length > 0, 'Should have answer signal');
      assertEqual(answerSignals[0].type, 'answer');
    } finally {
      teardownMocks();
    }
  });

  await test('onSignal is called for ICE candidates', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      mockPc.simulateIceCandidate({
        candidate: 'candidate:123',
        sdpMid: '0',
        sdpMLineIndex: 0,
      });

      const iceSignals = handlers.signals.filter((s) => s.type === 'ice-candidate');
      assert(iceSignals.length > 0, 'Should have ICE candidate signal');
    } finally {
      teardownMocks();
    }
  });

  await test('onError is called on connection failure', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);
      mockPc.simulateFailed();

      assert(handlers.errors.length > 0, 'Should have errors');
      assert(handlers.stateChanges.includes('failed'), 'Should have failed state');
    } finally {
      teardownMocks();
    }
  });

  await test('connection works without handlers', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      const result = await conn.createOffer();

      // Should not throw
      assert(result.ok, 'Should succeed even without handlers');
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// Offer/Answer/ICE Handling Tests
// =============================================================================

async function runOfferAnswerTests(): Promise<void> {
  await test('createOffer() returns success result', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      const result = await conn.createOffer();

      assert(result.ok, 'createOffer should succeed');
      assertEqual(conn.getState(), 'connecting');
    } finally {
      teardownMocks();
    }
  });

  await test('handleOffer() returns success result', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      const result = await conn.handleOffer('remote-sdp');

      assert(result.ok, 'handleOffer should succeed');
      assertEqual(conn.getState(), 'connecting');
    } finally {
      teardownMocks();
    }
  });

  await test('handleAnswer() requires existing peer connection', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      // Try to handle answer without creating offer first
      const result = await conn.handleAnswer('answer-sdp');

      assert(!result.ok, 'handleAnswer should fail without peer connection');
      if (!result.ok) {
        assert(result.error.message.includes('No peer connection'), 'Should mention no peer connection');
      }
    } finally {
      teardownMocks();
    }
  });

  await test('handleAnswer() succeeds after createOffer()', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();
      const result = await conn.handleAnswer('answer-sdp');

      assert(result.ok, 'handleAnswer should succeed after createOffer');
    } finally {
      teardownMocks();
    }
  });

  await test('handleIceCandidate() requires existing peer connection', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      const result = await conn.handleIceCandidate({
        candidate: 'candidate:123',
        sdpMid: '0',
        sdpMLineIndex: 0,
      });

      assert(!result.ok, 'handleIceCandidate should fail without peer connection');
    } finally {
      teardownMocks();
    }
  });

  await test('handleIceCandidate() succeeds after createOffer()', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();
      const result = await conn.handleIceCandidate({
        candidate: 'candidate:123',
        sdpMid: '0',
        sdpMLineIndex: 0,
      });

      assert(result.ok, 'handleIceCandidate should succeed');
    } finally {
      teardownMocks();
    }
  });

  await test('offer includes peerId in from field', async () => {
    setupMocks();
    try {
      const peerId = createTestPeerId('from-test');
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(peerId, handlers);

      await conn.createOffer();

      const offer = handlers.signals.find((s) => s.type === 'offer');
      assertExists(offer);
      assertEqual(offer.from, peerId);
    } finally {
      teardownMocks();
    }
  });

  await test('answer includes peerId in from field', async () => {
    setupMocks();
    try {
      const peerId = createTestPeerId('from-test');
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(peerId, handlers);

      await conn.handleOffer('offer-sdp');

      const answer = handlers.signals.find((s) => s.type === 'answer');
      assertExists(answer);
      assertEqual(answer.from, peerId);
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// Data Channel Send Tests
// =============================================================================

async function runSendTests(): Promise<void> {
  await test('send() fails when data channel not open', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      const data = new Uint8Array([1, 2, 3]);

      const result = await conn.send(data);

      assert(!result.ok, 'send should fail without open data channel');
      if (!result.ok) {
        assert(result.error.message.includes('not open'), 'Should mention channel not open');
      }
    } finally {
      teardownMocks();
    }
  });

  await test('send() fails for oversized messages', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const config = { maxMessageSize: 100 };
      const conn = new WebRTCConnection(createTestPeerId(), handlers, config);

      await conn.createOffer();

      // Simulate open data channel
      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);
      mockPc.simulateConnected();

      // Try to send oversized data
      const largeData = new Uint8Array(200);
      const result = await conn.send(largeData);

      assert(!result.ok, 'send should fail for oversized message');
      if (!result.ok) {
        assert(result.error.message.includes('exceeds maximum'), 'Should mention size limit');
      }
    } finally {
      teardownMocks();
    }
  });

  await test('send() validates message size against default config', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();

      // Default maxMessageSize is 65536 (64KB)
      const defaultConfig = createDefaultWebRTCConfig();
      const oversizedData = new Uint8Array(defaultConfig.maxMessageSize + 1);

      const result = await conn.send(oversizedData);

      assert(!result.ok, 'send should fail for message exceeding default limit');
    } finally {
      teardownMocks();
    }
  });

  await test('send() with empty data', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      // Without open channel, this should fail with "not open" error
      const emptyData = new Uint8Array(0);
      const result = await conn.send(emptyData);

      assert(!result.ok, 'send should fail without open channel');
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// Connection Timeout Tests
// =============================================================================

async function runTimeoutTests(): Promise<void> {
  await test('connection timeout is configurable', () => {
    const config = createDefaultWebRTCConfig();
    assertEqual(config.connectionTimeout, 30000, 'Default timeout should be 30s');

    const customConfig = createDefaultWebRTCConfig({ connectionTimeout: 5000 });
    assertEqual(customConfig.connectionTimeout, 5000, 'Custom timeout should be 5s');
  });

  await test('connection timeout triggers failed state', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      // Use very short timeout for testing
      const conn = new WebRTCConnection(createTestPeerId(), handlers, {
        connectionTimeout: 50,
      });

      await conn.createOffer();

      // Wait for timeout
      await new Promise((resolve) => setTimeout(resolve, 100));

      assert(handlers.stateChanges.includes('failed'), 'Should have failed state after timeout');
      assert(handlers.errors.some((e) => e.message.includes('timeout')), 'Should have timeout error');
    } finally {
      teardownMocks();
    }
  });

  await test('successful connection clears timeout', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers, {
        connectionTimeout: 100,
      });

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);
      mockPc.simulateConnected();

      // Wait past the timeout
      await new Promise((resolve) => setTimeout(resolve, 150));

      // Should still be connected, not failed
      assertEqual(conn.getState(), 'connected');
      assert(!handlers.errors.some((e) => e.message.includes('timeout')), 'Should not have timeout error');
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// Cleanup Tests
// =============================================================================

async function runCleanupTests(): Promise<void> {
  await test('close() cleans up peer connection', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      conn.close();

      assertEqual(mockPc.connectionState, 'closed');
      assertEqual(conn.getState(), 'closed');
    } finally {
      teardownMocks();
    }
  });

  await test('close() can be called multiple times', () => {
    const conn = new WebRTCConnection(createTestPeerId());

    conn.close();
    conn.close();
    conn.close();

    assertEqual(conn.getState(), 'closed');
  });

  await test('close() can be called without creating connection', () => {
    const conn = new WebRTCConnection(createTestPeerId());

    // Should not throw
    conn.close();
    assertEqual(conn.getState(), 'closed');
  });

  await test('close() emits state change once', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      conn.close();
      conn.close();

      const closedCount = handlers.stateChanges.filter((s) => s === 'closed').length;
      assertEqual(closedCount, 1, 'Should only emit closed state once');
    } finally {
      teardownMocks();
    }
  });

  await test('getStats() returns null after close', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();
      conn.close();

      const result = await conn.getStats();

      assert(result.ok, 'getStats should succeed');
      if (result.ok) {
        assertEqual(result.value, null, 'Stats should be null after close');
      }
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// Stats Tests
// =============================================================================

async function runStatsTests(): Promise<void> {
  await test('getStats() returns null without connection', async () => {
    const conn = new WebRTCConnection(createTestPeerId());

    const result = await conn.getStats();

    assert(result.ok, 'getStats should succeed');
    if (result.ok) {
      assertEqual(result.value, null, 'Stats should be null without connection');
    }
  });

  await test('getStats() returns stats with active connection', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();

      const result = await conn.getStats();

      assert(result.ok, 'getStats should succeed');
      if (result.ok) {
        assertExists(result.value);
      }
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// Type Safety Tests
// =============================================================================

async function runTypeSafetyTests(): Promise<void> {
  await test('SignalingMessage type covers all cases', () => {
    const offer: SignalingMessage = {
      type: 'offer',
      sdp: 'sdp',
      from: 'peer' as PeerId,
    };
    const answer: SignalingMessage = {
      type: 'answer',
      sdp: 'sdp',
      from: 'peer' as PeerId,
    };
    const ice: SignalingMessage = {
      type: 'ice-candidate',
      candidate: { candidate: '' },
      from: 'peer' as PeerId,
    };

    assertEqual(offer.type, 'offer');
    assertEqual(answer.type, 'answer');
    assertEqual(ice.type, 'ice-candidate');
  });

  await test('WebRTCEventHandlers properties are optional', () => {
    const handlers: WebRTCEventHandlers = {};

    assertEqual(handlers.onStateChange, undefined);
    assertEqual(handlers.onData, undefined);
    assertEqual(handlers.onError, undefined);
    assertEqual(handlers.onSignal, undefined);
  });

  await test('PeerConnectionState type is valid', () => {
    const states: PeerConnectionState[] = [
      'disconnected',
      'connecting',
      'connected',
      'failed',
      'closed',
    ];

    assertEqual(states.length, 5);
    assert(states.every((s) => typeof s === 'string'), 'All states should be strings');
  });
}

// =============================================================================
// Config Tests
// =============================================================================

async function runConfigTests(): Promise<void> {
  await test('createDefaultWebRTCConfig() returns valid config', () => {
    const config = createDefaultWebRTCConfig();

    assert(Array.isArray(config.iceServers), 'Should have iceServers array');
    assert(config.iceServers.length > 0, 'Should have at least one ICE server');
    assertEqual(config.iceTransportPolicy, 'all');
    assertEqual(config.maxMessageSize, 65536);
    assertEqual(config.connectionTimeout, 30000);
    assertEqual(config.ordered, false);
    assertEqual(config.maxRetransmits, 0);
  });

  await test('createDefaultWebRTCConfig() accepts overrides', () => {
    const config = createDefaultWebRTCConfig({
      maxMessageSize: 32768,
      ordered: true,
    });

    assertEqual(config.maxMessageSize, 32768);
    assertEqual(config.ordered, true);
    // Other values should be defaults
    assertEqual(config.connectionTimeout, 30000);
  });

  await test('WebRTCConnection uses provided config', async () => {
    setupMocks();
    try {
      const config: Partial<WebRTCConfig> = {
        maxMessageSize: 1024,
      };
      const conn = new WebRTCConnection(createTestPeerId(), {}, config);

      await conn.createOffer();

      // Try to send data larger than config limit
      const largeData = new Uint8Array(2048);
      const result = await conn.send(largeData);

      assert(!result.ok, 'Should reject data larger than config limit');
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('handles connection state transitions correctly', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      // Simulate state transitions
      mockPc.simulateConnected();
      assert(handlers.stateChanges.includes('connected'), 'Should have connected');

      mockPc.simulateDisconnected();
      assert(handlers.stateChanges.includes('disconnected'), 'Should have disconnected');
    } finally {
      teardownMocks();
    }
  });

  await test('handles rapid state changes', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      // Rapid state changes
      mockPc.simulateConnected();
      mockPc.simulateDisconnected();
      mockPc.simulateConnected();
      mockPc.simulateFailed();

      // Should not throw, all states should be recorded
      assert(handlers.stateChanges.length >= 4, 'Should record all state changes');
    } finally {
      teardownMocks();
    }
  });

  await test('same state change does not trigger duplicate handler call', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      mockPc.simulateConnected();
      mockPc.simulateConnected();
      mockPc.simulateConnected();

      const connectedCount = handlers.stateChanges.filter((s) => s === 'connected').length;
      assertEqual(connectedCount, 1, 'Should only emit connected once');
    } finally {
      teardownMocks();
    }
  });

  await test('handles ondatachannel for responder', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('offer-sdp');

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      // Simulate incoming data channel (for responder)
      const incomingChannel = new MockRTCDataChannel('incoming');
      mockPc.simulateDataChannel(incomingChannel);

      // Simulate channel open
      incomingChannel.simulateOpen();

      assert(handlers.stateChanges.includes('connected'), 'Should be connected after channel opens');
    } finally {
      teardownMocks();
    }
  });

  await test('handles data channel messages', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('offer-sdp');

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      const incomingChannel = new MockRTCDataChannel('data');
      mockPc.simulateDataChannel(incomingChannel);
      incomingChannel.simulateOpen();

      // Simulate incoming message
      const testData = new Uint8Array([1, 2, 3, 4, 5]);
      incomingChannel.simulateMessage(testData);

      assertEqual(handlers.receivedData.length, 1, 'Should receive data');
      assertEqual(handlers.receivedData[0].length, 5, 'Should receive correct data length');
    } finally {
      teardownMocks();
    }
  });

  await test('handles data channel errors', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('offer-sdp');

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      const incomingChannel = new MockRTCDataChannel('data');
      mockPc.simulateDataChannel(incomingChannel);
      incomingChannel.simulateOpen();
      incomingChannel.simulateError();

      assert(handlers.errors.length > 0, 'Should have error');
    } finally {
      teardownMocks();
    }
  });

  await test('handles data channel close', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('offer-sdp');

      const mockPc = getLatestMockPeerConnection();
      assertExists(mockPc);

      const incomingChannel = new MockRTCDataChannel('data');
      mockPc.simulateDataChannel(incomingChannel);
      incomingChannel.simulateOpen();
      incomingChannel.simulateClose();

      assert(handlers.stateChanges.includes('disconnected'), 'Should be disconnected after channel closes');
    } finally {
      teardownMocks();
    }
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllWebRTCTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Reset results
  results.length = 0;

  console.log('=== D4DA WebRTC Unit Tests ===\n');

  console.log('--- Instantiation Tests ---');
  await runInstantiationTests();

  console.log('\n--- State Management Tests ---');
  await runStateManagementTests();

  console.log('\n--- API Method Tests ---');
  await runApiMethodTests();

  console.log('\n--- Event Handler Tests ---');
  await runEventHandlerTests();

  console.log('\n--- Offer/Answer/ICE Tests ---');
  await runOfferAnswerTests();

  console.log('\n--- Send Tests ---');
  await runSendTests();

  console.log('\n--- Timeout Tests ---');
  await runTimeoutTests();

  console.log('\n--- Cleanup Tests ---');
  await runCleanupTests();

  console.log('\n--- Stats Tests ---');
  await runStatsTests();

  console.log('\n--- Type Safety Tests ---');
  await runTypeSafetyTests();

  console.log('\n--- Config Tests ---');
  await runConfigTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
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
  (window as any).runWebRTCTests = runAllWebRTCTests;
}
